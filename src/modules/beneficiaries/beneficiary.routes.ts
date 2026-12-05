import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { beneficiaryController } from './beneficiary.controller';
import {
  createBeneficiarySchema,
  resolveAccountSchema,
  updateBeneficiarySchema,
} from './beneficiary.schema';

const router = Router();

router.use(authenticate);

router.get('/banks', beneficiaryController.listBanks.bind(beneficiaryController));
router.post(
  '/resolve-account',
  validate(resolveAccountSchema),
  beneficiaryController.resolveAccount.bind(beneficiaryController)
);

router.get('/', beneficiaryController.list.bind(beneficiaryController));
router.post(
  '/',
  validate(createBeneficiarySchema),
  beneficiaryController.create.bind(beneficiaryController)
);
router.get('/:id', beneficiaryController.getById.bind(beneficiaryController));
router.patch(
  '/:id',
  validate(updateBeneficiarySchema),
  beneficiaryController.update.bind(beneficiaryController)
);
router.delete('/:id', beneficiaryController.remove.bind(beneficiaryController));

export default router;
