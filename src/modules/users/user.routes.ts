import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { userController } from './user.controller';
import { updateProfileSchema } from './user.schema';

const router = Router();

router.use(authenticate);

router.get('/me', userController.getMe.bind(userController));
router.patch('/me', validate(updateProfileSchema), userController.updateMe.bind(userController));
router.get('/me/audit-logs', userController.getMyAuditLogs.bind(userController));

export default router;
