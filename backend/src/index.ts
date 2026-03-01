import dotenv from 'dotenv';
import { Telegraf } from 'telegraf';
import { PrismaClient } from '@prisma/client';

import app from './app';
import { BotService } from './bot/BotService';
import { CardSyncWorker } from './services/CardSyncWorker';
import { ReminderWorker } from './services/ReminderWorker';

dotenv.config();

const prisma = new PrismaClient();
const botService = new BotService(process.env.TELEGRAM_BOT_TOKEN || '');
const bot = botService.getBot();
const syncWorker = new CardSyncWorker(bot as any);
const reminderWorker = new ReminderWorker(bot as any);

const PORT = process.env.PORT || 3001;

async function main() {
  try {
    // Start Bot (Polling for development)
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN !== 'YOUR_BOT_TOKEN') {
      console.log('Starting Telegram Bot...');
      botService.launch()
        .then(() => {
          console.log('Telegram Bot started successfully');
          syncWorker.start();
          reminderWorker.start();
        })
        .catch((err) => {
          console.error('CRITICAL: Failed to launch Telegram Bot:', err);
        });
    } else {
      console.warn('TELEGRAM_BOT_TOKEN not set, bot not started');
    }

    // Start Express Server
    app.listen(Number(PORT), '0.0.0.0', () => {
      console.log(`Server v1.0.2 is running on http://0.0.0.0:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.once('SIGINT', () => botService.stop('SIGINT'));
process.once('SIGTERM', () => botService.stop('SIGTERM'));

main();
