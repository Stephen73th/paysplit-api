/**
 * Provider-agnostic Payment Port
 * Core engine never imports a specific payment SDK.
 */

export type TransferStatus = 'PENDING' | 'SUCCESS' | 'FAILED' | 'RETRYING';

export interface CreateDedicatedAccountInput {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
}

export interface DedicatedAccount {
  providerRef: string;
  accountNumber: string;
  bankName: string;
  accountName: string;
  currency: string;
}

export interface BankInfo {
  name: string;
  code: string;
  country: string;
  currency: string;
}

export interface ResolvedAccount {
  accountNumber: string;
  accountName: string;
  bankCode: string;
}

export interface TransferInput {
  amountMinor: number; // integer kobo/cents
  currency: string;
  recipientAccountNumber: string;
  recipientBankCode: string;
  recipientName: string;
  recipientCode?: string;
  narration: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface TransferResult {
  providerRef: string;
  recipientCode?: string;
  status: TransferStatus;
  amountMinor: number;
  feeMinor?: number;
  message?: string;
}

export interface PayInEvent {
  providerRef: string;
  amountMinor: number;
  currency: string;
  accountNumber: string; // the dedicated account that received funds
  customerEmail?: string;
  paidAt: Date;
  raw?: unknown;
}

export interface PaymentProvider {
  readonly name: string;

  createDedicatedAccount(input: CreateDedicatedAccountInput): Promise<DedicatedAccount>;

  listBanks(): Promise<BankInfo[]>;

  resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccount>;

  transfer(input: TransferInput): Promise<TransferResult>;

  getTransferStatus(providerRef: string): Promise<TransferResult>;

  /** Handle provider webhooks (pay-in, transfer status updates) */
  handleWebhook(
    payload: unknown,
    signature?: string,
    rawBody?: string
  ): Promise<{
    type: 'PAY_IN' | 'TRANSFER_UPDATE';
    data: PayInEvent | TransferResult;
  } | null>;
}
