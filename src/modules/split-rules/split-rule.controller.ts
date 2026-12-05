import { Request, Response, NextFunction } from 'express';
import { splitRuleService } from './split-rule.service';

export class SplitRuleController {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const includeInactive = req.query.includeInactive === 'true';
      const rules = await splitRuleService.list(req.user!.userId, includeInactive);
      res.json({ success: true, data: rules });
    } catch (err) {
      next(err);
    }
  }

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const rule = await splitRuleService.create(req.user!.userId, req.body);
      res.status(201).json({ success: true, data: rule });
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const rule = await splitRuleService.getById(req.user!.userId, req.params.id);
      res.json({ success: true, data: rule });
    } catch (err) {
      next(err);
    }
  }

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const rule = await splitRuleService.update(req.user!.userId, req.params.id, req.body);
      res.json({ success: true, data: rule });
    } catch (err) {
      next(err);
    }
  }

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await splitRuleService.remove(req.user!.userId, req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async preview(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await splitRuleService.preview(req.user!.userId, req.body.amountMinor);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const splitRuleController = new SplitRuleController();
