import prisma from '../utils/prisma';

/**
 * Controls who may create tasks via the bot.
 *
 * Two sources, checked in order:
 *   1. BOT_ALLOWLIST env — comma-separated Telegram IDs or "*" (everyone).
 *      Parsed per call, kept as an emergency override.
 *   2. bot_access table — managed by admins from the chat itself:
 *      /allow, /deny and the inline "Разрешить" button on access requests.
 *
 * Admins are listed in BOT_ADMIN_IDS (comma-separated Telegram IDs).
 */
export class BotAccessService {
  private static parseIds(raw: string | undefined): { all: boolean; ids: Set<string> } {
    const value = (raw || '').trim();
    if (value === '*') return { all: true, ids: new Set() };
    const ids = new Set(
      value
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    return { all: false, ids };
  }

  static isAllowedByEnv(telegramId: number | bigint | string): boolean {
    const { all, ids } = this.parseIds(process.env.BOT_ALLOWLIST);
    if (all) return true;
    return ids.has(String(telegramId));
  }

  static isAdmin(telegramId: number | bigint | string): boolean {
    const { ids } = this.parseIds(process.env.BOT_ADMIN_IDS);
    return ids.has(String(telegramId));
  }

  static async isAllowed(telegramId: number | bigint | string): Promise<boolean> {
    if (this.isAllowedByEnv(telegramId) || this.isAdmin(telegramId)) return true;
    const row = await prisma.botAccess.findUnique({ where: { userId: BigInt(telegramId as any) } });
    return row?.status === 'allowed';
  }

  /**
   * Register an access request from a non-allowed user.
   * Returns the resulting state so the caller can pick the right reply and
   * decide whether to ping the admins (only on the first request).
   */
  static async request(user: { id: number | bigint; username?: string | null; firstName?: string | null }):
    Promise<'created' | 'pending' | 'denied'> {
    const userId = BigInt(user.id);
    const existing = await prisma.botAccess.findUnique({ where: { userId } });
    if (existing) {
      if (existing.status === 'denied') return 'denied';
      return 'pending';
    }
    await prisma.botAccess.create({
      data: { userId, status: 'pending', username: user.username ?? undefined, firstName: user.firstName ?? undefined },
    });
    return 'created';
  }

  static async grant(telegramId: number | bigint | string, adminId: number | bigint) {
    const userId = BigInt(telegramId as any);
    await prisma.botAccess.upsert({
      where: { userId },
      create: { userId, status: 'allowed', addedBy: BigInt(adminId) },
      update: { status: 'allowed', addedBy: BigInt(adminId) },
    });
  }

  static async deny(telegramId: number | bigint | string, adminId: number | bigint) {
    const userId = BigInt(telegramId as any);
    await prisma.botAccess.upsert({
      where: { userId },
      create: { userId, status: 'denied', addedBy: BigInt(adminId) },
      update: { status: 'denied', addedBy: BigInt(adminId) },
    });
  }

  static async list() {
    return prisma.botAccess.findMany({ orderBy: { createdAt: 'asc' } });
  }

  /** Whether any allowlist is configured at all (false = bot effectively closed). */
  static isConfigured(): boolean {
    const { all, ids } = this.parseIds(process.env.BOT_ALLOWLIST);
    return all || ids.size > 0;
  }
}
