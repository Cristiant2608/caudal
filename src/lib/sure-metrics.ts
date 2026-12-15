import type { AccountType } from '../models/accounts';
import { normalizeCurrencyCode } from './movement-totals';

export interface MonthlyForecastInput {
  earned: number;
  totalSpent: number;
  spentOnBudgets: number;
  totalBudgetLimit: number;
  dayOfMonth: number;
  daysInMonth: number;
}

export interface MonthlyForecastResult {
  elapsedDays: number;
  daysRemaining: number;
  avgDailySpend: number;
  projectedRemainingSpend: number;
  projectedTotalSpend: number;
  projectedSavings: number;
  isProjectedSurplus: boolean;
  usesVariablePace: boolean;
}

export interface SureMetricsAccountLike {
  attributes?: Partial<AccountType['attributes']> & {
    currencyCode?: string;
    currentBalance?: string | number;
    virtualBalance?: string | number;
    accountRole?: string;
    type?: string;
    active?: boolean;
    includeNetWorth?: boolean;
    liabilityDirection?: string;
    name?: string;
  };
}

export interface SureMetricsInput {
  accounts: SureMetricsAccountLike[];
  currencyCode: string;
  includeLiabilities?: boolean;
  earned?: number;
  spent?: number;
  monthlyBurnRate?: number;
}

export interface SureMetricsResult {
  currencyCode: string;
  totalAssets: number;
  assetCount: number;
  totalLiabilities: number;
  liabilityCount: number;
  netWorth: number;
  liquidCash: number;
  debtToAssetRatio: number;
  savingsRate: number;
  runwayMonths: number | null;
}

export interface AccountOverviewSeriesLike {
  label?: string;
  currencyCode?: string;
  entries?: Record<string, string | number>;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Calculates end-of-month spending forecast without linearly multiplying
 * fixed start-of-month obligations (mortgage, admin, utilities) or one-off
 * purchases when active variable budgets are present.
 */
export function calculateMonthlyForecast({
  earned,
  totalSpent,
  spentOnBudgets,
  totalBudgetLimit,
  dayOfMonth,
  daysInMonth,
}: MonthlyForecastInput): MonthlyForecastResult {
  const safeEarned = toFiniteNumber(earned, 0);
  const safeTotalSpent = Math.max(0, toFiniteNumber(totalSpent, 0));
  const safeSpentOnBudgets = Math.max(0, toFiniteNumber(spentOnBudgets, 0));
  const safeBudgetLimit = Math.max(0, toFiniteNumber(totalBudgetLimit, 0));
  const safeDaysInMonth = Math.max(1, toFiniteNumber(daysInMonth, 1));
  const safeDayOfMonth = toFiniteNumber(dayOfMonth, 1);
  const elapsedDays = Math.max(1, Math.min(safeDayOfMonth, safeDaysInMonth));
  const daysRemaining = Math.max(0, safeDaysInMonth - elapsedDays);

  const usesVariablePace = safeBudgetLimit > 0 && safeSpentOnBudgets < safeTotalSpent;
  const paceBase = usesVariablePace ? safeSpentOnBudgets : safeTotalSpent;
  const avgDailySpend = paceBase / elapsedDays;
  const projectedRemainingSpend = avgDailySpend * daysRemaining;
  const projectedTotalSpend = safeTotalSpent + projectedRemainingSpend;
  const projectedSavings = safeEarned - projectedTotalSpend;

  return {
    elapsedDays,
    daysRemaining,
    avgDailySpend,
    projectedRemainingSpend,
    projectedTotalSpend,
    projectedSavings,
    isProjectedSurplus: projectedSavings >= 0,
    usesVariablePace,
  };
}

/**
 * Computes real debt owed on a Firefly III ccAsset credit card account.
 * When virtualBalance > 0 (credit limit), debt = max(0, virtualBalance - currentBalance).
 * When virtualBalance <= 0 (no virtual limit), debt = abs(min(0, currentBalance)).
 */
export function calculateCreditCardDebt(currentBalance: number, virtualBalance: number): number {
  const safeCurrent = toFiniteNumber(currentBalance, 0);
  const safeVirtual = toFiniteNumber(virtualBalance, 0);
  if (safeVirtual > 0) {
    return Math.max(0, safeVirtual - safeCurrent);
  }
  return Math.abs(Math.min(0, safeCurrent));
}

/**
 * Computes savings rate percentage safely. Returns 0 when earned <= 0 or inputs are non-finite.
 */
export function calculateSavingsRate(earned: number, spent: number): number {
  const safeEarned = toFiniteNumber(earned, 0);
  const safeSpent = Math.max(0, toFiniteNumber(spent, 0));
  if (safeEarned <= 0) {
    return 0;
  }
  return Math.round(((safeEarned - safeSpent) / safeEarned) * 100);
}

/**
 * Computes debt-to-asset ratio percentage safely. Returns 0 when totalAssets <= 0.
 */
export function calculateDebtToAssetRatio(totalLiabilities: number, totalAssets: number): number {
  const safeLiabilities = Math.max(0, toFiniteNumber(totalLiabilities, 0));
  const safeAssets = toFiniteNumber(totalAssets, 0);
  if (safeAssets <= 0) {
    return 0;
  }
  return (safeLiabilities / safeAssets) * 100;
}

/**
 * Computes cash runway in months (rounded to 1 decimal).
 * Returns null when monthlyBurnRate <= 0 (no burn), never Infinity or NaN.
 */
export function calculateCashRunwayMonths(liquidCash: number, monthlyBurnRate: number): number | null {
  const safeCash = toFiniteNumber(liquidCash, 0);
  const safeBurn = toFiniteNumber(monthlyBurnRate, 0);
  if (safeBurn <= 0) {
    return null;
  }
  if (safeCash <= 0) {
    return 0;
  }
  return Math.round((safeCash / safeBurn) * 10) / 10;
}

/**
 * Computes multi-currency-isolated Net Worth, Assets, Liabilities, and Sure metrics
 * for a single active currency without double-counting ccAsset virtualBalance as cash.
 */
export function computeSureMetrics({
  accounts,
  currencyCode,
  includeLiabilities = true,
  earned = 0,
  spent = 0,
  monthlyBurnRate,
}: SureMetricsInput): SureMetricsResult {
  const targetCurrency = normalizeCurrencyCode(currencyCode);
  let totalAssets = 0;
  let assetCount = 0;
  let totalLiabilities = 0;
  let liabilityCount = 0;
  let liquidCash = 0;

  if (targetCurrency) {
    (accounts || []).forEach((acc) => {
      const attrs = acc?.attributes;
      if (!attrs) return;
      if (attrs.active === false || attrs.includeNetWorth === false) return;

      const accCurrency = normalizeCurrencyCode(attrs.currencyCode);
      if (accCurrency !== targetCurrency) return;

      const role = attrs.accountRole || '';
      const type = (attrs.type || '').toLowerCase();
      const balanceNum = toFiniteNumber(attrs.currentBalance, 0);
      const virtualNum = toFiniteNumber(attrs.virtualBalance, 0);

      if (role === 'ccAsset') {
        const usedDebt = calculateCreditCardDebt(balanceNum, virtualNum);
        if (usedDebt > 0) {
          liabilityCount += 1;
          totalLiabilities += usedDebt;
        }
        const overpayment = virtualNum > 0
          ? Math.max(0, balanceNum - virtualNum)
          : Math.max(0, balanceNum);
        if (overpayment > 0) {
          assetCount += 1;
          totalAssets += overpayment;
        }
      } else if (type === 'liability' || type === 'liabilities' || role === 'creditCard') {
        if ((attrs.liabilityDirection || '').toLowerCase() === 'credit') {
          assetCount += 1;
          totalAssets += Math.abs(balanceNum);
        } else {
          liabilityCount += 1;
          totalLiabilities += Math.abs(balanceNum);
        }
      } else if (type === 'asset') {
        assetCount += 1;
        totalAssets += balanceNum;
        if (balanceNum > 0) {
          liquidCash += balanceNum;
        }
      }
    });
  }

  const netWorth = includeLiabilities ? totalAssets - totalLiabilities : totalAssets;
  const debtToAssetRatio = calculateDebtToAssetRatio(totalLiabilities, totalAssets);
  const savingsRate = calculateSavingsRate(earned, spent);
  const burn = monthlyBurnRate !== undefined ? monthlyBurnRate : spent;
  const runwayMonths = calculateCashRunwayMonths(liquidCash, burn);

  return {
    currencyCode: targetCurrency,
    totalAssets,
    assetCount,
    totalLiabilities,
    liabilityCount,
    netWorth,
    liquidCash,
    debtToAssetRatio,
    savingsRate,
    runwayMonths,
  };
}

/**
 * Filters Firefly III `/api/v1/chart/account/overview` series strictly by active currency,
 * subtracts `virtualBalance` from `ccAsset` accounts so credit limits never inflate
 * historical Net Worth, and excludes accounts marked `includeNetWorth === false`.
 */
export function adjustNetWorthEvolutionSeries(
  rawSeries: AccountOverviewSeriesLike[],
  accounts: SureMetricsAccountLike[],
  currencyCode: string,
): {
  netWorthSeries: Array<{ entries: Record<string, number> }>;
  filteredSeries: Array<{ label: string; currencyCode: string; entries: Record<string, number> }>;
} {
  const targetCurrency = normalizeCurrencyCode(currencyCode);
  if (!targetCurrency) {
    return { netWorthSeries: [], filteredSeries: [] };
  }

  const accountsByName = new Map<string, SureMetricsAccountLike['attributes']>();
  (accounts || []).forEach((acc) => {
    const attrs = acc?.attributes;
    if (!attrs?.name) return;
    if (normalizeCurrencyCode(attrs.currencyCode) !== targetCurrency) return;
    accountsByName.set(attrs.name.trim().toLowerCase(), attrs);
  });

  const netWorthSeries: Array<{ entries: Record<string, number> }> = [];
  const filteredSeries: Array<{ label: string; currencyCode: string; entries: Record<string, number> }> = [];

  (rawSeries || []).forEach((series) => {
    const seriesCurrency = normalizeCurrencyCode(series?.currencyCode);
    if (seriesCurrency !== targetCurrency) return;

    const label = String(series?.label || '').trim();
    const matchedAccount = label ? accountsByName.get(label.toLowerCase()) : undefined;
    const isCcAsset = matchedAccount?.accountRole === 'ccAsset';
    const virtualOffset = isCcAsset
      ? Math.max(0, toFiniteNumber(matchedAccount?.virtualBalance, 0))
      : 0;

    const adjustedEntries: Record<string, number> = {};
    Object.entries(series?.entries || {}).forEach(([dateKey, rawVal]) => {
      const val = toFiniteNumber(rawVal, 0);
      adjustedEntries[dateKey] = virtualOffset > 0 ? val - virtualOffset : val;
    });

    filteredSeries.push({
      label,
      currencyCode: seriesCurrency,
      entries: adjustedEntries,
    });

    if (matchedAccount?.includeNetWorth !== false) {
      netWorthSeries.push({ entries: adjustedEntries });
    }
  });

  return { netWorthSeries, filteredSeries };
}
