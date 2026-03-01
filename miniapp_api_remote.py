from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import time
from pathlib import Path
from typing import Any, Literal
from urllib.parse import parse_qsl

from aiogram import Bot
from aiogram.client.session.aiohttp import AiohttpSession
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from app.config import Config, load_config
from app.db.engine import create_engine_and_sessionmaker, init_db
from app.db.models import User
from app.db.repo import delete_driver, ensure_user, get_user_by_telegram_id, list_users_by_role, set_user_role
from app.services.rbac import ROLE_ADMIN, ROLE_CUSTOMER, ROLE_DRIVER, infer_role_by_config
from app.services.web_orders import (
    OrderCreateData,
    format_order_summary_for_admin,
    get_order_for_actor,
    list_orders_for_role,
    order_to_dict,
    patch_order_for_actor,
    create_order_for_user,
)

log = logging.getLogger(__name__)
PROJECT_ROOT = Path(__file__).resolve().parents[1]
MINIAPP_DIR = PROJECT_ROOT / "miniapp"
TOKEN_VERSION = 1


class TelegramLoginRequest(BaseModel):
    init_data: str = Field(min_length=10)


class WebLoginRequest(BaseModel):
    web_client_id: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=2, max_length=256)
    telegram_id: int | None = None
    contact_info: str | None = None

    @field_validator("web_client_id", "display_name", "contact_info")
    @classmethod
    def _strip_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class AdminUpsertRequest(BaseModel):
    telegram_id: int = Field(gt=0)
    name: str | None = Field(default=None, min_length=2, max_length=256)
    phone: str | None = None

    @field_validator("name", "phone")
    @classmethod
    def _strip_admin_optional(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class AuthResponse(BaseModel):
    token: str
    role: str
    telegram_id: int
    user_id: int
    full_name: str


class OrderCreateRequest(BaseModel):
    direction: Literal["city", "intercity"]
    from_address: str
    to_address: str
    contact_info: str
    weight_upper_kg: int
    movers_needed: bool
    dimensions: str
    volume_m3: float | None = None
    distance_km: float | None = None


class OrderPatchRequest(BaseModel):
    status: Literal["pending", "new", "assigned", "accepted", "enroute", "done", "cancelled"] | None = None
    driver_telegram_id: int | None = None


class MiniAppCompatRequest(OrderCreateRequest):
    init_data: str | None = None
    web_client_id: str | None = None
    web_display_name: str | None = None


def _pseudo_telegram_id_from_web_client_id(web_client_id: str) -> int:
    digest = hashlib.sha256(web_client_id.encode("utf-8")).digest()
    raw = int.from_bytes(digest[:8], "big", signed=False)
    return -(raw % (10**12)) - 10**12


def _verify_telegram_init_data(init_data: str, bot_token: str, max_age_seconds: int = 24 * 60 * 60) -> dict[str, Any]:
    items = dict(parse_qsl(init_data, keep_blank_values=True))
    given_hash = items.pop("hash", None)
    if not given_hash:
        raise HTTPException(status_code=401, detail="init_data: missing hash")

    data_check_string = "\n".join(f"{key}={value}" for key, value in sorted(items.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected_hash = hmac.new(secret_key, data_check_string.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(given_hash, expected_hash):
        raise HTTPException(status_code=401, detail="init_data: invalid signature")

    auth_date_raw = items.get("auth_date")
    if not auth_date_raw:
        raise HTTPException(status_code=401, detail="init_data: missing auth_date")
    try:
        auth_date = int(auth_date_raw)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="init_data: invalid auth_date") from exc
    now = int(time.time())
    if abs(now - auth_date) > max_age_seconds:
        raise HTTPException(status_code=401, detail="init_data: expired")

    user_raw = items.get("user")
    if not user_raw:
        raise HTTPException(status_code=401, detail="init_data: missing user")
    try:
        user = json.loads(user_raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=401, detail="init_data: malformed user payload") from exc
    if not isinstance(user, dict) or "id" not in user:
        raise HTTPException(status_code=401, detail="init_data: user id missing")
    return user


def _token_secret(config: Config) -> bytes:
    return hashlib.sha256(f"{config.bot_token}:web-auth".encode("utf-8")).digest()


def _issue_token(*, config: Config, telegram_id: int, role: str, ttl_hours: int) -> str:
    payload = {
        "v": TOKEN_VERSION,
        "tid": telegram_id,
        "role": role,
        "exp": int(time.time()) + ttl_hours * 3600,
    }
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    body = base64.urlsafe_b64encode(raw).decode("utf-8").rstrip("=")
    sign = hmac.new(_token_secret(config), body.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{body}.{sign}"


def _decode_token(token: str, config: Config) -> dict[str, Any]:
    try:
        body, sign = token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Invalid token format") from exc
    expected = hmac.new(_token_secret(config), body.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sign, expected):
        raise HTTPException(status_code=401, detail="Invalid token signature")
    padded = body + "=" * (-len(body) % 4)
    try:
        raw = base64.urlsafe_b64decode(padded.encode("utf-8"))
        data = json.loads(raw.decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=401, detail="Invalid token payload") from exc
    if data.get("v") != TOKEN_VERSION:
        raise HTTPException(status_code=401, detail="Unsupported token version")
    if int(data.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="Token expired")
    return data


app = FastAPI(title="СЕА Логистика Web API", version="0.3.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


async def _ensure_runtime_state() -> None:
    if hasattr(app.state, "config") and hasattr(app.state, "sessionmaker"):
        return
    config = load_config()
    engine, sessionmaker_ = create_engine_and_sessionmaker(str(PROJECT_ROOT / "data" / "app.db"))
    await init_db(engine)
    app.state.config = config
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker_


async def _notify_admins(config: Config, text: str) -> None:
    if not config.admin_ids:
        return
    session = AiohttpSession()
    bot = Bot(token=config.bot_token, session=session)
    try:
        async def _send(admin_id: int) -> None:
            try:
                await bot.send_message(admin_id, text)
            except Exception as exc:  # noqa: BLE001
                log.warning("Failed to notify admin %s: %s", admin_id, exc)

        await asyncio.gather(*(_send(admin_id) for admin_id in config.admin_ids))
    finally:
        await session.close()


async def _notify_user(config: Config, telegram_id: int, text: str) -> None:
    """Send a notification to a single Telegram user (if real id > 0)."""
    if telegram_id <= 0:
        return
    session = AiohttpSession()
    bot = Bot(token=config.bot_token, session=session)
    try:
        await bot.send_message(telegram_id, text)
    except Exception as exc:  # noqa: BLE001
        log.warning("Failed to notify user %s: %s", telegram_id, exc)
    finally:
        await session.close()


async def _notify_status_change(config: Config, order: Any, new_status: str, actor: User) -> None:
    """Notify relevant parties when order status changes via web."""
    order_id = order.id if hasattr(order, "id") else 0
    customer_tid: int = order.user_id if hasattr(order, "user_id") else 0

    status_labels = {
        "new": "Новый",
        "assigned": "Назначен водитель",
        "accepted": "Принят водителем",
        "enroute": "В пути",
        "done": "Завершён",
        "cancelled": "Отменён",
    }
    label = status_labels.get(new_status, new_status)

    # Notify customer about status change
    if customer_tid > 0 and actor.telegram_id != customer_tid:
        await _notify_user(config, customer_tid, f"Ваш заказ #{order_id}: статус → {label}.")

    # Notify driver if assigned
    if hasattr(order, "driver_id") and order.driver_id is not None:
        await _ensure_runtime_state()
        sessionmaker_ = app.state.sessionmaker
        from sqlalchemy import select as sa_select
        async with sessionmaker_() as session:
            res = await session.execute(sa_select(User).where(User.id == order.driver_id))
            driver = res.scalar_one_or_none()
        if driver and driver.telegram_id > 0 and driver.telegram_id != actor.telegram_id:
            await _notify_user(
                config, driver.telegram_id,
                f"Заказ #{order_id}: статус → {label}.",
            )

    # Always notify admins about web status changes
    await _notify_admins(config, f"[Web] Заказ #{order_id}: статус → {label} (от {actor.name or actor.telegram_id}).")


async def _current_user(authorization: str | None) -> tuple[Config, User]:
    await _ensure_runtime_state()
    config: Config = app.state.config
    sessionmaker_ = app.state.sessionmaker
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    token = authorization.removeprefix("Bearer ").strip()
    data = _decode_token(token, config)
    telegram_id = int(data["tid"])
    async with sessionmaker_() as session:
        user = await get_user_by_telegram_id(session, telegram_id)
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
    return config, user


async def _sync_admin_roles_from_config(config: Config) -> None:
    """Make ADMIN_CHAT_ID the source of truth for admin roles."""
    await _ensure_runtime_state()
    sessionmaker_ = app.state.sessionmaker
    configured_admin_ids = {int(admin_id) for admin_id in config.admin_ids if int(admin_id) > 0}
    demoted_count = 0
    promoted_count = 0

    async with sessionmaker_() as session:
        current_admins = await list_users_by_role(session, ROLE_ADMIN)

        # Demote DB admins that were removed from .env
        for admin in current_admins:
            if admin.telegram_id not in configured_admin_ids:
                updated = await set_user_role(session, admin.telegram_id, ROLE_CUSTOMER)
                if updated:
                    demoted_count += 1

        # Ensure every admin from .env has admin role in DB
        for admin_id in configured_admin_ids:
            existing_user = await get_user_by_telegram_id(session, admin_id)
            if existing_user is None:
                await ensure_user(
                    session=session,
                    telegram_id=admin_id,
                    name=f"user {admin_id}",
                    phone=None,
                    role=ROLE_ADMIN,
                )
                promoted_count += 1
                continue
            if existing_user.role != ROLE_ADMIN:
                updated = await set_user_role(session, admin_id, ROLE_ADMIN)
                if updated:
                    promoted_count += 1

    if demoted_count or promoted_count:
        log.info(
            "Admin role sync complete: promoted=%s demoted=%s configured=%s",
            promoted_count,
            demoted_count,
            len(configured_admin_ids),
        )


@app.on_event("startup")
async def on_startup() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s")
    await _ensure_runtime_state()
    await _sync_admin_roles_from_config(app.state.config)
    log.info("Web API started")


@app.on_event("shutdown")
async def on_shutdown() -> None:
    engine = getattr(app.state, "engine", None)
    if engine is not None:
        await engine.dispose()
    log.info("Web API stopped")


@app.get("/", include_in_schema=False)
async def root_redirect() -> RedirectResponse:
    return RedirectResponse(url="/miniapp", status_code=307)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/auth/telegram-login", response_model=AuthResponse)
async def auth_telegram(payload: TelegramLoginRequest) -> AuthResponse:
    await _ensure_runtime_state()
    config: Config = app.state.config
    sessionmaker_ = app.state.sessionmaker

    tg_user = _verify_telegram_init_data(payload.init_data, config.bot_token)
    telegram_id = int(tg_user["id"])
    username = tg_user.get("username")
    first_name = (tg_user.get("first_name") or "").strip()
    last_name = (tg_user.get("last_name") or "").strip()
    full_name = f"{first_name} {last_name}".strip() or username or f"user {telegram_id}"
    role = infer_role_by_config(telegram_id, config)

    async with sessionmaker_() as session:
        user = await ensure_user(session, telegram_id, full_name, None, role=role)

    token = _issue_token(config=config, telegram_id=telegram_id, role=user.role, ttl_hours=config.web_token_ttl_hours)
    return AuthResponse(token=token, role=user.role, telegram_id=telegram_id, user_id=user.id, full_name=user.name or full_name)


@app.post("/api/auth/web-login", response_model=AuthResponse)
async def auth_web(payload: WebLoginRequest) -> AuthResponse:
    await _ensure_runtime_state()
    config: Config = app.state.config
    sessionmaker_ = app.state.sessionmaker

    async with sessionmaker_() as session:
        if payload.telegram_id is not None:
            telegram_id = int(payload.telegram_id)
            if telegram_id <= 0:
                raise HTTPException(status_code=422, detail="telegram_id must be > 0")
            expected_role = infer_role_by_config(telegram_id, config)
            existing = await get_user_by_telegram_id(session, telegram_id)
            if existing and expected_role == ROLE_CUSTOMER and existing.role in {ROLE_ADMIN, ROLE_DRIVER}:
                role = existing.role
            else:
                role = expected_role
        else:
            telegram_id = _pseudo_telegram_id_from_web_client_id(payload.web_client_id)
            role = ROLE_CUSTOMER

        user = await ensure_user(
            session=session,
            telegram_id=telegram_id,
            name=payload.display_name,
            phone=payload.contact_info,
            role=role,
        )
        if user.role != role:
            user = await set_user_role(session, telegram_id, role) or user

    token = _issue_token(config=config, telegram_id=telegram_id, role=user.role, ttl_hours=config.web_token_ttl_hours)
    return AuthResponse(token=token, role=user.role, telegram_id=telegram_id, user_id=user.id, full_name=user.name or payload.display_name)


@app.get("/api/me")
async def api_me(authorization: str | None = Header(default=None)) -> dict:
    _, user = await _current_user(authorization)
    return {"id": user.id, "telegram_id": user.telegram_id, "role": user.role, "name": user.name, "phone": user.phone}


@app.post("/api/orders")
async def api_create_order(payload: OrderCreateRequest, authorization: str | None = Header(default=None)) -> JSONResponse:
    config, user = await _current_user(authorization)
    sessionmaker_ = app.state.sessionmaker

    create_data = OrderCreateData(
        direction=payload.direction,
        from_address=payload.from_address,
        to_address=payload.to_address,
        contact_info=payload.contact_info,
        weight_upper_kg=payload.weight_upper_kg,
        movers_needed=payload.movers_needed,
        dimensions=payload.dimensions,
        volume_m3=payload.volume_m3,
        distance_km=payload.distance_km,
    )
    try:
        create_data.validate()
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    async with sessionmaker_() as session:
        order = await create_order_for_user(
            session,
            user=user,
            user_id=user.telegram_id,
            username=f"web_{abs(user.telegram_id)}" if user.telegram_id < 0 else None,
            full_name=user.name or f"user {user.telegram_id}",
            source="web",
            payload=create_data,
        )
    await _notify_admins(config, format_order_summary_for_admin(order))
    return JSONResponse({"ok": True, "order": order_to_dict(order)})


@app.get("/api/orders")
async def api_list_orders(
    role: str | None = None,
    status: str | None = None,
    limit: int = 50,
    authorization: str | None = Header(default=None),
) -> JSONResponse:
    _, user = await _current_user(authorization)
    sessionmaker_ = app.state.sessionmaker
    role_view = role or user.role
    try:
        async with sessionmaker_() as session:
            orders = await list_orders_for_role(session, actor=user, role_view=role_view, status=status, limit=limit)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return JSONResponse({"ok": True, "items": [order_to_dict(o) for o in orders]})


@app.get("/api/orders/{order_id}")
async def api_get_order(order_id: int, authorization: str | None = Header(default=None)) -> JSONResponse:
    _, user = await _current_user(authorization)
    sessionmaker_ = app.state.sessionmaker
    try:
        async with sessionmaker_() as session:
            order = await get_order_for_actor(session, actor=user, order_id=order_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return JSONResponse({"ok": True, "order": order_to_dict(order)})


@app.patch("/api/orders/{order_id}/status")
async def api_patch_order(order_id: int, payload: OrderPatchRequest, authorization: str | None = Header(default=None)) -> JSONResponse:
    config, user = await _current_user(authorization)
    sessionmaker_ = app.state.sessionmaker
    try:
        async with sessionmaker_() as session:
            driver_user = None
            if payload.driver_telegram_id is not None:
                driver_user = await get_user_by_telegram_id(session, int(payload.driver_telegram_id))
                if not driver_user:
                    raise HTTPException(status_code=404, detail="Водитель не найден.")
            order = await patch_order_for_actor(
                session,
                actor=user,
                order_id=order_id,
                new_status=payload.status,
                driver_user=driver_user,
            )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    # ── Telegram notifications on status change via web ──────
    try:
        if payload.status:
            await _notify_status_change(config, order, payload.status, user)
    except Exception:  # noqa: BLE001
        log.warning("Failed to send status-change notification for order %s", order_id, exc_info=True)

    return JSONResponse({"ok": True, "order": order_to_dict(order)})


@app.get("/api/drivers")
async def api_list_drivers(authorization: str | None = Header(default=None)) -> JSONResponse:
    """Return list of drivers (admin only)."""
    _, user = await _current_user(authorization)
    if user.role != ROLE_ADMIN:
        raise HTTPException(status_code=403, detail="Только админ может просматривать список водителей.")
    config: Config = app.state.config
    sessionmaker_ = app.state.sessionmaker
    async with sessionmaker_() as session:
        drivers = await list_users_by_role(session, ROLE_DRIVER)
    items = [
        {
            "id": d.id,
            "telegram_id": d.telegram_id,
            "name": d.name or f"Водитель {d.telegram_id}",
            "phone": d.phone,
            "locked_by_config": d.telegram_id in set(config.driver_ids),
        }
        for d in drivers
    ]
    return JSONResponse({"ok": True, "items": items})


@app.post("/api/drivers")
async def api_add_driver(payload: AdminUpsertRequest, authorization: str | None = Header(default=None)) -> JSONResponse:
    _, actor = await _current_user(authorization)
    if actor.role != ROLE_ADMIN:
        raise HTTPException(status_code=403, detail="Только админ может добавлять водителей.")
    sessionmaker_ = app.state.sessionmaker
    async with sessionmaker_() as session:
        user = await ensure_user(
            session=session,
            telegram_id=int(payload.telegram_id),
            name=payload.name or f"driver {payload.telegram_id}",
            phone=payload.phone,
            role=ROLE_DRIVER,
        )
        if user.role != ROLE_DRIVER:
            user = await set_user_role(session, int(payload.telegram_id), ROLE_DRIVER) or user
    return JSONResponse(
        {
            "ok": True,
            "item": {
                "id": user.id,
                "telegram_id": user.telegram_id,
                "name": user.name,
                "phone": user.phone,
                "role": user.role,
            },
        }
    )


@app.delete("/api/drivers/{telegram_id}")
async def api_delete_driver(telegram_id: int, authorization: str | None = Header(default=None)) -> JSONResponse:
    config, actor = await _current_user(authorization)
    if actor.role != ROLE_ADMIN:
        raise HTTPException(status_code=403, detail="Только админ может удалять водителей.")
    if telegram_id <= 0:
        raise HTTPException(status_code=422, detail="telegram_id must be > 0")
    if telegram_id in set(config.driver_ids):
        raise HTTPException(status_code=403, detail="Водитель из .env не может быть удален через Web.")
    sessionmaker_ = app.state.sessionmaker
    async with sessionmaker_() as session:
        deleted = await delete_driver(session, telegram_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Водитель не найден.")
    return JSONResponse({"ok": True, "telegram_id": telegram_id, "new_role": ROLE_CUSTOMER})


@app.get("/api/admins")
async def api_list_admins(authorization: str | None = Header(default=None)) -> JSONResponse:
    _, user = await _current_user(authorization)
    if user.role != ROLE_ADMIN:
        raise HTTPException(status_code=403, detail="Только админ может просматривать список администраторов.")
    config: Config = app.state.config
    sessionmaker_ = app.state.sessionmaker
    async with sessionmaker_() as session:
        admins = await list_users_by_role(session, ROLE_ADMIN)
    items = [
        {
            "id": a.id,
            "telegram_id": a.telegram_id,
            "name": a.name,
            "phone": a.phone,
            "locked_by_config": a.telegram_id in set(config.admin_ids),
        }
        for a in admins
    ]
    return JSONResponse({"ok": True, "items": items})


@app.post("/api/admins")
async def api_add_admin(payload: AdminUpsertRequest, authorization: str | None = Header(default=None)) -> JSONResponse:
    _, actor = await _current_user(authorization)
    if actor.role != ROLE_ADMIN:
        raise HTTPException(status_code=403, detail="Только админ может добавлять администраторов.")
    sessionmaker_ = app.state.sessionmaker
    async with sessionmaker_() as session:
        user = await ensure_user(
            session=session,
            telegram_id=int(payload.telegram_id),
            name=payload.name or f"user {payload.telegram_id}",
            phone=payload.phone,
            role=ROLE_ADMIN,
        )
        if user.role != ROLE_ADMIN:
            user = await set_user_role(session, int(payload.telegram_id), ROLE_ADMIN) or user
    return JSONResponse(
        {
            "ok": True,
            "item": {
                "id": user.id,
                "telegram_id": user.telegram_id,
                "name": user.name,
                "phone": user.phone,
                "role": user.role,
            },
        }
    )


@app.delete("/api/admins/{telegram_id}")
async def api_delete_admin(telegram_id: int, authorization: str | None = Header(default=None)) -> JSONResponse:
    _, actor = await _current_user(authorization)
    if actor.role != ROLE_ADMIN:
        raise HTTPException(status_code=403, detail="Только админ может удалять администраторов.")
    if telegram_id <= 0:
        raise HTTPException(status_code=422, detail="telegram_id must be > 0")
    if actor.telegram_id == telegram_id:
        raise HTTPException(status_code=400, detail="Нельзя удалить самого себя из администраторов.")
    sessionmaker_ = app.state.sessionmaker
    async with sessionmaker_() as session:
        target = await get_user_by_telegram_id(session, telegram_id)
        if not target or target.role != ROLE_ADMIN:
            raise HTTPException(status_code=404, detail="Администратор не найден.")
        updated = await set_user_role(session, telegram_id, ROLE_CUSTOMER)
    return JSONResponse({"ok": True, "telegram_id": telegram_id, "new_role": updated.role if updated else ROLE_CUSTOMER})


@app.post("/miniapp/orders")
async def miniapp_compat_create(payload: MiniAppCompatRequest) -> JSONResponse:
    await _ensure_runtime_state()
    config: Config = app.state.config
    sessionmaker_ = app.state.sessionmaker

    if payload.init_data:
        tg_user = _verify_telegram_init_data(payload.init_data, config.bot_token)
        telegram_id = int(tg_user["id"])
        username = tg_user.get("username")
        first_name = (tg_user.get("first_name") or "").strip()
        last_name = (tg_user.get("last_name") or "").strip()
        full_name = f"{first_name} {last_name}".strip() or username or f"user {telegram_id}"
        role = infer_role_by_config(telegram_id, config)
        source: Literal["telegram", "web"] = "telegram"
    else:
        if not payload.web_client_id:
            raise HTTPException(status_code=400, detail="web_client_id is required for autonomous web mode")
        telegram_id = _pseudo_telegram_id_from_web_client_id(payload.web_client_id)
        username = f"web_{payload.web_client_id[:12]}"
        full_name = payload.web_display_name or payload.contact_info.split(",", maxsplit=1)[0].strip() or f"web {telegram_id}"
        role = ROLE_CUSTOMER
        source = "web"

    create_data = OrderCreateData(
        direction=payload.direction,
        from_address=payload.from_address,
        to_address=payload.to_address,
        contact_info=payload.contact_info,
        weight_upper_kg=payload.weight_upper_kg,
        movers_needed=payload.movers_needed,
        dimensions=payload.dimensions,
        volume_m3=payload.volume_m3,
        distance_km=payload.distance_km,
    )
    try:
        create_data.validate()
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    async with sessionmaker_() as session:
        user = await ensure_user(session, telegram_id, full_name, payload.contact_info, role=role)
        order = await create_order_for_user(
            session,
            user=user,
            user_id=telegram_id,
            username=username,
            full_name=full_name,
            source=source,
            payload=create_data,
        )
    await _notify_admins(config, format_order_summary_for_admin(order))
    return JSONResponse({"ok": True, "source": source, "order_id": order.id, "status": order.status, "total_cost": order.total_cost})


if MINIAPP_DIR.exists():
    app.mount("/miniapp", StaticFiles(directory=str(MINIAPP_DIR), html=True), name="miniapp")
