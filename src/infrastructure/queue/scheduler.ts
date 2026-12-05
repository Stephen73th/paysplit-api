import cron, { ScheduledTask } from 'node-cron';
import { env } from '../../config/env';
import { prisma } from '../../infrastructure/database/prisma';
import { ledgerService } from '../../modules/ledger/ledger.service';
import { splitService } from '../../modules/splits/split.service';

let scheduledTask: ScheduledTask | null = null;

export function getCycleKeyForDate(date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Finds users whose expectedSalaryDay matches today (or who have pending funds on payday),
 * checks if they have a positive SALARY balance and have not yet run for the current YYYY-MM cycle,
 * and triggers an idempotent split execution.
 */
export async function runScheduledSplitsCycle(referenceDate = new Date()) {
  const dayOfMonth = referenceDate.getUTCDate();
  const cycleKey = getCycleKeyForDate(referenceDate);

  const candidates = await prisma.user.findMany({
    where: {
      expectedSalaryDay: dayOfMonth,
      salaryAccount: { isActive: true },
      splitRules: { some: { isActive: true } },
    },
    include: {
      salaryAccount: true,
    },
  });

  const results: Array<{ userId: string; status: string; error?: string }> = [];

  for (const user of candidates) {
    if (!user.salaryAccount) continue;
    try {
      const existing = await prisma.splitExecution.findUnique({
        where: { userId_cycleKey: { userId: user.id, cycleKey } },
      });
      if (existing && (existing.status === 'COMPLETED' || existing.status === 'PROCESSING')) {
        continue;
      }

      const balance = await ledgerService.getBalance(user.id, 'SALARY', user.salaryAccount.id);
      if (balance <= 0n) {
        continue;
      }

      const execution = await splitService.executeSplit({
        userId: user.id,
        cycleKey,
        amountMinor: balance,
        triggeredBy: 'SCHEDULER',
      });
      results.push({ userId: user.id, status: execution.status });
    } catch (err) {
      results.push({
        userId: user.id,
        status: 'ERROR',
        error: err instanceof Error ? err.message : 'Unknown scheduler error',
      });
    }
  }

  return { cycleKey, processed: results.length, results };
}

export function startScheduler() {
  if (!env.SCHEDULER_ENABLED || scheduledTask) {
    return;
  }

  // Runs daily at 08:00 UTC (09:00 WAT)
  scheduledTask = cron.schedule('0 8 * * *', async () => {
    try {
      const summary = await runScheduledSplitsCycle();
      console.log(
        `[SCHEDULER] Cycle ${summary.cycleKey} processed ${summary.processed} scheduled splits`
      );
    } catch (err) {
      console.error('[SCHEDULER_ERROR]', err);
    }
  });

  console.log('⏰ Automated split scheduler started (daily 08:00 UTC)');
}

export function stopScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
