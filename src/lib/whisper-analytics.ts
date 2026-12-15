export type BudgetExpenseType = 'fixed' | 'variable';

export interface WhisperBudgetLike {
  attributes?: {
    name?: string;
    active?: boolean;
    notes?: string;
    currencyCode?: string;
  };
  name?: string;
  differenceFloat?: number;
  limit?: number | string;
  currencyCode?: string;
}

export interface WhisperCashflowResult {
  earned: number;
  totalSpent: number;
  netCashflow: number;
  savingsRate: number;
  fixedSpent: number;
  variableSpent: number;
  generalSpent: number;
  reservedInBudgets: number;
  freeCashflow: number;
}

export interface DatedSparklinePoint {
  date: string;
  value: number;
}

export interface SparklineSummary {
  points: number[];
  datedPoints: DatedSparklinePoint[];
  latestValue: number;
  previousValue: number;
  deltaAmount: number;
  deltaPercent: number;
}

export interface CategoryRankingItem {
  id: string;
  name: string;
  spent: number;
  sharePercent: number;
  currencyCode: string;
}

export interface SankeyNodeFlow {
  name: string;
  amount: number;
  sharePercent: number;
  kind: 'expense' | 'reserved' | 'free';
}

const FIXED_BUDGET_REGEX = /(arriendo|hipoteca|vivienda|apartamento|administraci[oó]n|servicios|recibos|suscripci[oó]n|suscripciones|software|seguro|iglesia|cuota)/i;

function toFiniteNumber(value: unknown): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value ?? '0'));
  return Number.isFinite(num) ? num : 0;
}

function normalizeCurrency(code?: string): string {
  return typeof code === 'string' ? code.trim().toUpperCase() : '';
}

function matchesCurrency(itemCurrency?: string, activeCurrency?: string): boolean {
  const target = normalizeCurrency(activeCurrency);
  if (!target) return true;
  const item = normalizeCurrency(itemCurrency);
  if (!item) return true;
  return item === target;
}

export function parseBudgetExpenseType(notes?: string, name?: string): BudgetExpenseType {
  const tagMatch = String(notes || '').match(/\[expense_type:(fixed|variable)\]/i);
  if (tagMatch) {
    return tagMatch[1].toLowerCase() === 'fixed' ? 'fixed' : 'variable';
  }
  if (FIXED_BUDGET_REGEX.test(String(name || ''))) {
    return 'fixed';
  }
  return 'variable';
}

export function calculateWhisperCashflow({
  earned,
  totalSpent,
  budgets,
  isClosedPeriod = false,
  currencyCode,
}: {
  earned: number;
  totalSpent: number;
  budgets: WhisperBudgetLike[];
  isClosedPeriod?: boolean;
  currencyCode?: string;
}): WhisperCashflowResult {
  const safeEarned = Math.max(0, toFiniteNumber(earned));
  const safeSpent = Math.max(0, toFiniteNumber(totalSpent));
  const netCashflow = safeEarned - safeSpent;
  const savingsRate = safeEarned > 0 ? Math.round((netCashflow / safeEarned) * 100) : 0;

  let fixedSpent = 0;
  let variableSpent = 0;
  let reservedInBudgets = 0;

  (budgets || []).forEach((budget) => {
    if (!budget) {
      return;
    }
    if (budget.attributes && budget.attributes.active === false) {
      return;
    }
    if (!matchesCurrency(budget.currencyCode ?? budget.attributes?.currencyCode, currencyCode)) {
      return;
    }
    const name = budget.attributes?.name || budget.name || '';
    const notes = budget.attributes?.notes || '';
    const type = parseBudgetExpenseType(notes, name);
    const rawDiff = toFiniteNumber(budget.differenceFloat);
    const spent = rawDiff < 0 ? Math.abs(rawDiff) : 0;
    const limit = Math.max(0, toFiniteNumber(budget.limit));
    const remaining = Math.max(0, limit - spent);

    if (!isClosedPeriod) {
      reservedInBudgets += remaining;
    }
    if (type === 'fixed') {
      fixedSpent += spent;
    } else {
      variableSpent += spent;
    }
  });

  const trackedSpent = fixedSpent + variableSpent;
  const generalSpent = Math.max(0, safeSpent - trackedSpent);
  const freeCashflow = netCashflow - reservedInBudgets;

  return {
    earned: safeEarned,
    totalSpent: safeSpent,
    netCashflow,
    savingsRate,
    fixedSpent,
    variableSpent,
    generalSpent,
    reservedInBudgets,
    freeCashflow,
  };
}

export function downsamplePoints(values: number[], maxPoints = 24): number[] {
  if (!Array.isArray(values) || values.length === 0 || maxPoints <= 0) {
    return [];
  }
  if (values.length <= maxPoints) {
    return values;
  }
  if (maxPoints === 1) {
    return [values[values.length - 1]];
  }
  const result: number[] = [];
  const step = (values.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round(i * step);
    result.push(values[idx]);
  }
  return result;
}

export function downsampleDatedPoints(values: DatedSparklinePoint[], maxPoints = 24): DatedSparklinePoint[] {
  if (!Array.isArray(values) || values.length === 0 || maxPoints <= 0) {
    return [];
  }
  if (values.length <= maxPoints) {
    return values;
  }
  if (maxPoints === 1) {
    return [values[values.length - 1]];
  }
  const result: DatedSparklinePoint[] = [];
  const step = (values.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round(i * step);
    result.push(values[idx]);
  }
  return result;
}

export function buildSparklineSummary(entriesMap: Record<string, string | number>, maxPoints = 18): SparklineSummary {
  const orderedDated: DatedSparklinePoint[] = Object.keys(entriesMap || {})
    .sort((a, b) => a.localeCompare(b))
    .map((key) => ({
      date: key,
      value: toFiniteNumber(entriesMap[key]),
    }));

  if (orderedDated.length === 0) {
    return {
      points: [],
      datedPoints: [],
      latestValue: 0,
      previousValue: 0,
      deltaAmount: 0,
      deltaPercent: 0,
    };
  }

  const latestValue = orderedDated[orderedDated.length - 1].value;
  const previousValue = orderedDated[0].value;
  const deltaAmount = latestValue - previousValue;
  const deltaPercent = previousValue !== 0
    ? Math.round((deltaAmount / Math.abs(previousValue)) * 1000) / 10
    : 0;

  const sampled = downsampleDatedPoints(orderedDated, maxPoints);

  return {
    points: sampled.map((p) => p.value),
    datedPoints: sampled,
    latestValue,
    previousValue,
    deltaAmount,
    deltaPercent,
  };
}

export function buildAggregatedNetWorthHistory(
  seriesList: Array<{ entries: Record<string, string | number>; currencyCode?: string }>,
  maxPoints = 24,
  currencyCode = '',
): SparklineSummary {
  const totalsByDate: Record<string, number> = {};

  (seriesList || []).forEach((series) => {
    if (!series || !matchesCurrency(series.currencyCode, currencyCode)) {
      return;
    }
    Object.entries(series.entries || {}).forEach(([dateKey, rawVal]) => {
      totalsByDate[dateKey] = (totalsByDate[dateKey] || 0) + toFiniteNumber(rawVal);
    });
  });

  return buildSparklineSummary(totalsByDate, maxPoints);
}

export function buildTopSpendingCategories(
  categories: Array<{ id: string; name: string; expense: number; currencyCode: string; type?: string }>,
  limit = 6,
  currencyCode = '',
): { totalSpent: number; items: CategoryRankingItem[] } {
  const expenseItems = (categories || [])
    .filter((c) => (
      Boolean(c)
      && c.name !== 'total'
      && c.name !== 'perday'
      && c.type !== 'transfer'
      && matchesCurrency(c.currencyCode, currencyCode)
      && Number.isFinite(c.expense)
      && c.expense < 0
    ))
    .map((c) => ({
      id: c.id,
      name: c.name === 'no-category' ? 'Sin categoría' : c.name,
      spent: Math.abs(c.expense),
      currencyCode: normalizeCurrency(c.currencyCode) || normalizeCurrency(currencyCode) || 'COP',
    }))
    .sort((a, b) => b.spent - a.spent);

  const totalSpent = expenseItems.reduce((sum, item) => sum + item.spent, 0);
  const safeLimit = Math.max(0, limit);
  const items: CategoryRankingItem[] = expenseItems.slice(0, safeLimit).map((item) => ({
    ...item,
    sharePercent: totalSpent > 0 ? Math.round((item.spent / totalSpent) * 100) : 0,
  }));

  return { totalSpent, items };
}

export function buildSankeyOutflows(
  categories: Array<{ name: string; expense: number; currencyCode?: string; type?: string }>,
  reservedInBudgets: number,
  freeCashflow: number,
  currencyCode?: string,
): SankeyNodeFlow[] {
  const expenses = (categories || [])
    .filter((c) => (
      Boolean(c)
      && c.name !== 'total'
      && c.name !== 'perday'
      && c.type !== 'transfer'
      && matchesCurrency(c.currencyCode, currencyCode)
      && Number.isFinite(c.expense)
      && c.expense < 0
    ))
    .map((c) => ({
      name: c.name === 'no-category' ? 'Sin categoría' : c.name,
      amount: Math.abs(c.expense),
    }))
    .sort((a, b) => b.amount - a.amount);

  const safeReserved = Math.max(0, toFiniteNumber(reservedInBudgets));
  const safeFree = Math.max(0, toFiniteNumber(freeCashflow));
  const totalExpense = expenses.reduce((sum, e) => sum + e.amount, 0);
  const totalOutflow = totalExpense + safeReserved + safeFree;

  if (totalOutflow <= 0) {
    return [];
  }

  const flows: SankeyNodeFlow[] = [];
  let otherAmount = 0;
  let otherCount = 0;

  expenses.forEach((item, index) => {
    const share = (item.amount / totalOutflow) * 100;
    if (expenses.length > 5 && index >= 3 && share < 3) {
      otherAmount += item.amount;
      otherCount += 1;
    } else {
      flows.push({
        name: item.name,
        amount: item.amount,
        sharePercent: Math.max(1, Math.round(share)),
        kind: 'expense',
      });
    }
  });

  if (otherCount > 0 && otherAmount > 0) {
    flows.push({
      name: `Otros (${otherCount})`,
      amount: otherAmount,
      sharePercent: Math.max(1, Math.round((otherAmount / totalOutflow) * 100)),
      kind: 'expense',
    });
  }

  if (safeReserved > 0) {
    flows.push({
      name: 'Reservado (Presupuestos)',
      amount: safeReserved,
      sharePercent: Math.max(1, Math.round((safeReserved / totalOutflow) * 100)),
      kind: 'reserved',
    });
  }

  if (safeFree > 0) {
    flows.push({
      name: 'Libre / Ahorro',
      amount: safeFree,
      sharePercent: Math.max(1, Math.round((safeFree / totalOutflow) * 100)),
      kind: 'free',
    });
  }

  return flows;
}

const PRIVACY_STAND_INS = [
  'Compra en comercio',
  'Pago de servicio',
  'Supermercado local',
  'Consumo cotidiano',
  'Transferencia personal',
  'Cafetería y snacks',
  'Suscripción digital',
  'Gasto general',
];

export function maskDescriptionForPrivacy(description: string): string {
  const clean = String(description || '').trim();
  if (!clean) {
    return 'Movimiento privado';
  }
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = ((hash * 31) + clean.charCodeAt(i)) % 9973;
  }
  return PRIVACY_STAND_INS[Math.abs(hash) % PRIVACY_STAND_INS.length];
}
