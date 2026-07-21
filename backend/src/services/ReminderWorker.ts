import { Prisma } from '@prisma/client';
import prisma from '../utils/prisma';
import { Telegraf } from 'telegraf';
import { renderReminderText, getVoiceTaskCardButtons, getTaskCardButtons } from '../utils/renderTaskCard';
import { WebPushService } from './WebPushService';
import { resolveUserTz, formatDateTimeInTz, todayRange } from '../utils/tz';
import { buildTodayPlan } from './TodayPlan';

const MINI_APP_URL = process.env.MINI_APP_URL || '';
const MAX_SEND_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = 2 * 60_000; // 2min, 4min, then give up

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

  private fmtLocal(date: Date, tz?: string | null): string {
    return formatDateTimeInTz(date, resolveUserTz(tz));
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
      },
      orderBy: { fireAt: 'asc' },
      take: 25, // bounded per tick; the rest go out next tick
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

        const tz = (reminder.user as any)?.tz as string | null;
        const text = `🔔 Напоминание!\n\n${renderReminderText(task, resolveUserTz(tz))}`;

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
          body: task.title + (task.dueAt ? `\nДедлайн: ${this.fmtLocal(task.dueAt, tz)}` : ''),
          url: MINI_APP_URL,
          tag: `reminder-${task.id}`,
        });

        const ns = (task.notifyState as any) || {};
        await prisma.task.update({ where: { id: task.id }, data: { notifyState: { ...ns, reminderSent: true } } });
      } catch (error) {
        console.error(`Failed to send reminder ${reminder.id}:`, error);
        // Transient failures are retried with backoff before giving up.
        const attempts = ((reminder as any).attempts || 0) + 1;
        if (attempts >= MAX_SEND_ATTEMPTS) {
          await prisma.reminder.update({ where: { id: reminder.id }, data: { state: 'failed', attempts } });
        } else {
          await prisma.reminder.update({
            where: { id: reminder.id },
            data: { attempts, fireAt: new Date(Date.now() + attempts * RETRY_BACKOFF_MS) },
          });
        }
      }
    }
  }

  /**
   * Gentle "возможно вы забыли?" nudges for tasks past their deadline.
   * Not at the deadline itself (that collides with the reminder and reads as
   * wrong) — the 1st nudge fires 1h after the due time, the 2nd 3h after, and
   * only while the task is still open. Any reaction (done/reschedule/delete)
   * takes it out of the query, so a handled task is never nagged.
   */
  async checkOverdue() {
    const now = new Date();
    const HOUR = 3600_000;
    const overdue = await prisma.task.findMany({
      where: {
        dueAt: { lt: new Date(now.getTime() - HOUR) }, // at least 1h past due
        overdueNudgeCount: { lt: 2 },
        isDeleted: false,
        isArchived: false,
        authorUserId: { not: null },
        column: { isDone: false },
      },
      include: { author: true, assignee: true, column: true },
      orderBy: { dueAt: 'asc' },
      take: 50,
    });

    for (const task of overdue as any[]) {
      const overdueMs = now.getTime() - new Date(task.dueAt).getTime();
      const count = task.overdueNudgeCount || 0;
      // 1st nudge at +1h, 2nd at +3h. The 2nd is also gated to at least 90 min
      // after the 1st, so a task created already >3h overdue doesn't get both
      // nudges back-to-back within one/two ticks.
      const sinceLast = task.overdueNotifiedAt ? now.getTime() - new Date(task.overdueNotifiedAt).getTime() : Infinity;
      const shouldSend =
        (count === 0 && overdueMs >= HOUR) ||
        (count === 1 && overdueMs >= 3 * HOUR && sinceLast >= 90 * 60_000);
      if (!shouldSend) continue;

      try {
        const tz = task.author?.tz as string | null;
        const text = `🔔 Возможно, вы забыли?\n\n${renderReminderText(task, resolveUserTz(tz))}`;
        await this.sendWithTimeout(task.authorUserId.toString(), text, this.buttonsFor(task));
        await WebPushService.sendToUser(BigInt(task.authorUserId), {
          title: '🔔 Возможно, вы забыли?',
          body: task.title,
          url: MINI_APP_URL,
          tag: `overdue-${task.id}`,
        });
        await prisma.task.update({
          where: { id: task.id },
          data: { overdueNudgeCount: count + 1, overdueNotifiedAt: now },
        });
      } catch (error) {
        console.error(`Failed to send overdue nudge for task ${task.id}:`, error);
      }
    }
  }

  /**
   * Morning digest: once per user per day, at their local digestTime.
   * Sent only when there is something to show; skipped (but marked) when the
   * window was missed by more than 3h — nobody wants a "morning" plan at 6pm.
   */
  async checkMorningDigest() {
    const users = await prisma.user.findMany({ where: { digestEnabled: true } });
    const now = new Date();

    for (const user of users) {
      try {
        const tz = resolveUserTz(user.tz);
        const { start } = todayRange(tz);
        if (user.digestLastSentAt && user.digestLastSentAt >= start) continue; // already today

        const [h, m] = (user.digestTime || '09:00').split(':').map(Number);
        const digestAt = new Date(start.getTime() + (h * 60 + (m || 0)) * 60_000);
        if (now < digestAt) continue;

        const withinWindow = now.getTime() - digestAt.getTime() < 3 * 3600_000;
        if (withinWindow) {
          const plan = await buildTodayPlan(user.id, tz);
          if (plan) {
            const c = plan.counts;
            const parts: string[] = [];
            if (c.overdue > 0) parts.push(`🔥 просрочено: ${c.overdue}`);
            if (c.timed > 0) parts.push(`⏰ по времени: ${c.timed}`);
            if (c.untimed > 0) parts.push(`📌 без времени: ${c.untimed}`);
            const text =
              `☀️ <b>Доброе утро!</b> Задач на сегодня: <b>${c.total}</b>\n` +
              `<i>${parts.join('  ·  ')}</i>\n\n${plan.text}\n\n` +
              '<i>Настройки сводки: /digest</i>';
            await this.sendWithTimeout(user.id.toString(), text, undefined);
            await WebPushService.sendToUser(user.id, {
              title: '☀️ План на сегодня',
              body: `Задач: ${c.total}` + (c.overdue ? `, просрочено: ${c.overdue}` : ''),
              url: MINI_APP_URL,
              tag: 'digest',
            });
          }
        }
        await prisma.user.update({ where: { id: user.id }, data: { digestLastSentAt: now } });
      } catch (err) {
        console.error(`[ReminderWorker] digest for ${user.id} failed:`, err);
        // Mark as sent anyway so a broken user doesn't retry every 30s all day.
        await prisma.user.update({ where: { id: user.id }, data: { digestLastSentAt: now } }).catch(() => {});
      }
    }
  }

  /** Move tasks to the archive one week after they were completed. */
  async checkAutoArchive() {
    // Backfill: tasks finished before completedAt existed start their 7-day
    // countdown from now (a week of grace before they move to the archive).
    await prisma.task.updateMany({
      where: { completedAt: null, isDeleted: false, isArchived: false, column: { isDone: true } },
      data: { completedAt: new Date() },
    } as any).catch(() => {});

    const weekAgo = new Date(Date.now() - 7 * 24 * 3600_000);
    const result = await prisma.task.updateMany({
      where: {
        isArchived: false,
        isDeleted: false,
        completedAt: { lt: weekAgo },
        column: { isDone: true }, // still in a done column (not reopened)
      },
      data: { isArchived: true },
    });
    if (result.count > 0) {
      console.log(`[ReminderWorker] auto-archived ${result.count} task(s) completed >7d ago`);
    }
  }

  /**
   * Privacy: raw voice transcripts (and the agent's parsed payload) are only
   * needed while the task is fresh — strip them after TRANSCRIPT_TTL_DAYS
   * (default 30, 0 disables). Runs at most once an hour.
   */
  private lastTranscriptCleanup = 0;
  async checkTranscriptCleanup() {
    if (Date.now() - this.lastTranscriptCleanup < 3600_000) return;
    this.lastTranscriptCleanup = Date.now();
    const ttlDays = parseInt(process.env.TRANSCRIPT_TTL_DAYS || '30', 10);
    if (!Number.isFinite(ttlDays) || ttlDays <= 0) return;
    const cutoff = new Date(Date.now() - ttlDays * 24 * 3600_000);
    const result = await prisma.task.updateMany({
      where: { transcript: { not: null }, createdAt: { lt: cutoff } },
      data: { transcript: null, agentMeta: Prisma.DbNull },
    });
    if (result.count > 0) {
      console.log(`[ReminderWorker] stripped transcripts from ${result.count} task(s) older than ${ttlDays}d`);
    }
  }

  private ticking = false;
  start() {
    const tick = async () => {
      // A slow tick (many reminders, slow Telegram) must not overlap the next
      // one — overlapping ticks would re-select still-pending reminders and
      // send them twice.
      if (this.ticking) return;
      this.ticking = true;
      try {
        await this.checkReminders().catch((e) => console.error('[ReminderWorker] checkReminders failed:', e));
        await this.checkOverdue().catch((e) => console.error('[ReminderWorker] checkOverdue failed:', e));
        await this.checkAutoArchive().catch((e) => console.error('[ReminderWorker] checkAutoArchive failed:', e));
        await this.checkMorningDigest().catch((e) => console.error('[ReminderWorker] checkMorningDigest failed:', e));
        await this.checkTranscriptCleanup().catch((e) => console.error('[ReminderWorker] transcript cleanup failed:', e));
      } finally {
        this.ticking = false;
      }
    };
    tick(); // run immediately on startup
    setInterval(tick, 30000); // then every 30s
    console.log('ReminderWorker started (immediate + every 30s)');
  }
}
