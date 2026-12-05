import { z } from 'zod';

export const simulateSalarySchema = z.object({
  body: z.object({
    amountMinor: z.union([
      z.number().int().positive(),
      z.string().regex(/^[1-9]\d*$/, 'Must be a positive integer minor unit string'),
    ]),
    cycleKey: z.string().trim().min(1).max(64).optional(),
    autoSplit: z.boolean().optional(),
  }),
});
