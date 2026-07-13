import prisma from '../utils/prisma';
import { BotAccessService } from './BotAccessService';

/**
 * Plans and voice-usage limits. Voice tasks cost real Mistral credits, so the
 * free plan gets a daily allowance; Pro (paid with Telegram Stars) is
 * unlimited. Admins are always unlimited.
 *
 * Env:
 *   VOICE_FREE_DAILY  free voice tasks per day (default 10, 0 = unlimited)
 *   PRO_PRICE_STARS   monthly price in Telegram Stars (default 100)
 */
export class PlanService {
  static freeDaily(): number {
    const n = parseInt(process.env.VOICE_FREE_DAILY || '10', 10);
    return Number.isFinite(n) ? n : 10;
  }

  static proPriceStars(): number {
    const n = parseInt(process.env.PRO_PRICE_STARS || '100', 10);
    return Number.isFinite(n) && n > 0 ? n : 100;
  }

  static async isPro(userId: bigint): Promise<boolean> {
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: { plan: true, planUntil: true },
    });
    return u?.plan === 'pro' && !!u.planUntil && u.planUntil > new Date();
  }

  /**
   * Check the daily voice quota and consume one unit when allowed.
   * limit === -1 means unlimited.
   */
  static async consumeVoice(userId: bigint, tz: string): Promise<{ allowed: boolean; used: number; limit: number }> {
    const limit = this.freeDaily();
    if (limit === 0 || BotAccessService.isAdmin(userId) || (await this.isPro(userId))) {
      return { allowed: true, used: 0, limit: -1 };
    }

    const today = new Date().toLocaleString('sv-SE', { timeZone: tz }).slice(0, 10);
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: { voiceDate: true, voiceCount: true },
    });
    const used = u?.voiceDate === today ? (u.voiceCount || 0) : 0;
    if (used >= limit) return { allowed: false, used, limit };

    await prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, voiceDate: today, voiceCount: 1 },
      update: { voiceDate: today, voiceCount: used + 1 },
    });
    return { allowed: true, used: used + 1, limit };
  }

  /** Extend Pro from max(now, current expiry). */
  static async activatePro(userId: bigint, days = 30) {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { planUntil: true } });
    const base = u?.planUntil && u.planUntil > new Date() ? u.planUntil : new Date();
    const planUntil = new Date(base.getTime() + days * 24 * 3600_000);
    await prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, plan: 'pro', planUntil },
      update: { plan: 'pro', planUntil },
    });
    return planUntil;
  }
}
