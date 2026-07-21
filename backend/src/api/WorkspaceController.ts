import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { serializeData } from '../utils/serialize';
import {
  requireWorkspaceMember,
  requireWorkspaceAdmin,
  requireLabelAccess,
  usersShareWorkspace,
} from './guards';

export class WorkspaceController {
  static async getMyWorkspaces(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const workspaces = await prisma.workspace.findMany({
        where: {
          members: {
            some: { userId: BigInt(userId) }
          }
        },
        include: {
          labels: {
            select: {
              id: true,
              name: true,
              color: true
            }
          },
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  username: true,
                  firstName: true
                }
              }
            }
          },
          boards: {
            where: { isArchived: false }
          }
        }
      });

      // Transform BigInt to string for JSON
      const serialized = serializeData(workspaces);

      res.json(serialized);
    } catch (error) {
      console.error('Failed to fetch workspaces:', error);
      res.status(500).json({ error: 'Failed to fetch workspaces' });
    }
  }

  static async createWorkspace(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const { name } = req.body;

      if (!name) return res.status(400).json({ error: 'Name is required' });

      const workspace = await prisma.workspace.create({
        data: {
          name,
          ownerUserId: BigInt(userId),
          members: {
            create: {
              userId: BigInt(userId),
              role: 'Owner'
            }
          },
          boards: {
            create: {
              name: 'Main Board',
              scope: 'global'
            }
          }
        },
        include: {
          boards: true
        }
      });

      // Create default columns for the new board
      if (workspace.boards[0]) {
        await prisma.column.createMany({
          data: [
            { boardId: workspace.boards[0].id, name: 'Запланировано', position: 1, isDone: false },
            { boardId: workspace.boards[0].id, name: 'Завершено', position: 2, isDone: true },
          ]
        });
      }

      // Transform BigInt to string for JSON
      const serialized = serializeData(workspace);

      res.status(201).json(serialized);
    } catch (error) {
      console.error('Failed to create workspace:', error);
      res.status(500).json({ error: 'Failed to create workspace' });
    }
  }

  static async deleteWorkspace(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const id = req.params.id as string;

      const workspace = await (prisma.workspace as any).findUnique({
        where: { id },
        include: { 
          members: true,
          _count: {
            select: { tasks: true }
          }
        }
      });

      if (!workspace) return res.status(404).json({ error: 'Workspace not found' });
      if (workspace.ownerUserId !== BigInt(userId)) return res.status(403).json({ error: 'Only owner can delete workspace' });
      
      // If user is trying to delete but there are other members
      if (workspace.members.length > 1) {
        return res.status(400).json({ error: 'Cannot delete workspace with other members. Remove members first.' });
      }

      // Check if there are tasks and if they've been warned (via query param)
      const hasTasks = workspace._count.tasks > 0;
      const forceDelete = req.query.force === 'true';

      if (hasTasks && !forceDelete) {
        return res.status(409).json({ 
          error: 'Workspace has active tasks', 
          taskCount: workspace._count.tasks 
        });
      }

      // Full cascade in FK-safe order: task children -> tasks -> board children
      // -> boards -> workspace children -> workspace. The old version skipped
      // labels/comments/reminders/etc. and always failed with an FK error on
      // any workspace that had real data.
      const taskIds = (await prisma.task.findMany({ where: { workspaceId: id }, select: { id: true } })).map((t) => t.id);
      const labelIds = (await prisma.label.findMany({ where: { workspaceId: id }, select: { id: true } })).map((l) => l.id);
      await prisma.$transaction([
        prisma.comment.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.reminder.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.taskWatcher.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.taskLabel.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.taskContext.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.taskMessage.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.subtask.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.attachment.deleteMany({ where: { taskId: { in: taskIds } } }),
        prisma.task.deleteMany({ where: { workspaceId: id } }),
        prisma.label.deleteMany({ where: { id: { in: labelIds } } }),
        prisma.column.deleteMany({ where: { board: { workspaceId: id } } }),
        prisma.board.deleteMany({ where: { workspaceId: id } }),
        prisma.auditLog.deleteMany({ where: { workspaceId: id } }),
        prisma.domainEvent.deleteMany({ where: { workspaceId: id } }),
        prisma.message.deleteMany({ where: { workspaceId: id } }),
        prisma.workspaceChat.deleteMany({ where: { workspaceId: id } }),
        prisma.workspaceMember.deleteMany({ where: { workspaceId: id } }),
        prisma.workspace.delete({ where: { id } }),
      ]);

      res.status(204).send();
    } catch (error) {
      console.error('Failed to delete workspace:', error);
      res.status(500).json({ error: 'Failed to delete workspace' });
    }
  }

  static async addMember(req: Request, res: Response) {
    try {
      const workspaceId = req.params.workspaceId as string;
      const { userId, role } = req.body;

      if (!userId) return res.status(400).json({ error: 'User ID is required' });
      if (!(await requireWorkspaceAdmin(req, res, workspaceId))) return;

      const allowedRoles = ['Admin', 'Manager', 'Member', 'Guest', 'Auditor'];
      if (role && !allowedRoles.includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }

      const member = await prisma.workspaceMember.create({
        data: {
          workspaceId,
          userId: BigInt(userId),
          role: role || 'Member'
        }
      });

      res.status(201).json(serializeData(member));
    } catch (error) {
      console.error('Failed to add member:', error);
      res.status(500).json({ error: 'Failed to add member' });
    }
  }

  static async removeMember(req: Request, res: Response) {
    try {
      const workspaceId = req.params.workspaceId as string;
      const userId = req.params.userId as string;
      const currentUserId = (req as any).user.id;

      // Leaving the workspace yourself is always allowed; removing others needs admin.
      if (String(currentUserId) !== String(userId)) {
        if (!(await requireWorkspaceAdmin(req, res, workspaceId))) return;
        const target = await prisma.workspace.findUnique({ where: { id: workspaceId } });
        if (target && target.ownerUserId === BigInt(userId)) {
          return res.status(403).json({ error: 'Cannot remove the workspace owner' });
        }
      }

      await prisma.workspaceMember.delete({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: BigInt(userId)
          }
        }
      });

      res.status(204).send();
    } catch (error) {
      console.error('Failed to remove member:', error);
      res.status(500).json({ error: 'Failed to remove member' });
    }
  }

  static async getUserInfo(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const currentUserId = (req as any).user.id;

      if (!(await usersShareWorkspace(BigInt(currentUserId), BigInt(id)))) {
        return res.status(403).json({ error: 'No shared workspace with this user' });
      }

      // Only public profile fields — never plan/voiceCount/tz/digest settings.
      const user = await prisma.user.findUnique({
        where: { id: BigInt(id) },
        select: { id: true, username: true, firstName: true, bio: true },
      });

      if (!user) return res.status(404).json({ error: 'User not found' });

      res.json(serializeData(user));
    } catch (error) {
      console.error('Failed to fetch user info:', error);
      res.status(500).json({ error: 'Failed to fetch user info' });
    }
  }

  static async updateMyProfile(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const { bio } = req.body;

      const user = await (prisma.user as any).update({
        where: { id: BigInt(userId) },
        data: { bio }
      });

      const serialized = serializeData(user);

      res.json(serialized);
    } catch (error) {
      console.error('Failed to update profile:', error);
      res.status(500).json({ error: 'Failed to update profile' });
    }
  }

  static async getMessages(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const { targetUserId, workspaceId } = req.query;

      const where: any = {};
      if (workspaceId) {
        if (!(await requireWorkspaceMember(req, res, workspaceId as string))) return;
        where.workspaceId = workspaceId as string;
      } else if (targetUserId) {
        where.OR = [
          { senderId: BigInt(userId), receiverId: BigInt(targetUserId as string) },
          { senderId: BigInt(targetUserId as string), receiverId: BigInt(userId) }
        ];
      } else {
        // Never run with an empty where — that would dump every message in the DB.
        return res.status(400).json({ error: 'workspaceId or targetUserId is required' });
      }

      const messages = await (prisma as any).message.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { sender: { select: { id: true, username: true, firstName: true } } }
      });
      messages.reverse(); // back to chronological order after taking the latest 200

      const serialized = serializeData(messages);

      res.json(serialized);
    } catch (error) {
      console.error('Failed to fetch messages:', error);
      res.status(500).json({ error: 'Failed to fetch messages' });
    }
  }

  static async sendMessage(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const { content, targetUserId, workspaceId } = req.body;

      if (typeof content !== 'string' || !content.trim()) {
        return res.status(400).json({ error: 'content is required' });
      }
      if (!workspaceId && !targetUserId) {
        return res.status(400).json({ error: 'workspaceId or targetUserId is required' });
      }

      const data: any = {
        content: content.slice(0, 4000),
        senderId: BigInt(userId)
      };

      if (workspaceId) {
        if (!(await requireWorkspaceMember(req, res, workspaceId))) return;
        data.workspaceId = workspaceId;
      }
      if (targetUserId) {
        if (!(await usersShareWorkspace(BigInt(userId), BigInt(targetUserId)))) {
          return res.status(403).json({ error: 'No shared workspace with this user' });
        }
        data.receiverId = BigInt(targetUserId);
      }

      const message = await (prisma as any).message.create({
        data,
        include: { sender: true }
      });

      const serialized = serializeData(message);

      res.json(serialized);
    } catch (error) {
      console.error('Failed to send message:', error);
      res.status(500).json({ error: 'Failed to send message' });
    }
  }

  static async joinWorkspaceByInvite(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const { inviteCode } = req.body;

      if (!inviteCode) return res.status(400).json({ error: 'Invite code is required' });

      const workspace = await prisma.workspace.findUnique({
        where: { inviteCode }
      });

      if (!workspace) return res.status(404).json({ error: 'Invalid invite code' });

      // Check if already a member
      const existingMember = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: workspace.id,
            userId: BigInt(userId)
          }
        }
      });

      if (existingMember) {
        return res.json({ message: 'Already a member', workspaceId: workspace.id, workspaceName: workspace.name });
      }

      const member = await prisma.workspaceMember.create({
        data: {
          workspaceId: workspace.id,
          userId: BigInt(userId),
          role: 'Member'
        }
      });

      res.status(201).json({ 
        message: 'Successfully joined', 
        workspaceId: workspace.id, 
        workspaceName: workspace.name 
      });
    } catch (error) {
      console.error('Failed to join workspace:', error);
      res.status(500).json({ error: 'Failed to join workspace' });
    }
  }

  static async createInviteCode(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const userId = (req as any).user.id;

      const workspace = await (prisma.workspace as any).findUnique({
        where: { id },
        include: { members: true }
      });

      if (!workspace) return res.status(404).json({ error: 'Workspace not found' });
      
      const isOwner = workspace.ownerUserId === BigInt(userId);
      const isAdmin = workspace.members.some((m: any) => m.userId === BigInt(userId) && m.role === 'Admin');

      if (!isOwner && !isAdmin) {
        return res.status(403).json({ error: 'Only owner or admin can generate invite link' });
      }

      const updated = await (prisma.workspace as any).update({
        where: { id },
        data: { inviteCode: require('crypto').randomUUID() }
      });

      res.json(serializeData(updated));
    } catch (error) {
      console.error('Failed to create invite code:', error);
      res.status(500).json({ error: 'Failed to create invite code' });
    }
  }

  static async getLabels(req: Request, res: Response) {
    try {
      const workspaceId = req.params.workspaceId as string;
      if (!(await requireWorkspaceMember(req, res, workspaceId))) return;
      const labels = await (prisma as any).label.findMany({
        where: { workspaceId }
      });
      res.json(serializeData(labels));
    } catch (error) {
      console.error('Failed to fetch labels:', error);
      res.status(500).json({ error: 'Failed to fetch labels' });
    }
  }

  static async createLabel(req: Request, res: Response) {
    try {
      const workspaceId = req.params.workspaceId as string;
      const { name, color } = req.body;

      if (!name || !color) return res.status(400).json({ error: 'Name and color are required' });
      if (!(await requireWorkspaceMember(req, res, workspaceId))) return;

      const label = await (prisma as any).label.create({
        data: {
          workspaceId,
          name,
          color
        }
      });

      res.status(201).json(serializeData(label));
    } catch (error) {
      console.error('Failed to create label:', error);
      res.status(500).json({ error: 'Failed to create label' });
    }
  }

  static async updateLabel(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { name, color } = req.body;

      if (!(await requireLabelAccess(req, res, id as string))) return;
      const label = await (prisma as any).label.update({
        where: { id },
        data: { name, color }
      });

      res.json(serializeData(label));
    } catch (error) {
      console.error('Failed to update label:', error);
      res.status(500).json({ error: 'Failed to update label' });
    }
  }

  static async deleteLabel(req: Request, res: Response) {
    try {
      const { id } = req.params;

      if (!(await requireLabelAccess(req, res, id as string))) return;
      await (prisma as any).$transaction([
        (prisma as any).taskLabel.deleteMany({ where: { labelId: id } }),
        (prisma as any).label.delete({ where: { id } })
      ]);

      res.status(204).send();
    } catch (error) {
      console.error('Failed to delete label:', error);
      res.status(500).json({ error: 'Failed to delete label' });
    }
  }

  static async getMyNotifications(req: Request, res: Response) {
    try {
      const userId = (req as any).user.id;
      const workspaceId = req.query.workspaceId as string | undefined;

      const where: any = {
        actorUserId: { not: BigInt(userId) } // Don't show my own actions
      };

      if (workspaceId) {
        if (!(await requireWorkspaceMember(req, res, workspaceId))) return;
        where.workspaceId = workspaceId;
      } else {
        // Show for all workspaces where user is a member
        where.workspace = {
          members: {
            some: { userId: BigInt(userId) }
          }
        };
      }

      const logs = await (prisma.auditLog as any).findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          actor: {
            select: {
              id: true,
              username: true,
              firstName: true
            }
          },
          workspace: {
            select: {
              id: true,
              name: true
            }
          }
        }
      });

      // For task actions, we might want to include task title in meta if not already there
      // Currently our AuditLog stores task title in meta for 'created' action.
      // For others, it has column names, etc.

      res.json(serializeData(logs));
    } catch (error) {
      console.error('Failed to fetch notifications:', error);
      res.status(500).json({ error: 'Failed to fetch notifications' });
    }
  }
}
