import { RuleType, SplitStatus } from '@prisma/client';
import { UNVERIFIED_LIMITS } from '../../config/constants';
import { prisma } from '../../infrastructure/database/prisma';
import { emailService } from '../../infrastructure/email/email.service';
import { runWithPaymentFallback } from '../../infrastructure/providers/payments';
import { AppError, InsufficientFundsError, NotFoundError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';
import { allocateBigInt } from '../../shared/utils/money';
import { ledgerService } from '../ledger/ledger.service';

/**
 * Core Split Engine
 * - Deterministic order by priority
 * - Fixed amounts first, then percentages
 * - Remainder stays in salary account
 * - Idempotent via cycleKey (userId + cycleKey unique)
 */
export class SplitService {
  async executeSplit(params: {
    userId: string;
    cycleKey: string;
    amountMinor: bigint;
    triggeredBy: 'SCHEDULER' | 'MANUAL' | 'WEBHOOK';
  }) {
    const { userId, cycleKey, amountMinor, triggeredBy } = params;

    if (amountMinor <= 0n) {
      throw new InsufficientFundsError('Split amount must be greater than zero');
    }

    const existing = await prisma.splitExecution.findUnique({
      where: { userId_cycleKey: { userId, cycleKey } },
      include: { transactions: true },
    });

    if (existing && (existing.status === 'COMPLETED' || existing.status === 'PROCESSING')) {
      return existing;
    }

    const execution = existing
      ? await prisma.splitExecution.update({
          where: { id: existing.id },
          data: {
            status: 'PROCESSING',
            errorMessage: null,
            startedAt: new Date(),
            completedAt: null,
          },
        })
      : await prisma.splitExecution.create({
          data: {
            userId,
            cycleKey,
            status: 'PROCESSING',
            totalInMinor: amountMinor,
            triggeredBy,
            startedAt: new Date(),
          },
        });

    try {
      const [user, salaryAccount, rules] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId } }),
        prisma.salaryAccount.findUnique({ where: { userId } }),
        prisma.splitRule.findMany({
          where: { userId, isActive: true },
          orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
          include: { wallet: true, beneficiary: true },
        }),
      ]);

      if (!user) throw new NotFoundError('User');
      if (!salaryAccount) throw new AppError('Salary account not found', 400, 'NO_SALARY_ACCOUNT');

      if (rules.length === 0) {
        return prisma.splitExecution.update({
          where: { id: execution.id },
          data: {
            status: 'COMPLETED',
            totalOutMinor: 0n,
            remainderMinor: amountMinor,
            completedAt: new Date(),
          },
          include: { transactions: true },
        });
      }

      const { allocations } = allocateBigInt(
        amountMinor,
        rules.map((r) => ({
          id: r.id,
          type: r.type,
          value: r.value,
          priority: r.priority,
        }))
      );

      const ruleMap = new Map(rules.map((r) => [r.id, r]));
      let totalOut = 0n;
      let successCount = 0;
      let failureCount = 0;
      const errors: string[] = [];

      for (const allocation of allocations) {
        const rule = ruleMap.get(allocation.id);
        if (!rule) continue;

        const idempotencyKey = `split:${execution.id}:${rule.id}`;
        const existingTx = await prisma.transaction.findUnique({
          where: { idempotencyKey },
        });

        if (existingTx && existingTx.status === 'SUCCESS') {
          totalOut += existingTx.amountMinor;
          successCount += 1;
          continue;
        }

        const outcome = await this.disburse({
          user,
          salaryAccountId: salaryAccount.id,
          currency: salaryAccount.currency,
          executionId: execution.id,
          rule,
          amountMinor: allocation.amount,
          idempotencyKey,
          existingTxId: existingTx?.id,
        });

        if (outcome.ok) {
          totalOut += allocation.amount;
          successCount += 1;
        } else {
          failureCount += 1;
          if (outcome.error) errors.push(outcome.error);
        }
      }

      const remainder = amountMinor - totalOut;
      let finalStatus: SplitStatus = 'COMPLETED';
      if (failureCount > 0 && successCount > 0) {
        finalStatus = 'PARTIAL';
      } else if (failureCount > 0 && successCount === 0) {
        finalStatus = 'FAILED';
      }

      const finalized = await prisma.splitExecution.update({
        where: { id: execution.id },
        data: {
          status: finalStatus,
          totalOutMinor: totalOut,
          remainderMinor: remainder,
          errorMessage: errors.length > 0 ? errors.join('; ') : null,
          completedAt: new Date(),
        },
        include: { transactions: true },
      });

      await recordAuditLog({
        userId,
        action: 'SPLIT_EXECUTED',
        resource: 'SplitExecution',
        resourceId: execution.id,
        metadata: {
          cycleKey,
          triggeredBy,
          status: finalStatus,
          totalInMinor: amountMinor.toString(),
          totalOutMinor: totalOut.toString(),
          remainderMinor: remainder.toString(),
        },
      });

      await emailService.sendSplitCompletedEmail(user.email, user.firstName, {
        cycleKey,
        status: finalStatus,
        totalInMinor: amountMinor,
        totalOutMinor: totalOut,
        remainderMinor: remainder,
      });

      return finalized;
    } catch (err) {
      await prisma.splitExecution.update({
        where: { id: execution.id },
        data: {
          status: 'FAILED',
          errorMessage: err instanceof Error ? err.message : 'Unknown error',
          completedAt: new Date(),
        },
      });
      throw err;
    }
  }

  private async disburse(params: {
    user: { id: string; kycStatus: string };
    salaryAccountId: string;
    currency: string;
    executionId: string;
    rule: {
      id: string;
      type: RuleType;
      walletId: string | null;
      beneficiaryId: string | null;
      wallet: { id: string; name: string; isActive: boolean } | null;
      beneficiary: {
        id: string;
        name: string;
        accountNumber: string;
        bankCode: string;
        recipientCode: string | null;
        isActive: boolean;
      } | null;
    };
    amountMinor: bigint;
    idempotencyKey: string;
    existingTxId?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    const {
      user,
      salaryAccountId,
      currency,
      executionId,
      rule,
      amountMinor,
      idempotencyKey,
      existingTxId,
    } = params;

    if (rule.walletId && rule.wallet) {
      const description = `Split to wallet: ${rule.wallet.name}`;

      await prisma.$transaction(async (trx) => {
        const tx = existingTxId
          ? await trx.transaction.update({
              where: { id: existingTxId },
              data: { status: 'PENDING', amountMinor, description },
            })
          : await trx.transaction.create({
              data: {
                userId: user.id,
                splitExecutionId: executionId,
                type: 'WALLET_CREDIT',
                status: 'PENDING',
                amountMinor,
                currency,
                description,
                idempotencyKey,
              },
            });

        await ledgerService.transferBetweenAccounts(
          {
            userId: user.id,
            transactionId: tx.id,
            from: { type: 'SALARY', id: salaryAccountId },
            to: { type: 'WALLET', id: rule.walletId! },
            amountMinor,
            description,
          },
          trx
        );

        await trx.wallet.update({
          where: { id: rule.walletId! },
          data: { balanceMinor: { increment: amountMinor } },
        });

        await trx.salaryAccount.update({
          where: { id: salaryAccountId },
          data: { balanceMinor: { decrement: amountMinor } },
        });

        await trx.transaction.update({
          where: { id: tx.id },
          data: { status: 'SUCCESS' },
        });
      });

      return { ok: true };
    }

    if (rule.beneficiaryId && rule.beneficiary) {
      const beneficiary = rule.beneficiary;
      const description = `Transfer to: ${beneficiary.name}`;

      const tx = existingTxId
        ? await prisma.transaction.update({
            where: { id: existingTxId },
            data: { status: 'PENDING', amountMinor, description },
          })
        : await prisma.transaction.create({
            data: {
              userId: user.id,
              splitExecutionId: executionId,
              type: 'TRANSFER_OUT',
              status: 'PENDING',
              amountMinor,
              currency,
              description,
              idempotencyKey,
            },
          });

      try {
        if (user.kycStatus !== 'APPROVED') {
          if (amountMinor > BigInt(UNVERIFIED_LIMITS.MAX_SINGLE_TRANSFER)) {
            throw new AppError(
              'Single transfer exceeds unverified KYC limit (₦50,000)',
              403,
              'KYC_LIMIT_EXCEEDED'
            );
          }

          const startOfMonth = new Date();
          startOfMonth.setUTCDate(1);
          startOfMonth.setUTCHours(0, 0, 0, 0);

          const monthlyOutflow = await prisma.transaction.aggregate({
            where: {
              userId: user.id,
              type: 'TRANSFER_OUT',
              status: { in: ['SUCCESS', 'PENDING'] },
              createdAt: { gte: startOfMonth },
              id: { not: tx.id },
            },
            _sum: { amountMinor: true },
          });

          const totalMonthly = (monthlyOutflow._sum.amountMinor ?? 0n) + amountMinor;
          if (totalMonthly > BigInt(UNVERIFIED_LIMITS.MAX_MONTHLY_OUTFLOW)) {
            throw new AppError(
              'Monthly transfer exceeds unverified KYC limit (₦200,000)',
              403,
              'KYC_LIMIT_EXCEEDED'
            );
          }
        }

        const { result: transferResult, providerName } = await runWithPaymentFallback(
          'transfer',
          (provider) =>
            provider.transfer({
              amountMinor: Number(amountMinor),
              currency,
              recipientAccountNumber: beneficiary.accountNumber,
              recipientBankCode: beneficiary.bankCode,
              recipientName: beneficiary.name,
              recipientCode:
                provider.name === 'mock-paystack'
                  ? undefined
                  : beneficiary.recipientCode ?? undefined,
              narration: description,
              idempotencyKey,
              metadata: { userId: user.id, executionId, ruleId: rule.id },
            })
        );

        if (
          transferResult.recipientCode &&
          providerName !== 'mock-paystack' &&
          !beneficiary.recipientCode
        ) {
          await prisma.beneficiary.update({
            where: { id: beneficiary.id },
            data: { recipientCode: transferResult.recipientCode },
          });
        }

        if (transferResult.status === 'FAILED') {
          await prisma.transaction.update({
            where: { id: tx.id },
            data: {
              status: 'FAILED',
              provider: providerName,
              providerRef: transferResult.providerRef,
              metadata: { message: transferResult.message ?? 'Transfer failed' },
            },
          });
          return { ok: false, error: transferResult.message ?? 'External transfer failed' };
        }

        await prisma.$transaction(async (trx) => {
          await ledgerService.transferBetweenAccounts(
            {
              userId: user.id,
              transactionId: tx.id,
              from: { type: 'SALARY', id: salaryAccountId },
              to: { type: 'EXTERNAL', id: `BEN:${beneficiary.id}` },
              amountMinor,
              description,
            },
            trx
          );

          await trx.salaryAccount.update({
            where: { id: salaryAccountId },
            data: { balanceMinor: { decrement: amountMinor } },
          });

          await trx.transaction.update({
            where: { id: tx.id },
            data: {
              status: transferResult.status,
              provider: providerName,
              providerRef: transferResult.providerRef,
              metadata: {
                beneficiaryId: beneficiary.id,
                feeMinor: transferResult.feeMinor ?? 0,
              },
            },
          });
        });

        return { ok: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Transfer failed';
        await prisma.transaction.update({
          where: { id: tx.id },
          data: {
            status: 'FAILED',
            metadata: { error: message },
          },
        });
        return { ok: false, error: message };
      }
    }

    return { ok: false, error: 'Split rule has no valid destination' };
  }

  /**
   * Manual trigger – useful for testing and "Run Now" button
   */
  async runNow(userId: string) {
    const salaryAccount = await prisma.salaryAccount.findUnique({
      where: { userId },
    });
    if (!salaryAccount) {
      throw new AppError('No salary account found', 400, 'NO_SALARY_ACCOUNT');
    }

    const balance = await ledgerService.getBalance(userId, 'SALARY', salaryAccount.id);
    if (balance <= 0n) {
      throw new InsufficientFundsError('No funds available to split');
    }

    const cycleKey = `manual-${Date.now()}`;
    return this.executeSplit({
      userId,
      cycleKey,
      amountMinor: balance,
      triggeredBy: 'MANUAL',
    });
  }

  async listExecutions(userId: string, page = 1, limit = 20) {
    const safePage = Math.max(page, 1);
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (safePage - 1) * take;

    const [items, total] = await Promise.all([
      prisma.splitExecution.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          transactions: {
            select: {
              id: true,
              type: true,
              status: true,
              amountMinor: true,
              description: true,
              providerRef: true,
            },
          },
        },
      }),
      prisma.splitExecution.count({ where: { userId } }),
    ]);

    return {
      items,
      pagination: {
        page: safePage,
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  async getExecutionById(userId: string, executionId: string) {
    const execution = await prisma.splitExecution.findFirst({
      where: { id: executionId, userId },
      include: {
        transactions: {
          include: { ledgerEntries: true },
        },
      },
    });
    if (!execution) {
      throw new NotFoundError('Split execution');
    }
    return execution;
  }

  async retryExecution(userId: string, executionId: string) {
    const execution = await prisma.splitExecution.findFirst({
      where: { id: executionId, userId },
    });
    if (!execution) {
      throw new NotFoundError('Split execution');
    }
    if (execution.status === 'COMPLETED') {
      return execution;
    }

    return this.executeSplit({
      userId,
      cycleKey: execution.cycleKey,
      amountMinor: execution.totalInMinor,
      triggeredBy: 'MANUAL',
    });
  }
}

export const splitService = new SplitService();
