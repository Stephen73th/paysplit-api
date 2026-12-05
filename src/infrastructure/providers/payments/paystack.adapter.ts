import crypto from 'crypto';
import { env } from '../../../config/env';
import { AppError } from '../../../shared/errors/AppError';
import {
  BankInfo,
  CreateDedicatedAccountInput,
  DedicatedAccount,
  PayInEvent,
  PaymentProvider,
  ResolvedAccount,
  TransferInput,
  TransferResult,
  TransferStatus,
} from './payment.port';

interface PaystackResponse<T> {
  status: boolean;
  message: string;
  data: T;
}

export class PaystackAdapter implements PaymentProvider {
  readonly name = 'paystack';
  private readonly secretKey: string;
  private readonly baseUrl: string;

  constructor(secretKey = env.PAYSTACK_SECRET_KEY ?? '', baseUrl = env.PAYSTACK_BASE_URL) {
    if (!secretKey) {
      throw new AppError('PAYSTACK_SECRET_KEY is not configured', 500, 'PROVIDER_NOT_CONFIGURED');
    }
    this.secretKey = secretKey;
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });

    const json = (await res.json()) as PaystackResponse<T>;
    if (!res.ok || !json.status) {
      throw new AppError(
        json.message || `Paystack API error (${res.status})`,
        res.status >= 400 && res.status < 500 ? 400 : 502,
        'PAYSTACK_ERROR'
      );
    }

    return json.data;
  }

  async createDedicatedAccount(input: CreateDedicatedAccountInput): Promise<DedicatedAccount> {
    const customer = await this.request<{ customer_code: string }>('/customer', {
      method: 'POST',
      body: JSON.stringify({
        email: input.email,
        first_name: input.firstName,
        last_name: input.lastName,
        phone: input.phone,
        metadata: { userId: input.userId },
      }),
    });

    const dva = await this.request<{
      id: number;
      account_number: string;
      account_name: string;
      currency: string;
      bank: { name: string };
    }>('/dedicated_account', {
      method: 'POST',
      body: JSON.stringify({
        customer: customer.customer_code,
        preferred_bank: 'wema-bank',
      }),
    });

    return {
      providerRef: String(dva.id),
      accountNumber: dva.account_number,
      bankName: dva.bank?.name ?? 'Wema Bank',
      accountName: dva.account_name,
      currency: dva.currency ?? 'NGN',
    };
  }

  async listBanks(): Promise<BankInfo[]> {
    const banks = await this.request<
      Array<{ name: string; code: string; country: string; currency: string; active: boolean }>
    >('/bank?country=nigeria');

    return banks
      .filter((b) => b.active !== false)
      .map((b) => ({
        name: b.name,
        code: b.code,
        country: b.country || 'Nigeria',
        currency: b.currency || 'NGN',
      }));
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount> {
    const data = await this.request<{
      account_number: string;
      account_name: string;
    }>(`/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`);

    return {
      accountNumber: data.account_number,
      accountName: data.account_name,
      bankCode,
    };
  }

  private async createTransferRecipient(input: TransferInput): Promise<string> {
    const recipient = await this.request<{ recipient_code: string }>('/transferrecipient', {
      method: 'POST',
      body: JSON.stringify({
        type: 'nuban',
        name: input.recipientName,
        account_number: input.recipientAccountNumber,
        bank_code: input.recipientBankCode,
        currency: input.currency || 'NGN',
      }),
    });

    return recipient.recipient_code;
  }

  async transfer(input: TransferInput): Promise<TransferResult> {
    const recipientCode = input.recipientCode ?? (await this.createTransferRecipient(input));

    const data = await this.request<{
      reference: string;
      transfer_code: string;
      status: string;
      amount: number;
    }>('/transfer', {
      method: 'POST',
      body: JSON.stringify({
        source: 'balance',
        amount: input.amountMinor,
        recipient: recipientCode,
        reason: input.narration,
        reference: input.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50),
        currency: input.currency || 'NGN',
      }),
    });

    return {
      providerRef: data.reference || data.transfer_code,
      recipientCode,
      status: this.mapTransferStatus(data.status),
      amountMinor: data.amount ?? input.amountMinor,
    };
  }

  async getTransferStatus(providerRef: string): Promise<TransferResult> {
    const data = await this.request<{
      reference: string;
      status: string;
      amount: number;
    }>(`/transfer/verify/${encodeURIComponent(providerRef)}`);

    return {
      providerRef: data.reference,
      status: this.mapTransferStatus(data.status),
      amountMinor: data.amount,
    };
  }

  async handleWebhook(
    payload: unknown,
    signature?: string,
    rawBody?: string
  ): Promise<{
    type: 'PAY_IN' | 'TRANSFER_UPDATE';
    data: PayInEvent | TransferResult;
  } | null> {
    if (!signature) {
      throw new AppError('Missing Paystack webhook signature', 401, 'INVALID_SIGNATURE');
    }

    const bodyToHash = rawBody ?? JSON.stringify(payload);
    const expected = crypto
      .createHmac('sha512', this.secretKey)
      .update(bodyToHash)
      .digest('hex');

    if (
      expected.length !== signature.length ||
      !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
    ) {
      throw new AppError('Invalid Paystack webhook signature', 401, 'INVALID_SIGNATURE');
    }

    const event = payload as {
      event?: string;
      data?: Record<string, any>;
    };

    if (!event?.event || !event.data) {
      return null;
    }

    if (event.event === 'charge.success') {
      const authorization = event.data.authorization ?? {};
      const receiverAccount =
        authorization.receiver_bank_account_number ??
        event.data.metadata?.accountNumber ??
        '';

      return {
        type: 'PAY_IN',
        data: {
          providerRef: String(event.data.reference ?? event.data.id),
          amountMinor: Number(event.data.amount ?? 0),
          currency: String(event.data.currency ?? 'NGN'),
          accountNumber: String(receiverAccount),
          customerEmail: event.data.customer?.email,
          paidAt: event.data.paid_at ? new Date(event.data.paid_at) : new Date(),
          raw: event.data,
        },
      };
    }

    if (event.event.startsWith('transfer.')) {
      return {
        type: 'TRANSFER_UPDATE',
        data: {
          providerRef: String(event.data.reference ?? event.data.transfer_code),
          status: this.mapTransferStatus(String(event.data.status ?? event.event.split('.')[1])),
          amountMinor: Number(event.data.amount ?? 0),
          message: event.data.complete_message ?? event.event,
        },
      };
    }

    return null;
  }

  private mapTransferStatus(status: string): TransferStatus {
    const normalized = status.toLowerCase();
    if (normalized === 'success') return 'SUCCESS';
    if (normalized === 'failed' || normalized === 'reversed') return 'FAILED';
    return 'PENDING';
  }
}
