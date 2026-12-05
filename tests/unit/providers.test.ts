import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { MockPaymentAdapter } from '../../src/infrastructure/providers/payments/mock-payment.adapter';
import { PaystackAdapter } from '../../src/infrastructure/providers/payments/paystack.adapter';
import { MockVerificationAdapter } from '../../src/infrastructure/providers/verification/mock-verification.adapter';

describe('Provider adapters', () => {
  it('MockPaymentAdapter creates deterministic dedicated accounts and handles transfers', async () => {
    const adapter = new MockPaymentAdapter();
    const dva1 = await adapter.createDedicatedAccount({
      userId: 'user_123',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Okafor',
    });
    const dva2 = await adapter.createDedicatedAccount({
      userId: 'user_123',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Okafor',
    });

    expect(dva1.accountNumber).toBe(dva2.accountNumber);
    expect(dva1.accountNumber).toMatch(/^99\d{8}$/);

    const okTransfer = await adapter.transfer({
      amountMinor: 500000,
      currency: 'NGN',
      recipientAccountNumber: '0123456789',
      recipientBankCode: '058',
      recipientName: 'Mother',
      narration: 'Monthly allowance',
      idempotencyKey: 'idem_1',
    });
    expect(okTransfer.status).toBe('SUCCESS');

    const failTransfer = await adapter.transfer({
      amountMinor: 500000,
      currency: 'NGN',
      recipientAccountNumber: '0123450000',
      recipientBankCode: '058',
      recipientName: 'Fail Test',
      narration: 'Monthly allowance',
      idempotencyKey: 'idem_2',
    });
    expect(failTransfer.status).toBe('FAILED');
  });

  it('PaystackAdapter verifies HMAC-SHA512 webhook signatures', async () => {
    const secret = 'sk_test_webhook_secret_key_123456';
    const adapter = new PaystackAdapter(secret);
    const payload = {
      event: 'charge.success',
      data: {
        reference: 'ref_abc_123',
        amount: 60000000,
        currency: 'NGN',
        authorization: { receiver_bank_account_number: '9912345678' },
        customer: { email: 'ada@example.com' },
      },
    };
    const rawBody = JSON.stringify(payload);
    const validSig = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');

    const parsed = await adapter.handleWebhook(payload, validSig, rawBody);
    expect(parsed?.type).toBe('PAY_IN');
    if (parsed?.type === 'PAY_IN') {
      expect(parsed.data.amountMinor).toBe(60000000);
      expect(parsed.data.accountNumber).toBe('9912345678');
    }

    await expect(
      adapter.handleWebhook(payload, 'bad_signature', rawBody)
    ).rejects.toThrow('Invalid Paystack webhook signature');
  });

  it('MockVerificationAdapter classifies NIN statuses deterministically', async () => {
    const kyc = new MockVerificationAdapter();
    const approved = await kyc.startKyc({
      userId: 'u1',
      firstName: 'Ada',
      lastName: 'Okafor',
      email: 'ada@example.com',
      country: 'NG',
      idType: 'NIN',
      idNumber: '12345678901',
    });
    expect(approved.status).toBe('APPROVED');

    const rejected = await kyc.startKyc({
      userId: 'u1',
      firstName: 'Ada',
      lastName: 'Okafor',
      email: 'ada@example.com',
      country: 'NG',
      idType: 'NIN',
      idNumber: '12345670000',
    });
    expect(rejected.status).toBe('REJECTED');

    const review = await kyc.startKyc({
      userId: 'u1',
      firstName: 'Ada',
      lastName: 'Okafor',
      email: 'ada@example.com',
      country: 'NG',
      idType: 'BVN',
      idNumber: '12345679999',
    });
    expect(review.status).toBe('IN_REVIEW');
  });
});
