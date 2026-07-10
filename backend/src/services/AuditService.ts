import prisma from '../utils/prisma';

export class AuditService {
  static async log(workspaceId: string, actorUserId: bigint, entityType: string, entityId: string, action: string, meta?: any) {
    return (prisma.auditLog as any).create({
      data: {
        workspaceId,
        actorUserId,
        entityType,
        entityId,
        action,
        meta
      }
    });
  }

  static async emitEvent(workspaceId: string, type: string, payload: any) {
    return (prisma.domainEvent as any).create({
      data: {
        workspaceId,
        type,
        payload
      }
    });
  }
}
