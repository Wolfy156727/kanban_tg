import prisma from '../utils/prisma';
import { TaskService } from './TaskService';
import { WorkspaceService } from './WorkspaceService';
import { AuditService } from './AuditService';
import type { AgentResult } from './MistralService';
import { parseLocalDateTime, DEFAULT_TZ } from '../utils/tz';

export interface BotUser {
  id: number | bigint;
  username?: string | null;
  firstName?: string | null;
}

export interface CreatedVoiceTask {
  task: any;
  workspaceId: string;
  boardId: string;
}

/**
 * Turns a structured Mistral agent result into a real card on the user's board.
 * Stage 1 scope: personal tasks only — the assignee is always the author.
 * A delegation ("поставь Ивану …") is still captured (the intended assignee is
 * preserved in the description) but the task is owned by the author for now.
 */
export class VoiceTaskService {
  /** Agent's "YYYY-MM-DD HH:MM" interpreted in the author's timezone. */
  static parseLocalDateTime(value?: string | null, tz: string = DEFAULT_TZ): Date | null {
    return parseLocalDateTime(value, tz);
  }

  static mapPriority(priority?: string | null): number {
    const p = (priority || '').toLowerCase();
    if (p.includes('сроч')) return 1;
    if (p.includes('выс') || p.includes('high')) return 2;
    if (p.includes('низ') || p.includes('low')) return 4;
    return 3; // обычная
  }

  static buildDescription(agent: AgentResult, ownedByAuthor: boolean): string {
    const lines: string[] = [];
    if (agent.task_description) lines.push(agent.task_description);

    // If the dictation delegated to someone else but we can't resolve them yet,
    // keep the intent visible instead of silently dropping it.
    if (!ownedByAuthor && agent.assignee_name) {
      lines.push(`\n👤 Поручение для: ${agent.assignee_name}`);
    }

    const e = agent.detected_entities;
    if (e) {
      const extra: string[] = [];
      if (e.clients?.length) extra.push(`Клиент: ${e.clients.join(', ')}`);
      if (e.companies?.length) extra.push(`Компания: ${e.companies.join(', ')}`);
      if (e.addresses?.length) extra.push(`Адрес/объект: ${e.addresses.join(', ')}`);
      if (e.objects?.length) extra.push(`Объект: ${e.objects.join(', ')}`);
      if (e.phones?.length) extra.push(`Телефон: ${e.phones.join(', ')}`);
      if (extra.length) lines.push('\n' + extra.join('\n'));
    }
    return lines.join('\n').trim();
  }

  /**
   * Creates a task on the board bound to the given chat. The chat is normally
   * the user's private chat with the bot (chatId === userId in Telegram DMs).
   */
  static async createTaskFromAgent(
    agent: AgentResult,
    user: BotUser,
    chatId: number | bigint,
    transcript: string,
    tz: string = DEFAULT_TZ
  ): Promise<CreatedVoiceTask> {
    const userId = BigInt(user.id);
    const chatBig = BigInt(chatId);

    // 1. Workspace + board bound to this chat.
    const workspace = await WorkspaceService.getOrCreateWorkspaceForChat(
      chatBig,
      userId,
      user.firstName ? `${user.firstName}` : undefined
    );
    const board = (await WorkspaceService.getPrimaryBoardForChat(chatBig)) as any;
    if (!board || !board.columns || !board.columns[0]) {
      throw new Error('Board for chat is not configured');
    }

    // Column choice:
    //  1. Explicitly named column in the voice message («помести в Маркетинг»).
    //  2. Board's configured voiceColumnId, if set.
    //  3. «Запланировано» — the physical home of every task; the board's
    //     virtual «Сегодня»/«Просрочено» lift tasks out of it by due date.
    const columns = board.columns as { id: string; name: string; isDone: boolean }[];
    const norm = (s: string) => s.toLowerCase().trim();
    const named = agent.target_column
      ? columns.find((c) => !c.isDone && (
          norm(c.name) === norm(agent.target_column!) ||
          norm(c.name).includes(norm(agent.target_column!)) ||
          norm(agent.target_column!).includes(norm(c.name))
        ))
      : null;
    const targetColumn =
      named ||
      (board.voiceColumnId && columns.find((c) => c.id === board.voiceColumnId)) ||
      columns.find((c) => !c.isDone && /заплан|todo|backlog/i.test(c.name)) ||
      columns.find((c) => !c.isDone) ||
      columns[0];

    // 2. Ensure the author user exists / is up to date.
    await prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, username: user.username ?? undefined, firstName: user.firstName ?? undefined },
      update: { username: user.username ?? undefined, firstName: user.firstName ?? undefined },
    });

    // 3. Stage 1: personal ownership. Assignee = author.
    const ownedByAuthor = true;
    const assigneeUserId = userId;

    const dueAt = this.parseLocalDateTime(agent.due_datetime, tz);
    const reminderAt = this.parseLocalDateTime(agent.reminder_datetime, tz);

    const title = (agent.task_title || transcript.slice(0, 80) || 'Новая задача').slice(0, 500);
    const description = this.buildDescription(agent, ownedByAuthor);

    const task = await TaskService.createTask(
      {
        workspaceId: workspace.id,
        boardId: board.id,
        columnId: targetColumn.id,
        title,
        description: description || undefined,
        assigneeUserId,
        authorUserId: userId,
        dueAt: dueAt || undefined,
        reminderAt: reminderAt || undefined,
        priority: this.mapPriority(agent.priority),
        source: 'telegram_voice',
        transcript,
        notifyState: { createdNotified: false, reminderSent: false, overdueNotified: false, doneNotified: false },
        agentMeta: {
          task_type: agent.task_type ?? null,
          target_column: agent.target_column ?? null,
          assignee_name: agent.assignee_name ?? null,
          detected_entities: agent.detected_entities ?? null,
          due_datetime: agent.due_datetime ?? null,
          reminder_datetime: agent.reminder_datetime ?? null,
        },
      },
      userId
    );

    // 4. History trail (§18) — record that this task came from a voice message.
    await AuditService.log(workspace.id, userId, 'Task', task.id, 'voice_task_created', {
      task_title: title,
      transcript: transcript.slice(0, 500),
      due_datetime: agent.due_datetime ?? null,
      reminder_datetime: agent.reminder_datetime ?? null,
      task_type: agent.task_type ?? null,
    });

    // 5. Return the fully-loaded task for card rendering.
    const fullTask = await prisma.task.findUnique({
      where: { id: task.id },
      include: { assignee: true, author: true, column: true },
    });

    return { task: fullTask, workspaceId: workspace.id, boardId: board.id };
  }
}
