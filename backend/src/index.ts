import dotenv from 'dotenv';
import dns from 'dns';
import { Telegraf } from 'telegraf';
import { PrismaClient } from '@prisma/client';

// The host has no global IPv6 route. api.mistral.ai / api.telegram.org resolve to
// BOTH A and AAAA records, and undici (global fetch) races both families — when it
// picks IPv6 the connection stalls until a headers timeout. Force every lookup to
// IPv4 so outbound fetch can never select an unreachable IPv6 address.
dns.setDefaultResultOrder('ipv4first');
const _origLookup = dns.lookup.bind(dns);
(dns as any).lookup = function (hostname: string, options: any, callback: any) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const opts = typeof options === 'number' ? { family: options } : { ...(options || {}) };
  opts.family = 4;
  return (_origLookup as any)(hostname, opts, callback);
};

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
      // IMPORTANT: bot.launch() in long-polling mode does NOT resolve until the
      // bot stops, so the background workers must be started independently —
      // never inside .then(), or they would never run.
      botService.launch()
        .then(() => console.log('Telegram Bot launch() resolved (bot stopped)'))
        .catch((err) => console.error('CRITICAL: Failed to launch Telegram Bot:', err));

      console.log('Telegram Bot polling started');
      syncWorker.start();
      reminderWorker.start();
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
