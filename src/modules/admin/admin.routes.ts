import { Router } from 'express';
import { authenticate, requireAdmin } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { adminController } from './admin.controller';
import { adminUpdateKycSchema } from './admin.schema';

const router = Router();

router.use(authenticate, requireAdmin);

router.get('/users', adminController.listUsers.bind(adminController));
router.patch(
  '/users/:id/kyc',
  validate(adminUpdateKycSchema),
  adminController.updateUserKyc.bind(adminController)
);
router.get('/executions', adminController.listExecutions.bind(adminController));
router.get('/transactions', adminController.listTransactions.bind(adminController));
router.get('/audit-logs', adminController.listAuditLogs.bind(adminController));
router.post('/scheduler/run', adminController.triggerScheduler.bind(adminController));

export default router;
