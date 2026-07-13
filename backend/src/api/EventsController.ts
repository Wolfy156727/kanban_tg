import { Request, Response } from 'express';
import { AuthService } from '../services/AuthService';
import { getMembership } from './guards';
import { BoardEvents } from '../services/BoardEvents';
import prisma from '../utils/prisma';

/**
 * Server-Sent Events stream of board changes.
 * EventSource can't set headers, so the JWT arrives as ?token= — validated
 * the same way as the Authorization header.
 */
export class EventsController {
  static async stream(req: Request, res: Response) {
    const token = String(req.query.token || '');
    const boardId = String(req.query.boardId || '');
    const decoded = token ? AuthService.verifyToken(token) : null;
    if (!decoded?.id) return res.status(401).json({ error: 'Unauthorized' });
    if (!boardId) return res.status(400).json({ error: 'boardId is required' });

    const board = await prisma.board.findUnique({ where: { id: boardId } });
    if (!board) return res.status(404).json({ error: 'Board not found' });
    const member = await getMembership(BigInt(decoded.id), board.workspaceId);
    if (!member) return res.status(403).json({ error: 'Not a member of this workspace' });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // tell nginx not to buffer the stream
    });
    res.write('retry: 3000\n\n');

    const send = (e: any) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const unsubscribe = BoardEvents.subscribe(boardId, send);

    // Keep-alive comment every 25s so proxies don't drop the idle connection.
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);

    req.on('close', () => {
      clearInterval(ping);
      unsubscribe();
    });
  }
}
