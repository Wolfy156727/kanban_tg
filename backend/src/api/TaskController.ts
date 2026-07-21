import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { TaskService, CreateTaskSchema, UpdateTaskSchema } from '../services/TaskService';
import { serializeData } from '../utils/serialize';
import { parseSearchQuery } from '../services/SearchParser';
import { z } from 'zod';
import {
  requireWorkspaceMember,
  requireWorkspaceAdmin,
  requireTaskAccess,
  requireBoardAccess,
  requireSubtaskAccess,
  requireAttachmentAccess,
} from './guards';
import { signUploadUrl } from '../utils/uploadSign';

import path from 'path';
import fs from 'fs';

export class TaskController {
  // ... rest of the class ...
  static async getTasks(req: Request, res: Response) {
    try {
      const boardId = req.query.boardId as string | undefined;
      const query = req.query.q as string | undefined;
      const currentUserId = (req as any).user?.id;

      if (!boardId) {
        return res.status(400).json({ error: 'boardId is required' });
      }
      if (!(await requireBoardAccess(req, res, boardId))) return;

      const where: any = {
        isDeleted: false,
        boardId,
      };

      if (query) {
        if (query.startsWith('id:')) {
          where.id = query.slice(3);
        } else {
          const filters = parseSearchQuery(query);
          const andFilters: any[] = [];

          // Text search in title and description
          if (filters.text.length > 0) {
            andFilters.push({
              OR: filters.text.map(t => ({
                OR: [
                  { title: { contains: t, mode: 'insensitive' } },
                  { description: { contains: t, mode: 'insensitive' } }
                ]
              }))
            });
          }

          // Assigned filter
          if (filters.assigned.length > 0) {
            for (const a of filters.assigned) {
              if (a === 'me' && currentUserId) {
                andFilters.push({ assigneeUserId: BigInt(currentUserId) });
              } else if (a.startsWith('@')) {
                andFilters.push({ assignee: { username: a.slice(1) } });
              }
            }
          }

          // Tags filter (AND logic)
          if (filters.tags.length > 0) {
            for (const tag of filters.tags) {
              andFilters.push({
                labels: {
                  some: {
                    label: { name: { contains: tag, mode: 'insensitive' } }
                  }
                }
              });
            }
          }

          // Date filter
          if (filters.date) {
            const now = new Date();
            if (filters.date === 'overdue') {
              andFilters.push({ dueAt: { lt: now } });
            } else if (filters.date === 'today') {
              const startOfDay = new Date();
              startOfDay.setHours(0, 0, 0, 0);
              const endOfDay = new Date();
              endOfDay.setHours(23, 59, 59, 999);
              andFilters.push({ dueAt: { gte: startOfDay, lte: endOfDay } });
            } else if (filters.date === 'week') {
              const nextWeek = new Date();
              nextWeek.setDate(now.getDate() + 7);
              andFilters.push({ dueAt: { lte: nextWeek } });
            } else if (filters.date === 'none') {
              andFilters.push({ dueAt: null });
            }
          }

          // List/Column name filter
          if (filters.listName) {
            andFilters.push({
              column: { name: { contains: filters.listName, mode: 'insensitive' } }
            });
          }

          if (andFilters.length > 0) {
            where.AND = andFilters;
          }
        }
      }

      const tasks = await (prisma.task as any).findMany({
        where,
        select: {
          id: true,
          title: true,
          description: true,
          priority: true,
          dueAt: true,
          columnId: true,
          boardId: true,
          workspaceId: true,
          createdAt: true,
          updatedAt: true,
          assigneeUserId: true,
          authorUserId: true,
          source: true,
          transcript: true,
          reminderAt: true,
          notifyState: true,
          assignee: {
            select: {
              id: true,
              username: true,
              firstName: true
            }
          },
          author: {
            select: {
              id: true,
              username: true,
              firstName: true
            }
          },
          column: {
            select: {
              id: true,
              name: true,
              isDone: true
            }
          },
          labels: {
            select: {
              label: {
                select: {
                  id: true,
                  name: true,
                  color: true
                }
              }
            }
          }
        }
      });
      const serialized = serializeData(tasks);
      res.json(serialized);
    } catch (error) {
      console.error('Failed to fetch tasks:', error);
      res.status(500).json({ error: 'Failed to fetch tasks' });
    }
  }

  static async createTask(req: Request, res: Response) {
    try {
      const validated = CreateTaskSchema.parse(req.body);
      const currentUserId = (req as any).user?.id;

      if (!(await requireWorkspaceMember(req, res, validated.workspaceId))) return;
      const board = await prisma.board.findUnique({ where: { id: validated.boardId } });
      if (!board || board.workspaceId !== validated.workspaceId) {
        return res.status(400).json({ error: 'Board does not belong to the workspace' });
      }
      const column = await prisma.column.findUnique({ where: { id: validated.columnId } });
      if (!column || column.boardId !== validated.boardId) {
        return res.status(400).json({ error: 'Column does not belong to the board' });
      }

      const task = await TaskService.createTask(validated as any, currentUserId ? BigInt(currentUserId) : undefined);
      const serialized = serializeData(task);
      res.status(201).json(serialized);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: 'Validation failed', details: error.issues });
      }
      console.error('Failed to create task:', error);
      res.status(500).json({ error: 'Failed to create task' });
    }
  }

  static async updateTask(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const validated = UpdateTaskSchema.parse(req.body);
      const currentUserId = (req as any).user?.id;

      const existing = await requireTaskAccess(req, res, id);
      if (!existing) return;
      if (validated.columnId) {
        const column = await prisma.column.findUnique({ where: { id: validated.columnId } });
        if (!column || column.boardId !== existing.boardId) {
          return res.status(400).json({ error: 'Column does not belong to the task board' });
        }
      }

      const task = await TaskService.updateTask(id, validated, currentUserId ? BigInt(currentUserId) : undefined);
      const serialized = serializeData(task);
      res.json(serialized);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: 'Validation failed', details: error.issues });
      }
      console.error('Failed to update task:', error);
      res.status(500).json({ error: 'Failed to update task' });
    }
  }

  static async deleteTask(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      if (!(await requireTaskAccess(req, res, id))) return;
      const currentUserId = (req as any).user?.id;
      await TaskService.deleteTask(id, currentUserId ? BigInt(currentUserId) : undefined);
      res.status(204).send();
    } catch (error) {
      console.error('Failed to delete task:', error);
      res.status(500).json({ error: 'Failed to delete task' });
    }
  }

  static async restoreTask(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      if (!(await requireTaskAccess(req, res, id))) return;
      const task = await (prisma.task as any).update({
        where: { id },
        data: { isDeleted: false, deletedAt: null }
      });
      res.json(serializeData(task));
    } catch (error) {
      console.error('Failed to restore task:', error);
      res.status(500).json({ error: 'Failed to restore task' });
    }
  }

  static async permanentDeleteTask(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const task = await requireTaskAccess(req, res, id);
      if (!task) return;
      if (!(await requireWorkspaceAdmin(req, res, task.workspaceId))) return;
      // Only Subtask/Attachment cascade in the schema — remove the rest first,
      // otherwise the delete fails with an FK violation (500) for any task that
      // has a comment/label/reminder/watcher/context/card message.
      await prisma.$transaction([
        prisma.comment.deleteMany({ where: { taskId: id } }),
        prisma.reminder.deleteMany({ where: { taskId: id } }),
        prisma.taskWatcher.deleteMany({ where: { taskId: id } }),
        prisma.taskLabel.deleteMany({ where: { taskId: id } }),
        prisma.taskContext.deleteMany({ where: { taskId: id } }),
        prisma.taskMessage.deleteMany({ where: { taskId: id } }),
        prisma.task.delete({ where: { id } }),
      ]);
      res.status(204).send();
    } catch (error) {
      console.error('Failed to permanently delete task:', error);
      res.status(500).json({ error: 'Failed to permanently delete task' });
    }
  }

  static async unarchiveTask(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      if (!(await requireTaskAccess(req, res, id))) return;
      const task = await (prisma.task as any).update({
        where: { id },
        data: { isArchived: false }
      });
      res.json(serializeData(task));
    } catch (error) {
      console.error('Failed to unarchive task:', error);
      res.status(500).json({ error: 'Failed to unarchive task' });
    }
  }

  static async getTimeline(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireTaskAccess(req, res, id as string))) return;
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string) : 0;

      const logs = await (prisma.auditLog as any).findMany({
        where: { entityType: 'Task', entityId: id },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: { actor: true }
      });

      res.json(serializeData(logs));
    } catch (error) {
      console.error('Failed to fetch timeline:', error);
      res.status(500).json({ error: 'Failed to fetch timeline' });
    }
  }

  static async getComments(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireTaskAccess(req, res, id as string))) return;
      const comments = await (prisma.comment as any).findMany({
        where: { taskId: id },
        orderBy: { createdAt: 'desc' },
        include: { author: true }
      });
      res.json(serializeData(comments));
    } catch (error) {
      console.error('Failed to fetch comments:', error);
      res.status(500).json({ error: 'Failed to fetch comments' });
    }
  }

  static async addComment(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { body } = req.body;
      const currentUserId = (req as any).user?.id;

      if (!body) return res.status(400).json({ error: 'Comment body is required' });
      if (!(await requireTaskAccess(req, res, id as string))) return;

      const comment = await (prisma.comment as any).create({
        data: {
          taskId: id,
          authorUserId: BigInt(currentUserId),
          body
        },
        include: { author: true }
      });

      // Emit domain event for notification
      const task = await (prisma.task as any).findUnique({ where: { id: id as string } });
      if (task) {
        await (prisma.domainEvent as any).create({
          data: {
            workspaceId: task.workspaceId,
            type: 'task.commented',
            payload: { taskId: id, commentId: comment.id, authorUserId: currentUserId?.toString() }
          }
        });

        // Add Audit Log for comment
        await (prisma.auditLog as any).create({
          data: {
            workspaceId: task.workspaceId,
            actorUserId: BigInt(currentUserId),
            entityType: 'Task',
            entityId: id,
            action: 'commented',
            meta: { 
              task_title: task.title,
              comment_body: body.length > 50 ? body.substring(0, 47) + '...' : body
            }
          }
        });
      }

      res.status(201).json(serializeData(comment));
    } catch (error) {
      console.error('Failed to add comment:', error);
      res.status(500).json({ error: 'Failed to add comment' });
    }
  }

  static async getSubtasks(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireTaskAccess(req, res, id as string))) return;
      const subtasks = await (prisma as any).subtask.findMany({
        where: { taskId: id },
        orderBy: { position: 'asc' }
      });
      res.json(serializeData(subtasks));
    } catch (error) {
      console.error('Failed to fetch subtasks:', error);
      res.status(500).json({ error: 'Failed to fetch subtasks' });
    }
  }

  static async createSubtask(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { title, position } = req.body;

      if (!title) return res.status(400).json({ error: 'Title is required' });
      if (!(await requireTaskAccess(req, res, id as string))) return;

      const subtask = await (prisma as any).subtask.create({
        data: {
          taskId: id,
          title,
          position: position || 0,
          isDone: false
        }
      });

      res.status(201).json(serializeData(subtask));
    } catch (error) {
      console.error('Failed to create subtask:', error);
      res.status(500).json({ error: 'Failed to create subtask' });
    }
  }

  static async updateSubtask(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { title, isDone, position } = req.body;

      if (!(await requireSubtaskAccess(req, res, id as string))) return;
      const subtask = await (prisma as any).subtask.update({
        where: { id },
        data: { title, isDone, position }
      });

      res.json(serializeData(subtask));
    } catch (error) {
      console.error('Failed to update subtask:', error);
      res.status(500).json({ error: 'Failed to update subtask' });
    }
  }

  static async deleteSubtask(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireSubtaskAccess(req, res, id as string))) return;
      await (prisma as any).subtask.delete({ where: { id } });
      res.status(204).send();
    } catch (error) {
      console.error('Failed to delete subtask:', error);
      res.status(500).json({ error: 'Failed to delete subtask' });
    }
  }

  static async addAttachment(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const file = req.file;

      if (!file) return res.status(400).json({ error: 'File is required' });

      if (!(await requireTaskAccess(req, res, id as string))) return;

      const attachment = await (prisma.attachment as any).create({
        data: {
          taskId: id,
          name: file.originalname,
          url: `/uploads/${file.filename}`,
          fileType: file.mimetype,
          fileSize: file.size
        }
      });

      res.status(201).json(serializeData({ ...attachment, url: signUploadUrl(attachment.url) }));
    } catch (error) {
      console.error('Failed to add attachment:', error);
      res.status(500).json({ error: 'Failed to add attachment' });
    }
  }

  static async getAttachments(req: Request, res: Response) {
    try {
      const { id } = req.params;
      if (!(await requireTaskAccess(req, res, id as string))) return;
      const attachments = await (prisma as any).attachment.findMany({
        where: { taskId: id },
        orderBy: { createdAt: 'desc' }
      });
      const signed = attachments.map((a: any) => ({ ...a, url: signUploadUrl(a.url) }));
      res.json(serializeData(signed));
    } catch (error) {
      console.error('Failed to fetch attachments:', error);
      res.status(500).json({ error: 'Failed to fetch attachments' });
    }
  }

  static async deleteAttachment(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const attachment = await requireAttachmentAccess(req, res, id as string);
      if (!attachment) return;

      // Delete file from disk
      const filePath = path.join(__dirname, '../../uploads', path.basename(attachment.url));
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      await (prisma.attachment as any).delete({ where: { id } });
      res.status(204).send();
    } catch (error) {
      console.error('Failed to delete attachment:', error);
      res.status(500).json({ error: 'Failed to delete attachment' });
    }
  }

  static async assignLabel(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { labelId } = req.body;

      if (!labelId) return res.status(400).json({ error: 'Label ID is required' });
      const task = await requireTaskAccess(req, res, id as string);
      if (!task) return;
      const label = await prisma.label.findUnique({ where: { id: labelId } });
      if (!label || label.workspaceId !== task.workspaceId) {
        return res.status(400).json({ error: 'Label does not belong to the task workspace' });
      }

      const taskLabel = await (prisma as any).taskLabel.upsert({
        where: { taskId_labelId: { taskId: id, labelId } },
        create: { taskId: id, labelId },
        update: {}
      });

      res.status(201).json(serializeData(taskLabel));
    } catch (error) {
      console.error('Failed to assign label:', error);
      res.status(500).json({ error: 'Failed to assign label' });
    }
  }

  static async unassignLabel(req: Request, res: Response) {
    try {
      const { id, labelId } = req.params;

      if (!(await requireTaskAccess(req, res, id as string))) return;
      await (prisma as any).taskLabel.delete({
        where: { taskId_labelId: { taskId: id, labelId } }
      });

      res.status(204).send();
    } catch (error) {
      console.error('Failed to unassign label:', error);
      res.status(500).json({ error: 'Failed to unassign label' });
    }
  }
}
