import { AccountType, LedgerEntryType, Prisma } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import { AppError } from '../../shared/errors/AppError';

interface CreateEntryInput {
  userId: string;
  transactionId: string;
  accountType: AccountType;
  accountId: string;
  entryType: LedgerEntryType;
  amountMinor: bigint;
  description?: string;
}

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Double-entry ledger service.
 * Balances are always derived from the sum of entries, never mutated in place.
 */
export class LedgerService {
  /**
   * Record a balanced pair of entries (debit + credit).
   * Caller must ensure the amounts match.
   */
  async recordDoubleEntry(
    debit: CreateEntryInput,
    credit: CreateEntryInput,
    tx?: Prisma.TransactionClient
  ) {
    if (debit.amountMinor !== credit.amountMinor) {
      throw new AppError('Debit and credit amounts must match', 500, 'LEDGER_IMBALANCE');
    }

    if (debit.amountMinor <= 0n) {
      throw new AppError('Amount must be positive', 400);
    }

    const execute = async (client: DbClient) => {
      const debitEntry = await client.ledgerEntry.create({ data: debit });
      const creditEntry = await client.ledgerEntry.create({ data: credit });
      return { debitEntry, creditEntry };
    };

    if (tx) {
      return execute(tx);
    }

    return prisma.$transaction((trx) => execute(trx));
  }

  /**
   * Calculate current balance for an account from the ledger.
   * CREDIT increases balance, DEBIT decreases it (for asset accounts).
   */
  async getBalance(
    userId: string,
    accountType: AccountType,
    accountId: string,
    tx?: Prisma.TransactionClient
  ): Promise<bigint> {
    const client: DbClient = tx ?? prisma;
    const result = await client.ledgerEntry.groupBy({
      by: ['entryType'],
      where: { userId, accountType, accountId },
      _sum: { amountMinor: true },
    });

    let balance = 0n;
    for (const row of result) {
      const sum = row._sum.amountMinor ?? 0n;
      if (row.entryType === 'CREDIT') {
        balance += sum;
      } else {
        balance -= sum;
      }
    }
    return balance;
  }

  /**
   * Convenience: credit destination and debit source atomically.
   */
  async transferBetweenAccounts(
    params: {
      userId: string;
      transactionId: string;
      from: { type: AccountType; id: string };
      to: { type: AccountType; id: string };
      amountMinor: bigint;
      description?: string;
    },
    tx?: Prisma.TransactionClient
  ) {
    return this.recordDoubleEntry(
      {
        userId: params.userId,
        transactionId: params.transactionId,
        accountType: params.from.type,
        accountId: params.from.id,
        entryType: 'DEBIT',
        amountMinor: params.amountMinor,
        description: params.description,
      },
      {
        userId: params.userId,
        transactionId: params.transactionId,
        accountType: params.to.type,
        accountId: params.to.id,
        entryType: 'CREDIT',
        amountMinor: params.amountMinor,
        description: params.description,
      },
      tx
    );
  }

  async getBalancesSummary(userId: string) {
    const [salaryAccount, wallets] = await Promise.all([
      prisma.salaryAccount.findUnique({ where: { userId } }),
      prisma.wallet.findMany({ where: { userId, isActive: true } }),
    ]);

    const salaryBalanceMinor = salaryAccount
      ? await this.getBalance(userId, 'SALARY', salaryAccount.id)
      : 0n;

    const walletBalances = await Promise.all(
      wallets.map(async (w) => ({
        walletId: w.id,
        name: w.name,
        category: w.category,
        balanceMinor: await this.getBalance(userId, 'WALLET', w.id),
        targetMinor: w.targetMinor,
      }))
    );

    const totalWalletMinor = walletBalances.reduce((acc, w) => acc + w.balanceMinor, 0n);

    return {
      currency: salaryAccount?.currency ?? 'NGN',
      salaryAccount: salaryAccount
        ? {
            id: salaryAccount.id,
            accountNumber: salaryAccount.accountNumber,
            bankName: salaryAccount.bankName,
            balanceMinor: salaryBalanceMinor,
          }
        : null,
      wallets: walletBalances,
      totalBalanceMinor: salaryBalanceMinor + totalWalletMinor,
    };
  }

  async listEntries(
    userId: string,
    opts: { accountType?: AccountType; accountId?: string; page?: number; limit?: number } = {}
  ) {
    const page = Math.max(opts.page ?? 1, 1);
    const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const skip = (page - 1) * take;

    const where: Prisma.LedgerEntryWhereInput = {
      userId,
      ...(opts.accountType ? { accountType: opts.accountType } : {}),
      ...(opts.accountId ? { accountId: opts.accountId } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.ledgerEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          transaction: {
            select: { id: true, type: true, status: true, description: true },
          },
        },
      }),
      prisma.ledgerEntry.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  async listTransactions(
    userId: string,
    opts: { type?: string; status?: string; page?: number; limit?: number } = {}
  ) {
    const page = Math.max(opts.page ?? 1, 1);
    const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const skip = (page - 1) * take;

    const where: Prisma.TransactionWhereInput = {
      userId,
      ...(opts.type ? { type: opts.type } : {}),
      ...(opts.status ? { status: opts.status as any } : {}),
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
      pagination: {
        page,
        limit: take,
        total,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  async getTransactionById(userId: string, transactionId: string) {
    return prisma.transaction.findFirst({
      where: { id: transactionId, userId },
      include: { ledgerEntries: true, splitExecution: true },
    });
  }
}

export const ledgerService = new LedgerService();
