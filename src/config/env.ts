import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') return val.toLowerCase() === 'true';
    return undefined;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  APP_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGIN: z.string().default('*'),

  DATABASE_URL: z.string().min(1),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  DOJAH_APP_ID: z.string().optional(),
  DOJAH_SECRET_KEY: z.string().optional(),
  DOJAH_WEBHOOK_SECRET: z.string().optional(),
  DOJAH_BASE_URL: z.string().url().default('https://api.dojah.io'),

  PAYSTACK_SECRET_KEY: z.string().optional(),
  PAYSTACK_PUBLIC_KEY: z.string().optional(),
  PAYSTACK_BASE_URL: z.string().url().default('https://api.paystack.co'),

  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('PaySplit <onboarding@resend.dev>'),

  SCHEDULER_ENABLED: booleanFromEnv,
  ALLOW_MOCK_PROVIDERS: booleanFromEnv,
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  SCHEDULER_ENABLED: parsed.data.SCHEDULER_ENABLED ?? parsed.data.NODE_ENV !== 'test',
  ALLOW_MOCK_PROVIDERS:
    parsed.data.ALLOW_MOCK_PROVIDERS ?? parsed.data.NODE_ENV !== 'production',
};
