import { z } from 'zod';

const strongPassword = z
  .string()
  .min(8)
  .regex(/[A-Z]/, 'Must contain an uppercase letter')
  .regex(/[a-z]/, 'Must contain a lowercase letter')
  .regex(/[0-9]/, 'Must contain a number');

export const registerSchema = z.object({
  body: z.object({
    firstName: z.string().trim().min(1).max(50),
    lastName: z.string().trim().min(1).max(50),
    email: z.string().trim().email(),
    password: strongPassword,
    phone: z.string().trim().min(7).max(20).optional(),
    country: z.string().trim().length(2).optional(),
    expectedSalaryDay: z.number().int().min(1).max(31).optional(),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email(),
    password: z.string().min(1),
  }),
});

export const refreshTokenSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(1),
  }),
});

export const resendVerificationSchema = z.object({
  body: z.object({
    email: z.string().trim().email(),
  }),
});

export const verifyEmailOtpSchema = z.object({
  body: z.object({
    email: z.string().trim().email(),
    otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().trim().email(),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(1),
    password: strongPassword,
  }),
});
