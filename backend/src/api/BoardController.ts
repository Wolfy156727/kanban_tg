import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { serializeData } from '../utils/serialize';
import { TrelloImporter, ImportConfig } from '../services/Importer';
import { requireBoardAccess, requireColumnAccess, requireWorkspaceMember } from './guards';

export class BoardController {
  static async getBoard(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      if (!(await requireBoardAccess(req, res, id))) return;
      const board = await (prisma.board as any).findUnique({
        where: { id },
        include: {
          columns: {
            where: { isDeleted: false },
            orderBy: { position: 'asc' }
          }
        }
      });

      if (!board) {
        return res.status(404).json({ error: 'Board not found' });
      }

      const serialized = serializeData(board);

      res.json(serialized);
    } catch (error) {
      console.error('Failed to fetch board:', error);
      res.status(500).json({ error: 'Failed to fetch board' });
    }
  }

  static async updateBoard(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const { name, color, voiceColumnId } = req.body;

      if (!(await requireBoardAccess(req, res, id))) return;
      const updateData: any = {};
      if (name !== undefined) updateData.name = name;
      if (color !== undefined) updateData.color = color;
      if (voiceColumnId !== undefined) {
        if (voiceColumnId === null) {
          updateData.voiceColumnId = null;
        } else {
          const column = await (prisma.column as any).findUnique({ where: { id: voiceColumnId } });
          if (!column || column.boardId !== id || column.isDeleted) {
            return res.status(400).json({ error: 'voiceColumnId must be a column of this board' });
          }
          updateData.voiceColumnId = voiceColumnId;
        }
      }

      const board = await (prisma.board as any).update({
        where: { id },
        data: updateData
      });

      res.json(serializeData(board));
    } catch (error) {
      console.error('Failed to update board:', error);
      res.status(500).json({ error: 'Failed to update board' });
    }
  }

  static async getTrash(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireBoardAccess(req, res, id as string))) return;
      const [tasks, columns] = await Promise.all([
        (prisma.task as any).findMany({
          where: { boardId: id, isDeleted: true },
          include: { column: true }
        }),
        (prisma.column as any).findMany({
          where: { boardId: id, isDeleted: true }
        })
      ]);

      res.json(serializeData({ tasks, columns }));
    } catch (error) {
      console.error('Failed to fetch trash:', error);
      res.status(500).json({ error: 'Failed to fetch trash' });
    }
  }

  static async getArchive(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireBoardAccess(req, res, id as string))) return;

      // Pagination: ?limit=10|20|50|100 (&offset=N). limit=all (or absent)
      // returns everything, keeping older clients working.
      const rawLimit = String(req.query.limit ?? 'all');
      const limit = rawLimit === 'all' ? undefined : Math.max(1, Math.min(parseInt(rawLimit, 10) || 20, 500));
      const offset = Math.max(0, parseInt(String(req.query.offset ?? '0'), 10) || 0);

      const where = { boardId: id, isArchived: true, isDeleted: false };
      const [tasks, total] = await Promise.all([
        (prisma.task as any).findMany({
          where,
          include: { column: true, assignee: { select: { id: true, username: true, firstName: true } } },
          orderBy: { updatedAt: 'desc' },
          ...(limit !== undefined ? { take: limit, skip: offset } : {}),
        }),
        (prisma.task as any).count({ where }),
      ]);

      res.json(serializeData({ tasks, total }));
    } catch (error) {
      console.error('Failed to fetch archive:', error);
      res.status(500).json({ error: 'Failed to fetch archive' });
    }
  }

  static async restoreColumn(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireColumnAccess(req, res, id as string))) return;
      const column = await (prisma.column as any).update({
        where: { id },
        data: { isDeleted: false, deletedAt: null }
      });
      res.json(serializeData(column));
    } catch (error) {
      console.error('Failed to restore column:', error);
      res.status(500).json({ error: 'Failed to restore column' });
    }
  }

  static async createColumn(req: Request, res: Response) {
    try {
      const boardId = req.params.boardId as string;
      const { name } = req.body;

      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Column name is required' });
      }
      if (!(await requireBoardAccess(req, res, boardId))) return;
      // Get last position
      const lastColumn = await (prisma.column as any).findFirst({
        where: { boardId },
        orderBy: { position: 'desc' }
      });

      const column = await (prisma.column as any).create({
        data: {
          boardId,
          name,
          position: (lastColumn?.position || 0) + 1,
          isDone: false
        }
      });

      res.status(201).json(serializeData(column));
    } catch (error) {
      console.error('Failed to create column:', error);
      res.status(500).json({ error: 'Failed to create column' });
    }
  }

  static async deleteColumn(req: Request, res: Response) {
    try {
      const { id } = req.params;

      if (!(await requireColumnAccess(req, res, id as string))) return;
      // Check if column has any non-deleted tasks
      const taskCount = await (prisma.task as any).count({
        where: { columnId: id, isDeleted: false }
      });

      if (taskCount > 0) {
        return res.status(400).json({ error: 'Cannot delete column with tasks' });
      }

      await (prisma.column as any).update({
        where: { id },
        data: { isDeleted: true, deletedAt: new Date() }
      });

      res.status(204).send();
    } catch (error) {
      console.error('Failed to delete column:', error);
      res.status(500).json({ error: 'Failed to delete column' });
    }
  }

  static async importTrello(req: Request, res: Response) {
    try {
      const workspaceId = req.params.workspaceId as string;
      const { trelloData, config } = req.body;
      const currentUserId = (req as any).user?.id;

      if (!(await requireWorkspaceMember(req, res, workspaceId))) return;

      const importConfig: ImportConfig = {
        workspaceId,
        boardColor: config.boardColor || '#2563EB',
        ownerUserId: BigInt(currentUserId),
        uidRelation: config.uidRelation || {},
        importArchived: config.importArchived || false,
        importComments: config.importComments || false
      };

      const importer = new TrelloImporter(importConfig);
      const board = await importer.importFromJson(trelloData);

      res.status(201).json(serializeData(board));
    } catch (error) {
      console.error('Failed to import Trello board:', error);
      res.status(500).json({ error: 'Failed to import Trello board' });
    }
  }
}
