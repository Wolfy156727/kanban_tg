import { TaskService } from '../services/TaskService';
import prisma from '../utils/prisma';

// Mock prisma
jest.mock('../utils/prisma', () => ({
  __esModule: true,
  default: {
    task: {
      create: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    domainEvent: {
      create: jest.fn(),
    },
  },
}));

describe('TaskService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.domainEvent.create as jest.Mock).mockResolvedValue({});
  });

  it('should create a task with default values', async () => {
    const taskData = {
      title: 'New Task',
      columnId: '550e8400-e29b-41d4-a716-446655440000',
      workspaceId: '550e8400-e29b-41d4-a716-446655440001',
      boardId: '550e8400-e29b-41d4-a716-446655440002',
    };

    (prisma.task.create as jest.Mock).mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440003',
      ...taskData,
      priority: 4,
      authorUserId: null,
    });

    const result = await TaskService.createTask(taskData as any);

    expect(prisma.task.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: 'New Task',
        priority: 4,
      }),
    });
    expect(prisma.domainEvent.create).toHaveBeenCalled();
    expect(result.id).toBe('550e8400-e29b-41d4-a716-446655440003');
  });

  it('should update a task correctly', async () => {
    const taskId = '550e8400-e29b-41d4-a716-446655440003';
    const updates = { title: 'Updated Title' };

    (prisma.task.findUnique as jest.Mock).mockResolvedValue({
      id: taskId,
      workspaceId: '550e8400-e29b-41d4-a716-446655440001',
      columnId: '550e8400-e29b-41d4-a716-446655440000',
      title: 'Old Title',
      column: { isDone: false },
    });

    (prisma.task.update as jest.Mock).mockResolvedValue({
      id: taskId,
      workspaceId: '550e8400-e29b-41d4-a716-446655440001',
      title: 'Updated Title',
      column: { isDone: false },
    });

    const result = await TaskService.updateTask(taskId, updates);

    expect(prisma.task.update).toHaveBeenCalledWith({
      where: { id: taskId },
      data: expect.objectContaining({
        ...updates,
        version: { increment: 1 },
      }),
      include: expect.anything(),
    });
    expect(prisma.domainEvent.create).toHaveBeenCalled();
    expect(result.title).toBe('Updated Title');
  });
});
