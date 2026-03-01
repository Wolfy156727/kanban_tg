import { Context, Telegraf, Scenes, session, Markup } from 'telegraf';
import { TaskService } from '../services/TaskService';
import { WorkspaceService } from '../services/WorkspaceService';
import prisma from '../utils/prisma';
import { renderTaskCardText, getTaskCardButtons } from '../utils/renderTaskCard';

export interface BotContext extends Scenes.WizardContext {
  // session is automatically added by session()
}

export class BotService {
  private bot: Telegraf<BotContext>;

  constructor(token: string) {
    this.bot = new Telegraf<BotContext>(token);
    this.setupMiddlewares();
    this.setupScenes();
    this.setupCommands();
    this.setupMenu();
    this.setupCallbackHandlers();
  }

  private async setupMenu() {
    try {
      await this.bot.telegram.setMyCommands([
        { command: 'start', description: 'Запустить бота' }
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
    this.bot.catch((err: any, ctx: any) => {
      console.error(`ERROR for ${ctx.updateType}:`, err);
      if (err.code) console.error(`Code: ${err.code}`);
      if (err.meta) console.error(`Meta: ${JSON.stringify(err.meta)}`);
      
      const userId = ctx.from?.id;
      const chatId = ctx.chat?.id;
      console.error(`IDs - User: ${userId}, Chat: ${chatId}`);
      
      ctx.reply('Произошла ошибка при обработке запроса. Убедитесь, что база данных запущена и выполнена команда "npx prisma db push".');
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
        '/start - Запустить бота и открыть приложение'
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
        await TaskService.updateTask(taskId, { columnId: doneColumn.id });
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

      const inProgressColumn = task.board.columns.find(c => c.name.toLowerCase() === 'in progress') || task.board.columns[1];
      if (inProgressColumn) {
        await TaskService.updateTask(taskId, { columnId: inProgressColumn.id });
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
