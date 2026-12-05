import { z } from 'zod';

export const resolveAccountSchema = z.object({
  body: z.object({
    accountNumber: z.string().trim().regex(/^\d{10}$/, 'Account number must be 10 digits'),
    bankCode: z.string().trim().min(2).max(12),
  }),
});

export const createBeneficiarySchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(80),
    category: z.string().trim().min(1).max(50).optional(),
    accountNumber: z.string().trim().regex(/^\d{10}$/, 'Account number must be 10 digits'),
    bankCode: z.string().trim().min(2).max(12),
    bankName: z.string().trim().min(1).max(80).optional(),
  }),
});

export const updateBeneficiarySchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(80).optional(),
    category: z.string().trim().min(1).max(50).nullable().optional(),
    accountNumber: z.string().trim().regex(/^\d{10}$/, 'Account number must be 10 digits').optional(),
    bankCode: z.string().trim().min(2).max(12).optional(),
    bankName: z.string().trim().min(1).max(80).nullable().optional(),
    isActive: z.boolean().optional(),
  }),
});
