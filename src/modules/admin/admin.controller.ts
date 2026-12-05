import { KycStatus, SplitStatus, TransactionStatus } from '@prisma/client';
import { Request, Response, NextFunction } from 'express';
import { adminService } from './admin.service';

export class AdminController {
  async listUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminService.listUsers({
        kycStatus: req.query.kycStatus as KycStatus | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async updateUserKyc(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminService.updateUserKyc(
        req.user!.userId,
        req.params.id,
        req.body
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async listExecutions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminService.listExecutions({
        status: req.query.status as SplitStatus | undefined,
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
      const result = await adminService.listTransactions({
        status: req.query.status as TransactionStatus | undefined,
        type: req.query.type as string | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async listAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminService.listAuditLogs({
        action: req.query.action as string | undefined,
        userId: req.query.userId as string | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async triggerScheduler(req: Request, res: Response, next: NextFunction) {
    try {
      const summary = await adminService.triggerScheduler(req.user!.userId);
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }
}

export const adminController = new AdminController();
