import { prisma } from '../../infrastructure/database/prisma';
import { emailService } from '../../infrastructure/email/email.service';
import { getVerificationProvider } from '../../infrastructure/providers/verification';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';

function maskIdNumber(idNumber: string): string {
  if (idNumber.length <= 4) return '****';
  return `${'*'.repeat(idNumber.length - 4)}${idNumber.slice(-4)}`;
}

export class KycService {
  async startKyc(
    userId: string,
    input: {
      idType: 'NIN' | 'BVN' | 'PASSPORT' | 'NATIONAL_ID';
      idNumber: string;
      livenessToken?: string;
      metadata?: Record<string, unknown>;
    }
  ) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundError('User');
    }

    if (user.kycStatus === 'APPROVED') {
      throw new ConflictError('KYC is already approved');
    }

    if ((input.idType === 'NIN' || input.idType === 'BVN') && !/^\d{11}$/.test(input.idNumber)) {
      throw new AppError(`${input.idType} must be exactly 11 digits`, 422, 'VALIDATION_ERROR');
    }

    const provider = getVerificationProvider(user.country);
    const result = await provider.startKyc({
      userId: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone ?? undefined,
      country: user.country,
      idType: input.idType,
      idNumber: input.idNumber,
      metadata: {
        ...input.metadata,
        ...(input.livenessToken ? { livenessToken: input.livenessToken } : {}),
      },
    });

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        kycStatus: result.status,
        kycProviderRef: result.providerRef,
      },
      select: {
        id: true,
        kycStatus: true,
        kycProviderRef: true,
      },
    });

    await recordAuditLog({
      userId,
      action: 'KYC_SUBMITTED',
      resource: 'User',
      resourceId: userId,
      metadata: {
        provider: provider.name,
        idType: input.idType,
        maskedId: maskIdNumber(input.idNumber),
        status: result.status,
      },
    });

    await emailService.sendKycStatusEmail(user.email, user.firstName, result.status);

    return {
      ...updated,
      provider: provider.name,
      redirectUrl: result.redirectUrl,
      message: result.message,
    };
  }

  async getStatus(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        country: true,
        kycStatus: true,
        kycProviderRef: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundError('User');
    }

    return user;
  }

  async handleWebhook(payload: unknown, signature?: string) {
    const provider = getVerificationProvider('NG');
    const result = await provider.handleWebhook(payload, signature);

    if (!result) {
      return { processed: false };
    }

    const user = await prisma.user.findFirst({
      where: { kycProviderRef: result.providerRef },
    });

    if (!user) {
      return { processed: false, reason: 'User not found for providerRef' };
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { kycStatus: result.status },
    });

    await recordAuditLog({
      userId: user.id,
      action: 'KYC_WEBHOOK_UPDATED',
      resource: 'User',
      resourceId: user.id,
      metadata: {
        providerRef: result.providerRef,
        status: result.status,
        rejectionReason: result.rejectionReason,
      },
    });

    await emailService.sendKycStatusEmail(
      user.email,
      user.firstName,
      result.status,
      result.rejectionReason
    );

    return { processed: true, status: result.status };
  }
}

export const kycService = new KycService();
