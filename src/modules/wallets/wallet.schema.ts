import { z } from 'zod';

const minorAmountSchema = z.union([
  z.number().int().nonnegative(),
  z.string().regex(/^\d+$/, 'Must be a non-negative integer minor unit string'),
]);

export const createWalletSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(80),
    category: z.string().trim().min(1).max(50).optional(),
    targetMinor: minorAmountSchema.optional(),
  }),
});

export const updateWalletSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(80).optional(),
    category: z.string().trim().min(1).max(50).nullable().optional(),
    targetMinor: minorAmountSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  }),
});
