import { Context, Telegraf, Scenes, session, Markup } from 'telegraf';
import { message } from 'telegraf/filters';
import { TaskService } from '../services/TaskService';
import { WorkspaceService } from '../services/WorkspaceService';
import { MistralService, isMistralConfigured } from '../services/MistralService';
import { VoiceTaskService } from '../services/VoiceTaskService';
import { BotAccessService } from '../services/BotAccessService';
import { AuditService } from '../services/AuditService';
import { AuthService } from '../services/AuthService';
import prisma from '../utils/prisma';
import { renderTaskCardText, getTaskCardButtons, getVoiceTaskCardButtons } from '../utils/renderTaskCard';
import { parseDurationToMs, humanizeMs } from '../utils/duration';

export interface BotContext extends Scenes.WizardContext {
  // session is automatically added by session()
}

export class BotService {
  private bot: Telegraf<BotContext>;

  constructor(token: string) {
    // Voice processing (download + transcription + analysis) can exceed Telegraf's
    // default 90s handler timeout on slow networks, so raise it.
    this.bot = new Telegraf<BotContext>(token, { handlerTimeout: 300_000 });
    this.setupMiddlewares();
    this.setupScenes();
    this.setupCommands();
    this.setupMenu();
    this.setupCallbackHandlers();
    this.setupVoiceHandlers();
  }

  private async setupMenu() {
    try {
      await this.bot.telegram.setMyCommands([
        { command: 'start', description: 'Запустить бота' },
        { command: 'today', description: 'Задачи на сегодня' },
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
      const miniAppUrl = process.env.MINI_APP_URL || '';
      await ctx.reply(
        'Доброго дня!\n' +
        'Я TG-Task Bot — Ваш персональный менеджер задач в Telegram.\n' +
        'Я помогаю не только вести личные задачи, но и организовывать работу команды: роли, доступы, совместные проекты и контроль исполнения.\n\n' +
        '📋 Полное управление задачами и канбан-доской доступно в нашем приложении.',
        Markup.inlineKeyboard([
          [Markup.button.webApp('🚀 Открыть доску', miniAppUrl)]
        ])
      );
      await WorkspaceService.getOrCreateWorkspaceForChat(BigInt(ctx.chat.id), BigInt(ctx.from.id), (ctx.chat as any).title || 'Personal');
    });
    
    this.bot.command('board', (ctx) => {
      const miniAppUrl = process.env.MINI_APP_URL || '';
      ctx.reply('Управление задачами в приложении:', Markup.inlineKeyboard([
        [Markup.button.webApp('🚀 Открыть доску', miniAppUrl)]
      ]));
    });

    this.bot.command('help', (ctx) => {
      ctx.reply(
        'Доступные команды:\n' +
        '/start - Запустить бота и открыть приложение\n' +
        '/today - Задачи на сегодня по времени\n' +
        '/app - Установить приложение на телефон\n' +
        '/myid - Показать ваш Telegram ID\n\n' +
        '🎙 Отправьте голосовое сообщение, чтобы быстро поставить задачу.'
      );
    });

    this.bot.command('app', async (ctx) => {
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
    });

    this.bot.command(['today', 'plan'], async (ctx) => {
      try {
        const userId = BigInt(ctx.from.id);
        const tz = process.env.BOT_TZ || 'Asia/Yekaterinburg';
        const offset = process.env.BOT_TZ_OFFSET || '+05:00';
        const dateStr = new Date().toLocaleString('sv-SE', { timeZone: tz }).slice(0, 10);
        const start = new Date(`${dateStr}T00:00:00${offset}`);
        const end = new Date(`${dateStr}T23:59:59${offset}`);

        const tasks: any[] = await prisma.task.findMany({
          where: {
            assigneeUserId: userId,
            isDeleted: false,
            isArchived: false,
            column: { isDone: false },
            OR: [
              { dueAt: { gte: start, lte: end } },
              { reminderAt: { gte: start, lte: end } },
            ],
          },
          include: { column: true },
        });

        if (tasks.length === 0) {
          await ctx.reply('🗓 На сегодня задач нет 👍');
          return;
        }

        const timeOf = (t: any) => t.dueAt || t.reminderAt;
        tasks.sort((a, b) => new Date(timeOf(a)).getTime() - new Date(timeOf(b)).getTime());

        const fmtTime = (d: any) => new Date(d).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: tz });
        const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const lines = tasks.map((t) => `⏰ ${fmtTime(timeOf(t))} — <b>${esc(t.title)}</b>`);

        await ctx.reply(`🗓 Задачи на сегодня (${tasks.length}):\n\n${lines.join('\n')}`, { parse_mode: 'HTML' });
      } catch (err) {
        console.error('/today error:', err);
        await ctx.reply('Не удалось получить список задач на сегодня.');
      }
    });

    this.bot.command('myid', (ctx) => {
      const allowed = BotAccessService.isAllowed(ctx.from.id);
      ctx.reply(
        `Ваш Telegram ID: ${ctx.from.id}\n` +
        (allowed
          ? '✅ Доступ к постановке задач голосом разрешён.'
          : '⛔ Доступ пока не выдан. Передайте этот ID администратору.')
      );
    });
  }

  private setupCallbackHandlers() {
    // Handling a=sd;t=... (setDone)
    this.bot.action(/a=sd;t=(.*);v=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      const version = parseInt(ctx.match[2]);
      
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: { board: { include: { columns: true } } }
      });

      if (!task || task.version !== version) {
        return ctx.answerCbQuery('Ошибка: задача была изменена кем-то другим.');
      }

      const doneColumn = task.board.columns.find(c => c.isDone);
      if (doneColumn) {
        await TaskService.updateTask(taskId, { columnId: doneColumn.id }, BigInt(ctx.from.id));
        await ctx.answerCbQuery('Задача выполнена!');
      } else {
        await ctx.answerCbQuery('Ошибка: колонка Done не найдена.');
      }
    });

    // Handling a=si;t=... (setInProgress)
    this.bot.action(/a=si;t=(.*);v=(.*)/, async (ctx: any) => {
      const taskId = ctx.match[1];
      const version = parseInt(ctx.match[2]);

      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: { board: { include: { columns: true } } }
      });

      if (!task || task.version !== version) {
        return ctx.answerCbQuery('Ошибка: задача была изменена.');
      }

      const inProgressColumn = task.board.columns.find(c => c.name.toLowerCase().includes('работ') || c.name.toLowerCase() === 'in progress') || task.board.columns[1];
      if (inProgressColumn) {
        await TaskService.updateTask(taskId, { columnId: inProgressColumn.id }, BigInt(ctx.from.id));
        await ctx.answerCbQuery('Задача в работе!');
      } else {
        await ctx.answerCbQuery('Ошибка: колонка In Progress не найдена.');
      }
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

  private currentDatetimeString(): string {
    const tz = process.env.BOT_TZ || 'Asia/Yekaterinburg';
    // 'sv-SE' renders as "YYYY-MM-DD HH:MM:SS"
    const s = new Date().toLocaleString('sv-SE', { timeZone: tz });
    return `${s} (${tz})`;
  }

  private setupVoiceHandlers() {
    // Voice or audio message -> task
    const onAudio = async (ctx: any) => {
      try {
        await this.handleVoiceMessage(ctx);
      } catch (err) {
        console.error('[VOICE] handler error:', err);
        try { await ctx.reply('Произошла ошибка при обработке голосового сообщения.'); } catch {}
      }
    };
    this.bot.on(message('voice'), onAudio);
    this.bot.on(message('audio'), onAudio);

    // Plain text: used only to answer clarification questions / add clarifications.
    this.bot.on(message('text'), async (ctx: any, next) => {
      const session = ctx.session || (ctx.session = {});

      // Custom snooze duration ("Отложить → Другое").
      if (session.awaitSnoozeTaskId) {
        const taskId = session.awaitSnoozeTaskId;
        session.awaitSnoozeTaskId = undefined;
        const ms = parseDurationToMs(ctx.message.text);
        if (!ms) {
          await ctx.reply('Не понял длительность. Попробуйте «20 минут», «2 часа» или «1 день».');
          return;
        }
        const ok = await this.rescheduleReminder(taskId, ms, BigInt(ctx.from.id));
        await ctx.reply(ok ? `⏰ Отложено на ${humanizeMs(ms)}.` : 'Задача не найдена.');
        return;
      }

      // Adding a clarification comment to an existing task ("Уточнить" button).
      if (session.awaitCommentTaskId) {
        const taskId = session.awaitCommentTaskId;
        session.awaitCommentTaskId = undefined;
        await this.addClarificationComment(ctx, taskId, ctx.message.text);
        return;
      }

      // Answering a clarification question for a pending task draft.
      if (session.pendingDraft?.transcript) {
        const prev = session.pendingDraft.transcript;
        session.pendingDraft = undefined;
        const combined = `${prev}\nДополнение/уточнение от пользователя: ${ctx.message.text}`;
        await this.processTranscript(ctx, combined);
        return;
      }

      return next();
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
      const session = ctx.session || (ctx.session = {});
      session.awaitSnoozeTaskId = taskId;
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
      const session = ctx.session || (ctx.session = {});
      session.awaitCommentTaskId = taskId;
      await ctx.answerCbQuery();
      await ctx.reply('💬 Напишите уточнение по задаче — я добавлю его в комментарии.');
    });

    // Cancel (Отменить) -> remove the task and its reminders.
    this.bot.action(/a=cnl;t=(.*)/, async (ctx: any) => {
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

    // 1. Access control (§16, §25).
    if (!BotAccessService.isAllowed(userId)) {
      await ctx.reply(
        'Ваш Telegram-аккаунт пока не подключён к канбан-доске. ' +
        'Обратитесь к администратору для получения доступа.\n\n' +
        `Ваш Telegram ID: ${userId}`
      );
      return;
    }

    if (!isMistralConfigured()) {
      await ctx.reply('AI-модуль не настроен (отсутствует MISTRAL_API_KEY). Сообщите администратору.');
      return;
    }

    await ctx.reply('⏳ Обрабатываю голосовое сообщение…');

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
      await ctx.reply(hint + 'Попробуйте ещё раз.');
      return;
    }

    if (!transcript) {
      await ctx.reply('Похоже, в сообщении нет речи. Продиктуйте задачу голосом ещё раз.');
      return;
    }

    await ctx.reply(`🎙 Распознано: «${transcript}»`);

    // If we're awaiting a custom snooze duration, treat this voice as the duration.
    const session = ctx.session || (ctx.session = {});
    if (session.awaitSnoozeTaskId) {
      const taskId = session.awaitSnoozeTaskId;
      session.awaitSnoozeTaskId = undefined;
      const ms = parseDurationToMs(transcript);
      if (!ms) {
        await ctx.reply('Не понял длительность. Попробуйте «20 минут», «2 часа» или «1 день».');
        return;
      }
      const ok = await this.rescheduleReminder(taskId, ms, BigInt(ctx.from.id));
      await ctx.reply(ok ? `⏰ Отложено на ${humanizeMs(ms)}.` : 'Задача не найдена.');
      return;
    }

    await this.processTranscript(ctx, transcript);
  }

  private async processTranscript(ctx: any, transcript: string) {
    await ctx.sendChatAction('typing');

    let agent;
    try {
      agent = await MistralService.analyzeTask({
        transcribedText: transcript,
        telegramUserId: String(ctx.from.id),
        userName: ctx.from.first_name || ctx.from.username || 'Пользователь',
        currentDatetime: this.currentDatetimeString(),
      });
    } catch (err) {
      console.error('[VOICE] analysis error:', err);
      await ctx.reply('Не удалось разобрать задачу. Попробуйте сформулировать иначе.');
      return;
    }

    const session = ctx.session || (ctx.session = {});

    if (!agent.is_task) {
      session.pendingDraft = undefined;
      await ctx.reply(`🤔 Не похоже на задачу.${agent.reason ? ' ' + agent.reason : ''}`);
      return;
    }

    const missing = agent.missing_fields || [];
    if (missing.length > 0 && agent.clarification_question) {
      session.pendingDraft = { transcript };
      await ctx.reply(
        `📋 Я понял задачу: ${agent.task_title || '…'}\n\n` +
        `❓ ${agent.clarification_question}`
      );
      return;
    }

    // Enough data -> create the task.
    session.pendingDraft = undefined;
    let created;
    try {
      created = await VoiceTaskService.createTaskFromAgent(agent, ctx.from, ctx.chat.id, transcript);
    } catch (err) {
      console.error('[VOICE] task creation error:', err);
      await ctx.reply('Не удалось создать задачу на доске. Сообщите администратору.');
      return;
    }

    const task = created.task;
    const card = await ctx.reply(renderTaskCardText(task), {
      reply_markup: getVoiceTaskCardButtons(task.id, task.version),
    });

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

    await ctx.reply('🚀 Задача создана и добавлена на канбан-доску!');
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

  public launch() {
    return this.bot.launch();
  }

  public stop(reason: string) {
    this.bot.stop(reason);
  }
}
