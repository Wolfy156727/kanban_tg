/**
 * Controls which Telegram users are allowed to create tasks via the bot.
 *
 * Source of truth is the BOT_ALLOWLIST env var: a comma-separated list of
 * Telegram user IDs. The special value "*" allows everyone (useful for an open
 * test phase). An empty/unset list blocks everyone except where overridden.
 *
 * Parsing happens on each call so the allowlist can be updated by editing .env
 * and restarting the process — no rebuild required.
 */
export class BotAccessService {
  private static parseList(): { all: boolean; ids: Set<string> } {
    const raw = (process.env.BOT_ALLOWLIST || '').trim();
    if (raw === '*') return { all: true, ids: new Set() };
    const ids = new Set(
      raw
        .split(/[,;\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    return { all: false, ids };
  }

  static isAllowed(telegramId: number | bigint | string): boolean {
    const { all, ids } = this.parseList();
    if (all) return true;
    return ids.has(String(telegramId));
  }

  /** Whether any allowlist is configured at all (false = bot effectively closed). */
  static isConfigured(): boolean {
    const { all, ids } = this.parseList();
    return all || ids.size > 0;
  }
}
