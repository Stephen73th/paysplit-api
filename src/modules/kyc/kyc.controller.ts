import { Request, Response, NextFunction } from 'express';
import { kycService } from './kyc.service';

export class KycController {
  async start(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await kycService.startKyc(req.user!.userId, req.body);
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async status(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await kycService.getStatus(req.user!.userId);
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async webhook(req: Request, res: Response, next: NextFunction) {
    try {
      const signature = req.get('x-dojah-signature') ?? undefined;
      const result = await kycService.handleWebhook(req.body, signature);
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const kycController = new KycController();
