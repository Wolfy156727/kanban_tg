import prisma from '../utils/prisma';
import { Telegraf } from 'telegraf';
import { renderTaskCardText, getTaskCardButtons, getVoiceTaskCardButtons } from '../utils/renderTaskCard';
import { WebPushService } from './WebPushService';

const MINI_APP_URL = process.env.MINI_APP_URL || '';

export class CardSyncWorker {
  private bot: Telegraf;
  private running = false;

  constructor(bot: Telegraf) {
    this.bot = bot;
  }

  async processEvents() {
    // A slow Telegram send can outlive the 5s interval; without this guard the
    // next tick re-reads the same unprocessed events and sends duplicates.
    if (this.running) return;
    this.running = true;
    try {
      await this.processEventsInner();
    } finally {
      this.running = false;
    }
  }

  private async processEventsInner() {
    const events = await prisma.domainEvent.findMany({
      where: { processedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 10
    });

    const taskCache = new Map<string, any>();

    for (const event of events) {
      try {
        // Claim the event atomically BEFORE sending anything, so a concurrent
        // worker (second process / overlapping tick) can never send it twice.
        const claimed = await prisma.domainEvent.updateMany({
          where: { id: event.id, processedAt: null },
          data: { processedAt: new Date() }
        });
        if (claimed.count === 0) continue;

        const { taskId } = event.payload as { taskId: string };
        
        let task = taskCache.get(taskId);
        if (!task && taskId) {
          task = await prisma.task.findUnique({
            where: { id: taskId },
            include: {
              assignee: {
                select: {
                  id: true,
                  username: true,
                  firstName: true
                }
              },
              author: {
                select: {
                  id: true,
                  username: true,
                  firstName: true,
                  tz: true
                }
              },
              column: {
                select: {
                  id: true,
                  name: true
                }
              },
              messages: true
            }
          });
          if (task) taskCache.set(taskId, task);
        }

        if (task) {
          // 1. Sync existing task cards in chats
          if (['task.created', 'task.updated', 'task.deleted', 'task.status_changed', 'task.assigned', 'task.unassigned'].includes(event.type)) {
            // Cards live in the author's private chat — render in their timezone.
            const text = renderTaskCardText(task as any, task.author?.tz || undefined);
            const buttons = task.source === 'telegram_voice'
              ? getVoiceTaskCardButtons(task.id, task.version)
              : getTaskCardButtons(task.id, task.version);

            for (const msg of task.messages) {
              if (msg.state === 'active') {
                try {
                  await this.bot.telegram.editMessageText(
                    msg.chatId.toString(),
                    msg.botMessageId,
                    undefined,
                    text,
                    { parse_mode: 'HTML', reply_markup: buttons as any }
                  );
                } catch (err: any) {
                  if (err.description?.includes('message to edit not found') || err.description?.includes('bot was blocked')) {
                    await (prisma.taskMessage as any).update({
                      where: { taskId_chatId_botMessageId: { taskId: msg.taskId, chatId: msg.chatId, botMessageId: msg.botMessageId } },
                      data: { state: 'broken' }
                    });
                  }
                }
              }
            }
          }

          // 2. Send Personal Notifications
          const payload = event.payload as any;
          const actorUserId = payload.actorUserId;
          const authorUserId = task.authorUserId?.toString();
          const assigneeUserId = task.assigneeUserId?.toString();

          // Helper to send to multiple people excluding actor.
          // Every Telegram notification is mirrored to the installed PWA
          // via Web Push, so app users get it without opening the bot chat.
          const notify = async (userIds: (string | undefined)[], text: string) => {
            const uniqueUsers = [...new Set(userIds.filter(id => id && id !== actorUserId))];
            const plain = text.replace(/\*/g, '');
            for (const uid of uniqueUsers) {
              try {
                await this.bot.telegram.sendMessage(uid!, text, { parse_mode: 'Markdown' });
              } catch (err) {
                console.error(`Failed to notify user ${uid}:`, err);
              }
              await WebPushService.sendToUser(BigInt(uid!), {
                title: '📋 Задачи',
                body: plain,
                url: MINI_APP_URL,
                tag: `event-${task.id}`,
              }).catch(() => {});
            }
          };

          if (event.type === 'task.assigned' && assigneeUserId) {
            await notify([assigneeUserId], `👤 Вы назначены на задачу: *${task.title}*\nСтатус: ${task.column.name}`);
            await notify([authorUserId], `👤 Исполнитель назначен на созданную вами задачу: *${task.title}*\nИсполнитель: ${task.assignee?.firstName || task.assignee?.username || '?'}`);
          }

          if (event.type === 'task.unassigned') {
            await notify([authorUserId], `👤 С задачи *${task.title}* снят исполнитель`);
          }

          if (event.type === 'task.status_changed') {
            await notify([assigneeUserId, authorUserId], `🔄 Статус задачи *${task.title}* изменен на: *${task.column.name}*`);
          }

          if (event.type === 'task.commented') {
            const commentAuthorId = payload.authorUserId;
            const comment = await (prisma.comment as any).findUnique({
              where: { id: payload.commentId },
              include: { author: true }
            });
            if (comment) {
              const commentText = `💬 Новый комментарий к задаче *${task.title}*:\n\n*${comment.author.firstName || comment.author.username}*: ${comment.body}`;
              // Notify assignee and author, but NOT the person who wrote the comment (actorUserId)
              await notify([assigneeUserId, authorUserId], commentText);
            }
          }

          if (event.type === 'task.deleted') {
            await notify([assigneeUserId, authorUserId], `🗑️ Задача *${task.title}* была удалена`);
          }
        }
      } catch (error) {
        console.error(`Failed to process event ${event.id}:`, error);
      }
    }
  }

  start() {
    setInterval(() => this.processEvents(), 5000);
    console.log('CardSyncWorker started');
  }
}
