import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { splitController } from './split.controller';

const router = Router();

router.use(authenticate);

router.get('/', splitController.list.bind(splitController));
router.post('/run-now', splitController.runNow.bind(splitController));
router.get('/:id', splitController.getById.bind(splitController));
router.post('/:id/retry', splitController.retry.bind(splitController));

export default router;
