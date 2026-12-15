export type HouseholdSplitMode = 'proportional' | 'equal' | 'variable';
export type ExpenseSplitMode = 'proportional' | 'equal' | 'exact' | 'full_a' | 'full_b';
export type PartnerId = 'partnerA' | 'partnerB';

export interface PartnerConfig {
  id: PartnerId;
  name: string;
  monthlyIncome: number;
  customSharePercent?: number;
}

export interface HouseholdTransactionRecord {
  id: string;
  date: string;
  description: string;
  amount: number;
  categoryName?: string;
  sourceName?: string;
  destinationName?: string;
  kind: 'contribution' | 'fund_expense' | 'out_of_pocket' | 'settlement';
  paidBy?: PartnerId;
  splitMode?: ExpenseSplitMode;
  partnerAPercent?: number;
  partnerAAmount?: number;
}

export interface HouseholdMonthlyMetrics {
  ratioA: number;
  ratioB: number;
  ratioAPercent: number;
  ratioBPercent: number;
  monthlyTarget: number;
  expectedA: number;
  expectedB: number;
  transferredA: number;
  transferredB: number;
  outOfPocketA: number;
  outOfPocketB: number;
  effectiveContributionA: number;
  effectiveContributionB: number;
  remainingToFundA: number;
  remainingToFundB: number;
  totalFundExpenses: number;
  totalContributions: number;
  /**
   * Net Splitwise-style settlement balance:
   * > 0 => partnerB owes partnerA
   * < 0 => partnerA owes partnerB
   */
  netBalanceFromBToA: number;
}

export function computePartnerRatios(
  partnerA: PartnerConfig,
  partnerB: PartnerConfig,
  splitMode: HouseholdSplitMode,
): { ratioA: number; ratioB: number } {
  if (splitMode === 'equal') {
    return { ratioA: 0.5, ratioB: 0.5 };
  }

  if (
    typeof partnerA.customSharePercent === 'number'
    && Number.isFinite(partnerA.customSharePercent)
    && partnerA.customSharePercent >= 0
    && partnerA.customSharePercent <= 100
  ) {
    const ratioA = partnerA.customSharePercent / 100;
    return { ratioA, ratioB: 1 - ratioA };
  }

  const incomeA = Math.max(0, partnerA.monthlyIncome || 0);
  const incomeB = Math.max(0, partnerB.monthlyIncome || 0);
  const totalIncome = incomeA + incomeB;

  if (totalIncome <= 0) {
    return { ratioA: 0.5, ratioB: 0.5 };
  }

  const ratioA = incomeA / totalIncome;
  return { ratioA, ratioB: 1 - ratioA };
}

export function computeExpenseShares(
  amount: number,
  defaultRatioA: number,
  splitMode?: ExpenseSplitMode,
  partnerAPercent?: number,
  partnerAAmount?: number,
): { shareA: number; shareB: number } {
  const safeAmount = Math.max(0, amount);
  if (safeAmount === 0) {
    return { shareA: 0, shareB: 0 };
  }

  switch (splitMode || 'proportional') {
    case 'equal':
      return { shareA: safeAmount * 0.5, shareB: safeAmount * 0.5 };
    case 'full_a':
      return { shareA: safeAmount, shareB: 0 };
    case 'full_b':
      return { shareA: 0, shareB: safeAmount };
    case 'exact': {
      if (typeof partnerAAmount === 'number' && Number.isFinite(partnerAAmount)) {
        const clampedA = Math.max(0, Math.min(safeAmount, partnerAAmount));
        return { shareA: clampedA, shareB: safeAmount - clampedA };
      }
      if (typeof partnerAPercent === 'number' && Number.isFinite(partnerAPercent)) {
        const clampedPct = Math.max(0, Math.min(100, partnerAPercent)) / 100;
        const shareA = safeAmount * clampedPct;
        return { shareA, shareB: safeAmount - shareA };
      }
      const shareA = safeAmount * defaultRatioA;
      return { shareA, shareB: safeAmount - shareA };
    }
    case 'proportional':
    default: {
      const shareA = safeAmount * defaultRatioA;
      return { shareA, shareB: safeAmount - shareA };
    }
  }
}

export function calculateHouseholdMonthlyMetrics({
  partnerA,
  partnerB,
  splitMode,
  monthlyTarget,
  entries,
}: {
  partnerA: PartnerConfig;
  partnerB: PartnerConfig;
  splitMode: HouseholdSplitMode;
  monthlyTarget: number;
  entries: HouseholdTransactionRecord[];
}): HouseholdMonthlyMetrics {
  const { ratioA, ratioB } = computePartnerRatios(partnerA, partnerB, splitMode);

  let transferredA = 0;
  let transferredB = 0;
  let outOfPocketA = 0;
  let outOfPocketB = 0;
  let totalFundExpenses = 0;
  let directShareObligationA = 0;
  let directShareObligationB = 0;
  let settlementsFromBToA = 0;

  entries.forEach((entry) => {
    const amt = Math.max(0, entry.amount || 0);
    if (amt === 0) return;

    if (entry.kind === 'contribution') {
      if (entry.paidBy === 'partnerA') transferredA += amt;
      else if (entry.paidBy === 'partnerB') transferredB += amt;
    } else if (entry.kind === 'fund_expense') {
      totalFundExpenses += amt;
    } else if (entry.kind === 'out_of_pocket') {
      totalFundExpenses += amt;
      if (entry.paidBy === 'partnerA') outOfPocketA += amt;
      else if (entry.paidBy === 'partnerB') outOfPocketB += amt;

      const { shareA, shareB } = computeExpenseShares(
        amt,
        ratioA,
        entry.splitMode || (splitMode === 'equal' ? 'equal' : 'proportional'),
        entry.partnerAPercent,
        entry.partnerAAmount,
      );
      directShareObligationA += shareA;
      directShareObligationB += shareB;
    } else if (entry.kind === 'settlement') {
      if (entry.paidBy === 'partnerB') {
        settlementsFromBToA += amt;
      } else if (entry.paidBy === 'partnerA') {
        settlementsFromBToA -= amt;
      }
    }
  });

  const effectiveContributionA = transferredA + outOfPocketA;
  const effectiveContributionB = transferredB + outOfPocketB;
  const totalContributions = effectiveContributionA + effectiveContributionB;

  // In variable mode without a fixed target, use actual monthly household spend as the reference base
  const effectiveTarget = monthlyTarget > 0 ? monthlyTarget : totalFundExpenses;

  let expectedA = 0;
  let expectedB = 0;

  if (splitMode === 'variable' && monthlyTarget <= 0) {
    // Variable mode without fixed target: each partner's fair share is proportional to actual expenses
    const fundOnlyExpenses = Math.max(0, totalFundExpenses - (outOfPocketA + outOfPocketB));
    expectedA = fundOnlyExpenses * ratioA + directShareObligationA;
    expectedB = fundOnlyExpenses * ratioB + directShareObligationB;
  } else {
    const outOfPocketTotal = outOfPocketA + outOfPocketB;
    const basePoolTarget = Math.max(0, effectiveTarget - outOfPocketTotal);
    expectedA = basePoolTarget * ratioA + directShareObligationA;
    expectedB = basePoolTarget * ratioB + directShareObligationB;
  }

  const remainingToFundA = Math.max(0, expectedA - effectiveContributionA);
  const remainingToFundB = Math.max(0, expectedB - effectiveContributionB);

  // Splitwise net balance: positive means B owes A (A overpaid relative to their share vs B)
  const deltaA = effectiveContributionA - expectedA;
  const deltaB = effectiveContributionB - expectedB;
  // Net transfer needed from B to A to equalize relative contributions when expenses are shared
  const netBalanceFromBToA = ((deltaA - deltaB) / 2) - settlementsFromBToA;

  return {
    ratioA,
    ratioB,
    ratioAPercent: Math.round(ratioA * 100),
    ratioBPercent: Math.round(ratioB * 100),
    monthlyTarget: effectiveTarget,
    expectedA,
    expectedB,
    transferredA,
    transferredB,
    outOfPocketA,
    outOfPocketB,
    effectiveContributionA,
    effectiveContributionB,
    remainingToFundA,
    remainingToFundB,
    totalFundExpenses,
    totalContributions,
    netBalanceFromBToA,
  };
}

export function buildHouseholdTags({
  kind,
  paidBy,
  splitMode,
  partnerAPercent,
}: {
  kind: 'contribution' | 'out_of_pocket' | 'fund_expense' | 'settlement';
  paidBy?: PartnerId;
  splitMode?: ExpenseSplitMode;
  partnerAPercent?: number;
}): string[] {
  const tags: string[] = ['caudal:hogar'];
  if (kind === 'contribution' && paidBy) {
    tags.push(`aporte:${paidBy}`);
  } else if (kind === 'out_of_pocket' && paidBy) {
    tags.push(`out-of-pocket:${paidBy}`);
  } else if (kind === 'fund_expense') {
    tags.push('gasto:fondo-comun');
    if (paidBy) tags.push(`registrado-por:${paidBy}`);
  } else if (kind === 'settlement' && paidBy) {
    tags.push(`settlement:${paidBy}`);
  }
  if (splitMode) {
    tags.push(`split:${splitMode}`);
  }
  if (typeof partnerAPercent === 'number' && Number.isFinite(partnerAPercent)) {
    tags.push(`split-a:${Math.round(partnerAPercent)}`);
  }
  return tags;
}

export function parseHouseholdTags(tags: string[] = []): {
  kind?: HouseholdTransactionRecord['kind'];
  paidBy?: PartnerId;
  splitMode?: ExpenseSplitMode;
  partnerAPercent?: number;
} {
  const result: {
    kind?: HouseholdTransactionRecord['kind'];
    paidBy?: PartnerId;
    splitMode?: ExpenseSplitMode;
    partnerAPercent?: number;
  } = {};

  tags.forEach((raw) => {
    const tag = raw.trim().toLowerCase();
    if (tag === 'aporte:partnera') {
      result.kind = 'contribution';
      result.paidBy = 'partnerA';
    } else if (tag === 'aporte:partnerb') {
      result.kind = 'contribution';
      result.paidBy = 'partnerB';
    } else if (tag === 'out-of-pocket:partnera' || tag === 'pagado-por:partnera') {
      result.kind = 'out_of_pocket';
      result.paidBy = 'partnerA';
    } else if (tag === 'out-of-pocket:partnerb' || tag === 'pagado-por:partnerb') {
      result.kind = 'out_of_pocket';
      result.paidBy = 'partnerB';
    } else if (tag === 'settlement:partnera') {
      result.kind = 'settlement';
      result.paidBy = 'partnerA';
    } else if (tag === 'settlement:partnerb') {
      result.kind = 'settlement';
      result.paidBy = 'partnerB';
    } else if (tag === 'gasto:fondo-comun') {
      if (!result.kind) result.kind = 'fund_expense';
    } else if (tag.startsWith('split:')) {
      const mode = tag.slice('split:'.length) as ExpenseSplitMode;
      if (['proportional', 'equal', 'exact', 'full_a', 'full_b'].includes(mode)) {
        result.splitMode = mode;
      }
    } else if (tag.startsWith('split-a:')) {
      const pct = parseFloat(tag.slice('split-a:'.length));
      if (Number.isFinite(pct)) result.partnerAPercent = pct;
    }
  });

  return result;
}
