import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { validate } from '../../shared/middleware/validate.middleware';
import { walletController } from './wallet.controller';
import { createWalletSchema, updateWalletSchema } from './wallet.schema';

const router = Router();

router.use(authenticate);

router.get('/', walletController.list.bind(walletController));
router.post('/', validate(createWalletSchema), walletController.create.bind(walletController));
router.get('/:id', walletController.getById.bind(walletController));
router.patch('/:id', validate(updateWalletSchema), walletController.update.bind(walletController));
router.delete('/:id', walletController.remove.bind(walletController));

export default router;
