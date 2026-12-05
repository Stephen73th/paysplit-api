import { prisma } from '../../infrastructure/database/prisma';
import { getPaymentProvider } from '../../infrastructure/providers/payments';
import { NotFoundError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';

export class BeneficiaryService {
  async listBanks() {
    const provider = getPaymentProvider();
    return provider.listBanks();
  }

  async resolveAccount(accountNumber: string, bankCode: string) {
    const provider = getPaymentProvider();
    return provider.resolveAccount(accountNumber, bankCode);
  }

  async list(userId: string, includeInactive = false) {
    return prisma.beneficiary.findMany({
      where: {
        userId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: { splitRule: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  async create(
    userId: string,
    input: {
      name: string;
      category?: string;
      accountNumber: string;
      bankCode: string;
      bankName?: string;
    }
  ) {
    const beneficiary = await prisma.beneficiary.create({
      data: {
        userId,
        name: input.name,
        category: input.category,
        accountNumber: input.accountNumber,
        bankCode: input.bankCode,
        bankName: input.bankName,
      },
    });

    await recordAuditLog({
      userId,
      action: 'BENEFICIARY_CREATED',
      resource: 'Beneficiary',
      resourceId: beneficiary.id,
      metadata: { bankCode: input.bankCode, accountLast4: input.accountNumber.slice(-4) },
    });

    return beneficiary;
  }

  async getById(userId: string, beneficiaryId: string) {
    const beneficiary = await prisma.beneficiary.findFirst({
      where: { id: beneficiaryId, userId },
      include: { splitRule: true },
    });
    if (!beneficiary) {
      throw new NotFoundError('Beneficiary');
    }
    return beneficiary;
  }

  async update(
    userId: string,
    beneficiaryId: string,
    input: {
      name?: string;
      category?: string | null;
      accountNumber?: string;
      bankCode?: string;
      bankName?: string | null;
      isActive?: boolean;
    }
  ) {
    const existing = await prisma.beneficiary.findFirst({
      where: { id: beneficiaryId, userId },
    });
    if (!existing) {
      throw new NotFoundError('Beneficiary');
    }

    const bankDetailsChanged =
      (input.accountNumber !== undefined && input.accountNumber !== existing.accountNumber) ||
      (input.bankCode !== undefined && input.bankCode !== existing.bankCode);

    const updated = await prisma.beneficiary.update({
      where: { id: beneficiaryId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.accountNumber !== undefined ? { accountNumber: input.accountNumber } : {}),
        ...(input.bankCode !== undefined ? { bankCode: input.bankCode } : {}),
        ...(input.bankName !== undefined ? { bankName: input.bankName } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(bankDetailsChanged ? { recipientCode: null } : {}),
      },
    });

    await recordAuditLog({
      userId,
      action: 'BENEFICIARY_UPDATED',
      resource: 'Beneficiary',
      resourceId: beneficiaryId,
    });

    return updated;
  }

  async remove(userId: string, beneficiaryId: string) {
    const existing = await prisma.beneficiary.findFirst({
      where: { id: beneficiaryId, userId },
      include: { splitRule: true },
    });
    if (!existing) {
      throw new NotFoundError('Beneficiary');
    }

    await prisma.$transaction(async (tx) => {
      if (existing.splitRule) {
        await tx.splitRule.update({
          where: { id: existing.splitRule.id },
          data: { isActive: false },
        });
      }
      await tx.beneficiary.update({
        where: { id: beneficiaryId },
        data: { isActive: false },
      });
    });

    await recordAuditLog({
      userId,
      action: 'BENEFICIARY_DEACTIVATED',
      resource: 'Beneficiary',
      resourceId: beneficiaryId,
    });

    return { message: 'Beneficiary deactivated successfully' };
  }
}

export const beneficiaryService = new BeneficiaryService();
