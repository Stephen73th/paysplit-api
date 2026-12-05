import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { kycController } from './kyc.controller';
import { startKycSchema } from './kyc.schema';

const router = Router();

// Public webhook endpoint (verified via provider signature)
router.post('/webhook', kycController.webhook.bind(kycController));

// Authenticated KYC endpoints
router.post(
  '/start',
  authenticate,
  validate(startKycSchema),
  kycController.start.bind(kycController)
);
router.get('/status', authenticate, kycController.status.bind(kycController));

export default router;
