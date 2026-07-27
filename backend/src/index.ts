import dotenv from 'dotenv';
import dns from 'dns';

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
import { botWebhook } from './botWebhook';

dotenv.config();

// Keep the process alive through stray async errors instead of dying and
// leaving the bot silently dead until a restart. Rare and logged for review.
process.on('unhandledRejection', (reason) => console.error('unhandledRejection:', reason));
process.on('uncaughtException', (err) => console.error('uncaughtException:', err));

// No standalone PrismaClient here — everything uses the singleton in
// utils/prisma; a second client would open a second connection pool for nothing.
const botService = new BotService(process.env.TELEGRAM_BOT_TOKEN || '');
const bot = botService.getBot();
const syncWorker = new CardSyncWorker(bot as any);
const reminderWorker = new ReminderWorker(bot as any);

const PORT = process.env.PORT || 3001;

async function main() {
  try {
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN !== 'YOUR_BOT_TOKEN') {
      const webhookSecret = process.env.BOT_WEBHOOK_SECRET;
      const miniAppUrl = (process.env.MINI_APP_URL || '').replace(/\/$/, '');

      if (process.env.BOT_MODE === 'webhook' && webhookSecret && miniAppUrl) {
        // Webhook mode: Telegram pushes updates over HTTPS — instant delivery,
        // no long-poll connection to maintain, so no 409 "terminated by other
        // getUpdates" conflict that used to silently kill polling on restart.
        // The route lives in routes.ts (public, before authMiddleware); we just
        // supply the handler. Path + header secret are both verified.
        botWebhook.handler = (req, res) => {
          if (req.params.secret !== webhookSecret || req.get('x-telegram-bot-api-secret-token') !== webhookSecret) {
            return res.sendStatus(403);
          }
          res.sendStatus(200); // ACK fast; process in background (idempotency middleware dedups redeliveries)
          bot.handleUpdate(req.body).catch((err: any) => console.error('handleUpdate failed:', err));
        };
        const hookUrl = `${miniAppUrl}/api/v1/bot/${webhookSecret}`;
        const setHook = () =>
          bot.telegram.setWebhook(hookUrl, { secret_token: webhookSecret, drop_pending_updates: false })
            .then(() => console.log('Telegram Bot webhook registered:', hookUrl))
            .catch((err: any) => { console.error('setWebhook failed, retry in 15s:', err?.description || err); setTimeout(setHook, 15000); });
        await bot.telegram.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
        setHook();
      } else {
        // Long-polling with self-healing: a 409 conflict during a deploy overlap
        // used to reject launch() permanently, leaving the bot deaf until the
        // next restart. Now it retries with backoff and drops the stale poll.
        // Clear any webhook first — getUpdates errors out while one is set.
        // Polling (outbound RU->Telegram) is more reliable than webhook on a
        // Russian host, where Telegram->server inbound connections time out.
        await bot.telegram.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
        const launchPolling = () => {
          botService.launch({ dropPendingUpdates: true } as any)
            .then(() => console.log('Telegram Bot launch() resolved (bot stopped)'))
            .catch((err: any) => {
              console.error('Polling launch failed, retry in 15s:', err?.description || err?.message || err);
              setTimeout(launchPolling, 15000);
            });
        };
        console.log('Starting Telegram Bot (long polling, self-healing)...');
        launchPolling();
      }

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
