import crypto from 'crypto';
import { env } from '../../../config/env';
import { AppError } from '../../../shared/errors/AppError';
import {
  StartKycInput,
  StartKycResult,
  VerificationProvider,
  VerificationResult,
  VerificationStatus,
} from './verification.port';

export class DojahAdapter implements VerificationProvider {
  readonly name = 'dojah';
  private readonly appId: string;
  private readonly secretKey: string;
  private readonly baseUrl: string;

  constructor(
    appId = env.DOJAH_APP_ID ?? '',
    secretKey = env.DOJAH_SECRET_KEY ?? '',
    baseUrl = env.DOJAH_BASE_URL
  ) {
    if (!appId || !secretKey) {
      throw new AppError('DOJAH_APP_ID and DOJAH_SECRET_KEY are required', 500, 'PROVIDER_NOT_CONFIGURED');
    }
    this.appId = appId;
    this.secretKey = secretKey;
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        AppId: this.appId,
        Authorization: this.secretKey,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });

    const json = (await res.json()) as { entity?: T; error?: string; message?: string };
    if (!res.ok) {
      throw new AppError(
        json.error || json.message || `Dojah verification failed (${res.status})`,
        res.status >= 400 && res.status < 500 ? 400 : 502,
        'DOJAH_ERROR'
      );
    }

    return (json.entity ?? (json as unknown as T));
  }

  async startKyc(input: StartKycInput): Promise<StartKycResult> {
    if (input.idType !== 'NIN' && input.idType !== 'BVN') {
      throw new AppError(
        `Dojah supports NIN and BVN verification; received ${input.idType}`,
        400,
        'UNSUPPORTED_ID_TYPE'
      );
    }

    const endpoint =
      input.idType === 'NIN'
        ? `/api/v1/kyc/nin?nin=${encodeURIComponent(input.idNumber)}`
        : `/api/v1/kyc/bvn/full?bvn=${encodeURIComponent(input.idNumber)}`;

    const entity = await this.request<Record<string, unknown>>(endpoint, { method: 'GET' });

    const apiFirstName = String(entity.first_name ?? entity.firstName ?? '').toLowerCase();
    const apiLastName = String(entity.last_name ?? entity.lastName ?? '').toLowerCase();
    const firstMatch = !apiFirstName || apiFirstName === input.firstName.toLowerCase();
    const lastMatch = !apiLastName || apiLastName === input.lastName.toLowerCase();

    let status: VerificationStatus = 'IN_REVIEW';
    if (firstMatch && lastMatch) {
      // If a selfie/liveness token or photo was supplied, mark approved; otherwise approve basic NIN/BVN match
      status = 'APPROVED';
    } else {
      status = 'REJECTED';
    }

    const providerRef = `dojah_${input.idType.toLowerCase()}_${crypto.randomUUID().slice(0, 12)}`;

    return {
      providerRef,
      status,
      message:
        status === 'APPROVED'
          ? `${input.idType} verified with Dojah`
          : 'Submitted identity details do not match registry record',
    };
  }

  async getStatus(providerRef: string): Promise<VerificationResult> {
    return {
      providerRef,
      status: 'IN_REVIEW',
    };
  }

  async handleWebhook(payload: unknown, signature?: string): Promise<VerificationResult | null> {
    if (env.DOJAH_WEBHOOK_SECRET) {
      if (!signature) {
        throw new AppError('Missing Dojah webhook signature', 401, 'INVALID_SIGNATURE');
      }
      const expected = crypto
        .createHmac('sha256', env.DOJAH_WEBHOOK_SECRET)
        .update(JSON.stringify(payload))
        .digest('hex');

      if (
        expected.length !== signature.length ||
        !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
      ) {
        throw new AppError('Invalid Dojah webhook signature', 401, 'INVALID_SIGNATURE');
      }
    }

    const body = payload as Record<string, any>;
    const ref = body?.reference_id ?? body?.providerRef ?? body?.verification_id;
    if (!ref) return null;

    const rawStatus = String(body?.status ?? body?.verification_status ?? '').toUpperCase();
    let status: VerificationStatus = 'IN_REVIEW';
    if (rawStatus === 'APPROVED' || rawStatus === 'VERIFIED' || rawStatus === 'COMPLETED') {
      status = 'APPROVED';
    } else if (rawStatus === 'REJECTED' || rawStatus === 'FAILED') {
      status = 'REJECTED';
    }

    return {
      providerRef: String(ref),
      status,
      verifiedAt: status === 'APPROVED' ? new Date() : undefined,
      rejectionReason: body?.reason ?? body?.rejectionReason,
      raw: payload,
    };
  }
}
