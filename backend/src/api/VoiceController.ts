import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { MistralService, isMistralConfigured } from '../services/MistralService';
import { heuristicAnalyzeTask, refineAgentSchedule } from '../services/heuristicTask';
import { VoiceTaskService } from '../services/VoiceTaskService';
import { TaskService } from '../services/TaskService';
import { requireBoardAccess } from './guards';
import { serializeData } from '../utils/serialize';
import { resolveUserTz, nowStringInTz } from '../utils/tz';
import { PlanService } from '../services/PlanService';

export class VoiceController {
  /**
   * Voice dictation from the mini app: multipart audio + boardId ->
   * transcribe -> analyse -> create the task on that board. Mirrors the
   * Telegram-bot voice pipeline, but the board comes from the request.
   */
  static async createTaskFromVoice(req: Request, res: Response) {
    try {
      if (!isMistralConfigured()) {
        return res.status(503).json({ error: 'ai_not_configured' });
      }
      const file = (req as any).file;
      if (!file?.buffer?.length) {
        return res.status(400).json({ error: 'audio_required' });
      }
      const boardId = String(req.body?.boardId || '');
      if (!boardId) return res.status(400).json({ error: 'boardId is required' });

      const board = await requireBoardAccess(req, res, boardId);
      if (!board) return;

      const userId = BigInt((req as any).user.id);
      const user = await prisma.user.findUnique({ where: { id: userId } });
      const tz = resolveUserTz(user?.tz);

      const mime = String(file.mimetype || '');
      const ext = /mp4|m4a|aac/.test(mime) ? 'm4a' : /ogg/.test(mime) ? 'ogg' : 'webm';
      const transcript = await MistralService.transcribe(file.buffer, `voice.${ext}`);
      if (!transcript) {
        return res.status(422).json({ error: 'no_speech' });
      }

      let agent;
      try {
        agent = await MistralService.analyzeTask({
          transcribedText: transcript,
          telegramUserId: String(userId),
          userName: user?.firstName || user?.username || 'Пользователь',
          currentDatetime: nowStringInTz(tz),
        });
      } catch (err: any) {
        console.error('[VOICE] mini-app analysis error, using heuristic fallback:', err?.message || err);
        agent = heuristicAnalyzeTask({
          transcribedText: transcript,
          telegramUserId: String(userId),
          userName: user?.firstName || user?.username || 'Пользователь',
          tz,
        });
      }
      agent = refineAgentSchedule(agent, transcript, tz);

      if (!agent.is_task) {
        return res.status(422).json({ error: 'not_a_task', transcript, reason: agent.reason ?? null });
      }

      // Consume the daily allowance only once we know a task will be created.
      const quota = await PlanService.consumeVoice(userId, tz);
      if (!quota.allowed) {
        return res.status(429).json({ error: 'voice_limit', limit: quota.limit });
      }

      // Same column choice as the bot: explicitly named column, else the
      // configured voice column, else «Запланировано» (the virtual «Сегодня»
      // lifts due-today tasks out of it automatically).
      const columns = await prisma.column.findMany({
        where: { boardId, isDeleted: false },
        orderBy: { position: 'asc' },
      });
      if (columns.length === 0) return res.status(400).json({ error: 'Board has no columns' });
      const norm = (s: string) => s.toLowerCase().trim();
      const named = agent.target_column
        ? columns.find((c) => !c.isDone && (
            norm(c.name) === norm(agent.target_column!) ||
            norm(c.name).includes(norm(agent.target_column!)) ||
            norm(agent.target_column!).includes(norm(c.name))
          ))
        : null;
      const target =
        named ||
        ((board as any).voiceColumnId && columns.find((c) => c.id === (board as any).voiceColumnId)) ||
        columns.find((c) => !c.isDone && /заплан|todo|backlog/i.test(c.name)) ||
        columns.find((c) => !c.isDone) ||
        columns[0];

      const dueAt = VoiceTaskService.parseLocalDateTime(agent.due_datetime, tz);
      const reminderAt = VoiceTaskService.parseLocalDateTime(agent.reminder_datetime, tz);
      const title = (agent.task_title || transcript.slice(0, 80) || 'Новая задача').slice(0, 500);
      const description = VoiceTaskService.buildDescription(agent, true);

      const task = await TaskService.createTask(
        {
          workspaceId: board.workspaceId,
          boardId,
          columnId: target.id,
          title,
          description: description || undefined,
          assigneeUserId: userId,
          authorUserId: userId,
          dueAt: dueAt || undefined,
          reminderAt: reminderAt || undefined,
          priority: VoiceTaskService.mapPriority(agent.priority),
          source: 'webapp_voice',
          transcript,
        },
        userId
      );

      const full = await prisma.task.findUnique({
        where: { id: task.id },
        include: {
          assignee: { select: { id: true, username: true, firstName: true } },
          column: { select: { id: true, name: true, isDone: true } },
          labels: { select: { label: { select: { id: true, name: true, color: true } } } },
        },
      });

      res.status(201).json(serializeData({ task: full, transcript }));
    } catch (err) {
      console.error('[VOICE-API] failed to create task from voice:', err);
      res.status(500).json({ error: 'voice_failed' });
    }
  }
}
