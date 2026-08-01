import { Task } from '@prisma/client';
import prisma from '../utils/prisma';
import { z } from 'zod';
import { AuditService } from './AuditService';
import { BoardEvents } from './BoardEvents';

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
  // Voice / Telegram bot origin metadata
  source: z.string().optional(),
  transcript: z.string().optional(),
  reminderAt: z.union([z.date(), z.string().transform(v => new Date(v))]).nullable().optional(),
  notifyState: z.any().optional(),
  agentMeta: z.any().optional(),
});

export const UpdateTaskSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  columnId: z.string().uuid().optional(),
  assigneeUserId: z.union([z.bigint(), z.string().transform(v => BigInt(v))]).nullable().optional(),
  dueAt: z.union([z.date(), z.string().transform(v => new Date(v))]).nullable().optional(),
  reminderAt: z.union([z.date(), z.string().transform(v => new Date(v))]).nullable().optional(),
  priority: z.number().min(1).max(4).optional(),
  description: z.string().optional(),
  isArchived: z.boolean().optional(),
  recurrence: z.any().optional(),
});

export class TaskService {
  private static async syncReminders(
    taskId: string,
    dueAt: Date | null,
    assigneeUserId: bigint | null,
    isArchivedOrDeleted: boolean,
    explicitReminderAt?: Date | null
  ) {
    await prisma.reminder.deleteMany({
      where: { taskId, state: 'pending' }
    });

    if (assigneeUserId && !isArchivedOrDeleted) {
      const now = new Date();
      const remindersToAdd: { taskId: string; userId: bigint; fireAt: Date; channel: 'dm' }[] = [];

      // Explicit reminder time requested by the user (e.g. dictated by voice).
      const hasExplicit = explicitReminderAt && new Date(explicitReminderAt) > now;
      if (hasExplicit) {
        remindersToAdd.push({ taskId, userId: assigneeUserId, fireAt: new Date(explicitReminderAt!), channel: 'dm' });
      }

      // One default reminder derived from the deadline: DEFAULT_REMINDER_MINUTES
      // before it (60 by default). No more 24h-before spam. Skipped when the
      // user already set an explicit reminder, or when the deadline is a bare
      // date with no clock time (a "tomorrow" task must not ping tonight).
      if (dueAt && !hasExplicit) {
        const due = new Date(dueAt);
        const hasClockTime = due.getUTCHours() !== 0 || due.getUTCMinutes() !== 0;
        if (hasClockTime) {
          const mins = parseInt(process.env.DEFAULT_REMINDER_MINUTES || '60', 10) || 60;
          const before = new Date(due.getTime() - mins * 60 * 1000);
          if (before > now) {
            remindersToAdd.push({ taskId, userId: assigneeUserId, fireAt: before, channel: 'dm' });
          }
        }
      }

      if (remindersToAdd.length > 0) {
        await prisma.reminder.createMany({ data: remindersToAdd });
      }
    }
  }

  static async createTask(data: any, actorUserId?: bigint) {
    const task = await prisma.task.create({
      data: {
        workspaceId: data.workspaceId,
        boardId: data.boardId,
        columnId: data.columnId,
        title: data.title,
        assigneeUserId: data.assigneeUserId,
        authorUserId: data.authorUserId ?? actorUserId,
        dueAt: data.dueAt,
        priority: data.priority || 4,
        description: data.description,
        recurrence: data.recurrence,
        source: data.source,
        transcript: data.transcript,
        reminderAt: data.reminderAt,
        notifyState: data.notifyState,
        agentMeta: data.agentMeta,
      },
    });

    if (actorUserId) {
      await AuditService.log(data.workspaceId, actorUserId, 'Task', task.id, 'created', {
        title: task.title,
        source: task.source || undefined,
      });
    }

    await AuditService.emitEvent(data.workspaceId, 'task.created', { taskId: task.id });
    BoardEvents.publish(task.boardId, { type: 'task.created', taskId: task.id });

    await this.syncReminders(task.id, task.dueAt, task.assigneeUserId, false, task.reminderAt);

    return task;
  }

  static async updateTask(taskId: string, data: any, actorUserId?: bigint) {
    const oldTask = await prisma.task.findUnique({
      where: { id: taskId },
      include: { column: true, assignee: true }
    });
    if (!oldTask) throw new Error('Task not found');

    // Track when the task enters/leaves a done column — auto-archive runs
    // one week after completedAt.
    if (data.columnId && data.columnId !== oldTask.columnId) {
      const newColumn = await prisma.column.findUnique({ where: { id: data.columnId } });
      if (newColumn) {
        if (newColumn.isDone && !oldTask.column.isDone) data.completedAt = new Date();
        else if (!newColumn.isDone) data.completedAt = null;
      }
    }

    // Rescheduling the deadline resets the "возможно вы забыли?" nudges, so a
    // task moved to a new time can nudge again once it's overdue anew.
    if (data.dueAt !== undefined && +new Date(data.dueAt ?? 0) !== +new Date(oldTask.dueAt ?? 0)) {
      data.overdueNudgeCount = 0;
      data.overdueNotifiedAt = null;

      // Moving the deadline moves its reminder with it: shift the explicit
      // reminderAt by the same delta (unless the caller sets a new reminder).
      // So "перенести на завтра" also moves "напомни в 14:00" to tomorrow 14:00
      // instead of leaving it at the old, now-passed time.
      if (data.reminderAt === undefined && oldTask.reminderAt && oldTask.dueAt && data.dueAt) {
        const delta = +new Date(data.dueAt) - +new Date(oldTask.dueAt);
        if (delta !== 0) data.reminderAt = new Date(new Date(oldTask.reminderAt).getTime() + delta);
      }
    }

    const task = await prisma.task.update({
      where: { id: taskId },
      data: {
        ...data,
        version: { increment: 1 },
      },
      include: { column: true, assignee: true }
    }) as any;

    if (actorUserId) {
      if (data.columnId && data.columnId !== oldTask.columnId) {
        await AuditService.log(task.workspaceId, actorUserId, 'Task', task.id, 'status_changed', { 
          task_title: task.title,
          old_column_id: oldTask.columnId, 
          old_column_name: oldTask.column.name,
          new_column_id: task.columnId,
          new_column_name: task.column.name
        });
        await AuditService.emitEvent(task.workspaceId, 'task.status_changed', { 
          taskId: task.id, oldColumnId: oldTask.columnId, newColumnId: task.columnId, actorUserId: actorUserId.toString() 
        });
      }

      if (data.assigneeUserId !== undefined && data.assigneeUserId !== oldTask.assigneeUserId) {
        await AuditService.log(task.workspaceId, actorUserId, 'Task', task.id, data.assigneeUserId ? 'assigned' : 'unassigned', { 
          task_title: task.title,
          assignee_user_id: data.assigneeUserId?.toString(),
          assignee_username: task.assignee?.username
        });
        await AuditService.emitEvent(task.workspaceId, data.assigneeUserId ? 'task.assigned' : 'task.unassigned', { 
          taskId: task.id, assigneeUserId: data.assigneeUserId?.toString(), actorUserId: actorUserId.toString() 
        });
      }

      // Other audit logs (dueAt, priority, archived) would follow the same pattern...
      // Simplified for now but using the AuditService.
    }

    if (data.dueAt !== undefined || data.assigneeUserId !== undefined || data.reminderAt !== undefined) {
      await this.syncReminders(task.id, task.dueAt, task.assigneeUserId, task.isArchived || task.isDeleted, task.reminderAt);
    }

    await AuditService.emitEvent(task.workspaceId, 'task.updated', { taskId: task.id });
    BoardEvents.publish(task.boardId, { type: 'task.updated', taskId: task.id });

    // Recurrence logic...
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
        await this.createTask({
          workspaceId: task.workspaceId, boardId: task.boardId, columnId: firstColumn.id,
          title: task.title, assigneeUserId: task.assigneeUserId || undefined,
          dueAt: nextDue, priority: task.priority, description: task.description || undefined,
          recurrence: task.recurrence
        }, actorUserId);
      }
    }

    return task;
  }

  static async deleteTask(taskId: string, actorUserId?: bigint) {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) return null;

    await prisma.task.update({ where: { id: taskId }, data: { isDeleted: true, deletedAt: new Date() } });
    // Stop pending reminders — otherwise the worker pings about a deleted task.
    await prisma.reminder.deleteMany({ where: { taskId, state: 'pending' } });
    await AuditService.emitEvent(task.workspaceId, 'task.deleted', {
      taskId: task.id,
      actorUserId: actorUserId?.toString(),
    });
    BoardEvents.publish(task.boardId, { type: 'task.deleted', taskId: task.id });
    return task;
  }
}
