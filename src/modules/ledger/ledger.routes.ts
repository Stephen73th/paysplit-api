import { Router } from 'express';
import { authenticate } from '../../shared/middleware/auth.middleware';
import { ledgerController } from './ledger.controller';

const router = Router();

router.use(authenticate);

router.get('/balances', ledgerController.getBalances.bind(ledgerController));
router.get('/entries', ledgerController.listEntries.bind(ledgerController));
router.get('/transactions', ledgerController.listTransactions.bind(ledgerController));
router.get('/transactions/:id', ledgerController.getTransactionById.bind(ledgerController));

export default router;
