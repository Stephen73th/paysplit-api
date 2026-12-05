import { RuleType } from '@prisma/client';
import { prisma } from '../../infrastructure/database/prisma';
import { MAX_PERCENTAGE_ALLOCATION } from '../../config/constants';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/utils/audit';
import { allocateBigInt, toMinorBigInt } from '../../shared/utils/money';

export class SplitRuleService {
  async list(userId: string, includeInactive = false) {
    return prisma.splitRule.findMany({
      where: {
        userId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: {
        wallet: { select: { id: true, name: true, category: true, isActive: true } },
        beneficiary: {
          select: {
            id: true,
            name: true,
            category: true,
            accountNumber: true,
            bankCode: true,
            bankName: true,
            isActive: true,
          },
        },
      },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async create(
    userId: string,
    input: {
      walletId?: string;
      beneficiaryId?: string;
      type: RuleType;
      value: number;
      priority?: number;
    }
  ) {
    if (input.walletId) {
      const wallet = await prisma.wallet.findFirst({
        where: { id: input.walletId, userId, isActive: true },
      });
      if (!wallet) {
        throw new NotFoundError('Active wallet');
      }
      const existing = await prisma.splitRule.findUnique({
        where: { walletId: input.walletId },
      });
      if (existing) {
        throw new ConflictError('A split rule already exists for this wallet; update it instead');
      }
    }

    if (input.beneficiaryId) {
      const beneficiary = await prisma.beneficiary.findFirst({
        where: { id: input.beneficiaryId, userId, isActive: true },
      });
      if (!beneficiary) {
        throw new NotFoundError('Active beneficiary');
      }
      const existing = await prisma.splitRule.findUnique({
        where: { beneficiaryId: input.beneficiaryId },
      });
      if (existing) {
        throw new ConflictError(
          'A split rule already exists for this beneficiary; update it instead'
        );
      }
    }

    if (input.type === 'PERCENTAGE') {
      await this.assertPercentageCap(userId, input.value);
    }

    const rule = await prisma.splitRule.create({
      data: {
        userId,
        walletId: input.walletId,
        beneficiaryId: input.beneficiaryId,
        type: input.type,
        value: input.value,
        priority: input.priority ?? 0,
      },
      include: { wallet: true, beneficiary: true },
    });

    await recordAuditLog({
      userId,
      action: 'SPLIT_RULE_CREATED',
      resource: 'SplitRule',
      resourceId: rule.id,
      metadata: { type: rule.type, value: rule.value, priority: rule.priority },
    });

    return rule;
  }

  async getById(userId: string, ruleId: string) {
    const rule = await prisma.splitRule.findFirst({
      where: { id: ruleId, userId },
      include: { wallet: true, beneficiary: true },
    });
    if (!rule) {
      throw new NotFoundError('Split rule');
    }
    return rule;
  }

  async update(
    userId: string,
    ruleId: string,
    input: {
      type?: RuleType;
      value?: number;
      priority?: number;
      isActive?: boolean;
    }
  ) {
    const existing = await prisma.splitRule.findFirst({
      where: { id: ruleId, userId },
    });
    if (!existing) {
      throw new NotFoundError('Split rule');
    }

    const nextType = input.type ?? existing.type;
    const nextValue = input.value ?? existing.value;
    const nextActive = input.isActive ?? existing.isActive;

    if (nextType === 'PERCENTAGE' && (nextValue < 1 || nextValue > 100)) {
      throw new ValidationError('Percentage value must be between 1 and 100');
    }

    if (nextActive && nextType === 'PERCENTAGE') {
      await this.assertPercentageCap(userId, nextValue, ruleId);
    }

    const updated = await prisma.splitRule.update({
      where: { id: ruleId },
      data: {
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.value !== undefined ? { value: input.value } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: { wallet: true, beneficiary: true },
    });

    await recordAuditLog({
      userId,
      action: 'SPLIT_RULE_UPDATED',
      resource: 'SplitRule',
      resourceId: ruleId,
      metadata: { type: updated.type, value: updated.value, isActive: updated.isActive },
    });

    return updated;
  }

  async remove(userId: string, ruleId: string) {
    const existing = await prisma.splitRule.findFirst({
      where: { id: ruleId, userId },
    });
    if (!existing) {
      throw new NotFoundError('Split rule');
    }

    await prisma.splitRule.delete({ where: { id: ruleId } });

    await recordAuditLog({
      userId,
      action: 'SPLIT_RULE_DELETED',
      resource: 'SplitRule',
      resourceId: ruleId,
    });

    return { message: 'Split rule deleted successfully' };
  }

  async preview(userId: string, amountMinorInput: number | string) {
    const total = toMinorBigInt(amountMinorInput);
    const rules = await prisma.splitRule.findMany({
      where: { userId, isActive: true },
      include: { wallet: true, beneficiary: true },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });

    const { allocations, remainder } = allocateBigInt(
      total,
      rules.map((r) => ({
        id: r.id,
        type: r.type,
        value: r.value,
        priority: r.priority,
      }))
    );

    const ruleMap = new Map(rules.map((r) => [r.id, r]));
    return {
      totalInMinor: total,
      totalOutMinor: total - remainder,
      remainderMinor: remainder,
      allocations: allocations.map((a) => {
        const rule = ruleMap.get(a.id)!;
        return {
          ruleId: a.id,
          type: rule.type,
          value: rule.value,
          destinationType: rule.walletId ? 'WALLET' : 'BENEFICIARY',
          destinationId: rule.walletId ?? rule.beneficiaryId,
          destinationName: rule.wallet?.name ?? rule.beneficiary?.name,
          amountMinor: a.amount,
        };
      }),
    };
  }

  private async assertPercentageCap(userId: string, addingPercent: number, excludeRuleId?: string) {
    const activePercentRules = await prisma.splitRule.findMany({
      where: {
        userId,
        isActive: true,
        type: 'PERCENTAGE',
        ...(excludeRuleId ? { id: { not: excludeRuleId } } : {}),
      },
      select: { value: true },
    });

    const currentSum = activePercentRules.reduce((sum, r) => sum + r.value, 0);
    if (currentSum + addingPercent > MAX_PERCENTAGE_ALLOCATION) {
      throw new ValidationError(
        `Total percentage rules cannot exceed ${MAX_PERCENTAGE_ALLOCATION}% (current: ${currentSum}%, attempted to add: ${addingPercent}%)`
      );
    }
  }
}

export const splitRuleService = new SplitRuleService();
