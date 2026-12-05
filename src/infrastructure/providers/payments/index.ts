import { env } from '../../../config/env';
import { MockPaymentAdapter } from './mock-payment.adapter';
import { PaymentProvider } from './payment.port';
import { PaystackAdapter } from './paystack.adapter';

function isConfiguredSecret(value?: string): boolean {
  return Boolean(value && !value.includes('xxxxxxxx') && value.trim().length > 10);
}

/**
 * Payment provider factory.
 * Uses Paystack when PAYSTACK_SECRET_KEY is configured, otherwise falls back
 * to MockPaymentAdapter in development/test when ALLOW_MOCK_PROVIDERS=true.
 */
export function getPaymentProvider(): PaymentProvider {
  if (isConfiguredSecret(env.PAYSTACK_SECRET_KEY)) {
    return new PaystackAdapter();
  }

  if (env.ALLOW_MOCK_PROVIDERS) {
    return new MockPaymentAdapter();
  }

  throw new Error(
    'Payment provider not configured: set PAYSTACK_SECRET_KEY in environment'
  );
}

export * from './payment.port';
