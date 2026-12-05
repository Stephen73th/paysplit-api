import { Request, Response, NextFunction } from 'express';
import { walletService } from './wallet.service';

export class WalletController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const includeInactive = req.query.includeInactive === 'true';
      const wallets = await walletService.list(req.user!.userId, includeInactive);
      res.json({ success: true, data: wallets });
    } catch (err) {
      next(err);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const wallet = await walletService.create(req.user!.userId, req.body);
      res.status(201).json({ success: true, data: wallet });
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const wallet = await walletService.getById(req.user!.userId, req.params.id);
      res.json({ success: true, data: wallet });
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const wallet = await walletService.update(req.user!.userId, req.params.id, req.body);
      res.json({ success: true, data: wallet });
    } catch (err) {
      next(err);
    }
  }

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await walletService.remove(req.user!.userId, req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const walletController = new WalletController();
