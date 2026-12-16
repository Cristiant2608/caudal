/* eslint-disable camelcase */
import {
  HouseholdMonthlyMetrics,
  PartnerConfig,
  PartnerId,
} from './household-split';

export interface HouseholdHttpClient {
  get(url: string): Promise<{ data: unknown }>;
  post(url: string, body?: Record<string, unknown>): Promise<{ data: unknown }>;
  put(url: string, body?: Record<string, unknown>): Promise<{ data: unknown }>;
}

export interface HouseholdBudgetItem {
  id: string;
  limitId?: string;
  name: string;
  limit: number;
  spent: number;
  remaining: number;
  percentUsed: number;
  currencyCode: string;
  currencySymbol: string;
}

export interface UpsertHouseholdBudgetLimitInput {
  budgetId: string;
  limitId?: string;
  amount: number;
  currencyCode: string;
  start: string;
  end: string;
}

export interface UpsertHouseholdBudgetLimitResult {
  id: string;
  budgetId: string;
  amount: number;
  currencyCode: string;
  start: string;
  end: string;
}

export interface HouseholdGoalItem {
  id: string;
  name: string;
  currentAmount: number;
  targetAmount: number;
  percentage: number;
  currencyCode: string;
  currencySymbol: string;
  targetDate: string | null;
}

export interface ContributeToHouseholdGoalInput {
  goalId: string;
  currentAmount: number;
  delta: number;
}

export interface ContributeToHouseholdGoalResult {
  goalId: string;
  previousAmount: number;
  newAmount: number;
  delta: number;
}

export interface HouseholdSettlementPlan {
  fromPartnerId: PartnerId | null;
  toPartnerId: PartnerId | null;
  fromPartnerName: string;
  toPartnerName: string;
  amount: number;
  isSettled: boolean;
  ratioAPercent: number;
  ratioBPercent: number;
  splitLabel: string;
  shareableSummaryText: string;
}

interface RawBudgetSpent {
  sum?: string | number;
  currency_code?: string;
  currencyCode?: string;
  currency_symbol?: string;
  currencySymbol?: string;
}

interface RawBudget {
  id?: string | number;
  attributes?: {
    name?: string;
    active?: boolean;
    order?: number;
    spent?: RawBudgetSpent[];
  };
}

interface RawBudgetLimit {
  id?: string | number;
  attributes?: {
    budget_id?: string | number;
    budgetId?: string | number;
    amount?: string | number;
    currency_code?: string;
    currencyCode?: string;
    currency_symbol?: string;
    currencySymbol?: string;
    start?: string;
    end?: string;
  };
}

interface RawPiggyBank {
  id?: string | number;
  attributes?: {
    name?: string;
    active?: boolean;
    current_amount?: string | number;
    currentAmount?: string | number;
    target_amount?: string | number;
    targetAmount?: string | number;
    percentage?: string | number;
    currency_code?: string;
    currencyCode?: string;
    currency_symbol?: string;
    currencySymbol?: string;
    target_date?: string | null;
    targetDate?: string | null;
  };
}

function toNumber(value: string | number | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function roundTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function extractArrayData<T>(payload: unknown): T[] {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    const inner = (payload as { data?: unknown }).data;
    if (Array.isArray(inner)) {
      return inner as T[];
    }
  }
  return [];
}

function formatReceiptAmount(amount: number, currencySymbol: string): string {
  const safeAmount = roundTwo(Math.abs(amount));
  const hasDecimals = Math.abs(safeAmount - Math.round(safeAmount)) > 0.001;
  const formatted = safeAmount.toLocaleString('es-ES', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${currencySymbol}${formatted}`;
}

/**
 * Fetches shared household budgets and their active limits from the dedicated
 * household Firefly III client. Never touches personal endpoints or state.
 */
export async function fetchHouseholdBudgets(
  client: HouseholdHttpClient,
  start: string,
  end: string,
): Promise<HouseholdBudgetItem[]> {
  const query = `start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
  const [budgetsRes, limitsRes] = await Promise.all([
    client.get(`/api/v1/budgets?${query}`),
    client.get(`/api/v1/budget-limits?${query}`),
  ]);

  const rawBudgets = extractArrayData<RawBudget>(budgetsRes?.data);
  const rawLimits = extractArrayData<RawBudgetLimit>(limitsRes?.data);

  const limitsByBudgetId = new Map<
    string,
    {
      limitId?: string;
      amount: number;
      currencyCode?: string;
      currencySymbol?: string;
    }
  >();

  rawLimits.forEach((rawLimit) => {
    const attrs = rawLimit?.attributes;
    if (!attrs) return;
    const budgetId = String(attrs.budget_id ?? attrs.budgetId ?? '').trim();
    if (!budgetId) return;

    const existing = limitsByBudgetId.get(budgetId);
    const amount = Math.max(0, toNumber(attrs.amount));
    const currencyCode = attrs.currency_code || attrs.currencyCode;
    const currencySymbol = attrs.currency_symbol || attrs.currencySymbol;
    const limitId = rawLimit.id !== undefined ? String(rawLimit.id) : undefined;

    if (existing) {
      limitsByBudgetId.set(budgetId, {
        limitId: existing.limitId || limitId,
        amount: roundTwo(existing.amount + amount),
        currencyCode: existing.currencyCode || currencyCode,
        currencySymbol: existing.currencySymbol || currencySymbol,
      });
    } else {
      limitsByBudgetId.set(budgetId, {
        limitId,
        amount: roundTwo(amount),
        currencyCode,
        currencySymbol,
      });
    }
  });

  return rawBudgets
    .filter((budget) => budget?.attributes?.active !== false && budget?.id !== undefined)
    .sort((a, b) => (toNumber(a.attributes?.order) - toNumber(b.attributes?.order)))
    .map((budget) => {
      const id = String(budget.id);
      const attrs = budget.attributes || {};
      const limitEntry = limitsByBudgetId.get(id);
      const spentEntries = Array.isArray(attrs.spent) ? attrs.spent : [];
      const matchingSpent = limitEntry?.currencyCode
        ? spentEntries.find(
          (entry) => (entry.currency_code || entry.currencyCode) === limitEntry.currencyCode,
        ) || spentEntries[0]
        : spentEntries[0];

      const limit = limitEntry?.amount ?? 0;
      const spent = roundTwo(Math.abs(toNumber(matchingSpent?.sum)));
      const remaining = roundTwo(limit - spent);
      const percentUsed = limit > 0 ? Math.round((spent / limit) * 100) : 0;
      const currencyCode = limitEntry?.currencyCode
        || matchingSpent?.currency_code
        || matchingSpent?.currencyCode
        || 'USD';
      const currencySymbol = limitEntry?.currencySymbol
        || matchingSpent?.currency_symbol
        || matchingSpent?.currencySymbol
        || '$';

      return {
        id,
        ...(limitEntry?.limitId ? { limitId: limitEntry.limitId } : {}),
        name: (attrs.name || '').trim() || 'Sin nombre',
        limit,
        spent,
        remaining,
        percentUsed,
        currencyCode,
        currencySymbol,
      };
    });
}

/**
 * Creates or updates a shared category budget limit on the household Firefly III ledger.
 */
export async function upsertHouseholdBudgetLimit(
  client: HouseholdHttpClient,
  {
    budgetId,
    limitId,
    amount,
    currencyCode,
    start,
    end,
  }: UpsertHouseholdBudgetLimitInput,
): Promise<UpsertHouseholdBudgetLimitResult> {
  const cleanBudgetId = String(budgetId || '').trim();
  if (!cleanBudgetId) {
    throw new Error('Se requiere un presupuesto del hogar válido.');
  }
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('El límite del presupuesto debe ser un número válido mayor o igual a 0.');
  }

  const normalizedAmount = roundTwo(amount);
  const cleanCurrency = (currencyCode || 'USD').trim().toUpperCase();
  const payload = {
    amount: normalizedAmount.toFixed(2),
    currency_code: cleanCurrency,
    start,
    end,
  };

  const cleanLimitId = limitId ? String(limitId).trim() : '';
  const response = cleanLimitId
    ? await client.put(
      `/api/v1/budgets/${encodeURIComponent(cleanBudgetId)}/limits/${encodeURIComponent(cleanLimitId)}`,
      payload,
    )
    : await client.post(
      `/api/v1/budgets/${encodeURIComponent(cleanBudgetId)}/limits`,
      payload,
    );

  const responseData = (response?.data as { data?: { id?: string | number } } | undefined)?.data;
  const resolvedId = responseData?.id !== undefined ? String(responseData.id) : cleanLimitId;

  return {
    id: resolvedId,
    budgetId: cleanBudgetId,
    amount: normalizedAmount,
    currencyCode: cleanCurrency,
    start,
    end,
  };
}

/**
 * Fetches shared household savings goals (Piggy Banks) from the dedicated household client.
 */
export async function fetchHouseholdGoals(
  client: HouseholdHttpClient,
): Promise<HouseholdGoalItem[]> {
  const response = await client.get('/api/v1/piggy-banks');
  const rawGoals = extractArrayData<RawPiggyBank>(response?.data);

  return rawGoals
    .filter((goal) => goal?.attributes?.active !== false && goal?.id !== undefined)
    .map((goal) => {
      const attrs = goal.attributes || {};
      const currentAmount = roundTwo(Math.max(0, toNumber(attrs.current_amount ?? attrs.currentAmount)));
      const targetAmount = roundTwo(Math.max(0, toNumber(attrs.target_amount ?? attrs.targetAmount)));
      const rawPct = attrs.percentage;
      const parsedPct = rawPct !== undefined && rawPct !== null ? toNumber(rawPct) : NaN;
      const percentage = Number.isFinite(parsedPct)
        ? Math.max(0, Math.round(parsedPct))
        : (targetAmount > 0 ? Math.min(100, Math.round((currentAmount / targetAmount) * 100)) : 0);

      return {
        id: String(goal.id),
        name: (attrs.name || '').trim() || 'Meta del hogar',
        currentAmount,
        targetAmount,
        percentage,
        currencyCode: attrs.currency_code || attrs.currencyCode || 'USD',
        currencySymbol: attrs.currency_symbol || attrs.currencySymbol || '$',
        targetDate: attrs.target_date ?? attrs.targetDate ?? null,
      };
    });
}

/**
 * Adds or withdraws funds from a shared household savings goal (Piggy Bank).
 */
export async function contributeToHouseholdGoal(
  client: HouseholdHttpClient,
  {
    goalId,
    currentAmount,
    delta,
  }: ContributeToHouseholdGoalInput,
): Promise<ContributeToHouseholdGoalResult> {
  const cleanGoalId = String(goalId || '').trim();
  if (!cleanGoalId) {
    throw new Error('Se requiere una meta del hogar válida.');
  }
  if (!Number.isFinite(currentAmount) || currentAmount < 0) {
    throw new Error('El saldo actual de la meta no es válido.');
  }
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('El monto del movimiento debe ser distinto de cero.');
  }

  const previousAmount = roundTwo(currentAmount);
  const newAmount = roundTwo(Math.max(0, previousAmount + delta));

  await client.put(`/api/v1/piggy-banks/${encodeURIComponent(cleanGoalId)}`, {
    current_amount: newAmount.toFixed(2),
  });

  return {
    goalId: cleanGoalId,
    previousAmount,
    newAmount,
    delta: roundTwo(delta),
  };
}

/**
 * Computes a 1-tap settlement plan between partners (supporting 50/50 and proportional splits)
 * along with a clean Spanish receipt string ready for iOS Share.share.
 */
export function buildHouseholdSettlementPlan(
  metrics: HouseholdMonthlyMetrics | null | undefined,
  partnerA: PartnerConfig,
  partnerB: PartnerConfig,
  currencySymbol = '$',
): HouseholdSettlementPlan {
  const nameA = (partnerA?.name || 'Partner A').trim() || 'Partner A';
  const nameB = (partnerB?.name || 'Partner B').trim() || 'Partner B';
  const symbol = currencySymbol || '$';

  const ratioAPercent = metrics ? Math.round(metrics.ratioAPercent) : 50;
  const ratioBPercent = metrics ? Math.round(metrics.ratioBPercent) : 50;
  const isEqualSplit = ratioAPercent === 50 && ratioBPercent === 50;
  const splitLabel = isEqualSplit ? '50/50' : `Proporcional ${ratioAPercent}/${ratioBPercent}`;

  const rawNet = metrics?.netBalanceFromBToA ?? 0;
  const roundedAmount = roundTwo(Math.abs(rawNet));
  const isSettled = !Number.isFinite(rawNet) || roundedAmount < 0.01;

  let fromPartnerId: PartnerId | null = null;
  let toPartnerId: PartnerId | null = null;
  let fromPartnerName = '';
  let toPartnerName = '';

  if (!isSettled) {
    if (rawNet > 0) {
      // partnerB owes partnerA
      fromPartnerId = 'partnerB';
      toPartnerId = 'partnerA';
      fromPartnerName = nameB;
      toPartnerName = nameA;
    } else {
      // partnerA owes partnerB
      fromPartnerId = 'partnerA';
      toPartnerId = 'partnerB';
      fromPartnerName = nameA;
      toPartnerName = nameB;
    }
  }

  const contribA = metrics?.effectiveContributionA ?? 0;
  const contribB = metrics?.effectiveContributionB ?? 0;
  const totalExpenses = metrics?.totalFundExpenses ?? 0;

  const lines = [
    'Resumen Fondo Común (Caudal)',
    `Reparto: ${splitLabel}`,
    `${nameA}: ${formatReceiptAmount(contribA, symbol)}`,
    `${nameB}: ${formatReceiptAmount(contribB, symbol)}`,
    `Gastos del hogar: ${formatReceiptAmount(totalExpenses, symbol)}`,
    isSettled
      ? 'Liquidación: Están al día ✓'
      : `Liquidación: ${fromPartnerName} → ${toPartnerName}: ${formatReceiptAmount(roundedAmount, symbol)}`,
  ];

  return {
    fromPartnerId,
    toPartnerId,
    fromPartnerName,
    toPartnerName,
    amount: isSettled ? 0 : roundedAmount,
    isSettled,
    ratioAPercent,
    ratioBPercent,
    splitLabel,
    shareableSummaryText: lines.join('\n'),
  };
}
