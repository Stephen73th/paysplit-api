import { Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';

export interface AuditInput {
  userId?: string;
  action: string;
  resource?: string;
  resourceId?: string;
  ip?: string;
  userAgent?: string;
  metadata?: Prisma.InputJsonValue;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: input.userId,
        action: input.action,
        resource: input.resource,
        resourceId: input.resourceId,
        ip: input.ip,
        userAgent: input.userAgent,
        metadata: input.metadata,
      },
    });
  } catch (err) {
    // Audit logging must not crash business transactions, but should be visible in stderr
    console.error('[AUDIT_LOG_ERROR]', err);
  }
}
