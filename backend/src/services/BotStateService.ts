import { Prisma } from '@prisma/client';
import prisma from '../utils/prisma';

/**
 * Persistent bot dialog state (survives restarts/deploys, unlike Telegraf's
 * in-memory session): the pending clarification draft and "waiting for input"
 * flags for snooze/comment prompts. One row per Telegram user; the three
 * modes are mutually exclusive, so setting one clears the others.
 */
export class BotStateService {
  static async get(userId: bigint) {
    return prisma.botUserState.findUnique({ where: { userId } });
  }

  static async setPendingDraft(userId: bigint, transcript: string, agent?: any) {
    await prisma.botUserState.upsert({
      where: { userId },
      create: { userId, pendingTranscript: transcript, pendingAgent: agent ?? undefined },
      update: {
        pendingTranscript: transcript,
        pendingAgent: agent ?? Prisma.DbNull,
        awaitSnoozeTaskId: null,
        awaitCommentTaskId: null,
      },
    });
  }

  static async setAwaitSnooze(userId: bigint, taskId: string) {
    await prisma.botUserState.upsert({
      where: { userId },
      create: { userId, awaitSnoozeTaskId: taskId },
      update: { awaitSnoozeTaskId: taskId, awaitCommentTaskId: null, pendingTranscript: null, pendingAgent: Prisma.DbNull },
    });
  }

  static async setAwaitComment(userId: bigint, taskId: string) {
    await prisma.botUserState.upsert({
      where: { userId },
      create: { userId, awaitCommentTaskId: taskId },
      update: { awaitCommentTaskId: taskId, awaitSnoozeTaskId: null, pendingTranscript: null, pendingAgent: Prisma.DbNull },
    });
  }

  static async clear(userId: bigint) {
    await prisma.botUserState.deleteMany({ where: { userId } });
  }
}
