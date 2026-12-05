import { KycStatus, SplitStatus, TransactionStatus } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import { emailService } from '../../infrastructure/email/email.service';
import { runScheduledSplitsCycle } from '../../infrastructure/queue/scheduler';
import { NotFoundError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';

export class AdminService {
  async listUsers(opts: { kycStatus?: KycStatus; page?: number; limit?: number } = {}) {
    const page = Math.max(opts.page ?? 1, 1);
    const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const skip = (page - 1) * take;

    const where = opts.kycStatus ? { kycStatus: opts.kycStatus } : {};

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          country: true,
          role: true,
          emailVerified: true,
          kycStatus: true,
          expectedSalaryDay: true,
          createdAt: true,
        },
      }),
      prisma.user.count({ where }),
    ]);

    return {
      items,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }

  async updateUserKyc(
    adminId: string,
    userId: string,
    input: { status: KycStatus; reason?: string }
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError('User');

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { kycStatus: input.status },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        kycStatus: true,
      },
    });

    await recordAuditLog({
      userId: adminId,
      action: 'ADMIN_KYC_UPDATED',
      resource: 'User',
      resourceId: userId,
      metadata: { newStatus: input.status, reason: input.reason },
    });

    await emailService.sendKycStatusEmail(
      user.email,
      user.firstName,
      input.status,
      input.reason
    );

    return updated;
  }

  async listExecutions(opts: { status?: SplitStatus; page?: number; limit?: number } = {}) {
    const page = Math.max(opts.page ?? 1, 1);
    const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const skip = (page - 1) * take;

    const where = opts.status ? { status: opts.status } : {};

    const [items, total] = await Promise.all([
      prisma.splitExecution.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
      }),
      prisma.splitExecution.count({ where }),
    ]);

    return {
      items,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }

  async listTransactions(
    opts: { status?: TransactionStatus; type?: string; page?: number; limit?: number } = {}
  ) {
    const page = Math.max(opts.page ?? 1, 1);
    const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const skip = (page - 1) * take;

    const where = {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.type ? { type: opts.type } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.transaction.count({ where }),
    ]);

    return {
      items,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }

  async listAuditLogs(opts: { action?: string; userId?: string; page?: number; limit?: number } = {}) {
    const page = Math.max(opts.page ?? 1, 1);
    const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const skip = (page - 1) * take;

    const where = {
      ...(opts.action ? { action: opts.action } : {}),
      ...(opts.userId ? { userId: opts.userId } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return {
      items,
      pagination: { page, limit: take, total, totalPages: Math.ceil(total / take) },
    };
  }

  async triggerScheduler(adminId: string) {
    const summary = await runScheduledSplitsCycle();
    await recordAuditLog({
      userId: adminId,
      action: 'ADMIN_SCHEDULER_TRIGGERED',
      resource: 'Scheduler',
      metadata: summary,
    });
    return summary;
  }
}

export const adminService = new AdminService();
