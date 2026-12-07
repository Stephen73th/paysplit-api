import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
import {
  getPaymentProvider,
  PayInEvent,
  runWithPaymentFallback,
  TransferResult,
} from '../../infrastructure/providers/payments';
import { AppError, ForbiddenError, NotFoundError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';
import { toMinorBigInt } from '../../shared/utils/money';
import { ledgerService } from '../ledger/ledger.service';
import { splitService } from '../splits/split.service';

export class PaymentService {
  async provisionSalaryAccount(userId: string) {
    const existing = await prisma.salaryAccount.findUnique({ where: { userId } });
    if (existing) {
      const ledgerBalanceMinor = await ledgerService.getBalance(userId, 'SALARY', existing.id);
      return { ...existing, ledgerBalanceMinor, alreadyProvisioned: true };
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError('User');

    const { result: dedicated, providerName } = await runWithPaymentFallback(
      'createDedicatedAccount',
      (provider) =>
        provider.createDedicatedAccount({
          userId: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          phone: user.phone ?? undefined,
        })
    );

    const created = await prisma.salaryAccount.create({
      data: {
        userId: user.id,
        provider: providerName,
        providerRef: dedicated.providerRef,
        accountNumber: dedicated.accountNumber,
        bankName: dedicated.bankName,
        accountName: dedicated.accountName,
        currency: dedicated.currency,
      },
    });

    await recordAuditLog({
      userId,
      action: 'SALARY_ACCOUNT_PROVISIONED',
      resource: 'SalaryAccount',
      resourceId: created.id,
      metadata: {
        provider: providerName,
        bankName: created.bankName,
        accountLast4: created.accountNumber.slice(-4),
      },
    });

    return { ...created, ledgerBalanceMinor: 0n, alreadyProvisioned: false };
  }

  async getSalaryAccount(userId: string) {
    const account = await prisma.salaryAccount.findUnique({ where: { userId } });
    if (!account) {
      throw new NotFoundError('Salary account');
    }

    const ledgerBalanceMinor = await ledgerService.getBalance(userId, 'SALARY', account.id);
    return { ...account, ledgerBalanceMinor };
  }

  async simulateSalaryDeposit(
    userId: string,
    amountMinorInput: number | string,
    opts: { cycleKey?: string; autoSplit?: boolean } = {}
  ) {
    if (env.NODE_ENV === 'production' && !env.ALLOW_MOCK_PROVIDERS) {
      throw new ForbiddenError('Simulated deposits are disabled in production');
    }

    const salaryAccount = await prisma.salaryAccount.findUnique({ where: { userId } });
    if (!salaryAccount) {
      throw new AppError(
        'Provision a salary account first via POST /api/v1/payments/salary-account',
        400,
        'NO_SALARY_ACCOUNT'
      );
    }

    const amountMinor = toMinorBigInt(amountMinorInput);
    const ref = `sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const payInResult = await this.processPayIn({
      salaryAccountId: salaryAccount.id,
      userId,
      amountMinor,
      currency: salaryAccount.currency,
      provider: 'sandbox',
      providerRef: ref,
      triggeredBy: 'MANUAL',
      autoSplit: opts.autoSplit ?? true,
      cycleKey: opts.cycleKey,
    });

    return payInResult;
  }

  async handlePaystackWebhook(payload: unknown, signature?: string, rawBody?: string) {
    const provider = getPaymentProvider();
    const parsed = await provider.handleWebhook(payload, signature, rawBody);

    if (!parsed) {
      return { processed: false, reason: 'Ignored event type' };
    }

    if (parsed.type === 'PAY_IN') {
      const event = parsed.data as PayInEvent;
      if (event.amountMinor <= 0) {
        return { processed: false, reason: 'Non-positive amount' };
      }

      const salaryAccount = event.accountNumber
        ? await prisma.salaryAccount.findFirst({
            where: { accountNumber: event.accountNumber, isActive: true },
          })
        : event.customerEmail
        ? await prisma.salaryAccount.findFirst({
            where: { user: { email: event.customerEmail.toLowerCase() }, isActive: true },
          })
        : null;

      if (!salaryAccount) {
        return { processed: false, reason: 'Matching salary account not found' };
      }

      return this.processPayIn({
        salaryAccountId: salaryAccount.id,
        userId: salaryAccount.userId,
        amountMinor: BigInt(event.amountMinor),
        currency: event.currency,
        provider: provider.name,
        providerRef: event.providerRef,
        triggeredBy: 'WEBHOOK',
        autoSplit: true,
      });
    }

    if (parsed.type === 'TRANSFER_UPDATE') {
      const update = parsed.data as TransferResult;
      return this.applyTransferStatusUpdate(update);
    }

    return { processed: false };
  }

  async verifyTransfer(userId: string, transactionId: string) {
    const tx = await prisma.transaction.findFirst({
      where: { id: transactionId, userId, type: 'TRANSFER_OUT' },
    });
    if (!tx) throw new NotFoundError('Transfer transaction');
    if (!tx.providerRef) {
      throw new AppError('Transaction does not have an external provider reference', 400);
    }

    const provider = getPaymentProvider();
    const status = await provider.getTransferStatus(tx.providerRef);
    return this.applyTransferStatusUpdate(status);
  }

  private async processPayIn(params: {
    salaryAccountId: string;
    userId: string;
    amountMinor: bigint;
    currency: string;
    provider: string;
    providerRef: string;
    triggeredBy: 'WEBHOOK' | 'MANUAL';
    autoSplit: boolean;
    cycleKey?: string;
  }) {
    const idempotencyKey = `payin:${params.providerRef}`;
    const existing = await prisma.transaction.findUnique({ where: { idempotencyKey } });
    if (existing) {
      return { processed: true, alreadyProcessed: true, transaction: existing };
    }

    const tx = await prisma.$transaction(async (trx) => {
      const createdTx = await trx.transaction.create({
        data: {
          userId: params.userId,
          type: 'SALARY_IN',
          status: 'SUCCESS',
          amountMinor: params.amountMinor,
          currency: params.currency,
          description: `Salary deposit (${params.provider})`,
          provider: params.provider,
          providerRef: params.providerRef,
          idempotencyKey,
        },
      });

      await ledgerService.transferBetweenAccounts(
        {
          userId: params.userId,
          transactionId: createdTx.id,
          from: { type: 'SYSTEM', id: 'SYSTEM:PAY_IN' },
          to: { type: 'SALARY', id: params.salaryAccountId },
          amountMinor: params.amountMinor,
          description: createdTx.description ?? 'Salary deposit',
        },
        trx
      );

      await trx.salaryAccount.update({
        where: { id: params.salaryAccountId },
        data: { balanceMinor: { increment: params.amountMinor } },
      });

      return createdTx;
    });

    await recordAuditLog({
      userId: params.userId,
      action: 'SALARY_PAY_IN_RECORDED',
      resource: 'Transaction',
      resourceId: tx.id,
      metadata: {
        provider: params.provider,
        providerRef: params.providerRef,
        amountMinor: params.amountMinor.toString(),
      },
    });

    let splitExecution = null;
    if (params.autoSplit) {
      const cycleKey = params.cycleKey ?? `payin-${params.providerRef}`;
      splitExecution = await splitService.executeSplit({
        userId: params.userId,
        cycleKey,
        amountMinor: params.amountMinor,
        triggeredBy: params.triggeredBy,
      });
    }

    return {
      processed: true,
      alreadyProcessed: false,
      transaction: tx,
      splitExecution,
    };
  }

  private async applyTransferStatusUpdate(update: TransferResult) {
    const tx = await prisma.transaction.findFirst({
      where: { providerRef: update.providerRef },
    });

    if (!tx) {
      return { processed: false, reason: 'Transaction not found for providerRef' };
    }

    if (tx.status === update.status) {
      return { processed: true, transaction: tx, unchanged: true };
    }

    const updated = await prisma.$transaction(async (trx) => {
      const updatedTx = await trx.transaction.update({
        where: { id: tx.id },
        data: {
          status: update.status,
          metadata: {
            ...(typeof tx.metadata === 'object' && tx.metadata ? tx.metadata : {}),
            providerMessage: update.message,
          },
        },
      });

      // Compensate salary account if a previously debited PENDING transfer failed
      if (tx.status !== 'FAILED' && update.status === 'FAILED') {
        const salaryAccount = await trx.salaryAccount.findUnique({
          where: { userId: tx.userId },
        });
        if (salaryAccount) {
          const reversalTx = await trx.transaction.create({
            data: {
              userId: tx.userId,
              splitExecutionId: tx.splitExecutionId,
              type: 'TRANSFER_REVERSAL',
              status: 'SUCCESS',
              amountMinor: tx.amountMinor,
              currency: tx.currency,
              description: `Reversal for failed transfer ${tx.providerRef}`,
              idempotencyKey: `reversal:${tx.id}`,
            },
          });

          const benId =
            typeof tx.metadata === 'object' && tx.metadata && 'beneficiaryId' in tx.metadata
              ? String((tx.metadata as Record<string, unknown>).beneficiaryId)
              : 'UNKNOWN';

          await ledgerService.transferBetweenAccounts(
            {
              userId: tx.userId,
              transactionId: reversalTx.id,
              from: { type: 'EXTERNAL', id: `BEN:${benId}` },
              to: { type: 'SALARY', id: salaryAccount.id },
              amountMinor: tx.amountMinor,
              description: reversalTx.description ?? undefined,
            },
            trx
          );

          await trx.salaryAccount.update({
            where: { id: salaryAccount.id },
            data: { balanceMinor: { increment: tx.amountMinor } },
          });
        }
      }

      return updatedTx;
    });

    return { processed: true, transaction: updated };
  }
}

export const paymentService = new PaymentService();
