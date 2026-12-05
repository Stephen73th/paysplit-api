import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { paymentController } from './payment.controller';
import { simulateSalarySchema } from './payment.schema';

const router = Router();

// Public webhook endpoint (signature verified inside PaystackAdapter)
router.post('/webhooks/paystack', paymentController.paystackWebhook.bind(paymentController));

// Authenticated payment endpoints
router.post(
  '/salary-account',
  authenticate,
  paymentController.provisionSalaryAccount.bind(paymentController)
);
router.get(
  '/salary-account',
  authenticate,
  paymentController.getSalaryAccount.bind(paymentController)
);
router.post(
  '/simulate-salary',
  authenticate,
  validate(simulateSalarySchema),
  paymentController.simulateSalary.bind(paymentController)
);
router.post(
  '/transfers/:transactionId/verify',
  authenticate,
  paymentController.verifyTransfer.bind(paymentController)
);

export default router;
