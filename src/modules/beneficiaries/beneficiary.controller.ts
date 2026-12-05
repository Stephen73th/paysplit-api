import { Request, Response, NextFunction } from 'express';
import { beneficiaryService } from './beneficiary.service';

export class BeneficiaryController {
  async listBanks(_req: Request, res: Response, next: NextFunction) {
    try {
      const banks = await beneficiaryService.listBanks();
      res.json({ success: true, data: banks });
    } catch (err) {
      next(err);
    }
  }

  async resolveAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const { accountNumber, bankCode } = req.body;
      const result = await beneficiaryService.resolveAccount(accountNumber, bankCode);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const includeInactive = req.query.includeInactive === 'true';
      const beneficiaries = await beneficiaryService.list(req.user!.userId, includeInactive);
      res.json({ success: true, data: beneficiaries });
    } catch (err) {
      next(err);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const beneficiary = await beneficiaryService.create(req.user!.userId, req.body);
      res.status(201).json({ success: true, data: beneficiary });
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const beneficiary = await beneficiaryService.getById(req.user!.userId, req.params.id);
      res.json({ success: true, data: beneficiary });
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const beneficiary = await beneficiaryService.update(
        req.user!.userId,
        req.params.id,
        req.body
      );
      res.json({ success: true, data: beneficiary });
    } catch (err) {
      next(err);
    }
  }

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await beneficiaryService.remove(req.user!.userId, req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const beneficiaryController = new BeneficiaryController();
