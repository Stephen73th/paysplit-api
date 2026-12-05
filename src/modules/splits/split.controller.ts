import { Request, Response, NextFunction } from 'express';
import { splitService } from './split.service';

export class SplitController {
  async runNow(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await splitService.runNow(req.user!.userId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 20);
      const result = await splitService.listExecutions(req.user!.userId, page, limit);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await splitService.getExecutionById(req.user!.userId, req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async retry(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await splitService.retryExecution(req.user!.userId, req.params.id);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const splitController = new SplitController();
