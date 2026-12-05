import { prisma } from '../../infrastructure/database/prisma';
import { NotFoundError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';

export class UserService {
  async getMe(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        country: true,
        role: true,
        emailVerified: true,
        kycStatus: true,
        kycProviderRef: true,
        expectedSalaryDay: true,
        createdAt: true,
        updatedAt: true,
        salaryAccount: true,
      },
    });

    if (!user) {
      throw new NotFoundError('User');
    }

    return user;
  }

  async updateMe(
    userId: string,
    data: {
      firstName?: string;
      lastName?: string;
      phone?: string;
      country?: string;
      expectedSalaryDay?: number | null;
    }
  ) {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.firstName !== undefined ? { firstName: data.firstName } : {}),
        ...(data.lastName !== undefined ? { lastName: data.lastName } : {}),
        ...(data.phone !== undefined ? { phone: data.phone } : {}),
        ...(data.country !== undefined ? { country: data.country.toUpperCase() } : {}),
        ...(data.expectedSalaryDay !== undefined
          ? { expectedSalaryDay: data.expectedSalaryDay }
          : {}),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        country: true,
        role: true,
        emailVerified: true,
        kycStatus: true,
        expectedSalaryDay: true,
        updatedAt: true,
      },
    });

    await recordAuditLog({
      userId,
      action: 'USER_PROFILE_UPDATED',
      resource: 'User',
      resourceId: userId,
    });

    return updated;
  }

  async getMyAuditLogs(userId: string, page = 1, limit = 20) {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.auditLog.count({ where: { userId } }),
    ]);

    return {
      items,
      pagination: {
        page: Math.max(page, 1),
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
      },
    };
  }
}

export const userService = new UserService();
