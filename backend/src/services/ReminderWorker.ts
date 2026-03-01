import prisma from '../utils/prisma';
import { Telegraf } from 'telegraf';

export class ReminderWorker {
  private bot: Telegraf;

  constructor(bot: Telegraf) {
    this.bot = bot;
  }

  async checkReminders() {
    const now = new Date();
    const reminders = await prisma.reminder.findMany({
      where: {
        fireAt: { lte: now },
        state: 'pending'
      },
      include: {
        task: true,
        user: true
      }
    });

    for (const reminder of reminders) {
      try {
        const text = `🔔 Напоминание!\n\nЗадача: ${reminder.task.title}\nДедлайн: ${reminder.task.dueAt?.toLocaleString('ru-RU')}`;
        
        if (reminder.channel === 'dm') {
          await this.bot.telegram.sendMessage(reminder.userId.toString(), text);
        } else {
          // Find a chat where this task is published
          const taskMsg = await prisma.taskMessage.findFirst({
            where: { taskId: reminder.taskId }
          });
          if (taskMsg) {
            await this.bot.telegram.sendMessage(taskMsg.chatId.toString(), text);
          }
        }

        await prisma.reminder.update({
          where: { id: reminder.id },
          data: { state: 'sent' }
        });
      } catch (error) {
        console.error(`Failed to send reminder ${reminder.id}:`, error);
        await prisma.reminder.update({
          where: { id: reminder.id },
          data: { state: 'failed' }
        });
      }
    }
  }

  start() {
    setInterval(() => this.checkReminders(), 60000); // Check every minute
    console.log('ReminderWorker started');
  }
}
