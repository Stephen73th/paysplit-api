import { Request, Response, NextFunction } from 'express';
import { paymentService } from './payment.service';

export class PaymentController {
  async provisionSalaryAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await paymentService.provisionSalaryAccount(req.user!.userId);
      res.status(account.alreadyProvisioned ? 200 : 201).json({
        success: true,
        data: account,
      });
    } catch (err) {
      next(err);
    }
  }

  async getSalaryAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await paymentService.getSalaryAccount(req.user!.userId);
      res.json({ success: true, data: account });
    } catch (err) {
      next(err);
    }
  }

  async simulateSalary(req: Request, res: Response, next: NextFunction) {
    try {
      const { amountMinor, cycleKey, autoSplit } = req.body;
      const result = await paymentService.simulateSalaryDeposit(req.user!.userId, amountMinor, {
        cycleKey,
        autoSplit,
      });
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async paystackWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const signature = req.get('x-paystack-signature') ?? undefined;
      const rawBody = (req as Request & { rawBody?: string }).rawBody;
      const result = await paymentService.handlePaystackWebhook(req.body, signature, rawBody);
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async verifyTransfer(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await paymentService.verifyTransfer(
        req.user!.userId,
        req.params.transactionId
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

export const paymentController = new PaymentController();
