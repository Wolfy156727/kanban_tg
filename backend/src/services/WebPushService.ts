import prisma from '../utils/prisma';

// web-push ships without bundled types; load it untyped.
const webpush: any = require('web-push');

let configured = false;

function ensureConfigured(): boolean {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@tg-task.local';
  if (!pub || !priv) return false;
  webpush.setVapidDetails(subject, pub, priv);
  configured = true;
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export class WebPushService {
  static isConfigured(): boolean {
    return ensureConfigured();
  }

  static getPublicKey(): string | null {
    return process.env.VAPID_PUBLIC_KEY || null;
  }

  static async saveSubscription(userId: bigint, sub: any, userAgent?: string) {
    const endpoint = sub?.endpoint;
    const p256dh = sub?.keys?.p256dh;
    const auth = sub?.keys?.auth;
    if (!endpoint || !p256dh || !auth) throw new Error('invalid subscription');
    await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: { userId, endpoint, p256dh, auth, userAgent },
      update: { userId, p256dh, auth, userAgent },
    });
  }

  static async removeSubscription(endpoint: string) {
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }

  static async sendToUser(userId: bigint, payload: PushPayload) {
    if (!ensureConfigured()) return;
    const subs = await prisma.pushSubscription.findMany({ where: { userId } });
    if (subs.length === 0) return;
    const data = JSON.stringify(payload);
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          data
        );
      } catch (err: any) {
        // 404/410 => subscription expired/removed by the browser; clean it up.
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } });
        } else {
          console.error('[WebPush] send failed:', err?.statusCode, err?.message);
        }
      }
    }
  }
}
