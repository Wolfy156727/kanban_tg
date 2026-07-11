import { Request, Response } from 'express';
import prisma from '../utils/prisma';

/**
 * Authorization guards: every API handler that touches a workspace-scoped
 * entity must resolve it through one of these helpers. Each guard either
 * returns the entity (access granted) or sends a 403/404 response itself and
 * returns null — the caller then simply `return`s.
 */

const ADMIN_ROLES = ['Owner', 'Admin'];

function currentUserId(req: Request): bigint | null {
  const id = (req as any).user?.id;
  if (id === undefined || id === null) return null;
  try {
    return BigInt(id);
  } catch {
    return null;
  }
}

export async function getMembership(userId: bigint, workspaceId: string) {
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (member && member.isActive !== false) return member;

  // Personal/chat workspaces created before membership rows existed have an
  // owner but no WorkspaceMember record — the owner is always a member.
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { ownerUserId: true },
  });
  if (workspace && workspace.ownerUserId === userId) {
    return { workspaceId, userId, role: 'Owner', isActive: true, joinedAt: new Date() };
  }
  return null;
}

/** Membership in a workspace; sends 403 and returns null when absent. */
export async function requireWorkspaceMember(req: Request, res: Response, workspaceId: string) {
  const userId = currentUserId(req);
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return null;
  }
  const member = await getMembership(userId, workspaceId);
  if (!member) {
    res.status(403).json({ error: 'Not a member of this workspace' });
    return null;
  }
  return member;
}

/** Owner/Admin role in a workspace; sends 403 and returns null otherwise. */
export async function requireWorkspaceAdmin(req: Request, res: Response, workspaceId: string) {
  const member = await requireWorkspaceMember(req, res, workspaceId);
  if (!member) return null;
  if (!ADMIN_ROLES.includes(member.role)) {
    res.status(403).json({ error: 'Requires Owner or Admin role' });
    return null;
  }
  return member;
}

/** Task by id + membership in its workspace. */
export async function requireTaskAccess(req: Request, res: Response, taskId: string) {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) {
    res.status(404).json({ error: 'Task not found' });
    return null;
  }
  const member = await requireWorkspaceMember(req, res, task.workspaceId);
  if (!member) return null;
  return task;
}

/** Board by id + membership in its workspace. */
export async function requireBoardAccess(req: Request, res: Response, boardId: string) {
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) {
    res.status(404).json({ error: 'Board not found' });
    return null;
  }
  const member = await requireWorkspaceMember(req, res, board.workspaceId);
  if (!member) return null;
  return board;
}

/** Column by id + membership in its board's workspace. */
export async function requireColumnAccess(req: Request, res: Response, columnId: string) {
  const column = await prisma.column.findUnique({
    where: { id: columnId },
    include: { board: { select: { workspaceId: true } } },
  });
  if (!column) {
    res.status(404).json({ error: 'Column not found' });
    return null;
  }
  const member = await requireWorkspaceMember(req, res, column.board.workspaceId);
  if (!member) return null;
  return column;
}

/** Label by id + membership in its workspace. */
export async function requireLabelAccess(req: Request, res: Response, labelId: string) {
  const label = await prisma.label.findUnique({ where: { id: labelId } });
  if (!label) {
    res.status(404).json({ error: 'Label not found' });
    return null;
  }
  const member = await requireWorkspaceMember(req, res, label.workspaceId);
  if (!member) return null;
  return label;
}

/** Subtask by id + membership via its parent task. */
export async function requireSubtaskAccess(req: Request, res: Response, subtaskId: string) {
  const subtask = await prisma.subtask.findUnique({
    where: { id: subtaskId },
    include: { task: { select: { workspaceId: true } } },
  });
  if (!subtask) {
    res.status(404).json({ error: 'Subtask not found' });
    return null;
  }
  const member = await requireWorkspaceMember(req, res, subtask.task.workspaceId);
  if (!member) return null;
  return subtask;
}

/** Attachment by id + membership via its parent task. */
export async function requireAttachmentAccess(req: Request, res: Response, attachmentId: string) {
  const attachment = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    include: { task: { select: { workspaceId: true } } },
  });
  if (!attachment) {
    res.status(404).json({ error: 'Attachment not found' });
    return null;
  }
  const member = await requireWorkspaceMember(req, res, attachment.task.workspaceId);
  if (!member) return null;
  return attachment;
}

/** True when the two users share at least one active workspace. */
export async function usersShareWorkspace(userA: bigint, userB: bigint): Promise<boolean> {
  if (userA === userB) return true;
  const shared = await prisma.workspaceMember.findFirst({
    where: {
      userId: userA,
      isActive: true,
      workspace: { members: { some: { userId: userB, isActive: true } } },
    },
    select: { workspaceId: true },
  });
  return Boolean(shared);
}
