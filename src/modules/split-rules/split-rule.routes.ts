import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { splitRuleController } from './split-rule.controller';
import {
  createSplitRuleSchema,
  previewSplitSchema,
  updateSplitRuleSchema,
} from './split-rule.schema';

const router = Router();

router.use(authenticate);

router.get('/', splitRuleController.list.bind(splitRuleController));
router.post(
  '/',
  validate(createSplitRuleSchema),
  splitRuleController.create.bind(splitRuleController)
);
router.post(
  '/preview',
  validate(previewSplitSchema),
  splitRuleController.preview.bind(splitRuleController)
);
router.get('/:id', splitRuleController.getById.bind(splitRuleController));
router.patch(
  '/:id',
  validate(updateSplitRuleSchema),
  splitRuleController.update.bind(splitRuleController)
);
router.delete('/:id', splitRuleController.remove.bind(splitRuleController));

export default router;
