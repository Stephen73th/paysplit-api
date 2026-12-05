export const APP_NAME = 'PaySplit';

export const CURRENCY = {
  CODE: 'NGN',
  MINOR_UNIT: 100, // kobo
  SYMBOL: '₦',
} as const;

export const KYC_STATUS = {
  PENDING: 'PENDING',
  IN_REVIEW: 'IN_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;

export const TRANSACTION_STATUS = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  RETRYING: 'RETRYING',
} as const;

export const SPLIT_STATUS = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  COMPLETED: 'COMPLETED',
  PARTIAL: 'PARTIAL',
  FAILED: 'FAILED',
} as const;

export const LEDGER_ENTRY_TYPE = {
  DEBIT: 'DEBIT',
  CREDIT: 'CREDIT',
} as const;

export const ACCOUNT_TYPE = {
  SALARY: 'SALARY',
  WALLET: 'WALLET',
  EXTERNAL: 'EXTERNAL',
  SYSTEM: 'SYSTEM',
} as const;

/** Maximum percentage that can be allocated across all percentage rules */
export const MAX_PERCENTAGE_ALLOCATION = 100;

/** Default tier limits (in minor units) before full KYC */
export const UNVERIFIED_LIMITS = {
  MAX_SINGLE_TRANSFER: 50_000_00, // ₦50,000
  MAX_MONTHLY_OUTFLOW: 200_000_00, // ₦200,000
} as const;
