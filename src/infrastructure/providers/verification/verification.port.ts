/**
 * Provider-agnostic Verification Port
 * Core engine never imports a specific KYC SDK.
 */

export type VerificationStatus =
  | 'PENDING'
  | 'IN_REVIEW'
  | 'APPROVED'
  | 'REJECTED';

export interface StartKycInput {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  country: string;
  idType: 'NIN' | 'BVN' | 'PASSPORT' | 'NATIONAL_ID';
  idNumber: string;
  // for liveness – usually a session/token from provider widget
  metadata?: Record<string, unknown>;
}

export interface StartKycResult {
  providerRef: string;
  status: VerificationStatus;
  redirectUrl?: string; // if provider uses hosted flow
  message?: string;
}

export interface VerificationResult {
  providerRef: string;
  status: VerificationStatus;
  verifiedAt?: Date;
  rejectionReason?: string;
  raw?: unknown;
}

export interface VerificationProvider {
  readonly name: string;

  startKyc(input: StartKycInput): Promise<StartKycResult>;

  getStatus(providerRef: string): Promise<VerificationResult>;

  handleWebhook(payload: unknown, signature?: string): Promise<VerificationResult | null>;
}
