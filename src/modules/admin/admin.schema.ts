import { z } from 'zod';

export const adminUpdateKycSchema = z.object({
  body: z.object({
    status: z.enum(['APPROVED', 'REJECTED', 'IN_REVIEW']),
    reason: z.string().trim().max(255).optional(),
  }),
});
