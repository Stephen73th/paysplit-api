import crypto from 'crypto';
import {
  StartKycInput,
  StartKycResult,
  VerificationProvider,
  VerificationResult,
  VerificationStatus,
} from './verification.port';

/**
 * Deterministic sandbox KYC verifier used in dev/test when Dojah keys are absent.
 * - idNumber ending in "0000" -> REJECTED
 * - idNumber ending in "9999" -> IN_REVIEW
 * - any other valid 11-digit NIN/BVN -> APPROVED
 */
export class MockVerificationAdapter implements VerificationProvider {
  readonly name = 'mock-dojah';

  async startKyc(input: StartKycInput): Promise<StartKycResult> {
    const ref = `mock_kyc_${crypto.randomUUID().slice(0, 12)}`;
    let status: VerificationStatus = 'APPROVED';
    let message = `${input.idType} verified in sandbox mode`;

    if (input.idNumber.endsWith('0000')) {
      status = 'REJECTED';
      message = 'Simulated KYC rejection in sandbox mode';
    } else if (input.idNumber.endsWith('9999')) {
      status = 'IN_REVIEW';
      message = 'KYC queued for manual review in sandbox mode';
    }

    return {
      providerRef: ref,
      status,
      message,
    };
  }

  async getStatus(providerRef: string): Promise<VerificationResult> {
    return {
      providerRef,
      status: 'APPROVED',
      verifiedAt: new Date(),
    };
  }

  async handleWebhook(payload: unknown): Promise<VerificationResult | null> {
    const body = payload as Record<string, any>;
    if (!body?.providerRef) return null;

    const status = (String(body.status ?? 'APPROVED').toUpperCase()) as VerificationStatus;
    return {
      providerRef: String(body.providerRef),
      status,
      verifiedAt: status === 'APPROVED' ? new Date() : undefined,
      rejectionReason: body.rejectionReason,
      raw: payload,
    };
  }
}
