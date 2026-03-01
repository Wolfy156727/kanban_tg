import request from 'supertest';
import app from '../app';
import prisma from '../utils/prisma';
import { AuthService } from '../services/AuthService';

// Mock prisma
jest.mock('../utils/prisma', () => ({
  __esModule: true,
  default: {
    task: {
      delete: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
  },
}));

// Mock AuthService
jest.mock('../services/AuthService', () => ({
  AuthService: {
    verifyToken: jest.fn(),
  },
}));

describe('TaskController Integration', () => {
  const mockToken = 'Bearer valid-token';
  const mockUser = { id: 'u1', username: 'testuser' };

  beforeEach(() => {
    jest.clearAllMocks();
    (AuthService.verifyToken as jest.Mock).mockReturnValue(mockUser);
  });

  describe('GET /api/v1/tasks', () => {
    it('should return 200 and serialized tasks', async () => {
      const mockTasks = [
        { id: 't1', title: 'Task 1', columnId: '1', priority: 4, boardId: 'b1' }
      ];
      (prisma.task.findMany as jest.Mock).mockResolvedValue(mockTasks);

      const response = await request(app)
        .get('/api/v1/tasks?boardId=b1')
        .set('Authorization', mockToken);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockTasks);
      expect(prisma.task.findMany).toHaveBeenCalled();
    });

    it('should return 401 if unauthorized', async () => {
      (AuthService.verifyToken as jest.Mock).mockReturnValue(null);

      const response = await request(app).get('/api/v1/tasks');

      expect(response.status).toBe(401);
    });

    it('should return 500 on database error', async () => {
      (prisma.task.findMany as jest.Mock).mockRejectedValue(new Error('DB Error'));

      const response = await request(app)
        .get('/api/v1/tasks')
        .set('Authorization', mockToken);

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('Failed to fetch tasks');
    });
  });

  describe('DELETE /api/v1/tasks/:id', () => {
    it('should return 204 on success', async () => {
      (prisma.task.update as jest.Mock).mockResolvedValue({ id: 't1' });

      const response = await request(app)
        .delete('/api/v1/tasks/t1')
        .set('Authorization', mockToken);

      expect(response.status).toBe(204);
      expect(prisma.task.update).toHaveBeenCalledWith({
        where: { id: 't1' },
        data: expect.objectContaining({ isDeleted: true })
      });
    });

    it('should return 500 on database error', async () => {
      (prisma.task.update as jest.Mock).mockRejectedValue(new Error('DB Error'));

      const response = await request(app)
        .delete('/api/v1/tasks/t1')
        .set('Authorization', mockToken);

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('Failed to delete task');
    });
  });
});
