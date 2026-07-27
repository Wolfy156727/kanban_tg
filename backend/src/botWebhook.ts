import type { Request, Response } from 'express';

/**
 * Shared holder so the Telegram webhook route can be registered as a PUBLIC
 * route inside routes.ts (before authMiddleware), while the actual handler —
 * which needs the bot instance — is wired up later from index.ts.
 * Without this, the webhook POST would hit authMiddleware and get 401.
 */
export const botWebhook: { handler: ((req: Request, res: Response) => void) | null } = {
  handler: null,
};
