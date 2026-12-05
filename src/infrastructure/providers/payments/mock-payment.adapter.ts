import crypto from 'crypto';
import {
  BankInfo,
  CreateDedicatedAccountInput,
  DedicatedAccount,
  PayInEvent,
  PaymentProvider,
  ResolvedAccount,
  TransferInput,
  TransferResult,
} from './payment.port';

const NIGERIAN_SANDBOX_BANKS: BankInfo[] = [
  { name: 'Access Bank', code: '044', country: 'Nigeria', currency: 'NGN' },
  { name: 'GTBank', code: '058', country: 'Nigeria', currency: 'NGN' },
  { name: 'Zenith Bank', code: '057', country: 'Nigeria', currency: 'NGN' },
  { name: 'First Bank of Nigeria', code: '011', country: 'Nigeria', currency: 'NGN' },
  { name: 'United Bank for Africa', code: '033', country: 'Nigeria', currency: 'NGN' },
  { name: 'Kuda Bank', code: '50211', country: 'Nigeria', currency: 'NGN' },
  { name: 'OPay', code: '999992', country: 'Nigeria', currency: 'NGN' },
  { name: 'Wema Bank', code: '035', country: 'Nigeria', currency: 'NGN' },
];

/**
 * Deterministic local/sandbox payment adapter used when Paystack keys are not configured.
 */
export class MockPaymentAdapter implements PaymentProvider {
  readonly name = 'mock-paystack';

  async createDedicatedAccount(input: CreateDedicatedAccountInput): Promise<DedicatedAccount> {
    const hash = crypto.createHash('sha256').update(input.userId).digest('hex');
    const numericSuffix = String(parseInt(hash.slice(0, 10), 16)).padStart(10, '0').slice(0, 8);
    return {
      providerRef: `mock_dva_${input.userId.slice(0, 8)}`,
      accountNumber: `99${numericSuffix}`,
      bankName: 'Wema Bank (Sandbox)',
      accountName: `PAYSPLIT/${input.firstName.toUpperCase()} ${input.lastName.toUpperCase()}`,
      currency: 'NGN',
    };
  }

  async listBanks(): Promise<BankInfo[]> {
    return NIGERIAN_SANDBOX_BANKS;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    return {
      accountNumber,
      accountName: `SANDBOX ACCOUNT ${accountNumber.slice(-4)}`,
      bankCode,
    };
  }

  async transfer(input: TransferInput): Promise<TransferResult> {
    const shouldFail = input.recipientAccountNumber.endsWith('0000');
    return {
      providerRef: `mock_trf_${crypto.randomUUID().slice(0, 12)}`,
      recipientCode: input.recipientCode ?? `RCP_mock_${input.recipientAccountNumber.slice(-4)}`,
      status: shouldFail ? 'FAILED' : 'SUCCESS',
      amountMinor: input.amountMinor,
      feeMinor: 1000, // ₦10.00 mock fee
      message: shouldFail ? 'Simulated transfer failure' : 'Sandbox transfer completed',
    };
  }

  async getTransferStatus(providerRef: string): Promise<TransferResult> {
    return {
      providerRef,
      status: 'SUCCESS',
      amountMinor: 0,
      message: 'Sandbox transfer verified',
    };
  }

  async handleWebhook(
    payload: unknown
  ): Promise<{
    type: 'PAY_IN' | 'TRANSFER_UPDATE';
    data: PayInEvent | TransferResult;
  } | null> {
    const event = payload as { event?: string; data?: Record<string, any> };
    if (!event?.event || !event.data) return null;

    if (event.event === 'charge.success') {
      return {
        type: 'PAY_IN',
        data: {
          providerRef: String(event.data.reference ?? `mock_in_${Date.now()}`),
          amountMinor: Number(event.data.amount ?? 0),
          currency: String(event.data.currency ?? 'NGN'),
          accountNumber: String(
            event.data.authorization?.receiver_bank_account_number ??
              event.data.accountNumber ??
              ''
          ),
          customerEmail: event.data.customer?.email,
          paidAt: new Date(),
          raw: event.data,
        },
      };
    }

    if (event.event.startsWith('transfer.')) {
      return {
        type: 'TRANSFER_UPDATE',
        data: {
          providerRef: String(event.data.reference ?? ''),
          status: event.event === 'transfer.success' ? 'SUCCESS' : 'FAILED',
          amountMinor: Number(event.data.amount ?? 0),
        },
      };
    }

    return null;
  }
}
