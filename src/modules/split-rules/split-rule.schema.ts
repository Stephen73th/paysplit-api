import { z } from 'zod';

export const createSplitRuleSchema = z.object({
  body: z
    .object({
      walletId: z.string().min(1).optional(),
      beneficiaryId: z.string().min(1).optional(),
      type: z.enum(['FIXED', 'PERCENTAGE']),
      value: z.number().int().positive(),
      priority: z.number().int().min(0).max(1000).optional(),
    })
    .refine(
      (data) => Boolean(data.walletId) !== Boolean(data.beneficiaryId),
      'Provide exactly one of walletId or beneficiaryId'
    )
    .refine(
      (data) => data.type !== 'PERCENTAGE' || (data.value >= 1 && data.value <= 100),
      'Percentage value must be an integer between 1 and 100'
    ),
});

export const updateSplitRuleSchema = z.object({
  body: z
    .object({
      type: z.enum(['FIXED', 'PERCENTAGE']).optional(),
      value: z.number().int().positive().optional(),
      priority: z.number().int().min(0).max(1000).optional(),
      isActive: z.boolean().optional(),
    })
    .refine(
      (data) =>
        data.type !== 'PERCENTAGE' ||
        data.value === undefined ||
        (data.value >= 1 && data.value <= 100),
      'Percentage value must be an integer between 1 and 100'
    ),
});

export const previewSplitSchema = z.object({
  body: z.object({
    amountMinor: z.union([
      z.number().int().positive(),
      z.string().regex(/^[1-9]\d*$/, 'Must be a positive minor unit integer string'),
    ]),
  }),
});
