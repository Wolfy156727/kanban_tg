# Kanban TG

Канбан-доска для команд в Telegram: Mini App / PWA, REST API и бот, который создаёт задачи из текста и голоса.

Продакшен отдаётся с одного origin: фронтенд живёт в `/miniappkanban/`, API — в `/miniappkanban/api/v1`. Пользователь входит через Telegram `initData` (JWT). Если Mistral недоступен, бот разбирает задачу локальной эвристикой.

## Что умеет

- Доски, колонки, карточки, подзадачи, метки, вложения, комментарии
- Команда, роли, инвайт-коды, несколько воркспейсов
- Список, архив, корзина, аналитика, живые обновления по SSE
- Голосовые задачи в боте и в Mini App (Mistral / Voxtral, fallback без API)
- Напоминания, просрочки, утренний дайджест, Web Push
- Импорт из Trello
- PWA: офлайн-иконки, service worker, подписка на пуши

## Стек

| Слой | Технологии |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 7, Tailwind 4, Framer Motion, dnd-kit, i18next |
| Backend | Node.js, Express 5, Telegraf, Prisma 5, PostgreSQL, Zod, Pino |
| AI | Mistral chat + Voxtral; при 429/5xx — retry и `mistral-small-latest`; иначе heuristic parser |
| Инфра | Nginx, PM2, GitHub Actions (CI на `main`, деплой по тегу `v*`) |

## Как это устроено

```
Telegram / браузер
        │
        ▼
   Nginx (TLS)
        │
        ├─ /miniappkanban/          → собранный frontend
        └─ /miniappkanban/api/v1    → Express (по умолчанию 127.0.0.1)
                │
                ├─ JWT auth
                ├─ Prisma → PostgreSQL
                ├─ Telegraf bot (long polling или webhook)
                ├─ ReminderWorker / CardSyncWorker
                └─ Mistral + heuristicTask
```

Бэкенд по умолчанию слушает loopback (`BIND_HOST=127.0.0.1`), снаружи его видит только Nginx.

## Дерево проекта

```
Kanban/
├── .github/workflows/
│   ├── ci.yml                 # сборка и тесты backend + frontend
│   └── deploy.yml             # релиз по тегу v*: сборка, scp, prisma, pm2
├── .gitignore
├── README.md
├── SERVER_LOAD_OPTIMIZATION.md
├── ref_index.html             # референс вёрстки
├── ref_styles.css
│
├── backend/                   # API, бот, воркеры
│   ├── package.json
│   ├── tsconfig.json
│   ├── jest.config.js
│   ├── vitest.config.ts
│   ├── perf/
│   │   └── benchmark.js
│   ├── prisma/
│   │   ├── schema.prisma      # модель данных
│   │   └── migrations/
│   │       ├── 0_init/
│   │       └── 20260721120000_review_indexes/
│   └── src/
│       ├── index.ts           # точка входа: DNS IPv4, polling/webhook, workers
│       ├── app.ts             # Express: CORS, rate limit, static, /api/v1
│       ├── botWebhook.ts      # приём апдейтов Telegram
│       ├── types/
│       ├── bot/
│       │   └── BotService.ts  # команды, голос, карточки, доступ
│       ├── api/
│       │   ├── routes.ts      # все HTTP-маршруты
│       │   ├── middleware.ts  # JWT
│       │   ├── guards.ts
│       │   ├── multer.ts
│       │   ├── AuthController.ts
│       │   ├── TaskController.ts
│       │   ├── BoardController.ts
│       │   ├── WorkspaceController.ts
│       │   ├── VoiceController.ts
│       │   ├── PushController.ts
│       │   └── EventsController.ts   # SSE
│       ├── services/
│       │   ├── TaskService.ts
│       │   ├── WorkspaceService.ts
│       │   ├── AuthService.ts
│       │   ├── MistralService.ts     # chat/transcribe, retry, fallback-модель
│       │   ├── heuristicTask.ts      # разбор задачи без LLM
│       │   ├── VoiceTaskService.ts
│       │   ├── BotAccessService.ts
│       │   ├── BotStateService.ts
│       │   ├── ReminderWorker.ts
│       │   ├── CardSyncWorker.ts
│       │   ├── BoardEvents.ts
│       │   ├── WebPushService.ts
│       │   ├── AuditService.ts
│       │   ├── PlanService.ts
│       │   ├── TodayPlan.ts
│       │   ├── SearchParser.ts
│       │   └── Importer.ts           # Trello
│       ├── utils/
│       │   ├── prisma.ts
│       │   ├── logger.ts
│       │   ├── tz.ts
│       │   ├── duration.ts
│       │   ├── serialize.ts
│       │   ├── uploadSign.ts
│       │   └── renderTaskCard.ts
│       └── __tests__/
│           ├── agentSchema.test.ts
│           ├── duration.test.ts
│           ├── heuristicTask.test.ts
│           ├── tz.test.ts
│           └── uploadSign.test.ts
│
├── frontend/                  # Telegram Mini App + PWA
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts         # base: /miniappkanban/
│   ├── tailwind.config.js
│   ├── eslint.config.js
│   ├── public/
│   │   ├── manifest.webmanifest
│   │   ├── sw.js
│   │   ├── telegram-web-app.js
│   │   ├── icon-180.png
│   │   ├── icon-192.png
│   │   └── icon-512.png
│   └── src/
│       ├── main.tsx
│       ├── App.tsx            # вкладки: канбан, список, команда, аналитика, архив
│       ├── index.css
│       ├── vite-env.d.ts
│       ├── i18n/config.ts
│       ├── hooks/
│       │   ├── useAppLogic.ts
│       │   └── useBreakpoint.ts
│       ├── services/
│       │   ├── api.ts
│       │   └── push.ts
│       ├── shared/
│       │   ├── config/api.ts  # API base из origin или VITE_API_BASE_URL
│       │   ├── actions/       # реестр действий UI
│       │   └── components/
│       ├── components/
│       │   ├── layout/Sidebar.tsx
│       │   ├── layout/NavItem.tsx
│       │   ├── KanbanBoard.tsx
│       │   ├── TaskCard.tsx
│       │   ├── TaskDetails.tsx
│       │   ├── TaskListView.tsx
│       │   ├── InboxView.tsx
│       │   ├── ArchiveView.tsx
│       │   ├── AnalyticsView.tsx
│       │   ├── TeamManagement.tsx
│       │   ├── BoardSwitcher.tsx
│       │   ├── VoiceTaskButton.tsx
│       │   ├── PushOptIn.tsx
│       │   ├── Onboarding.tsx
│       │   ├── LanguageSwitcher.tsx
│       │   ├── Dialogs.tsx
│       │   ├── Toast.tsx
│       │   └── LoadingScreen.tsx
│       ├── utils/taskTime.ts
│       └── test/
│
├── deploy/backend/
│   ├── package.json
│   ├── server.env.example     # шаблон переменных окружения
│   └── prisma/schema.prisma
│
├── docs/
│   ├── animations-audit.md
│   └── controls-platform-implementation.md
│
└── reports/
    ├── Priorities_and_Metrics.csv
    └── Test_and_Optimization_Report.md
```

Не в git (и не должны попадать): `node_modules/`, `dist/`, `.env`, логи, архивы, локальные `scripts/`.

## Данные

PostgreSQL через Prisma. Основные сущности:

- **User** — Telegram user id, часовой пояс, план `free`/`pro`, лимит голоса
- **Workspace / Board / Column / Task** — канбан, приоритет P1–P4, дедлайн, recurrence
- **Comment, Subtask, Attachment, Label**
- **Reminder, AuditLog, DomainEvent**
- **BotUserState, BotAccess, ProcessedUpdate** — диалог бота, доступ, дедуп апдейтов
- **PushSubscription** — Web Push

## HTTP API (`/api/v1`)

Публичные:

| Метод | Путь | Назначение |
| --- | --- | --- |
| POST | `/auth/login` | вход по Telegram `initData` |
| GET | `/health` | liveness |
| GET | `/events` | SSE доски (`?token=`) |
| POST | `/bot/:secret` | webhook Telegram |

После JWT:

- задачи: `GET/POST /tasks`, `PATCH/DELETE /tasks/:id`, restore / unarchive / permanent, timeline, comments
- подзадачи и вложения
- метки воркспейса и привязка к задаче
- доски, колонки, корзина, архив, импорт Trello
- воркспейсы, инвайты, участники, профиль, сообщения
- `POST /voice/tasks` — голос из Mini App
- `GET/POST /push/...` — VAPID и подписка

## Локальный запуск

Нужны Node.js 20+ и PostgreSQL.

```bash
# 1. База
createdb tg_task

# 2. Backend
cd backend
cp ../deploy/backend/server.env.example .env
# поправь DATABASE_URL, JWT_SECRET, TELEGRAM_BOT_TOKEN
npx prisma generate
npx prisma migrate deploy
npm install
npm run dev          # http://127.0.0.1:3001

# 3. Frontend
cd ../frontend
npm install
npm run dev          # http://localhost:5173/miniappkanban/
```

Для Mini App локально задай `VITE_API_BASE_URL` на свой API, иначе фронт ходит на origin `/miniappkanban/api/v1`.

### Скрипты

**Backend**

| Команда | Что делает |
| --- | --- |
| `npm run dev` | hot-reload (`ts-node-dev`) |
| `npm run build` | `tsc` → `dist/` |
| `npm start` | `node dist/index.js` |
| `npm test` | Vitest |
| `npm run prisma:generate` | Prisma Client |
| `npm run prisma:push` | схема в БД без миграции |

**Frontend**

| Команда | Что делает |
| --- | --- |
| `npm run dev` | Vite |
| `npm run build` | TypeScript + production bundle |
| `npm test` | Vitest + Testing Library |
| `npm run preview` | просмотр сборки |

## Переменные окружения

Шаблон: [`deploy/backend/server.env.example`](deploy/backend/server.env.example).

| Переменная | Зачем |
| --- | --- |
| `DATABASE_URL` | PostgreSQL |
| `TELEGRAM_BOT_TOKEN` | бот |
| `JWT_SECRET` | подпись сессии (обязателен, без fallback) |
| `MINI_APP_URL` | URL Mini App / CORS origin |
| `PORT` | порт API (дефолт `3001`) |
| `BIND_HOST` | дефолт `127.0.0.1` |
| `MISTRAL_API_KEY` | разбор и транскрипция |
| `MISTRAL_MODEL` | основная chat-модель (`mistral-large-latest`) |
| `MISTRAL_FALLBACK_MODEL` | запасная после 429 (`mistral-medium-latest`) |
| `MISTRAL_FALLBACK_MODEL` | после rate limit, дефолт `mistral-small-latest` |
| `MISTRAL_TRANSCRIBE_MODEL` | голос, дефолт `voxtral-mini-latest` |
| `BOT_ALLOWLIST` | кто может создавать задачи (`*` = все) |
| `BOT_TZ` / `BOT_TZ_OFFSET` | таймзона бота по умолчанию |
| `VAPID_*` | Web Push |

`.env` в репозиторий не коммитится.

## Бот

Telegraf. На хосте из РФ обычно long polling: входящий webhook от Telegram часто рвётся, исходящий `getUpdates` стабильнее.

- Текст и голос → задача на доске
- Нет `MISTRAL_API_KEY` или ошибка API → `heuristicTask` (даты, длительность, smalltalk)
- Доступ: `/allow`, `/deny` и таблица `BotAccess`; `BOT_ALLOWLIST` как оверрайд
- Карточки в чате синхронизирует `CardSyncWorker`
- Напоминания и просрочки — `ReminderWorker`

## Деплой

CI на каждый push/PR в `main`: install, prisma generate, build, tests.

Релиз:

```bash
git tag v1.x.y
git push --tags
```

Workflow собирает `frontend/dist` и `backend/dist`, заливает на сервер, гоняет Prisma, перезапускает `pm2` (`tg-task`), проверяет `/api/v1/health`.

Секреты репозитория: `SSH_HOST`, `SSH_USER`, `SSH_KEY`.

## Тесты

```bash
cd backend && npm test
cd frontend && npm test
```

Покрыты схема агента, эвристика, таймзоны, длительности, подпись загрузок, детали задачи на UI.
