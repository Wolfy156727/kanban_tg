import { Context, Telegraf, Scenes, session, Markup } from 'telegraf';
import { message } from 'telegraf/filters';
import { TaskService } from '../services/TaskService';
import { WorkspaceService } from '../services/WorkspaceService';
import { MistralService, isMistralConfigured, AgentResultSchema, AgentResult } from '../services/MistralService';
import { heuristicAnalyzeTask, heuristicAnalyzeTaskUpdate, refineAgentSchedule, refineAgentUpdate } from '../services/heuristicTask';
import { VoiceTaskService } from '../services/VoiceTaskService';
import { BotAccessService } from '../services/BotAccessService';
import { BotStateService } from '../services/BotStateService';
import { PlanService } from '../services/PlanService';
import { AuditService } from '../services/AuditService';
import { AuthService } from '../services/AuthService';
import prisma from '../utils/prisma';
import { renderTaskCardText, getTaskCardButtons, getVoiceTaskCardButtons, escapeHtml } from '../utils/renderTaskCard';
import { parseDurationToMs, humanizeMs } from '../utils/duration';
import { resolveUserTz, resolveTzInput, parseLocalDateTime, nowStringInTz, formatTimeInTz, todayRange } from '../utils/tz';
import { buildTodayPlan } from '../services/TodayPlan';

export interface BotContext extends Scenes.WizardContext {
  // session is automatically added by session()
}

export class BotService {
  private bot: Telegraf<BotContext>;
  // Admin broadcast compose state (ephemeral, admin-only, single admin).
  private awaitBroadcast = new Set<string>();
  private pendingBroadcast = new Map<string, string>();

  constructor(token: string) {
    // Voice processing (download + transcription + analysis) can exceed Telegraf's
    // default 90s handler timeout on slow networks, so raise it.
    this.bot = new Telegraf<BotContext>(token, {
      handlerTimeout: 300_000,
      telegram: BotService.telegramTransportOptions(),
    });
    this.hardenApiCalls();
    this.setupMiddlewares();
    this.setupScenes();
    this.setupCommands();
    this.setupMenu();
    this.setupCallbackHandlers();
    this.setupVoiceHandlers();
    this.setupFallback(); // MUST be last: catch-all for unmatched callbacks
  }

  /**
   * Route calls to Telegram around a broken path.
   *
   * On 2026-08-15 this host stopped being able to open TCP connections to any
   * api.telegram.org address (SYN unanswered) while every other destination
   * stayed fast, so the bot could only reply on the few connections that got
   * through. Nothing in the process can fix that — the traffic has to leave by
   * another route. Both options below are off unless configured, so the
   * default behaviour is unchanged.
   *
   * TELEGRAM_API_ROOT — a relay that reverse-proxies to api.telegram.org
   *   (e.g. https://relay.example.com). Simplest: needs only an nginx vhost on
   *   any host with working Telegram connectivity, and no proxy protocol.
   * TELEGRAM_PROXY_URL — an ordinary HTTP/HTTPS proxy
   *   (e.g. http://user:pass@host:3128) used as the outbound agent.
   *
   * Set one, not both; if both are given the relay wins, since it needs no
   * proxy support on the far end.
   */
  private static telegramTransportOptions(): any {
    const opts: any = {};

    const apiRoot = (process.env.TELEGRAM_API_ROOT || '').trim();
    if (apiRoot) {
      opts.apiRoot = apiRoot.replace(/\/+$/, '');
      console.log(`[BOT] routing Telegram API via relay: ${opts.apiRoot}`);
      return opts;
    }

    const proxyUrl = (process.env.TELEGRAM_PROXY_URL || '').trim();
    if (proxyUrl) {
      try {
        // Required lazily: a missing package must disable the proxy, not stop
        // the bot from starting at all.
        const { HttpsProxyAgent } = require('https-proxy-agent');
        opts.agent = new HttpsProxyAgent(proxyUrl, { keepAlive: true, keepAliveMsecs: 10_000 });
        // Credentials may be embedded in the URL — never log them.
        console.log(`[BOT] routing Telegram API via proxy host: ${new URL(proxyUrl).host}`);
      } catch (err: any) {
        console.error('[BOT] TELEGRAM_PROXY_URL is set but the proxy agent could not be created — going direct:', err?.message || err);
      }
    }

    return opts;
  }

  /**
   * Connections from this host to api.telegram.org fail unpredictably — from a
   * quarter of attempts to all of them, varying over minutes. Telegraf sets no
   * request timeout, so a reply landing in one of those holes hangs until the
   * OS gives up minutes later — the user just sees the bot say nothing, and
   * nothing reaches the log.
   *
   * Wrapping callApi covers every outbound call at once (replies, card edits,
   * reminders, answerCbQuery) instead of each call site remembering to.
   *
   * The retry is deliberately limited to failures where the connection was
   * never established, so the request cannot have reached Telegram and a second
   * attempt cannot duplicate a message. Our own timeout is a last-resort bound
   * and is NOT retried: by then the request may well have been delivered.
   */
  private hardenApiCalls() {
    // Budgets are set from what this link actually does, not from a best case.
    // Three curl probes once suggested ~0.08s per call; the production log then
    // showed calls succeeding at 5.8s and others still unfinished at 20s. A 4s
    // cutoff was therefore killing calls that would have completed and sending
    // them back into the same lossy path — slower overall than simply waiting.
    // These budgets are deliberately generous: their job is to stop a call
    // hanging forever, not to make a slow network fast.
    const ATTEMPT_BUDGETS_MS = [12_000, 20_000, 30_000];
    // Uploads are the exception — they legitimately take much longer than a
    // text reply, and cutting one off at 6s would break voice and attachments.
    const UPLOAD_TIMEOUT_MS = 90_000;
    const UPLOAD_METHODS = new Set([
      'sendVoice', 'sendAudio', 'sendDocument', 'sendPhoto', 'sendVideo',
      'sendAnimation', 'sendMediaGroup', 'getFile',
    ]);
    const MAX_ATTEMPTS = 3;
    // Telegram voids a callback query after ~15s; past that the answer is
    // refused as "query is too old", so there is nothing to wait around for.
    const ANSWER_CB_TIMEOUT_MS = 15_000;
    // Retrying the instant a connection fails just throws more attempts at
    // whatever is already refusing them. Back off between tries instead.
    const pause = (attempt: number) => new Promise((r) => setTimeout(r, attempt * 1000));
    const tg: any = this.bot.telegram;
    const callApi = tg.callApi.bind(tg);

    // Retry only what provably never reached Telegram, so a resend cannot
    // duplicate a message. DNS and refused/unreachable failures qualify
    // outright — nothing was ever sent. ETIMEDOUT/ECONNRESET only qualify
    // while still connecting ("connect ETIMEDOUT ..."); the same codes after a
    // connection is up could mean the request did arrive.
    const isConnectFailure = (err: any) => {
      const code = err?.cause?.code || err?.code;
      if (['EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code)) return true;
      if (err?.name === 'ConnectTimeoutError') return true;
      return (
        ['ETIMEDOUT', 'ECONNRESET'].includes(code) &&
        /(^|\s)connect\s/.test(String(err?.message || ''))
      );
    };

    tg.callApi = async (method: string, payload: any, opts: any = {}) => {
      // Acknowledging a button tap is cosmetic — it stops Telegram's spinner —
      // and Telegram expires the callback query after ~15s. Two consequences:
      // a retry can only ever earn "query is too old", and, worse, handlers
      // are written as `await ctx.answerCbQuery(); await <the real work>`, so
      // waiting on a doomed acknowledgement holds the actual action hostage
      // for the whole budget. Dispatch it and return at once: the tap does its
      // job immediately, and the spinner clears if the ack gets through.
      if (method === 'answerCallbackQuery') {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), ANSWER_CB_TIMEOUT_MS);
        Promise.resolve(callApi(method, payload, { ...opts, signal: opts.signal ?? ac.signal }))
          .catch((err: any) => console.warn(`[BOT] answerCallbackQuery did not land: ${err?.description || err?.message || err}`))
          .finally(() => clearTimeout(timer));
        return true as any;
      }

      // getUpdates is a long poll — it is *supposed* to hang for its own
      // timeout (~50s). Bounding it at CALL_TIMEOUT_MS would abort every poll
      // and break polling mode outright, so give it its own margin.
      const budgetFor = (attempt: number) =>
        method === 'getUpdates' ? (Number(payload?.timeout) || 50) * 1000 + 10_000
        : UPLOAD_METHODS.has(method) ? UPLOAD_TIMEOUT_MS
        : ATTEMPT_BUDGETS_MS[Math.min(attempt, ATTEMPT_BUDGETS_MS.length) - 1];

      for (let attempt = 1; ; attempt++) {
        const budget = budgetFor(attempt);
        const ac = new AbortController();
        let timer: NodeJS.Timeout | undefined;
        // Belt and braces: the signal asks the request to stop, and the race
        // guarantees the caller is freed even if this telegraf/node-fetch
        // version ignores the signal. Without the race a hung socket would
        // still block the handler for minutes.
        const bounded = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            ac.abort();
            reject(Object.assign(new Error(`${method} timed out after ${budget}ms`), { code: 'ETIMEDOUT_LOCAL' }));
          }, budget);
        });
        const startedAt = Date.now();
        try {
          const res = await Promise.race([
            callApi(method, payload, { ...opts, signal: opts.signal ?? ac.signal }),
            bounded,
          ]);
          // Timing was invisible before, so "the bot is slow" could not be
          // told apart from "the bot is broken". Only slow calls are logged —
          // a healthy one is ~0.08s and would just be noise.
          const ms = Date.now() - startedAt;
          if (ms > 1000) console.warn(`[BOT] ${method}: slow — ${ms}ms on attempt ${attempt}`);
          return res;
        } catch (err: any) {
          // Never reached Telegram — safe to resend as often as needed.
          if (attempt < MAX_ATTEMPTS && isConnectFailure(err)) {
            console.warn(`[BOT] ${method}: could not connect to Telegram (${err?.cause?.code || err?.name}), attempt ${attempt}/${MAX_ATTEMPTS}`);
            await pause(attempt);
            continue;
          }

          // Our own deadline. Short budgets fire before node-fetch reports the
          // underlying connect failure, so refusing to retry here would mean
          // giving up on precisely the stalls this wrapper exists for. We
          // cannot prove the request was not delivered, so retry exactly once
          // and accept that a delivered-but-unacknowledged send may duplicate
          // — far better than the silence this replaces. The next attempt gets
          // a longer budget, so a merely slow call is not cut off twice.
          if (attempt === 1 && err?.code === 'ETIMEDOUT_LOCAL') {
            console.warn(`[BOT] ${method}: no response in ${budget}ms, retrying once`);
            await pause(attempt);
            continue;
          }

          if (ac.signal.aborted) {
            console.error(`[BOT] ${method}: timed out after ${budget}ms`);
          }
          throw err;
        } finally {
          clearTimeout(timer);
        }
      }
    };
  }

  /**
   * Safety net for inline buttons: if a tap's callback_data matches no handler
   * above (e.g. a card from an older format), Telegram would otherwise spin the
   * button forever with no response. This acknowledges the tap and logs the
   * data so we can see exactly what had no handler.
   */
  private setupFallback() {
    this.bot.on('callback_query', async (ctx: any) => {
      const data = ctx.callbackQuery?.data;
      console.warn(`[BOT] Unhandled callback_query data=${JSON.stringify(data)} from ${ctx.from?.id}`);
      await ctx.answerCbQuery('Кнопка устарела — откройте задачу заново или обновите доску.').catch(() => {});
    });
  }

  private async setupMenu() {
    try {
      await this.bot.telegram.setMyCommands([
        { command: 'start', description: 'Главное меню' },
        { command: 'today', description: 'Задачи на сегодня' },
        { command: 'help', description: 'Как пользоваться ботом' },
        { command: 'tz', description: 'Мой часовой пояс' },
        { command: 'digest', description: 'Утренняя сводка (вкл/выкл/время)' },
        { command: 'app', description: 'Установить приложение на телефон' },
        { command: 'myid', description: 'Показать мой Telegram ID' }
      ]);

      // Set the menu button to open the Web App
      const miniAppUrl = process.env.MINI_APP_URL || '';
      if (miniAppUrl) {
        await (this.bot.telegram as any).setChatMenuButton({
          menu_button: {
            type: 'web_app',
            text: 'Открыть доску',
            web_app: { url: miniAppUrl }
          }
        });
      }
    } catch (err) {
      console.error('Failed to set bot commands or menu button:', err);
    }
  }

  private setupMiddlewares() {
    this.bot.use(async (ctx, next) => {
      console.log(`[BOT] Incoming update: ${ctx.updateType} from ${ctx.from?.id}`);
      return next();
    });

    // Idempotency: Telegram redelivers updates after network errors/restarts;
    // the same update_id must never be processed twice (e.g. duplicate tasks).
    this.bot.use(async (ctx, next) => {
      const updateId = (ctx.update as any)?.update_id;
      if (typeof updateId === 'number') {
        try {
          await prisma.processedUpdate.create({ data: { updateId: BigInt(updateId) } });
        } catch (err: any) {
          if (err?.code === 'P2002') {
            console.log(`[BOT] duplicate update ${updateId} skipped`);
            return;
          }
          // On any other DB error fail open: a rare duplicate beats a dropped update.
        }
        if (updateId % 100 === 0) {
          prisma.processedUpdate
            .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 48 * 3600_000) } } })
            .catch(() => {});
        }
      }
      return next();
    });

    this.bot.use(session());
    this.bot.catch(async (err: any, ctx: any) => {
      const desc: string = err?.description || err?.message || String(err);
      console.error(`ERROR for ${ctx.updateType}:`, desc);

      // Expired/stale callbacks are common after a network/VPN blip — the action
      // itself has usually already been applied to the DB, only the acknowledgement
      // failed. Don't scare the user with a "database is down" message.
      if (/query is too old|query ID is invalid|message is not modified|message to edit not found|message can't be edited/i.test(desc)) {
        try { await ctx.answerCbQuery('Готово ✅ (если не видно — откройте задачу заново)'); } catch {}
        return;
      }

      // Anything else: a short, honest message (not the misleading DB text).
      try { await ctx.reply('⚠️ Не удалось обработать действие. Попробуйте ещё раз через минуту.'); } catch {}
    });
  }

  private setupScenes() {
    const taskCreationWizard = new Scenes.WizardScene<BotContext>(
      'CREATE_TASK_WIZARD',
      // Step 1: Title
      async (ctx) => {
        await ctx.reply('Как назвать задачу?\n\n✍️ Введите название задачи:');
        return ctx.wizard.next();
      },
      // Step 2: Assignee
      async (ctx: any) => {
        ctx.wizard.state.title = ctx.message?.text || 'Новая задача';
        await ctx.reply('Кто отвечает?', Markup.inlineKeyboard([
          [Markup.button.callback('👤 Я', 'assign_me')],
          [Markup.button.callback('👀 Без ответственного', 'assign_none')]
        ]));
        return ctx.wizard.next();
      },
      // Step 3: Deadline
      async (ctx: any) => {
        if (ctx.callbackQuery) {
          ctx.wizard.state.assignee = ctx.callbackQuery.data === 'assign_me' ? ctx.from.id : null;
          await ctx.answerCbQuery();
        }
        await ctx.reply('Когда выполнить?', Markup.inlineKeyboard([
          [Markup.button.callback('📅 Сегодня', 'due_today'), Markup.button.callback('📅 Завтра', 'due_tomorrow')],
          [Markup.button.callback('📅 +3 дня', 'due_3d'), Markup.button.callback('📅 +7 дней', 'due_7d')],
          [Markup.button.callback('⛔ Нет', 'due_none')]
        ]));
        return ctx.wizard.next();
      },
      // Step 4: Confirm
      async (ctx: any) => {
        if (ctx.callbackQuery) {
          let dueAt = new Date();
          if (ctx.callbackQuery.data === 'due_tomorrow') dueAt.setDate(dueAt.getDate() + 1);
          else if (ctx.callbackQuery.data === 'due_3d') dueAt.setDate(dueAt.getDate() + 3);
          else if (ctx.callbackQuery.data === 'due_7d') dueAt.setDate(dueAt.getDate() + 7);
          else if (ctx.callbackQuery.data === 'due_none') dueAt = null as any;

          ctx.wizard.state.dueAt = dueAt;
          await ctx.answerCbQuery();
        }

        const { title, assignee, dueAt } = ctx.wizard.state;
        const dueText = dueAt ? dueAt.toLocaleDateString() : 'нет';
        const assigneeText = assignee ? `@${ctx.from.username || ctx.from.id}` : 'без ответственного';

        await ctx.reply(
          `Создать задачу?\n\n` +
          `📝 Название: ${title}\n` +
          `👤 Ответственный: ${assigneeText}\n` +
          `🕒 Дедлайн: ${dueText}`,
          Markup.inlineKeyboard([
            [Markup.button.callback('✅ Создать задачу', 'confirm_create')],
            [Markup.button.callback('❌ Отмена', 'cancel_create')]
          ])
        );
        return ctx.wizard.next();
      },
      // Finalize
      async (ctx: any) => {
        if (ctx.callbackQuery?.data === 'confirm_create') {
          const { title, assignee, dueAt } = ctx.wizard.state;
          const chatId = ctx.chat.id;

          // 1. Get workspace and board
          const workspace = await WorkspaceService.getOrCreateWorkspaceForChat(BigInt(chatId), BigInt(ctx.from.id), (ctx.chat as any).title);
          const board = await WorkspaceService.getPrimaryBoardForChat(BigInt(chatId)) as any;

          if (!board || !board.columns || !board.columns[0]) {
            await ctx.reply('Ошибка: доска не настроена.');
          } else {
            // 2. Create User if not exists
            await prisma.user.upsert({
              where: { id: BigInt(ctx.from.id) },
              create: { id: BigInt(ctx.from.id), username: ctx.from.username, firstName: ctx.from.first_name },
              update: { username: ctx.from.username, firstName: ctx.from.first_name }
            });

            // 3. Create Task
            const task = await TaskService.createTask({
              workspaceId: workspace.id,
              boardId: board.id,
              columnId: board.columns[0].id,
              title,
              assigneeUserId: assignee ? BigInt(assignee) : undefined,
              dueAt: dueAt || undefined
            }, BigInt(ctx.from.id));

            // 4. Create Task Message for current chat
            const taskMsg = await ctx.reply(renderTaskCardText(task as any), {
              parse_mode: 'HTML',
              reply_markup: getTaskCardButtons(task.id, task.version)
            });

            await prisma.taskMessage.create({
              data: {
                taskId: task.id,
                chatId: BigInt(chatId),
                botMessageId: taskMsg.message_id,
                state: 'active'
              }
            });

            await ctx.reply('🚀 Задача успешно создана!');
          }
        } else {
          await ctx.reply('❌ Создание отменено.');
        }
        await ctx.answerCbQuery();
        return ctx.scene.leave();
      }
    );

    const stage = new Scenes.Stage<BotContext>([taskCreationWizard]);
    this.bot.use(stage.middleware());
  }

  private setupCommands() {
    this.bot.start(async (ctx) => {
      // New vs returning: check for an existing User row BEFORE we create one.
      const existing = await prisma.user.findUnique({ where: { id: BigInt(ctx.from.id) }, select: { id: true } });
      const isNew = !existing;

      await WorkspaceService.getOrCreateWorkspaceForChat(BigInt(ctx.chat.id), BigInt(ctx.from.id), (ctx.chat as any).title || 'Personal');
      const name = ctx.from.first_name || ctx.from.username || '';

      if (isNew) {
        // First-ever /start: the warm pitch + how it works, once.
        await ctx.reply(
          `👋 Здравствуйте${name ? ', ' + name : ''}!\n\n` +
          'Если вы постоянно в движении, живёте в высоком ритме и порой проще <b>произнести</b> задачу голосом, чем печатать, а потом вовремя получить о ней напоминание — <b>этот бот для вас</b>.\n\n' +
          '🎙 <b>Скажите — получите задачу.</b>\n' +
          'Отправьте голосовое, например:\n' +
          '<i>«Напомни завтра в 10 позвонить Ивану»</i>\n' +
          '<i>«Оплатить налоги до пятницы, это срочно»</i>\n' +
          'Я распознаю речь, пойму срок и приоритет и поставлю задачу на доску.\n\n' +
          '✏️ <b>Правьте одним ответом.</b>\n' +
          'Ответьте (reply) на карточку задачи — голосом или текстом:\n' +
          '<i>«перенеси на понедельник», «приоритет срочный», «выполнено»</i>\n\n' +
          '🔔 <b>Не забудете.</b> Напомню за час до срока и мягко подскажу, если задача просрочена.\n\n' +
          '👇 Нажмите кнопку ниже, чтобы освоиться за минуту:',
          { parse_mode: 'HTML', ...Markup.inlineKeyboard(this.mainMenuButtons(ctx)) }
        );
        await ctx.reply('И ещё: кнопка «🗓 План на сегодня» теперь всегда под строкой ввода — нажмите, когда захотите увидеть план дня.', {
          reply_markup: {
            keyboard: [[{ text: '🗓 План на сегодня' }]],
            resize_keyboard: true,
            is_persistent: true,
          },
        });
      } else {
        // Returning user: short menu, no pitch, keyboard re-attached.
        await ctx.reply(
          `С возвращением${name ? ', ' + name : ''}! 👋\n\n` +
          '🎙 Отправьте голосовое — поставлю задачу.\n' +
          '✏️ Ответьте на карточку, чтобы её изменить.\n\n' +
          'Выберите действие:',
          { parse_mode: 'HTML', ...Markup.inlineKeyboard(this.mainMenuButtons(ctx)) }
        );
        await ctx.reply('🗓 План на сегодня — кнопкой под строкой ввода.', {
          reply_markup: {
            keyboard: [[{ text: '🗓 План на сегодня' }]],
            resize_keyboard: true,
            is_persistent: true,
          },
        });
      }

      // First open by a not-yet-approved user files an access request and
      // notifies the admin with one-tap Разрешить/Отклонить. No-op for admins
      // and already-approved users.
      await this.ensureAccess(ctx);
    });

    this.bot.command('board', (ctx) => {
      const miniAppUrl = process.env.MINI_APP_URL || '';
      ctx.reply('Управление задачами в приложении:', Markup.inlineKeyboard([
        [Markup.button.webApp('🚀 Открыть доску', miniAppUrl)]
      ]));
    });

    this.bot.command('help', (ctx) => this.sendHelp(ctx));

    this.bot.command('privacy', async (ctx) => {
      const ttl = parseInt(process.env.TRANSCRIPT_TTL_DAYS || '30', 10);
      await ctx.reply(
        '🔒 <b>Как хранятся ваши данные</b>\n\n' +
        '• Задачи и доски хранятся на нашем сервере (PostgreSQL) и видны только участникам вашего workspace.\n' +
        `• Расшифровки голосовых удаляются автоматически через ${ttl > 0 ? `${ttl} дн.` : '—'} после создания задачи; сама задача остаётся.\n` +
        '• Аудио не сохраняется: файл распознаётся и сразу отбрасывается.\n' +
        '• Для распознавания речи текст передаётся в Mistral AI (обработка по их политике, без обучения на ваших данных).\n' +
        '• Удаление задачи стирает её содержимое; «Удалить навсегда» — безвозвратно.\n\n' +
        'Вопросы и запросы на удаление данных — администратору.',
        { parse_mode: 'HTML' }
      );
    });

    // Main-menu buttons under /start.
    this.bot.action('m=today', async (ctx: any) => { await ctx.answerCbQuery(); await this.sendToday(ctx); });
    this.bot.action('m=tz', async (ctx: any) => { await ctx.answerCbQuery(); await this.sendTzInfo(ctx); });
    this.bot.action('m=app', async (ctx: any) => { await ctx.answerCbQuery(); await this.sendAppLink(ctx); });
    this.bot.action('m=help', async (ctx: any) => { await ctx.answerCbQuery(); await this.sendHelp(ctx); });
    this.bot.action('m=addtoday', async (ctx: any) => {
      await ctx.answerCbQuery();
      await ctx.reply('🎙 Надиктуйте голосом или напишите текстом — поставлю задачу на сегодня.\nНапример: «сегодня в 16:00 позвонить Ивану».');
    });

    // ---- Pro plan (Telegram Stars) ----

    const sendProInvoice = async (ctx: any) => {
      await ctx.replyWithInvoice({
        title: 'TG-Task Pro — 30 дней',
        description: 'Безлимитные голосовые задачи на месяц.',
        payload: 'pro-30d',
        provider_token: '', // Telegram Stars need no provider
        currency: 'XTR',
        prices: [{ label: 'Pro на 30 дней', amount: PlanService.proPriceStars() }],
      });
    };

    this.bot.command('pro', async (ctx) => {
      const isPro = await PlanService.isPro(BigInt(ctx.from.id));
      if (isPro) {
        const u = await prisma.user.findUnique({ where: { id: BigInt(ctx.from.id) }, select: { planUntil: true } });
        await ctx.reply(`⭐ У вас Pro до ${u?.planUntil?.toLocaleDateString('ru-RU')} — голосовые без ограничений.`);
        return;
      }
      await sendProInvoice(ctx);
    });

    this.bot.action('m=buypro', async (ctx: any) => {
      await ctx.answerCbQuery();
      await sendProInvoice(ctx);
    });

    this.bot.on('pre_checkout_query', async (ctx: any) => {
      // Only approve the invoice we actually issue.
      const ok = ctx.preCheckoutQuery?.invoice_payload === 'pro-30d';
      await ctx.answerPreCheckoutQuery(ok, ok ? undefined : 'Некорректный платёж').catch(() => {});
    });

    this.bot.on(message('successful_payment'), async (ctx: any) => {
      const sp = ctx.message.successful_payment;
      // Guard against future invoice types / price changes activating Pro.
      if (sp?.invoice_payload !== 'pro-30d' || sp?.currency !== 'XTR') return;
      const until = await PlanService.activatePro(BigInt(ctx.from.id), 30);
      await ctx.reply(`🎉 Pro активирован до ${until.toLocaleDateString('ru-RU')}!\nГолосовые задачи — без ограничений. Спасибо за поддержку!`);
    });

    this.bot.command('app', (ctx) => this.sendAppLink(ctx));

    this.bot.command('tz', async (ctx) => {
      try {
        const arg = ctx.message.text.replace(/^\/tz(@\S+)?\s*/i, '').trim();
        if (!arg) {
          await this.sendTzInfo(ctx);
          return;
        }
        const resolved = resolveTzInput(arg);
        if (!resolved) {
          await ctx.reply('Не понял часовой пояс. Примеры: «/tz Москва», «/tz Asia/Novosibirsk», «/tz +7».');
          return;
        }
        await prisma.user.upsert({
          where: { id: BigInt(ctx.from.id) },
          create: { id: BigInt(ctx.from.id), username: ctx.from.username, firstName: ctx.from.first_name, tz: resolved },
          update: { tz: resolved },
        });
        await ctx.reply(`✅ Часовой пояс сохранён: ${resolved}\nСейчас у вас: ${formatTimeInTz(new Date(), resolved)}`);
      } catch (err) {
        console.error('/tz error:', err);
        await ctx.reply('Не удалось сохранить часовой пояс.');
      }
    });

    this.bot.command(['today', 'plan'], (ctx) => this.sendToday(ctx));

    // Morning digest settings: /digest, /digest off, /digest on, /digest 08:30
    this.bot.command('digest', async (ctx) => {
      try {
        const userId = BigInt(ctx.from.id);
        await prisma.user.upsert({
          where: { id: userId },
          create: { id: userId, username: ctx.from.username, firstName: ctx.from.first_name },
          update: {},
        });
        const arg = ctx.message.text.replace(/^\/digest(@\S+)?\s*/i, '').trim().toLowerCase();

        if (!arg) {
          const u = await prisma.user.findUnique({ where: { id: userId } });
          await ctx.reply(
            `🌅 Утренняя сводка: ${u?.digestEnabled ? `включена, в ${u.digestTime}` : 'отключена'}.\n\n` +
            'Настройка:\n/digest 08:30 — время отправки\n/digest off — отключить\n/digest on — включить'
          );
          return;
        }
        if (/^(off|выкл|нет|stop)$/.test(arg)) {
          await prisma.user.update({ where: { id: userId }, data: { digestEnabled: false } });
          await ctx.reply('🌙 Утренняя сводка отключена.');
          return;
        }
        if (/^(on|вкл|да)$/.test(arg)) {
          const u = await prisma.user.update({ where: { id: userId }, data: { digestEnabled: true } });
          await ctx.reply(`🌅 Утренняя сводка включена — каждый день в ${u.digestTime}.`);
          return;
        }
        const m = arg.match(/^(\d{1,2})[:.](\d{2})$/);
        if (m && Number(m[1]) < 24 && Number(m[2]) < 60) {
          const time = `${m[1].padStart(2, '0')}:${m[2]}`;
          await prisma.user.update({ where: { id: userId }, data: { digestEnabled: true, digestTime: time } });
          await ctx.reply(`🌅 Готово — утренняя сводка будет приходить в ${time} по вашему времени (/tz).`);
          return;
        }
        await ctx.reply('Не понял. Примеры: «/digest 08:30», «/digest off», «/digest on».');
      } catch (err) {
        console.error('/digest error:', err);
        await ctx.reply('Не удалось сохранить настройку сводки.');
      }
    });

    this.bot.command('myid', async (ctx) => {
      const allowed = await BotAccessService.isAllowed(ctx.from.id);
      await ctx.reply(
        `Ваш Telegram ID: ${ctx.from.id}\n` +
        (allowed
          ? '✅ Доступ к постановке задач голосом разрешён.'
          : '⛔ Доступ пока не выдан. Передайте этот ID администратору.')
      );
    });

    // ---- Admin: manage the focus-group allowlist right from the chat ----

    const requireAdmin = async (ctx: any): Promise<boolean> => {
      if (BotAccessService.isAdmin(ctx.from.id)) return true;
      await ctx.reply('Эта команда доступна только администратору.');
      return false;
    };

    this.bot.command('allow', async (ctx) => {
      if (!(await requireAdmin(ctx))) return;
      const arg = ctx.message.text.replace(/^\/allow(@\S+)?\s*/i, '').trim();
      if (!/^\d{5,15}$/.test(arg)) {
        await ctx.reply('Использование: /allow <Telegram ID>\nНапример: /allow 123456789');
        return;
      }
      await BotAccessService.grant(arg, BigInt(ctx.from.id));
      await ctx.reply(`✅ Доступ выдан пользователю ${arg}.`);
      await this.bot.telegram.sendMessage(
        arg,
        '🎉 Вам открыт доступ к постановке задач!\nПросто отправьте голосовое сообщение — я превращу его в задачу на канбан-доске.'
      ).catch(() => {});
    });

    this.bot.command('deny', async (ctx) => {
      if (!(await requireAdmin(ctx))) return;
      const arg = ctx.message.text.replace(/^\/deny(@\S+)?\s*/i, '').trim();
      if (!/^\d{5,15}$/.test(arg)) {
        await ctx.reply('Использование: /deny <Telegram ID>');
        return;
      }
      await BotAccessService.deny(arg, BigInt(ctx.from.id));
      await ctx.reply(`⛔ Доступ пользователя ${arg} отозван.`);
    });

    this.bot.command('users', async (ctx) => {
      if (!(await requireAdmin(ctx))) return;
      const rows = await BotAccessService.list();
      if (rows.length === 0) {
        await ctx.reply('Список пуст. Пользователи появятся здесь после первого запроса доступа или /allow.');
        return;
      }
      const icon: Record<string, string> = { allowed: '✅', pending: '⏳', denied: '⛔' };
      const lines = rows.map((r) => {
        const name = [r.firstName, r.username ? `@${r.username}` : ''].filter(Boolean).join(' ');
        return `${icon[r.status] || '❔'} <code>${r.userId}</code> ${escapeHtml(name)}`;
      });
      await ctx.reply(`👥 Доступ к боту:\n\n${lines.join('\n')}`, { parse_mode: 'HTML' });
    });

    // Broadcast a message to all allowed users (admin only), with preview,
    // confirmation and a delivery report.
    this.bot.command('broadcast', async (ctx) => {
      if (!(await requireAdmin(ctx))) return;
      this.awaitBroadcast.add(String(ctx.from.id));
      await ctx.reply('📢 Пришлите текст рассылки одним сообщением — покажу предпросмотр и число получателей перед отправкой. (Отмена: /start)');
    });

    this.bot.action('a=bccancel', async (ctx: any) => {
      this.pendingBroadcast.delete(String(ctx.from.id));
      await ctx.editMessageReplyMarkup(undefined).catch(() => {});
      await ctx.answerCbQuery('Рассылка отменена');
    });

    this.bot.action('a=bcsend', async (ctx: any) => {
      if (!BotAccessService.isAdmin(ctx.from.id)) { await ctx.answerCbQuery('Только для администратора'); return; }
      const text = this.pendingBroadcast.get(String(ctx.from.id));
      if (!text) { await ctx.answerCbQuery('Текст не найден — начните заново: /broadcast'); return; }
      this.pendingBroadcast.delete(String(ctx.from.id));
      await ctx.answerCbQuery('Отправляю…');
      await ctx.editMessageReplyMarkup(undefined).catch(() => {});

      const recipients = await this.broadcastRecipients();
      let ok = 0, fail = 0;
      for (const id of recipients) {
        try {
          await this.bot.telegram.sendMessage(id, text);
          ok++;
        } catch {
          fail++; // user hasn't started the bot or blocked it
        }
        await new Promise((r) => setTimeout(r, 45)); // ~22 msg/s, under Telegram's cap
      }
      await ctx.reply(`✅ Рассылка завершена.\nДоставлено: ${ok}\nНе доставлено: ${fail} (не запускали бота или заблокировали).`);
    });

    // Engagement stats — counts only, never task content (privacy by design).
    this.bot.command('stats', async (ctx) => {
      if (!(await requireAdmin(ctx))) return;
      try {
        const weekAgo = new Date(Date.now() - 7 * 24 * 3600_000);

        // Aggregate tasks per author in JS (focus-group scale). We select only
        // author id, source, completion flag and createdAt — no titles.
        const tasks = await prisma.task.findMany({
          where: { isDeleted: false, authorUserId: { not: null } },
          select: { authorUserId: true, source: true, createdAt: true, column: { select: { isDone: true } } },
        });

        type Stat = { total: number; done: number; voice: number; last: Date; week: number };
        const byUser = new Map<string, Stat>();
        for (const t of tasks) {
          const key = t.authorUserId!.toString();
          const s = byUser.get(key) || { total: 0, done: 0, voice: 0, last: new Date(0), week: 0 };
          s.total++;
          if (t.column?.isDone) s.done++;
          if (t.source === 'telegram_voice' || t.source === 'webapp_voice') s.voice++;
          if (t.createdAt > s.last) s.last = t.createdAt;
          if (t.createdAt >= weekAgo) s.week++;
          byUser.set(key, s);
        }

        const users = await prisma.user.findMany({ select: { id: true, firstName: true, username: true } });
        const nameOf = new Map(users.map((u) => [u.id.toString(), [u.firstName, u.username ? `@${u.username}` : ''].filter(Boolean).join(' ') || u.id.toString()]));

        // Include approved users who haven't created any task yet — so you can
        // see they're in, even with zeros.
        const approved = await BotAccessService.list();
        const envAllow = (process.env.BOT_ALLOWLIST || '').split(/[,;\s]+/).filter((s) => /^\d+$/.test(s));
        const allowedIds = new Set<string>([
          ...approved.filter((r) => r.status === 'allowed').map((r) => r.userId.toString()),
          ...envAllow,
        ]);
        for (const id of allowedIds) {
          if (!byUser.has(id)) byUser.set(id, { total: 0, done: 0, voice: 0, last: new Date(0), week: 0 });
        }

        const tz = await this.userTz(ctx.from.id);
        const entries = [...byUser.entries()].sort((a, b) => b[1].total - a[1].total);
        const totalTasks = tasks.length;
        const activeWeek = entries.filter(([, s]) => s.week > 0).length;

        const lines = entries.map(([id, s]) => {
          const fresh = s.week > 0 ? ` · +${s.week} за 7д` : '';
          const last = s.last.getTime() > 0 ? new Date(s.last).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: tz }) : '—';
          return `• <b>${escapeHtml(nameOf.get(id) || id)}</b>\n   задач: ${s.total} (✅ ${s.done}), 🎙 ${s.voice}${fresh} · посл.: ${last}`;
        });

        const header =
          `📊 <b>Статистика</b>\n` +
          `Пользователей с задачами: ${entries.length} · активных за 7д: ${activeWeek}\n` +
          `Всего задач: ${totalTasks}\n\n`;

        // Telegram caps messages ~4096 chars; chunk if the group grows.
        const body = lines.join('\n') || 'Пока никто не создавал задач.';
        const full = header + body;
        if (full.length <= 4000) {
          await ctx.reply(full, { parse_mode: 'HTML' });
        } else {
          await ctx.reply(header, { parse_mode: 'HTML' });
          for (let i = 0; i < lines.length; i += 30) {
            await ctx.reply(lines.slice(i, i + 30).join('\n'), { parse_mode: 'HTML' });
          }
        }
      } catch (err) {
        console.error('/stats error:', err);
        await ctx.reply('Не удалось собрать статистику.');
      }
    });

    // Inline approval buttons on access-request cards.
    this.bot.action(/a=grant;u=(\d+)/, async (ctx: any) => {
      if (!BotAccessService.isAdmin(ctx.from.id)) {
        await ctx.answerCbQuery('Только для администратора');
        return;
      }
      const targetId = ctx.match[1];
      await BotAccessService.grant(targetId, BigInt(ctx.from.id));
      await ctx.editMessageText(`✅ Доступ выдан пользователю ${targetId}.`).catch(() => {});
      await ctx.answerCbQuery('Доступ выдан');
      await this.bot.telegram.sendMessage(
        targetId,
        '🎉 Вам открыт доступ к постановке задач!\nПросто отправьте голосовое сообщение — я превращу его в задачу на канбан-доске.'
      ).catch(() => {});
    });

    this.bot.action(/a=rej;u=(\d+)/, async (ctx: any) => {
      if (!BotAccessService.isAdmin(ctx.from.id)) {
        await ctx.answerCbQuery('Только для администратора');
        return;
      }
      const targetId = ctx.match[1];
      await BotAccessService.deny(targetId, BigInt(ctx.from.id));
      await ctx.editMessageText(`⛔ Запрос пользователя ${targetId} отклонён.`).catch(() => {});
      await ctx.answerCbQuery('Отклонено');
    });
  }

  // ---- Main menu & command bodies (shared by commands and menu buttons) -----

  /** Inline navigation hub shown under /start. */
  private mainMenuButtons(ctx: any) {
    const miniAppUrl = process.env.MINI_APP_URL || '';
    const rows: any[] = [];
    // web_app buttons are only allowed in private chats.
    if (miniAppUrl && ctx.chat?.type === 'private') {
      rows.push([Markup.button.webApp('🚀 Открыть доску', miniAppUrl)]);
    }
    rows.push([
      Markup.button.callback('🗓 Сегодня', 'm=today'),
      Markup.button.callback('⏰ Часовой пояс', 'm=tz'),
    ]);
    rows.push([
      Markup.button.callback('📲 На телефон', 'm=app'),
      Markup.button.callback('❓ Как пользоваться', 'm=help'),
    ]);
    return rows;
  }

  private async sendHelp(ctx: any) {
    await ctx.reply(
      '🎙 <b>Голосом</b>\n' +
      '— Отправьте голосовое — создам задачу на доске\n' +
      '— «напомни через час…», «завтра в 10…», «до пятницы…» — пойму срок\n' +
      '— «поставь Ивану…» — сохраню как поручение\n\n' +
      '✏️ <b>Правка задачи</b>\n' +
      'Ответьте (reply) на карточку задачи голосом или текстом:\n' +
      '«перенеси на понедельник», «приоритет срочный», «добавь: позвонить сначала в офис», «выполнено»\n\n' +
      '⌨️ <b>Команды</b>\n' +
      '/today — задачи на сегодня\n' +
      '/digest — утренняя сводка плана дня (время, вкл/выкл)\n' +
      '/tz — часовой пояс (важно для напоминаний)\n' +
      '/app — установить приложение на телефон\n' +
      '/myid — ваш Telegram ID',
      { parse_mode: 'HTML' }
    );
  }

  private async sendToday(ctx: any) {
    try {
      const userId = BigInt(ctx.from.id);
      const tz = await this.userTz(ctx.from.id);
      const plan = await buildTodayPlan(userId, tz);

      const addButton = {
        inline_keyboard: [[{ text: '➕ Добавить задачу на сегодня', callback_data: 'm=addtoday' }]],
      };

      if (!plan) {
        await ctx.reply('🗓 <b>На сегодня задач не запланировано.</b>', { parse_mode: 'HTML', reply_markup: addButton });
        return;
      }

      await ctx.reply(`🗓 <b>Планы на сегодня</b> (${plan.counts.total}):\n\n${plan.text}`, {
        parse_mode: 'HTML',
        reply_markup: addButton,
      });
    } catch (err) {
      console.error('/today error:', err);
      await ctx.reply('Не удалось получить список задач на сегодня.');
    }
  }

  private async sendTzInfo(ctx: any) {
    const tz = await this.userTz(ctx.from.id);
    await ctx.reply(
      `🕒 Ваш часовой пояс: ${tz}\n` +
      `Сейчас у вас: ${formatTimeInTz(new Date(), tz)}\n\n` +
      'Изменить: отправьте /tz и город или пояс, например:\n' +
      '/tz Москва\n/tz Екатеринбург\n/tz Europe/Moscow\n/tz +3'
    );
  }

  private async sendAppLink(ctx: any) {
    try {
      await prisma.user.upsert({
        where: { id: BigInt(ctx.from.id) },
        create: { id: BigInt(ctx.from.id), username: ctx.from.username, firstName: ctx.from.first_name },
        update: { username: ctx.from.username, firstName: ctx.from.first_name },
      });
      // Long-lived token so the installed PWA keeps working (the launch URL
      // carries the token; iOS PWA storage is isolated from Safari).
      const token = AuthService.generateToken({ id: ctx.from.id.toString(), username: ctx.from.username }, '60d');
      const base = (process.env.MINI_APP_URL || '').replace(/\/$/, '');
      const link = `${base}/?token=${token}`;
      // Plain text (no parse_mode): the JWT contains "_" which breaks Markdown parsing.
      await ctx.reply(
        '📲 Установка приложения на телефон:\n\n' +
        '1) Откройте ссылку ниже в Safari (iPhone) или Chrome (Android).\n' +
        '2) Дождитесь, пока загрузится доска.\n' +
        '3) «Поделиться» → «На экран «Домой»».\n' +
        '4) Запустите с домашнего экрана и включите уведомления.\n\n' +
        'Ссылка авторизует автоматически:\n' +
        link
      );
    } catch (err) {
      console.error('/app link error:', err);
      await ctx.reply('Не удалось сформировать ссылку. Попробуйте позже.');
    }
  }

  private setupCallbackHandlers() {
    // Handling a=sd;t=... (setDone). The version in callback_data is ignored:
    // strict equality silently rejected the tap after ANY task edit (reply
    // edits, reminder changes, card re-renders all bump version), leaving
    // finished tasks stuck in "В работе". Completing a task is idempotent —
    // no version check needed.
    this.bot.action(/a=sd;t=(.*);v=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];

      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: { board: { include: { columns: true } }, column: true }
      });

      if (!task || task.isDeleted) {
        return ctx.answerCbQuery('Задача не найдена.');
      }
      if (task.column?.isDone) {
        return ctx.answerCbQuery('Уже выполнена ✅');
      }

      const doneColumn = task.board.columns.find(c => c.isDone && !c.isDeleted);
      if (doneColumn) {
        await TaskService.updateTask(taskId, { columnId: doneColumn.id }, BigInt(ctx.from.id));
        await ctx.answerCbQuery('Задача выполнена! ✅');
      } else {
        await ctx.answerCbQuery('Ошибка: колонка «Завершено» не найдена.');
      }
    });

    // Handling a=si;t=... («На сегодня»). The "В работе" column is gone —
    // the board is date-driven, so this sets the due date to today and the
    // virtual «Сегодня» column picks the task up.
    this.bot.action(/a=si;t=(.*);v=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];

      const task = await prisma.task.findUnique({ where: { id: taskId } });
      if (!task || task.isDeleted) {
        return ctx.answerCbQuery('Задача не найдена.');
      }

      const tz = await this.userTz(ctx.from.id);
      // Date-only "today" in the user's timezone; existing future time of day
      // is preserved when it hasn't passed yet.
      const { start } = todayRange(tz);
      let dueAt = start;
      if (task.dueAt) {
        const sameClock = new Date(task.dueAt);
        const candidate = new Date(start);
        candidate.setUTCHours(sameClock.getUTCHours(), sameClock.getUTCMinutes(), 0, 0);
        if (candidate > new Date()) dueAt = candidate;
      }
      await TaskService.updateTask(taskId, { dueAt }, BigInt(ctx.from.id));
      await ctx.answerCbQuery('Задача поставлена на сегодня 🗓');
    });

    // Handling a=tm;t=... («На завтра»): move the deadline to tomorrow, keeping
    // the clock time (or 10:00 if none). updateTask shifts the reminder with it.
    this.bot.action(/a=tm;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      const task = await prisma.task.findUnique({ where: { id: taskId } });
      if (!task || task.isDeleted) {
        return ctx.answerCbQuery('Задача не найдена.');
      }
      const tz = await this.userTz(ctx.from.id);
      const { start } = todayRange(tz);
      // Tomorrow, same local calendar day + one; preserve existing clock time.
      const dueAt = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      if (task.dueAt) {
        const prev = new Date(task.dueAt);
        dueAt.setUTCHours(prev.getUTCHours(), prev.getUTCMinutes(), 0, 0);
      }
      await TaskService.updateTask(taskId, { dueAt }, BigInt(ctx.from.id));
      await ctx.answerCbQuery('Перенесено на завтра 📅');
    });

    // Handling a=ad;t=... (assignDialog/Self)
    this.bot.action(/a=ad;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [
          [{ text: '👤 Я', callback_data: `a=as;t=${taskId}` }],
          [{ text: '👀 Снять', callback_data: `a=ac;t=${taskId}` }],
          [{ text: '↩️ Назад', callback_data: `a=bc;t=${taskId}` }]
        ]
      });
      await ctx.answerCbQuery();
    });

    this.bot.action(/a=as;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await TaskService.updateTask(taskId, { assigneeUserId: BigInt(ctx.from.id) });
      await ctx.answerCbQuery('Вы назначены на задачу!');
    });

    this.bot.action(/a=ac;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await TaskService.updateTask(taskId, { assigneeUserId: null });
      await ctx.answerCbQuery('Исполнитель снят.');
    });

    // Back to main menu
    this.bot.action(/a=bc;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      const task = await prisma.task.findUnique({ where: { id: taskId } });
      if (task) {
        await ctx.editMessageReplyMarkup(getTaskCardButtons(task.id, task.version));
      }
      await ctx.answerCbQuery();
    });
  }

  // ---- Voice task pipeline --------------------------------------------------

  /**
   * Access check with one-tap admin approval: unknown users file a request,
   * admins get a card with Разрешить/Отклонить buttons. True when allowed.
   */
  private async ensureAccess(ctx: any): Promise<boolean> {
    const userId = ctx.from.id;
    if (await BotAccessService.isAllowed(userId)) return true;

    const result = await BotAccessService.request(ctx.from);
    if (result === 'created') {
      await ctx.reply('👋 Запрос на доступ отправлен администратору. Я напишу, как только доступ откроют.');
      const name = [ctx.from.first_name, ctx.from.username ? `@${ctx.from.username}` : ''].filter(Boolean).join(' ');
      const admins = (process.env.BOT_ADMIN_IDS || '').split(/[,;\s]+/).filter(Boolean);
      for (const adminId of admins) {
        await this.bot.telegram.sendMessage(
          adminId,
          `🔑 <b>Запрос доступа к боту</b>\n\n👤 ${escapeHtml(name || 'Без имени')}\n<code>${userId}</code>`,
          {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[
                { text: '✅ Разрешить', callback_data: `a=grant;u=${userId}` },
                { text: '✖️ Отклонить', callback_data: `a=rej;u=${userId}` },
              ]],
            },
          }
        ).catch(() => {});
      }
    } else if (result === 'pending') {
      await ctx.reply('⏳ Ваш запрос уже у администратора — ожидайте подтверждения.');
    } else {
      await ctx.reply('⛔ Доступ не выдан. Обратитесь к администратору.\n\nВаш Telegram ID: ' + userId);
    }
    return false;
  }

  /**
   * Free-form text in a private chat goes through the same pipeline as voice:
   * "какие планы на сегодня?" answers with the day plan, anything else is
   * parsed into a task.
   */
  private async handlePlainText(ctx: any, next: () => Promise<void>) {
    if (ctx.chat?.type !== 'private') return next();
    const text = (ctx.message?.text || '').trim();
    if (!text || text.startsWith('/')) return next();

    // The persistent keyboard button and "какие планы на сегодня?"-style
    // questions answer with the plan, not a task.
    if (text === '🗓 План на сегодня' ||
        /(как(ие|ой)|что|покажи|скажи)[^\n]{0,40}(план|сегодня)|^план(ы)?(\s+на\s+сегодня)?\s*\??$|задачи на сегодня/i.test(text)) {
      await this.sendToday(ctx);
      return;
    }

    if (!(await this.ensureAccess(ctx))) return;

    await this.processTranscript(ctx, text);
  }

  /** Telegram ids allowed to use the bot: env allowlist + bot_access 'allowed'. */
  private async broadcastRecipients(): Promise<string[]> {
    const ids = new Set<string>();
    (process.env.BOT_ALLOWLIST || '').split(/[,;\s]+/).filter((x) => /^\d+$/.test(x)).forEach((x) => ids.add(x));
    const rows = await prisma.botAccess.findMany({ where: { status: 'allowed' }, select: { userId: true } });
    rows.forEach((r) => ids.add(r.userId.toString()));
    return [...ids];
  }

  /** IANA timezone of a user (User.tz) with the server default as fallback. */
  private async userTz(userId: number | bigint): Promise<string> {
    const user = await prisma.user.findUnique({
      where: { id: BigInt(userId) },
      select: { tz: true },
    });
    return resolveUserTz(user?.tz);
  }

  // ---- Voice processing queue ----------------------------------------------
  // Transcribe+analyse takes seconds; the update handler must not hold the
  // webhook/polling loop hostage. Jobs run with limited concurrency so a
  // burst of voice notes doesn't stampede the Mistral API.
  private voiceQueue: Array<() => Promise<void>> = [];
  private voiceActive = 0;
  private static readonly VOICE_CONCURRENCY = 2;

  private enqueueVoice(job: () => Promise<void>) {
    this.voiceQueue.push(job);
    this.pumpVoiceQueue();
  }

  private pumpVoiceQueue() {
    while (this.voiceActive < BotService.VOICE_CONCURRENCY && this.voiceQueue.length > 0) {
      const job = this.voiceQueue.shift()!;
      this.voiceActive++;
      job()
        .catch((err) => console.error('[VOICE] queued job failed:', err))
        .finally(() => {
          this.voiceActive--;
          this.pumpVoiceQueue();
        });
    }
  }

  private setupVoiceHandlers() {
    // Voice or audio message -> task (queued; the update handler returns fast)
    const onAudio = (ctx: any) => {
      this.enqueueVoice(async () => {
        try {
          await this.handleVoiceMessage(ctx);
        } catch (err) {
          console.error('[VOICE] handler error:', err);
          try { await ctx.reply('Произошла ошибка при обработке голосового сообщения.'); } catch {}
        }
      });
    };
    this.bot.on(message('voice'), onAudio);
    this.bot.on(message('audio'), onAudio);

    // Plain text: card-reply edits, awaited inputs, clarification answers.
    // State lives in the DB (BotUserState), so restarts don't lose dialogs.
    this.bot.on(message('text'), async (ctx: any, next) => {
      // Admin composing a broadcast: capture this message as the text and
      // show a preview + confirm buttons (must run before task parsing).
      if (this.awaitBroadcast.has(String(ctx.from.id)) && BotAccessService.isAdmin(ctx.from.id)) {
        this.awaitBroadcast.delete(String(ctx.from.id));
        this.pendingBroadcast.set(String(ctx.from.id), ctx.message.text);
        const count = (await this.broadcastRecipients()).length;
        await ctx.reply(
          `📢 <b>Предпросмотр рассылки</b> (получателей: ${count}):\n\n${escapeHtml(ctx.message.text)}`,
          {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[
              { text: '📤 Отправить', callback_data: 'a=bcsend' },
              { text: '✖️ Отмена', callback_data: 'a=bccancel' },
            ]] },
          }
        );
        return;
      }

      // Replying to a task card edits that task ("перенеси на завтра", …).
      if (await this.tryHandleCardReply(ctx, ctx.message.text)) return;

      const userId = BigInt(ctx.from.id);
      const state = await BotStateService.get(userId);
      if (!state) return this.handlePlainText(ctx, next);

      // Custom snooze duration ("Отложить → Другое").
      if (state.awaitSnoozeTaskId) {
        await BotStateService.clear(userId);
        const ms = parseDurationToMs(ctx.message.text);
        if (!ms) {
          await ctx.reply('Не понял длительность. Попробуйте «20 минут», «2 часа» или «1 день».');
          return;
        }
        const ok = await this.rescheduleReminder(state.awaitSnoozeTaskId, ms, userId);
        await ctx.reply(ok ? `⏰ Отложено на ${humanizeMs(ms)}.` : 'Задача не найдена.');
        return;
      }

      // Adding a clarification comment to an existing task ("Уточнить" button).
      if (state.awaitCommentTaskId) {
        await BotStateService.clear(userId);
        await this.addClarificationComment(ctx, state.awaitCommentTaskId, ctx.message.text);
        return;
      }

      // Answering a clarification question for a pending task draft.
      if (state.pendingTranscript) {
        await BotStateService.clear(userId);
        const combined = `${state.pendingTranscript}\nДополнение/уточнение от пользователя: ${ctx.message.text}`;
        await this.processTranscript(ctx, combined);
        return;
      }

      return this.handlePlainText(ctx, next);
    });

    // "Создать как есть" on a clarification question: use the stored draft.
    this.bot.action('a=dcr', async (ctx: any) => {
      const userId = BigInt(ctx.from.id);
      const state = await BotStateService.get(userId);
      if (!state?.pendingAgent) {
        await ctx.answerCbQuery('Черновик не найден — надиктуйте задачу заново.');
        return;
      }
      await BotStateService.clear(userId);
      let agent: AgentResult;
      try {
        agent = AgentResultSchema.parse(state.pendingAgent);
      } catch {
        await ctx.answerCbQuery('Черновик повреждён — надиктуйте задачу заново.');
        return;
      }
      await ctx.answerCbQuery('Создаю…');
      await ctx.editMessageReplyMarkup(undefined).catch(() => {});
      await this.createTaskFromAgentAndReply(ctx, agent, state.pendingTranscript || agent.original_text || '');
    });

    // Cancel the pending draft.
    this.bot.action('a=dcl', async (ctx: any) => {
      await BotStateService.clear(BigInt(ctx.from.id));
      await ctx.editMessageReplyMarkup(undefined).catch(() => {});
      await ctx.answerCbQuery('Черновик отменён');
    });

    // Voice-card action buttons.
    this.bot.action(/a=acc;t=(.*);v=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      const task = await prisma.task.findUnique({ where: { id: taskId } });
      if (task) {
        await AuditService.log(task.workspaceId, BigInt(ctx.from.id), 'Task', taskId, 'accepted', { task_title: task.title });
      }
      await ctx.answerCbQuery('Задача принята 🤝');
    });

    // Snooze (Отложить) -> open a submenu of presets + custom input.
    this.bot.action(/a=sn;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [
          [
            { text: '15 мин', callback_data: `a=snd;t=${taskId};m=15` },
            { text: '30 мин', callback_data: `a=snd;t=${taskId};m=30` },
            { text: '1 час', callback_data: `a=snd;t=${taskId};m=60` },
          ],
          [
            { text: '3 часа', callback_data: `a=snd;t=${taskId};m=180` },
            { text: 'Завтра', callback_data: `a=snd;t=${taskId};m=1440` },
            { text: '✏️ Другое', callback_data: `a=snx;t=${taskId}` },
          ],
          [{ text: '↩️ Назад', callback_data: `a=snb;t=${taskId}` }],
        ],
      }).catch(() => {});
      await ctx.answerCbQuery();
    });

    // Snooze pick -> reschedule the reminder by N minutes.
    this.bot.action(/a=snd;t=(.*);m=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      const minutes = parseInt(ctx.match[2], 10);
      const ok = await this.rescheduleReminder(taskId, minutes * 60_000, BigInt(ctx.from.id));
      await this.restoreVoiceButtons(ctx, taskId);
      await ctx.answerCbQuery(ok ? `Отложено на ${humanizeMs(minutes * 60_000)} ⏰` : 'Задача не найдена.');
    });

    // Snooze custom -> ask the user to type/dictate the duration.
    this.bot.action(/a=snx;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await BotStateService.setAwaitSnooze(BigInt(ctx.from.id), taskId);
      await this.restoreVoiceButtons(ctx, taskId);
      await ctx.answerCbQuery();
      await ctx.reply('⏰ На сколько отложить? Напишите или надиктуйте, например: «20 минут», «через 2 часа», «два дня».');
    });

    // Snooze back -> restore the normal voice-card buttons.
    this.bot.action(/a=snb;t=(.*)/, async (ctx: any) => {
      await this.restoreVoiceButtons(ctx, ctx.match[1]);
      await ctx.answerCbQuery();
    });

    // Clarify (Уточнить) -> expect a follow-up text comment.
    this.bot.action(/a=clr;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await BotStateService.setAwaitComment(BigInt(ctx.from.id), taskId);
      await ctx.answerCbQuery();
      await ctx.reply('💬 Напишите уточнение по задаче — я добавлю его в комментарии.');
    });

    // Cancel (Отменить) -> ask for confirmation first (it deletes the task).
    this.bot.action(/a=cnl;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [
          [{ text: '🗑 Да, удалить задачу', callback_data: `a=cnc;t=${taskId}` }],
          [{ text: '↩️ Нет, оставить', callback_data: `a=snb;t=${taskId}` }],
        ],
      }).catch(() => {});
      await ctx.answerCbQuery();
    });

    // Cancel confirmed -> remove the task and its reminders.
    this.bot.action(/a=cnc;t=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      await prisma.reminder.deleteMany({ where: { taskId, state: 'pending' } });
      await prisma.taskMessage.deleteMany({ where: { taskId } }); // stop card sync from touching it
      await TaskService.deleteTask(taskId, BigInt(ctx.from.id));
      await ctx.editMessageText('❌ Задача отменена').catch(() => {});
      await ctx.answerCbQuery('Отменено');
    });
  }

  private async handleVoiceMessage(ctx: any) {
    const userId = ctx.from.id;
    console.log(`[VOICE] start from ${userId}`);

    // 1. Access control (§16, §25). Unknown users file an access request that
    // the admin approves with one tap — no server edits, no restarts.
    if (!(await this.ensureAccess(ctx))) return;

    if (!isMistralConfigured()) {
      await ctx.reply('AI-модуль не настроен (отсутствует MISTRAL_API_KEY). Сообщите администратору.');
      return;
    }

    // Quota is consumed later, only when a NEW task is actually created
    // (in createTaskFromAgentAndReply) — replies to cards and snooze dictation
    // no longer burn the daily free allowance.

    // One status message that morphs in place — instead of a trail of
    // "processing… / recognised… / created…" messages cluttering the chat.
    const status = await ctx.reply('⏳ Обрабатываю голосовое сообщение…');
    const updateStatus = (text: string) =>
      ctx.telegram.editMessageText(ctx.chat.id, status.message_id, undefined, text).catch(() => {});

    // 2. Download + transcribe.
    let transcript = '';
    try {
      const fileId = ctx.message.voice?.file_id || ctx.message.audio?.file_id;
      const t0 = Date.now();
      const link = await ctx.telegram.getFileLink(fileId);
      console.log(`[VOICE] got file link in ${Date.now() - t0}ms, downloading…`);
      const t1 = Date.now();
      const resp = await fetch(link.toString(), { signal: AbortSignal.timeout(30_000) });
      if (!resp.ok) throw new Error(`download failed: ${resp.status}`);
      const buffer = Buffer.from(await resp.arrayBuffer());
      console.log(`[VOICE] downloaded ${buffer.length} bytes in ${Date.now() - t1}ms, transcribing…`);
      const t2 = Date.now();
      const filename = ctx.message.audio?.file_name || 'voice.ogg';
      transcript = await MistralService.transcribe(buffer, filename);
      console.log(`[VOICE] transcribed in ${Date.now() - t2}ms: "${transcript.slice(0, 80)}"`);
    } catch (err: any) {
      console.error('[VOICE] transcription/download error:', err?.name, err?.message);
      const hint = err?.name === 'TimeoutError'
        ? 'Не удалось скачать/расшифровать аудио (таймаут сети). '
        : 'Не удалось расшифровать голосовое сообщение. ';
      await updateStatus('⚠️ ' + hint + 'Попробуйте ещё раз.');
      return;
    }

    if (!transcript) {
      await updateStatus('🤔 Похоже, в сообщении нет речи. Продиктуйте задачу голосом ещё раз.');
      return;
    }

    await updateStatus(`🎙 «${transcript}»`);

    // Dictated reply to a task card -> edit that task.
    if (await this.tryHandleCardReply(ctx, transcript)) return;

    // If we're awaiting a custom snooze duration, treat this voice as the duration.
    const state = await BotStateService.get(BigInt(userId));
    if (state?.awaitSnoozeTaskId) {
      await BotStateService.clear(BigInt(userId));
      const ms = parseDurationToMs(transcript);
      if (!ms) {
        await ctx.reply('Не понял длительность. Попробуйте «20 минут», «2 часа» или «1 день».');
        return;
      }
      const ok = await this.rescheduleReminder(state.awaitSnoozeTaskId, ms, BigInt(ctx.from.id));
      await ctx.reply(ok ? `⏰ Отложено на ${humanizeMs(ms)}.` : 'Задача не найдена.');
      return;
    }

    await this.processTranscript(ctx, transcript, status.message_id, true /* isVoice */);
  }

  private async processTranscript(ctx: any, transcript: string, statusMsgId?: number, isVoice = false) {
    await ctx.sendChatAction('typing');

    const userId = BigInt(ctx.from.id);
    const tz = await this.userTz(userId);

    // With a status message we edit it in place; otherwise fall back to reply.
    const respond = (text: string, extra: any = {}) =>
      statusMsgId
        ? ctx.telegram.editMessageText(ctx.chat.id, statusMsgId, undefined, text, extra).catch(() => ctx.reply(text, extra))
        : ctx.reply(text, extra);

    let agent;
    try {
      if (!isMistralConfigured()) {
        throw new Error('MISTRAL_API_KEY is not set');
      }
      agent = await MistralService.analyzeTask({
        transcribedText: transcript,
        telegramUserId: String(ctx.from.id),
        userName: ctx.from.first_name || ctx.from.username || 'Пользователь',
        currentDatetime: nowStringInTz(tz),
      });
    } catch (err: any) {
      console.error('[VOICE] analysis error, using heuristic fallback:', err?.message || err);
      agent = heuristicAnalyzeTask({
        transcribedText: transcript,
        telegramUserId: String(ctx.from.id),
        userName: ctx.from.first_name || ctx.from.username || 'Пользователь',
        tz,
      });
    }
    agent = refineAgentSchedule(agent, transcript, tz);

    if (!agent.is_task) {
      await BotStateService.clear(userId);
      await respond(`🤔 Не похоже на задачу.${agent.reason ? ' ' + agent.reason : ''}`);
      return;
    }

    // A missing deadline/reminder time is never worth interrupting the user:
    // the task is created right away and the time can be added by replying to
    // the card. Only ask when the task itself (or the assignee) is unclear.
    const missing = (agent.missing_fields || []).filter(
      (f) => !/срок|время|времени|дат[аыу]|дедлайн|напомин|due|deadline|time|date|remind/i.test(f)
    );
    if (missing.length > 0 && agent.clarification_question) {
      // Keep the draft (with the parsed agent result) so the user can answer
      // OR create the task as-is with one tap. Survives bot restarts.
      await BotStateService.setPendingDraft(userId, transcript, agent);
      await respond(
        `📝 <b>${escapeHtml(agent.task_title || '…')}</b>\n\n` +
        `❓ ${escapeHtml(agent.clarification_question)}\n\n` +
        '<i>Ответьте сообщением — или создайте задачу без уточнений.</i>',
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '✅ Создать как есть', callback_data: 'a=dcr' }],
              [{ text: '✖️ Отменить', callback_data: 'a=dcl' }],
            ],
          },
        }
      );
      return;
    }

    // Enough data -> create the task.
    await BotStateService.clear(userId);
    await this.createTaskFromAgentAndReply(ctx, agent, transcript, statusMsgId, isVoice);
  }

  /** Create a task from an agent result and post the interactive card. */
  private async createTaskFromAgentAndReply(ctx: any, agent: AgentResult, transcript: string, statusMsgId?: number, isVoice = false) {
    const tz = await this.userTz(ctx.from.id);

    // The daily allowance is for speech recognition (that's what costs money).
    // Typed tasks don't consume it — only actual voice input does.
    const quota = isVoice
      ? await PlanService.consumeVoice(BigInt(ctx.from.id), tz)
      : { allowed: true, limit: -1 };
    if (!quota.allowed) {
      const upsell = {
        parse_mode: 'HTML' as const,
        reply_markup: { inline_keyboard: [[{ text: `⭐ Pro — ${PlanService.proPriceStars()} Stars/мес`, callback_data: 'm=buypro' }]] },
      };
      const msg = `🎙 Дневной лимит распознавания голоса исчерпан (${quota.limit} в день на бесплатном тарифе).\nЗавтра лимит обновится, а задачи текстом — без ограничений. Либо подключите Pro.`;
      if (statusMsgId) await ctx.telegram.editMessageText(ctx.chat.id, statusMsgId, undefined, msg, upsell).catch(() => ctx.reply(msg, upsell));
      else await ctx.reply(msg, upsell);
      return;
    }

    let created;
    try {
      created = await VoiceTaskService.createTaskFromAgent(agent, ctx.from, ctx.chat.id, transcript, tz);
    } catch (err) {
      console.error('[VOICE] task creation error:', err);
      await ctx.reply('Не удалось создать задачу на доске. Сообщите администратору.');
      return;
    }

    const task = created.task;

    // The card IS the confirmation. A single italic hint rides inside it when
    // no time was recognised — it disappears with the first card re-render.
    let cardText = renderTaskCardText(task, tz);
    if (!task.dueAt && !task.reminderAt) {
      cardText += '\n\n<i>💡 Срок не указан. Ответьте на карточку («завтра в 10») — добавлю.</i>';
    }

    const card = await ctx.reply(cardText, {
      parse_mode: 'HTML',
      reply_markup: getVoiceTaskCardButtons(task.id, task.version),
    });

    // The in-place status message has served its purpose — the chat keeps
    // only the voice note and the card.
    if (statusMsgId) {
      await ctx.telegram.deleteMessage(ctx.chat.id, statusMsgId).catch(() => {});
    }

    await prisma.taskMessage.create({
      data: {
        taskId: task.id,
        chatId: BigInt(ctx.chat.id),
        botMessageId: card.message_id,
        state: 'active',
      },
    });

    // Mark that the assignee has been notified on creation (§7.1).
    await prisma.task.update({
      where: { id: task.id },
      data: { notifyState: { createdNotified: true, reminderSent: false, overdueNotified: false, doneNotified: false } },
    });
  }

  /**
   * If the message replies to a task card, treat it as an edit instruction for
   * that task (works for both typed text and voice transcripts).
   * Returns true when the reply was handled here.
   */
  private async tryHandleCardReply(ctx: any, instruction: string): Promise<boolean> {
    const replyTo = ctx.message?.reply_to_message;
    if (!replyTo?.message_id) return false;

    const taskMsg = await prisma.taskMessage.findFirst({
      where: { chatId: BigInt(ctx.chat.id), botMessageId: replyTo.message_id },
      include: { task: { include: { assignee: true, author: true, column: true, board: { include: { columns: true } } } } },
    });
    const task: any = taskMsg?.task;
    if (!task || task.isDeleted) return false;

    const userId = BigInt(ctx.from.id);
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: task.workspaceId, userId } },
    });
    if (!member) {
      await ctx.reply('У вас нет доступа к этой задаче.');
      return true;
    }

    await ctx.sendChatAction('typing');
    const tz = await this.userTz(userId);
    const fmtAgent = (d: Date | null) =>
      d ? new Date(d).toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16) : null;

    let upd;
    try {
      if (!isMistralConfigured()) {
        throw new Error('MISTRAL_API_KEY is not set');
      }
      upd = await MistralService.analyzeTaskUpdate({
        instruction,
        task: {
          title: task.title,
          description: task.description,
          due_datetime: fmtAgent(task.dueAt),
          reminder_datetime: fmtAgent(task.reminderAt),
          priority: task.priority,
          status: task.column?.name,
        },
        currentDatetime: nowStringInTz(tz),
      });
    } catch (err: any) {
      console.error('[VOICE] update analysis error, using heuristic fallback:', err?.message || err);
      upd = heuristicAnalyzeTaskUpdate(instruction, tz);
    }
    upd = refineAgentUpdate(upd, instruction, tz);

    if (!upd.understood) {
      await ctx.reply(`🤔 Не понял правку.${upd.reason ? ' ' + upd.reason : ''}`);
      return true;
    }

    const data: any = {};
    const changes: string[] = [];

    if (upd.task_title && upd.task_title !== task.title) {
      data.title = upd.task_title.slice(0, 500);
      changes.push(`название → «${data.title}»`);
    }
    if (upd.task_description != null && upd.task_description !== task.description) {
      data.description = upd.task_description;
      changes.push('описание обновлено');
    }
    if (upd.clear_due) {
      data.dueAt = null;
      changes.push('дедлайн снят');
    } else if (upd.due_datetime) {
      const d = parseLocalDateTime(upd.due_datetime, tz);
      if (d) {
        data.dueAt = d;
        changes.push(`дедлайн → ${d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: tz })}`);
      }
    }
    if (upd.clear_reminder) {
      data.reminderAt = null;
      changes.push('напоминание снято');
    } else if (upd.reminder_datetime) {
      const d = parseLocalDateTime(upd.reminder_datetime, tz);
      if (d) {
        data.reminderAt = d;
        changes.push(`напоминание → ${d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: tz })}`);
      }
    }
    if (upd.priority) {
      const p = VoiceTaskService.mapPriority(upd.priority);
      if (p !== task.priority) {
        data.priority = p;
        changes.push(`приоритет → P${p}`);
      }
    }
    if (upd.mark_done) {
      const doneColumn = task.board?.columns?.find((c: any) => c.isDone && !c.isDeleted);
      if (doneColumn) {
        data.columnId = doneColumn.id;
        changes.push('задача выполнена ✅');
      }
    }

    if (Object.keys(data).length > 0) {
      await TaskService.updateTask(task.id, data, userId);
    }
    if (upd.add_comment) {
      await prisma.comment.create({ data: { taskId: task.id, authorUserId: userId, body: upd.add_comment } });
      await AuditService.log(task.workspaceId, userId, 'Task', task.id, 'commented', {
        task_title: task.title,
        comment_body: upd.add_comment.length > 50 ? upd.add_comment.slice(0, 47) + '…' : upd.add_comment,
      });
      changes.push('добавлен комментарий');
    }

    if (changes.length === 0) {
      await ctx.reply('Изменений не потребовалось.');
      return true;
    }

    await ctx.reply(`✏️ Задача «${task.title}» обновлена:\n— ${changes.join('\n— ')}`);
    return true;
  }

  private async addClarificationComment(ctx: any, taskId: string, body: string) {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) {
      await ctx.reply('Задача не найдена.');
      return;
    }
    await prisma.comment.create({
      data: { taskId, authorUserId: BigInt(ctx.from.id), body },
    });
    await AuditService.log(task.workspaceId, BigInt(ctx.from.id), 'Task', taskId, 'commented', {
      task_title: task.title,
      comment_body: body.length > 50 ? body.slice(0, 47) + '…' : body,
    });
    await AuditService.emitEvent(task.workspaceId, 'task.commented', { taskId });
    await ctx.reply('✅ Уточнение добавлено в комментарии к задаче.');
  }

  /** Reschedule a task's reminder to fire `ms` from now. */
  private async rescheduleReminder(taskId: string, ms: number, actorUserId: bigint): Promise<boolean> {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) return false;
    const newReminder = new Date(Date.now() + ms);
    await TaskService.updateTask(taskId, { reminderAt: newReminder }, actorUserId);
    return true;
  }

  /** Restore the normal voice-card action buttons on a message. */
  private async restoreVoiceButtons(ctx: any, taskId: string) {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (task) {
      await ctx.editMessageReplyMarkup(getVoiceTaskCardButtons(task.id, task.version)).catch(() => {});
    }
  }

  public getBot() {
    return this.bot;
  }

  public launch(opts?: any) {
    return this.bot.launch(opts);
  }

  public stop(reason: string) {
    this.bot.stop(reason);
  }
}
