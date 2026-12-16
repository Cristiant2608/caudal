import { normalizeCurrencyCode } from './movement-totals';

export type CashFlowRiskLevel = 'healthy' | 'tight' | 'deficit';
export type AnomalySeverity = 'warning' | 'alert';
export type RunwayStatus = 'strong' | 'moderate' | 'low';

export interface ProjectMonthEndCashFlowInput {
  currentIncome: number;
  currentExpense: number;
  remainingRecurringIncome?: number;
  remainingRecurringExpense?: number;
  dayOfMonth: number;
  daysInMonth: number;
  currencyCode: string;
}

export interface MonthEndCashFlowProjection {
  projectedIncome: number;
  projectedExpense: number;
  projectedNet: number;
  projectedSavingsRate: number;
  riskLevel: CashFlowRiskLevel;
  currencyCode: string;
}

export interface CategorySpendEntry {
  categoryName: string;
  amount: number;
  currencyCode: string;
}

export interface DetectSpendingAnomaliesInput {
  currentMonthByCategory: CategorySpendEntry[];
  priorMonthsByCategory: CategorySpendEntry[][];
  minSpikePercent?: number;
  minAbsoluteDelta?: number;
  currencyCode: string;
}

export interface SpendingAnomaly {
  categoryName: string;
  currentSpend: number;
  threeMonthAvg: number;
  deltaAmount: number;
  deltaPercent: number;
  severity: AnomalySeverity;
}

export interface ComputeRealRunwayInput {
  liquidAssets: number;
  monthlyBurnRate: number;
  excludedHouseholdBalance?: number;
  currencyCode: string;
}

export interface RealRunwayResult {
  months: number | null;
  status: RunwayStatus;
  effectiveLiquidAssets: number;
  currencyCode: string;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(num) ? num : fallback;
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundTo1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Projects end-of-month cash flow by combining actual month-to-date income/expenses,
 * known remaining recurring income/subscriptions, and a linear daily pace estimate
 * for discretionary spending over the remaining days of the month.
 */
export function projectMonthEndCashFlow({
  currentIncome,
  currentExpense,
  remainingRecurringIncome = 0,
  remainingRecurringExpense = 0,
  dayOfMonth,
  daysInMonth,
  currencyCode,
}: ProjectMonthEndCashFlowInput): MonthEndCashFlowProjection {
  const targetCurrency = normalizeCurrencyCode(currencyCode);
  const safeCurrentIncome = Math.max(0, toFiniteNumber(currentIncome, 0));
  const safeCurrentExpense = Math.max(0, toFiniteNumber(currentExpense, 0));
  const safeRemainingIncome = Math.max(0, toFiniteNumber(remainingRecurringIncome, 0));
  const safeRemainingExpense = Math.max(0, toFiniteNumber(remainingRecurringExpense, 0));

  const safeDaysInMonth = Math.max(1, Math.round(toFiniteNumber(daysInMonth, 30)));
  const safeDayOfMonth = Math.round(toFiniteNumber(dayOfMonth, 1));
  const elapsedDays = Math.max(1, Math.min(safeDayOfMonth, safeDaysInMonth));
  const daysRemaining = Math.max(0, safeDaysInMonth - elapsedDays);

  const dailyDiscretionaryPace = safeCurrentExpense / elapsedDays;
  const projectedDiscretionaryRemaining = dailyDiscretionaryPace * daysRemaining;

  const projectedIncome = roundTo2(safeCurrentIncome + safeRemainingIncome);
  const projectedExpense = roundTo2(
    safeCurrentExpense + safeRemainingExpense + projectedDiscretionaryRemaining,
  );
  const projectedNet = roundTo2(projectedIncome - projectedExpense);

  const projectedSavingsRate = projectedIncome > 0
    ? Math.round((projectedNet / projectedIncome) * 100)
    : 0;

  let riskLevel: CashFlowRiskLevel = 'healthy';
  if (projectedNet < 0) {
    riskLevel = 'deficit';
  } else if (projectedIncome <= 0 || projectedSavingsRate < 10) {
    riskLevel = 'tight';
  }

  return {
    projectedIncome,
    projectedExpense,
    projectedNet,
    projectedSavingsRate,
    riskLevel,
    currencyCode: targetCurrency,
  };
}

interface AggregatedCategory {
  displayName: string;
  total: number;
}

function aggregateByCategory(
  entries: CategorySpendEntry[],
  targetCurrency: string,
): Map<string, AggregatedCategory> {
  const map = new Map<string, AggregatedCategory>();
  if (!targetCurrency) {
    return map;
  }

  (entries || []).forEach((entry) => {
    if (!entry) return;
    if (normalizeCurrencyCode(entry.currencyCode) !== targetCurrency) return;

    const trimmedName = String(entry.categoryName || '').trim();
    if (!trimmedName) return;

    const amount = Math.max(0, toFiniteNumber(entry.amount, 0));
    if (amount <= 0) return;

    const key = trimmedName.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      map.set(key, {
        displayName: existing.displayName,
        total: existing.total + amount,
      });
    } else {
      map.set(key, {
        displayName: trimmedName,
        total: amount,
      });
    }
  });

  return map;
}

/**
 * Compares each category's current-month spending against its 3-month rolling average,
 * strictly isolated by currencyCode. Categories with a zero baseline are ignored unless
 * the new spend exceeds a high absolute threshold (10x minAbsoluteDelta).
 */
export function detectSpendingAnomalies({
  currentMonthByCategory,
  priorMonthsByCategory,
  minSpikePercent = 35,
  minAbsoluteDelta = 10,
  currencyCode,
}: DetectSpendingAnomaliesInput): SpendingAnomaly[] {
  const targetCurrency = normalizeCurrencyCode(currencyCode);
  if (!targetCurrency) {
    return [];
  }

  const safeMinSpikePercent = Math.max(0, toFiniteNumber(minSpikePercent, 35));
  const safeMinAbsoluteDelta = Math.max(0, toFiniteNumber(minAbsoluteDelta, 10));
  const hugeZeroBaselineThreshold = Math.max(safeMinAbsoluteDelta * 10, 100);
  const alertPercentThreshold = Math.max(safeMinSpikePercent * 2, 70);

  const currentMap = aggregateByCategory(currentMonthByCategory, targetCurrency);
  const recentPriorMonths = (priorMonthsByCategory || []).slice(-3);
  const priorMaps = recentPriorMonths.map((monthEntries) => (
    aggregateByCategory(monthEntries, targetCurrency)
  ));

  const anomalies: SpendingAnomaly[] = [];

  currentMap.forEach(({ displayName, total: currentSpend }, key) => {
    const priorSum = priorMaps.reduce((sum, monthMap) => (
      sum + (monthMap.get(key)?.total ?? 0)
    ), 0);
    const threeMonthAvg = priorMaps.length > 0 ? priorSum / priorMaps.length : 0;

    if (threeMonthAvg <= 0) {
      if (currentSpend >= hugeZeroBaselineThreshold) {
        anomalies.push({
          categoryName: displayName,
          currentSpend: roundTo2(currentSpend),
          threeMonthAvg: 0,
          deltaAmount: roundTo2(currentSpend),
          deltaPercent: 100,
          severity: 'alert',
        });
      }
      return;
    }

    const deltaAmount = currentSpend - threeMonthAvg;
    const deltaPercent = (deltaAmount / threeMonthAvg) * 100;

    if (deltaPercent >= safeMinSpikePercent && deltaAmount >= safeMinAbsoluteDelta) {
      const severity: AnomalySeverity = deltaPercent >= alertPercentThreshold ? 'alert' : 'warning';
      anomalies.push({
        categoryName: displayName,
        currentSpend: roundTo2(currentSpend),
        threeMonthAvg: roundTo2(threeMonthAvg),
        deltaAmount: roundTo2(deltaAmount),
        deltaPercent: roundTo1(deltaPercent),
        severity,
      });
    }
  });

  const severityRank: Record<AnomalySeverity, number> = {
    alert: 2,
    warning: 1,
  };

  return anomalies.sort((a, b) => {
    const rankDiff = severityRank[b.severity] - severityRank[a.severity];
    if (rankDiff !== 0) return rankDiff;
    if (b.deltaPercent !== a.deltaPercent) return b.deltaPercent - a.deltaPercent;
    return b.deltaAmount - a.deltaAmount;
  });
}

/**
 * Computes real emergency runway in months using liquid assets strictly excluding
 * credit card limits/balances and any shared household fund balance.
 */
export function computeRealRunway({
  liquidAssets,
  monthlyBurnRate,
  excludedHouseholdBalance = 0,
  currencyCode,
}: ComputeRealRunwayInput): RealRunwayResult {
  const targetCurrency = normalizeCurrencyCode(currencyCode);
  const safeLiquidAssets = Math.max(0, toFiniteNumber(liquidAssets, 0));
  const safeExcludedHousehold = Math.max(0, toFiniteNumber(excludedHouseholdBalance, 0));
  const effectiveLiquidAssets = roundTo2(Math.max(0, safeLiquidAssets - safeExcludedHousehold));
  const safeBurnRate = toFiniteNumber(monthlyBurnRate, 0);

  if (safeBurnRate <= 0) {
    return {
      months: null,
      status: effectiveLiquidAssets > 0 ? 'strong' : 'low',
      effectiveLiquidAssets,
      currencyCode: targetCurrency,
    };
  }

  const months = roundTo1(effectiveLiquidAssets / safeBurnRate);

  let status: RunwayStatus = 'low';
  if (months >= 6) {
    status = 'strong';
  } else if (months >= 3) {
    status = 'moderate';
  }

  return {
    months,
    status,
    effectiveLiquidAssets,
    currencyCode: targetCurrency,
  };
}
