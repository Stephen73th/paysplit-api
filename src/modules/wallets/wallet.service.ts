import { prisma } from '../../infrastructure/database/prisma';
import { ledgerService } from '../ledger/ledger.service';
import { NotFoundError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';
import { toMinorBigInt } from '../../shared/utils/money';

export class WalletService {
  async list(userId: string, includeInactive = false) {
    const wallets = await prisma.wallet.findMany({
      where: {
        userId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: { splitRule: true },
      orderBy: { createdAt: 'asc' },
    });

    return Promise.all(
      wallets.map(async (wallet) => {
        const ledgerBalanceMinor = await ledgerService.getBalance(userId, 'WALLET', wallet.id);
        return {
          ...wallet,
          ledgerBalanceMinor,
        };
      })
    );
  }

  async create(
    userId: string,
    input: { name: string; category?: string; targetMinor?: number | string }
  ) {
    const wallet = await prisma.wallet.create({
      data: {
        userId,
        name: input.name,
        category: input.category,
        targetMinor:
          input.targetMinor !== undefined ? toMinorBigInt(input.targetMinor) : undefined,
      },
    });

    await recordAuditLog({
      userId,
      action: 'WALLET_CREATED',
      resource: 'Wallet',
      resourceId: wallet.id,
      metadata: { name: wallet.name },
    });

    return wallet;
  }

  async getById(userId: string, walletId: string) {
    const wallet = await prisma.wallet.findFirst({
      where: { id: walletId, userId },
      include: { splitRule: true },
    });

    if (!wallet) {
      throw new NotFoundError('Wallet');
    }

    const ledgerBalanceMinor = await ledgerService.getBalance(userId, 'WALLET', wallet.id);
    return { ...wallet, ledgerBalanceMinor };
  }

  async update(
    userId: string,
    walletId: string,
    input: {
      name?: string;
      category?: string | null;
      targetMinor?: number | string | null;
      isActive?: boolean;
    }
  ) {
    const existing = await prisma.wallet.findFirst({
      where: { id: walletId, userId },
    });
    if (!existing) {
      throw new NotFoundError('Wallet');
    }

    const updated = await prisma.wallet.update({
      where: { id: walletId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.targetMinor !== undefined
          ? {
              targetMinor:
                input.targetMinor === null ? null : toMinorBigInt(input.targetMinor),
            }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    await recordAuditLog({
      userId,
      action: 'WALLET_UPDATED',
      resource: 'Wallet',
      resourceId: walletId,
    });

    return updated;
  }

  async remove(userId: string, walletId: string) {
    const existing = await prisma.wallet.findFirst({
      where: { id: walletId, userId },
      include: { splitRule: true },
    });
    if (!existing) {
      throw new NotFoundError('Wallet');
    }

    await prisma.$transaction(async (tx) => {
      if (existing.splitRule) {
        await tx.splitRule.update({
          where: { id: existing.splitRule.id },
          data: { isActive: false },
        });
      }
      await tx.wallet.update({
        where: { id: walletId },
        data: { isActive: false },
      });
    });

    await recordAuditLog({
      userId,
      action: 'WALLET_DEACTIVATED',
      resource: 'Wallet',
      resourceId: walletId,
    });

    return { message: 'Wallet deactivated successfully' };
  }
}

export const walletService = new WalletService();
