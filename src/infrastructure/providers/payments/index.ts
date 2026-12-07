import { env } from '../../../config/env';
import { AppError } from '../../../shared/errors/AppError';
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

/**
 * Execute a payment provider operation with graceful fallback to MockPaymentAdapter
 * when ALLOW_MOCK_PROVIDERS=true and a starter Paystack account rejects DVA/Transfers.
 */
export async function runWithPaymentFallback<T>(
  operationName: string,
  fn: (provider: PaymentProvider) => Promise<T>
): Promise<{ result: T; providerName: string }> {
  const provider = getPaymentProvider();
  try {
    const result = await fn(provider);
    return { result, providerName: provider.name };
  } catch (err) {
    if (
      env.ALLOW_MOCK_PROVIDERS &&
      provider.name !== 'mock-paystack' &&
      err instanceof AppError &&
      err.code === 'PAYSTACK_ERROR'
    ) {
      console.warn(
        `[PAYSTACK_FALLBACK] ${operationName} falling back to sandbox: ${err.message}`
      );
      const fallback = new MockPaymentAdapter();
      const result = await fn(fallback);
      return { result, providerName: fallback.name };
    }
    throw err;
  }
}

export * from './payment.port';
