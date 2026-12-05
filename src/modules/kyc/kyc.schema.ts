import { z } from 'zod';

export const startKycSchema = z.object({
  body: z.object({
    idType: z.enum(['NIN', 'BVN', 'PASSPORT', 'NATIONAL_ID']),
    idNumber: z.string().trim().min(6).max(32),
    livenessToken: z.string().trim().min(1).optional(),
    metadata: z.record(z.unknown()).optional(),
  }),
});
