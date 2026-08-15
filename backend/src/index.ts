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
// nginx is the only front door (it proxies to 127.0.0.1:PORT). Binding the app
// to 0.0.0.0 also published the API on the public IP over plain HTTP, with no
// TLS and bypassing the nginx config — internet scanners were already hitting
// it. Loopback by default; override with BIND_HOST if a box ever needs more.
const BIND_HOST = process.env.BIND_HOST || '127.0.0.1';

// Long-polling with self-healing: a 409 conflict during a deploy overlap used
// to reject launch() permanently, leaving the bot deaf until the next restart.
// Now it retries with backoff and drops the stale poll. Clear any webhook first
// — getUpdates errors out while one is set. Polling (outbound RU->Telegram) is
// more reliable than webhook on a Russian host, where Telegram->server inbound
// connections time out.
let pollingStarted = false;
async function startPolling(reason: string) {
  if (pollingStarted) return;
  pollingStarted = true;
  await bot.telegram.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
  const launchPolling = () => {
    botService.launch({ dropPendingUpdates: true } as any)
      .then(() => console.log('Telegram Bot launch() resolved (bot stopped)'))
      .catch((err: any) => {
        console.error('Polling launch failed, retry in 15s:', err?.description || err?.message || err);
        setTimeout(launchPolling, 15000);
      });
  };
  console.log(`Starting Telegram Bot (long polling, self-healing) — ${reason}`);
  launchPolling();
}

/**
 * A webhook that Telegram cannot reach fails *silently*: the process stays
 * healthy, the logs stay quiet, and the bot is simply deaf — nothing on this
 * side would ever say so. Report Telegram's own view of delivery every 5 min so
 * the failure is at least visible in the log.
 *
 * Deliberately does NOT switch modes on its own. Delivery errors here are
 * usually one-off blips on the RU route that Telegram retries through, and
 * flipping a working webhook into polling would be the bigger outage.
 */
function watchWebhookHealth() {
  // Every 5 minutes was too eager: when the path to Telegram is failing, each
  // check burns two doomed calls, competing for the few connections that do
  // get through — button taps lose that race. Half-hourly is plenty to notice
  // a webhook that has gone dead.
  const CHECK_EVERY_MS = 30 * 60_000;
  const ERROR_WINDOW_S = 15 * 60; // a delivery error this recent means it's failing now
  const MAX_PENDING = 20;

  const check = async () => {
    if (pollingStarted) return;
    try {
      const info: any = await bot.telegram.getWebhookInfo();
      const errAgeS = info.last_error_date ? Date.now() / 1000 - info.last_error_date : Infinity;
      if (errAgeS < ERROR_WINDOW_S || (info.pending_update_count || 0) > MAX_PENDING) {
        console.error(
          `[webhook] Telegram reports trouble — pending=${info.pending_update_count}, ` +
          `last_error="${info.last_error_message}" (${Math.round(errAgeS)}s ago). ` +
          'If this repeats, switch BOT_MODE off webhook and restart to use polling.'
        );
      }
    } catch (err: any) {
      console.error('[webhook] getWebhookInfo failed:', err?.description || err?.message || err);
    }
  };

  setTimeout(check, 60_000); // first check a minute after startup
  setInterval(check, CHECK_EVERY_MS);
}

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
        watchWebhookHealth();
      } else {
        await startPolling('BOT_MODE is not webhook');
      }

      syncWorker.start();
      reminderWorker.start();
    } else {
      console.warn('TELEGRAM_BOT_TOKEN not set, bot not started');
    }

    // Start Express Server
    app.listen(Number(PORT), BIND_HOST, () => {
      console.log(`Server v1.0.2 is running on http://${BIND_HOST}:${PORT}`);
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
