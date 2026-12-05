import { describe, expect, it } from 'vitest';
import {
  allocate,
  allocateBigInt,
  fromMinorUnits,
  percentageOfBigInt,
  toMinorBigInt,
  toMinorUnits,
} from '../../src/shared/utils/money';

describe('Money utilities & Split allocation math', () => {
  it('converts major units to integer minor units without floating-point drift', () => {
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits('600000')).toBe(60000000);
    expect(fromMinorUnits(60000000)).toBe(600000);
    expect(toMinorBigInt('60000000')).toBe(60000000n);
  });

  it('calculates exact BigInt percentages', () => {
    expect(percentageOfBigInt(60000000n, 10)).toBe(6000000n);
    expect(percentageOfBigInt(1000n, 33)).toBe(330n);
  });

  it('allocates the ₦600,000 assignment scenario accurately (fixed first, then percentage)', () => {
    // ₦600,000 = 60,000,000 kobo
    // Rules: 10% (60k), 100k fixed to mother, 50k fixed to brother, 200k fixed to savings
    const total = 60_000_000n;
    const result = allocateBigInt(total, [
      { id: 'pct-10', type: 'PERCENTAGE', value: 10, priority: 1 },
      { id: 'mother', type: 'FIXED', value: 10_000_000, priority: 2 },
      { id: 'brother', type: 'FIXED', value: 5_000_000, priority: 3 },
      { id: 'savings', type: 'FIXED', value: 20_000_000, priority: 4 },
    ]);

    expect(result.allocations).toEqual([
      { id: 'mother', amount: 10_000_000n },
      { id: 'brother', amount: 5_000_000n },
      { id: 'savings', amount: 20_000_000n },
      { id: 'pct-10', amount: 6_000_000n },
    ]);
    expect(result.remainder).toBe(19_000_000n);

    const sum = result.allocations.reduce((acc, a) => acc + a.amount, 0n);
    expect(sum + result.remainder).toBe(total);
  });

  it('caps allocations cleanly when rules exceed incoming salary', () => {
    const result = allocate(10000, [
      { id: 'r1', type: 'FIXED', value: 7000, priority: 1 },
      { id: 'r2', type: 'FIXED', value: 5000, priority: 2 },
      { id: 'r3', type: 'PERCENTAGE', value: 20, priority: 3 },
    ]);

    expect(result.allocations).toEqual([
      { id: 'r1', amount: 7000 },
      { id: 'r2', amount: 3000 },
    ]);
    expect(result.remainder).toBe(0);
  });
});
