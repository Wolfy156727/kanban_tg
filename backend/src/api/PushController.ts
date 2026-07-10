import { Request, Response } from 'express';
import { WebPushService } from '../services/WebPushService';

export class PushController {
  static getVapidKey(req: Request, res: Response) {
    const key = WebPushService.getPublicKey();
    if (!key) return res.status(503).json({ error: 'Push notifications are not configured' });
    res.json({ publicKey: key });
  }

  static async subscribe(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ error: 'unauthorized' });
      const subscription = req.body?.subscription || req.body;
      await WebPushService.saveSubscription(BigInt(userId), subscription, req.headers['user-agent']);
      res.status(201).json({ ok: true });
    } catch (err) {
      console.error('push subscribe failed:', err);
      res.status(400).json({ error: 'invalid subscription' });
    }
  }

  static async unsubscribe(req: Request, res: Response) {
    try {
      const endpoint = req.body?.endpoint;
      if (endpoint) await WebPushService.removeSubscription(endpoint);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: 'failed' });
    }
  }
}
