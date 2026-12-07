import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  splitExecution: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
  },
  salaryAccount: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  splitRule: {
    findMany: vi.fn(),
  },
  transaction: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    aggregate: vi.fn(),
  },
  wallet: {
    update: vi.fn(),
  },
  beneficiary: {
    update: vi.fn(),
  },
  ledgerEntry: {
    create: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock('../../src/infrastructure/database/prisma', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../src/infrastructure/email/email.service', () => ({
  emailService: {
    sendSplitCompletedEmail: vi.fn().mockResolvedValue({ delivered: false, provider: 'test' }),
  },
}));

vi.mock('../../src/infrastructure/providers/payments', () => ({
  getPaymentProvider: () => ({
    name: 'mock-paystack',
    transfer: vi.fn().mockResolvedValue({
      providerRef: 'mock_trf_unit_1',
      recipientCode: 'RCP_1',
      status: 'SUCCESS',
      amountMinor: 10_000_000,
      feeMinor: 1000,
    }),
  }),
  runWithPaymentFallback: vi.fn().mockResolvedValue({
    providerName: 'mock-paystack',
    result: {
      providerRef: 'mock_trf_unit_1',
      recipientCode: 'RCP_1',
      status: 'SUCCESS',
      amountMinor: 10_000_000,
      feeMinor: 1000,
    },
  }),
}));

import { splitService } from '../../src/modules/splits/split.service';

describe('SplitService engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => unknown) =>
      cb(mockPrisma)
    );
    mockPrisma.auditLog.create.mockResolvedValue({ id: 'audit_1' });
  });

  it('returns existing COMPLETED execution idempotently without re-running transfers', async () => {
    const existing = {
      id: 'exec_1',
      userId: 'user_1',
      cycleKey: '2026-12',
      status: 'COMPLETED',
      totalInMinor: 60000000n,
      totalOutMinor: 41000000n,
      remainderMinor: 19000000n,
      transactions: [],
    };
    mockPrisma.splitExecution.findUnique.mockResolvedValue(existing);

    const result = await splitService.executeSplit({
      userId: 'user_1',
      cycleKey: '2026-12',
      amountMinor: 60000000n,
      triggeredBy: 'WEBHOOK',
    });

    expect(result).toBe(existing);
    expect(mockPrisma.splitExecution.create).not.toHaveBeenCalled();
  });

  it('executes FIXED and PERCENTAGE rules into wallet & beneficiary and keeps remainder', async () => {
    mockPrisma.splitExecution.findUnique.mockResolvedValue(null);
    mockPrisma.splitExecution.create.mockResolvedValue({
      id: 'exec_2',
      userId: 'user_1',
      cycleKey: '2026-12',
      status: 'PROCESSING',
      totalInMinor: 60000000n,
    });

    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user_1',
      email: 'ada@example.com',
      firstName: 'Ada',
      kycStatus: 'APPROVED',
    });
    mockPrisma.salaryAccount.findUnique.mockResolvedValue({
      id: 'sal_1',
      userId: 'user_1',
      currency: 'NGN',
    });
    mockPrisma.splitRule.findMany.mockResolvedValue([
      {
        id: 'rule_mother',
        type: 'FIXED',
        value: 10_000_000,
        priority: 1,
        walletId: null,
        beneficiaryId: 'ben_1',
        wallet: null,
        beneficiary: {
          id: 'ben_1',
          name: 'Mother',
          accountNumber: '0123456789',
          bankCode: '058',
          recipientCode: 'RCP_1',
          isActive: true,
        },
      },
      {
        id: 'rule_save',
        type: 'PERCENTAGE',
        value: 20,
        priority: 2,
        walletId: 'wal_1',
        beneficiaryId: null,
        wallet: { id: 'wal_1', name: 'Savings', isActive: true },
        beneficiary: null,
      },
    ]);

    mockPrisma.transaction.findUnique.mockResolvedValue(null);
    let txCounter = 0;
    mockPrisma.transaction.create.mockImplementation(async ({ data }: any) => ({
      id: `tx_${++txCounter}`,
      ...data,
    }));
    mockPrisma.transaction.update.mockImplementation(async ({ where, data }: any) => ({
      id: where.id,
      ...data,
    }));
    mockPrisma.splitExecution.update.mockImplementation(async ({ data }: any) => ({
      id: 'exec_2',
      ...data,
      transactions: [],
    }));

    const result = await splitService.executeSplit({
      userId: 'user_1',
      cycleKey: '2026-12',
      amountMinor: 60_000_000n,
      triggeredBy: 'MANUAL',
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.totalOutMinor).toBe(22_000_000n); // 100k fixed + 20% of 600k (120k)
    expect(result.remainderMinor).toBe(38_000_000n);
    expect(mockPrisma.ledgerEntry.create).toHaveBeenCalledTimes(4); // 2 double-entry pairs
    expect(mockPrisma.wallet.update).toHaveBeenCalledWith({
      where: { id: 'wal_1' },
      data: { balanceMinor: { increment: 12_000_000n } },
    });
  });
});
