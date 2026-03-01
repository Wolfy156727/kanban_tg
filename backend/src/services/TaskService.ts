import { Task } from '@prisma/client';
import prisma from '../utils/prisma';
import { z } from 'zod';

export const CreateTaskSchema = z.object({
  workspaceId: z.string().uuid(),
  boardId: z.string().uuid(),
  columnId: z.string().uuid(),
  title: z.string().min(1).max(500),
  assigneeUserId: z.union([z.bigint(), z.string().transform(v => BigInt(v))]).optional(),
  dueAt: z.union([z.date(), z.string().transform(v => new Date(v))]).optional(),
  priority: z.number().min(1).max(4).optional(),
  description: z.string().optional(),
  recurrence: z.any().optional(),
});

export const UpdateTaskSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  columnId: z.string().uuid().optional(),
  assigneeUserId: z.union([z.bigint(), z.string().transform(v => BigInt(v))]).nullable().optional(),
  dueAt: z.union([z.date(), z.string().transform(v => new Date(v))]).nullable().optional(),
  priority: z.number().min(1).max(4).optional(),
  description: z.string().optional(),
  isArchived: z.boolean().optional(),
  recurrence: z.any().optional(),
});

export class TaskService {
  static async createTask(data: {
    workspaceId: string;
    boardId: string;
    columnId: string;
    title: string;
    assigneeUserId?: bigint;
    dueAt?: Date;
    priority?: number;
    description?: string;
    recurrence?: any;
  }, actorUserId?: bigint) {
    const task = await prisma.task.create({
      data: {
        workspaceId: data.workspaceId,
        boardId: data.boardId,
        columnId: data.columnId,
        title: data.title,
        assigneeUserId: data.assigneeUserId,
        authorUserId: actorUserId,
        dueAt: data.dueAt,
        priority: data.priority || 4,
        description: data.description,
        recurrence: data.recurrence
      },
    });

    // Create Audit Log
    if (actorUserId) {
      await (prisma.auditLog as any).create({
        data: {
          workspaceId: data.workspaceId,
          actorUserId,
          entityType: 'Task',
          entityId: task.id,
          action: 'created',
          meta: { title: task.title }
        }
      });
    }

    // Create Domain Event for card sync
    await prisma.domainEvent.create({
      data: {
        workspaceId: data.workspaceId,
        type: 'task.created',
        payload: { taskId: task.id },
      },
    });

    // Create Reminders if dueAt and assignee exist
    if (task.dueAt && task.assigneeUserId) {
      const now = new Date();
      const due = new Date(task.dueAt);
      const remindersToAdd = [];

      const oneDayBefore = new Date(due.getTime() - 24 * 60 * 60 * 1000);
      if (oneDayBefore > now) {
        remindersToAdd.push({
          taskId: task.id,
          userId: task.assigneeUserId,
          fireAt: oneDayBefore,
          channel: 'dm'
        });
      }

      const oneHourBefore = new Date(due.getTime() - 60 * 60 * 1000);
      if (oneHourBefore > now) {
        remindersToAdd.push({
          taskId: task.id,
          userId: task.assigneeUserId,
          fireAt: oneHourBefore,
          channel: 'dm'
        });
      }

      if (remindersToAdd.length > 0) {
        await prisma.reminder.createMany({
          data: remindersToAdd
        });
      }
    }

    return task;
  }

  static async updateTask(taskId: string, data: any, actorUserId?: bigint) {
    const oldTask = await prisma.task.findUnique({ 
      where: { id: taskId },
      include: { column: true, assignee: true }
    });
    if (!oldTask) throw new Error('Task not found');

    const task = await prisma.task.update({
      where: { id: taskId },
      data: {
        ...data,
        version: { increment: 1 },
      },
      include: { column: true, assignee: true }
    }) as any;

    // Create Audit Log for specific changes
    if (actorUserId) {
      const auditPromises: any[] = [];
      
      if (data.columnId && data.columnId !== oldTask.columnId) {
        auditPromises.push((prisma.auditLog as any).create({
          data: {
            workspaceId: task.workspaceId,
            actorUserId,
            entityType: 'Task',
            entityId: task.id,
            action: 'status_changed',
            meta: { 
              task_title: task.title,
              old_column_id: oldTask.columnId, 
              old_column_name: oldTask.column.name,
              new_column_id: task.columnId,
              new_column_name: task.column.name
            }
          }
        }));
        // Emit domain event for notification
        auditPromises.push(prisma.domainEvent.create({
          data: {
            workspaceId: task.workspaceId,
            type: 'task.status_changed',
            payload: { taskId: task.id, oldColumnId: oldTask.columnId, newColumnId: task.columnId, actorUserId: actorUserId.toString() }
          }
        }));
      }

      if (data.assigneeUserId !== undefined && data.assigneeUserId !== oldTask.assigneeUserId) {
        auditPromises.push((prisma.auditLog as any).create({
          data: {
            workspaceId: task.workspaceId,
            actorUserId,
            entityType: 'Task',
            entityId: task.id,
            action: data.assigneeUserId ? 'assigned' : 'unassigned',
            meta: { 
              task_title: task.title,
              assignee_user_id: data.assigneeUserId?.toString(),
              assignee_username: task.assignee?.username
            }
          }
        }));
        // Emit domain event for notification
        auditPromises.push(prisma.domainEvent.create({
          data: {
            workspaceId: task.workspaceId,
            type: data.assigneeUserId ? 'task.assigned' : 'task.unassigned',
            payload: { taskId: task.id, assigneeUserId: data.assigneeUserId?.toString(), actorUserId: actorUserId.toString() }
          }
        }));
      }

      if (data.dueAt !== undefined && data.dueAt?.toString() !== oldTask.dueAt?.toString()) {
        auditPromises.push((prisma.auditLog as any).create({
          data: {
            workspaceId: task.workspaceId,
            actorUserId,
            entityType: 'Task',
            entityId: task.id,
            action: data.dueAt ? 'due_changed' : 'due_removed',
            meta: { 
              task_title: task.title,
              old_due_at: oldTask.dueAt,
              new_due_at: task.dueAt
            }
          }
        }));
      }

      if (data.priority !== undefined && data.priority !== oldTask.priority) {
        auditPromises.push((prisma.auditLog as any).create({
          data: {
            workspaceId: task.workspaceId,
            actorUserId,
            entityType: 'Task',
            entityId: task.id,
            action: 'priority_changed',
            meta: { 
              task_title: task.title,
              old_priority: oldTask.priority,
              new_priority: task.priority
            }
          }
        }));
      }

      if (data.isArchived === true && !oldTask.isArchived) {
        auditPromises.push((prisma.auditLog as any).create({
          data: {
            workspaceId: task.workspaceId,
            actorUserId,
            entityType: 'Task',
            entityId: task.id,
            action: 'archived'
          }
        }));
      }

      if (data.isArchived === false && oldTask.isArchived) {
        auditPromises.push((prisma.auditLog as any).create({
          data: {
            workspaceId: task.workspaceId,
            actorUserId,
            entityType: 'Task',
            entityId: task.id,
            action: 'unarchived'
          }
        }));
      }

      if (auditPromises.length > 0) await Promise.all(auditPromises);
    }

    // Manage Reminders if dueAt changed
    if (data.dueAt !== undefined || (data.assigneeUserId !== undefined && task.dueAt)) {
      await prisma.reminder.deleteMany({
        where: { taskId, state: 'pending' }
      });

      if (task.dueAt && task.assigneeUserId && !task.isArchived && !task.isDeleted) {
        const now = new Date();
        const due = new Date(task.dueAt);
        const remindersToAdd = [];

        // 24 hours before
        const oneDayBefore = new Date(due.getTime() - 24 * 60 * 60 * 1000);
        if (oneDayBefore > now) {
          remindersToAdd.push({
            taskId,
            userId: task.assigneeUserId,
            fireAt: oneDayBefore,
            channel: 'dm'
          });
        }

        // 1 hour before
        const oneHourBefore = new Date(due.getTime() - 60 * 60 * 1000);
        if (oneHourBefore > now) {
          remindersToAdd.push({
            taskId,
            userId: task.assigneeUserId,
            fireAt: oneHourBefore,
            channel: 'dm'
          });
        }

        if (remindersToAdd.length > 0) {
          await prisma.reminder.createMany({
            data: remindersToAdd
          });
        }
      }
    }

    // Create Domain Event for card sync
    await prisma.domainEvent.create({
      data: {
        workspaceId: task.workspaceId,
        type: 'task.updated',
        payload: { taskId: task.id },
      },
    });

    // Recurrence logic: if task is moved to a DONE column and has recurrence
    if (task.column.isDone && !oldTask.column.isDone && task.recurrence) {
      const recurrence = task.recurrence as { type: string };
      let nextDue = task.dueAt ? new Date(task.dueAt) : new Date();
      
      if (recurrence.type === 'daily') nextDue.setDate(nextDue.getDate() + 1);
      else if (recurrence.type === 'weekly') nextDue.setDate(nextDue.getDate() + 7);
      else if (recurrence.type === 'monthly') nextDue.setMonth(nextDue.getMonth() + 1);

      const firstColumn = await prisma.column.findFirst({
        where: { boardId: task.boardId, isDeleted: false },
        orderBy: { position: 'asc' }
      });

      if (firstColumn) {
        await TaskService.createTask({
          workspaceId: task.workspaceId,
          boardId: task.boardId,
          columnId: firstColumn.id,
          title: task.title,
          assigneeUserId: task.assigneeUserId || undefined,
          dueAt: nextDue,
          priority: task.priority,
          description: task.description || undefined,
          recurrence: task.recurrence
        }, actorUserId);
      }
    }

    return task;
  }

  static async deleteTask(taskId: string) {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) return null;

    await prisma.task.delete({ where: { id: taskId } });

    // Create Domain Event for card sync
    await prisma.domainEvent.create({
      data: {
        workspaceId: task.workspaceId,
        type: 'task.deleted',
        payload: { taskId: task.id },
      },
    });

    return task;
  }
}
