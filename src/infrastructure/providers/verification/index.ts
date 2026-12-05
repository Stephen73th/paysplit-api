import { env } from '../../../config/env';
import { DojahAdapter } from './dojah.adapter';
import { MockVerificationAdapter } from './mock-verification.adapter';
import { VerificationProvider } from './verification.port';

function hasDojahCredentials(): boolean {
  return Boolean(
    env.DOJAH_APP_ID &&
      env.DOJAH_SECRET_KEY &&
      env.DOJAH_APP_ID.trim().length > 0 &&
      env.DOJAH_SECRET_KEY.trim().length > 0
  );
}

/**
 * Region router – selects the correct adapter based on user country.
 */
export function getVerificationProvider(country: string): VerificationProvider {
  const normalized = country.toUpperCase();

  if (normalized === 'NG' || normalized === 'NIGERIA') {
    if (hasDojahCredentials()) {
      return new DojahAdapter();
    }
    if (env.ALLOW_MOCK_PROVIDERS) {
      return new MockVerificationAdapter();
    }
    throw new Error('Dojah credentials (DOJAH_APP_ID, DOJAH_SECRET_KEY) are not configured');
  }

  if (env.ALLOW_MOCK_PROVIDERS) {
    return new MockVerificationAdapter();
  }

  throw new Error(`No verification provider configured for country: ${country}`);
}

export * from './verification.port';
