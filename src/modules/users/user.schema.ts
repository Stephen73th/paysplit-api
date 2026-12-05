import { z } from 'zod';

export const updateProfileSchema = z.object({
  body: z.object({
    firstName: z.string().trim().min(1).max(50).optional(),
    lastName: z.string().trim().min(1).max(50).optional(),
    phone: z.string().trim().min(7).max(20).optional(),
    country: z.string().trim().length(2).optional(),
    expectedSalaryDay: z.number().int().min(1).max(31).nullable().optional(),
  }),
});
