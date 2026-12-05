/**
 * Money helpers – ALWAYS work in integer minor units (kobo/cents).
 * Never use floating point for monetary values.
 */

export type MinorUnits = number; // integer

export function toMinorUnits(amount: number | string): MinorUnits {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (Number.isNaN(n) || !Number.isFinite(n) || n < 0) {
    throw new Error('Invalid amount');
  }
  return Math.round(n * 100);
}

export function toMinorBigInt(amount: number | string | bigint): bigint {
  if (typeof amount === 'bigint') {
    if (amount < 0n) throw new Error('Amount cannot be negative');
    return amount;
  }
  if (typeof amount === 'number') {
    if (!Number.isSafeInteger(amount) && !Number.isFinite(amount)) {
      throw new Error('Invalid amount');
    }
    if (amount < 0) throw new Error('Amount cannot be negative');
    return BigInt(Math.round(amount));
  }
  const trimmed = amount.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('Invalid minor unit string');
  }
  return BigInt(trimmed);
}

export function fromMinorUnits(minor: MinorUnits | bigint): number {
  return Number(minor) / 100;
}

export function formatMoney(minor: MinorUnits | bigint, currency = 'NGN'): string {
  const major = fromMinorUnits(minor);
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(major);
}

/** Allocate percentage of an amount, returning integer minor units */
export function percentageOf(amount: MinorUnits, percent: number): MinorUnits {
  return Math.floor((amount * percent) / 100);
}

export function percentageOfBigInt(amount: bigint, percent: number): bigint {
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
    throw new Error('Percent must be an integer between 0 and 100');
  }
  return (amount * BigInt(percent)) / 100n;
}

/**
 * Distribute a total according to fixed amounts + percentages.
 * Deterministic order: caller-supplied order within FIXED first, then PERCENTAGE.
 * Returns the allocated amounts and the remainder.
 * Guarantees: sum(allocated) + remainder === total
 */
export function allocateBigInt(
  total: bigint,
  rules: Array<{ type: 'FIXED' | 'PERCENTAGE'; value: number; id: string; priority?: number }>
): { allocations: Array<{ id: string; amount: bigint }>; remainder: bigint } {
  if (total < 0n) {
    throw new Error('Total cannot be negative');
  }

  const ordered = [...rules].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
  let remaining = total;
  const allocations: Array<{ id: string; amount: bigint }> = [];

  for (const rule of ordered.filter((r) => r.type === 'FIXED')) {
    if (remaining <= 0n) break;
    const desired = BigInt(rule.value);
    const amount = desired <= remaining ? desired : remaining;
    if (amount > 0n) {
      allocations.push({ id: rule.id, amount });
      remaining -= amount;
    }
  }

  for (const rule of ordered.filter((r) => r.type === 'PERCENTAGE')) {
    if (remaining <= 0n) break;
    const calculated = percentageOfBigInt(total, rule.value);
    const amount = calculated <= remaining ? calculated : remaining;
    if (amount > 0n) {
      allocations.push({ id: rule.id, amount });
      remaining -= amount;
    }
  }

  return { allocations, remainder: remaining };
}

/**
 * Number-based allocate helper kept for convenience/testing.
 */
export function allocate(
  total: MinorUnits,
  rules: Array<{ type: 'FIXED' | 'PERCENTAGE'; value: number; id: string; priority?: number }>
): { allocations: Array<{ id: string; amount: MinorUnits }>; remainder: MinorUnits } {
  const result = allocateBigInt(BigInt(Math.round(total)), rules);
  return {
    allocations: result.allocations.map((a) => ({
      id: a.id,
      amount: Number(a.amount),
    })),
    remainder: Number(result.remainder),
  };
}
