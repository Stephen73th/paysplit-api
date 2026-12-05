import { Request, Response, NextFunction } from 'express';
import { userService } from './user.service';

export class UserController {
  async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await userService.getMe(req.user!.userId);
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  }

  async updateMe(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await userService.updateMe(req.user!.userId, req.body);
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  }

  async getMyAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 20);
      const result = await userService.getMyAuditLogs(req.user!.userId, page, limit);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const userController = new UserController();
