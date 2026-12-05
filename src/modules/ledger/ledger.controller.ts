import { AccountType } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import { NotFoundError } from '../../shared/errors/AppError';
import { ledgerService } from './ledger.service';

export class LedgerController {
  async getBalances(req: Request, res: Response, next: NextFunction) {
    try {
      const summary = await ledgerService.getBalancesSummary(req.user!.userId);
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }

  async listEntries(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ledgerService.listEntries(req.user!.userId, {
        accountType: req.query.accountType as AccountType | undefined,
        accountId: req.query.accountId as string | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async listTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ledgerService.listTransactions(req.user!.userId, {
        type: req.query.type as string | undefined,
        status: req.query.status as string | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async getTransactionById(req: Request, res: Response, next: NextFunction) {
    try {
      const tx = await ledgerService.getTransactionById(req.user!.userId, req.params.id);
      if (!tx) throw new NotFoundError('Transaction');
      res.json({ success: true, data: tx });
    } catch (err) {
      next(err);
    }
  }
}

export const ledgerController = new LedgerController();
