import prisma from '../utils/prisma';
import { Telegraf } from 'telegraf';
import { renderReminderText, getVoiceTaskCardButtons, getTaskCardButtons } from '../utils/renderTaskCard';
import { WebPushService } from './WebPushService';

const MINI_APP_URL = process.env.MINI_APP_URL || '';

export class ReminderWorker {
  private bot: Telegraf;

  constructor(bot: Telegraf) {
    this.bot = bot;
  }

  private buttonsFor(task: any) {
    return task.source === 'telegram_voice'
      ? getVoiceTaskCardButtons(task.id, task.version)
      : getTaskCardButtons(task.id, task.version);
  }

  private fmtLocal(date: Date): string {
    return new Date(date).toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
      timeZone: process.env.BOT_TZ || 'Asia/Yekaterinburg',
    });
  }

  /** Send a message but never hang forever — reject after `ms`. */
  private async sendWithTimeout(chatId: string, text: string, markup: any, ms = 15000) {
    const opts: any = { parse_mode: 'HTML' };
    if (markup) opts.reply_markup = markup;
    return Promise.race([
      this.bot.telegram.sendMessage(chatId, text, opts),
      new Promise((_, reject) => setTimeout(() => reject(new Error('sendMessage timeout')), ms)),
    ]);
  }

  async checkReminders() {
    const now = new Date();
    const reminders = await prisma.reminder.findMany({
      where: {
        fireAt: { lte: now },
        state: 'pending'
      },
      include: {
        task: { include: { assignee: true, author: true, column: true } },
        user: true
      }
    });

    if (reminders.length > 0) {
      console.log(`[ReminderWorker] ${reminders.length} due reminder(s) to send`);
    }

    for (const reminder of reminders) {
      try {
        const task: any = reminder.task;
        // Skip reminders for tasks that are already finished / removed.
        if (task.isDeleted || task.isArchived || task.column?.isDone) {
          await prisma.reminder.update({ where: { id: reminder.id }, data: { state: 'sent' } });
          continue;
        }

        const text = `🔔 Напоминание!\n\n${renderReminderText(task)}`;

        if (reminder.channel === 'dm') {
          await this.sendWithTimeout(reminder.userId.toString(), text, this.buttonsFor(task));
        } else {
          const taskMsg = await prisma.taskMessage.findFirst({ where: { taskId: reminder.taskId } });
          if (taskMsg) {
            await this.sendWithTimeout(taskMsg.chatId.toString(), text, undefined);
          }
        }

        await prisma.reminder.update({ where: { id: reminder.id }, data: { state: 'sent' } });
        console.log(`[ReminderWorker] sent reminder ${reminder.id} to ${reminder.userId.toString()}`);

        // Also deliver via Web Push (independent channel, e.g. installed PWA).
        await WebPushService.sendToUser(reminder.userId, {
          title: '🔔 Напоминание',
          body: task.title + (task.dueAt ? `\nДедлайн: ${this.fmtLocal(task.dueAt)}` : ''),
          url: MINI_APP_URL,
          tag: `reminder-${task.id}`,
        });

        const ns = (task.notifyState as any) || {};
        await prisma.task.update({ where: { id: task.id }, data: { notifyState: { ...ns, reminderSent: true } } });
      } catch (error) {
        console.error(`Failed to send reminder ${reminder.id}:`, error);
        await prisma.reminder.update({ where: { id: reminder.id }, data: { state: 'failed' } });
      }
    }
  }

  /** Notify the author once when a task passes its deadline without being done (§7.3). */
  async checkOverdue() {
    const now = new Date();
    const overdue = await prisma.task.findMany({
      where: {
        dueAt: { lt: now },
        isDeleted: false,
        isArchived: false,
        authorUserId: { not: null },
        column: { isDone: false },
      },
      include: { author: true, assignee: true, column: true },
      take: 50,
    });

    for (const task of overdue as any[]) {
      const ns = (task.notifyState as any) || {};
      if (ns.overdueNotified) continue;
      try {
        const text =
          `⚠️ Задача просрочена!\n\n${renderReminderText(task)}`;
        await this.sendWithTimeout(task.authorUserId.toString(), text, this.buttonsFor(task));
        await WebPushService.sendToUser(BigInt(task.authorUserId), {
          title: '⚠️ Задача просрочена',
          body: task.title,
          url: MINI_APP_URL,
          tag: `overdue-${task.id}`,
        });
        await prisma.task.update({
          where: { id: task.id },
          data: { notifyState: { ...ns, overdueNotified: true } },
        });
      } catch (error) {
        console.error(`Failed to send overdue notice for task ${task.id}:`, error);
      }
    }
  }

  start() {
    const tick = () => {
      this.checkReminders().catch((e) => console.error('[ReminderWorker] checkReminders failed:', e));
      this.checkOverdue().catch((e) => console.error('[ReminderWorker] checkOverdue failed:', e));
    };
    tick(); // run immediately on startup
    setInterval(tick, 30000); // then every 30s
    console.log('ReminderWorker started (immediate + every 30s)');
  }
}
