import { Request, Response } from 'express';
import { AuthService } from '../services/AuthService';
import { WorkspaceService } from '../services/WorkspaceService';
import { BotAccessService } from '../services/BotAccessService';
import prisma from '../utils/prisma';

export class AuthController {
  static async login(req: Request, res: Response) {
    const { initData } = req.body;
    if (!initData) return res.status(400).json({ error: 'Missing initData' });

    const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    if (!AuthService.validateInitData(initData, botToken)) {
      return res.status(401).json({ error: 'Invalid initData' });
    }

    const userData = AuthService.parseInitData(initData);
    if (!userData) return res.status(400).json({ error: 'Invalid user data in initData' });

    // Access gate: the whole app (not just the bot's voice) is limited to
    // approved users. Unknown ones get 403 and are told to request access via
    // the bot (its /start files the request to the admin).
    if (!(await BotAccessService.isAllowed(userData.id))) {
      return res.status(403).json({ error: 'access_not_granted' });
    }

    // Ensure User exists in DB
    const user = await prisma.user.upsert({
      where: { id: BigInt(userData.id) },
      create: { 
        id: BigInt(userData.id), 
        username: userData.username, 
        firstName: userData.first_name 
      },
      update: { 
        username: userData.username, 
        firstName: userData.first_name 
      }
    });

    // Ensure Personal Workspace & Board exist
    const { workspace, board } = await WorkspaceService.getOrCreatePersonalWorkspace(user.id, user.firstName || undefined);

    const token = AuthService.generateToken({ id: user.id.toString(), username: user.username });
    res.json({ 
      token, 
      user: { id: user.id.toString(), username: user.username, firstName: user.firstName },
      workspaceId: workspace.id,
      boardId: board?.id
    });
  }

  // Bootstrap for a standalone (PWA / browser) session authenticated via a
  // magic-link JWT — mirrors login() but uses the verified token instead of initData.
  static async me(req: Request, res: Response) {
    const userId = (req as any).user?.id;
    if (!userId) return res.status(401).json({ error: 'unauthorized' });

    // Same access gate for the standalone PWA session.
    if (!(await BotAccessService.isAllowed(userId))) {
      return res.status(403).json({ error: 'access_not_granted' });
    }

    const user = await prisma.user.findUnique({ where: { id: BigInt(userId) } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const { workspace, board } = await WorkspaceService.getOrCreatePersonalWorkspace(
      user.id,
      user.firstName || undefined
    );

    res.json({
      user: { id: user.id.toString(), username: user.username, firstName: user.firstName },
      workspaceId: workspace.id,
      boardId: board?.id,
    });
  }
}
