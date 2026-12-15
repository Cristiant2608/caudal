import moment from 'moment';
import type { MoneyTotal } from './movement-totals';
import { calculateWhisperCashflow, WhisperBudgetLike } from './whisper-analytics';

export interface MonthlySummaryCategoryItem {
  name: string;
  spent: number;
  sharePercent: number;
}

export interface WorthFiveMinutesItem {
  id: string;
  kind: 'uncategorized' | 'over_budget' | 'household_settle';
  title: string;
  subtitle: string;
  searchQuery?: string;
}

export interface FrozenMonthlySummary {
  monthKey: string; // YYYY-MM
  createdAt: string;
  currencyCode: string;
  earned: number;
  spent: number;
  netSavings: number;
  savingsRate: number;
  fixedSpent: number;
  variableSpent: number;
  generalSpent: number;
  budgetsMet: number;
  budgetsTotal: number;
  overBudgetNames: string[];
  topCategories: MonthlySummaryCategoryItem[];
  uncategorizedCount: number;
  uncategorizedCapped?: boolean;
  uncategorizedTotalsByCurrency?: MoneyTotal[];
  worthFiveMinutes: WorthFiveMinutesItem[];
}

export function getPreviousClosedMonthKey(now = new Date()): string {
  return moment(now).subtract(1, 'month').format('YYYY-MM');
}

function toFiniteNumber(value: unknown): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value ?? '0'));
  return Number.isFinite(num) ? num : 0;
}

function normalizeCurrency(code?: string): string {
  return typeof code === 'string' ? code.trim().toUpperCase() : '';
}

function matchesCurrency(itemCurrency: string | undefined, activeCurrency: string): boolean {
  const item = normalizeCurrency(itemCurrency);
  if (!item) return true;
  return item === activeCurrency;
}

export function buildMonthlySummarySnapshot({
  monthKey,
  currencyCode,
  earned,
  spent,
  budgets,
  categories,
  uncategorizedCount = 0,
  uncategorizedCapped = false,
  uncategorizedTotalsByCurrency = [],
  pendingHouseholdSettlement = 0,
  now = new Date(),
}: {
  monthKey: string;
  currencyCode: string;
  earned: number;
  spent: number;
  budgets: WhisperBudgetLike[];
  categories: Array<{ name: string; expense: number; currencyCode?: string; type?: string }>;
  uncategorizedCount?: number;
  uncategorizedCapped?: boolean;
  uncategorizedTotalsByCurrency?: MoneyTotal[];
  pendingHouseholdSettlement?: number;
  now?: Date;
}): FrozenMonthlySummary {
  const normalizedCurrency = normalizeCurrency(currencyCode) || 'COP';
  const safeEarned = Math.max(0, toFiniteNumber(earned));
  const safeSpent = Math.abs(toFiniteNumber(spent));
  const safePendingSettlement = toFiniteNumber(pendingHouseholdSettlement);

  const currencyBudgets = (budgets || []).filter((b) => (
    Boolean(b) && matchesCurrency(b.currencyCode ?? b.attributes?.currencyCode, normalizedCurrency)
  ));

  const cashflow = calculateWhisperCashflow({
    earned: safeEarned,
    totalSpent: safeSpent,
    budgets: currencyBudgets,
    isClosedPeriod: true,
    currencyCode: normalizedCurrency,
  });

  const activeWithLimit = currencyBudgets.filter((b) => {
    if (b.attributes && b.attributes.active === false) return false;
    return toFiniteNumber(b.limit) > 0;
  });

  const overBudgetNames: string[] = [];
  let budgetsMet = 0;

  activeWithLimit.forEach((b) => {
    const limit = toFiniteNumber(b.limit);
    const rawDiff = toFiniteNumber(b.differenceFloat);
    const spentVal = rawDiff < 0 ? Math.abs(rawDiff) : 0;
    const name = b.attributes?.name || b.name || '';
    if (spentVal > limit) {
      overBudgetNames.push(name);
    } else {
      budgetsMet += 1;
    }
  });

  const expenseCategories = (categories || [])
    .filter((c) => (
      Boolean(c)
      && c.name !== 'total'
      && c.name !== 'perday'
      && c.type !== 'transfer'
      && matchesCurrency(c.currencyCode, normalizedCurrency)
      && Number.isFinite(c.expense)
      && c.expense < 0
    ))
    .map((c) => ({
      name: c.name === 'no-category' ? 'Sin categoría' : c.name,
      spent: Math.abs(c.expense),
    }))
    .sort((a, b) => b.spent - a.spent);

  const totalCatSpent = expenseCategories.reduce((sum, c) => sum + c.spent, 0);
  const topCategories: MonthlySummaryCategoryItem[] = expenseCategories.slice(0, 3).map((c) => ({
    name: c.name,
    spent: c.spent,
    sharePercent: totalCatSpent > 0 ? Math.round((c.spent / totalCatSpent) * 100) : 0,
  }));

  const worthFiveMinutes: WorthFiveMinutesItem[] = [];
  if (uncategorizedCount > 0) {
    const countLabel = uncategorizedCapped ? `${uncategorizedCount}+` : String(uncategorizedCount);
    worthFiveMinutes.push({
      id: 'uncategorized',
      kind: 'uncategorized',
      title: `${countLabel} gastos sin categoría`,
      subtitle: 'Clasifícalos para afinar tus presupuestos y crear reglas automáticas.',
      searchQuery: 'has_any_category:false',
    });
  }
  overBudgetNames.slice(0, 3).forEach((name) => {
    worthFiveMinutes.push({
      id: `over-${name}`,
      kind: 'over_budget',
      title: `Presupuesto excedido: ${name}`,
      subtitle: 'Revisa si conviene ajustar el límite mensual o reducir el ritmo.',
      searchQuery: `budget_is:"${name}"`,
    });
  });
  if (Math.abs(safePendingSettlement) >= 100) {
    worthFiveMinutes.push({
      id: 'household-settle',
      kind: 'household_settle',
      title: 'Compensación pendiente en Fondo Común',
      subtitle: 'Salda el balance del mes desde la tarjeta del Fondo Común.',
    });
  }

  return {
    monthKey,
    createdAt: now.toISOString(),
    currencyCode: normalizedCurrency,
    earned: cashflow.earned,
    spent: cashflow.totalSpent,
    netSavings: cashflow.netCashflow,
    savingsRate: cashflow.savingsRate,
    fixedSpent: cashflow.fixedSpent,
    variableSpent: cashflow.variableSpent,
    generalSpent: cashflow.generalSpent,
    budgetsMet,
    budgetsTotal: activeWithLimit.length,
    overBudgetNames,
    topCategories,
    uncategorizedCount,
    uncategorizedCapped,
    uncategorizedTotalsByCurrency,
    worthFiveMinutes,
  };
}

/**
 * Generates a Whisper-Money-style privacy-safe share text (percentages & counts only, no raw amounts).
 */
export function buildPrivacySafeShareText(summary: FrozenMonthlySummary): string {
  const monthLabel = moment(`${summary.monthKey}-01`, 'YYYY-MM-DD').format('MMMM YYYY');
  const lines = [
    `Resumen Financiero · ${monthLabel}`,
    summary.savingsRate >= 0
      ? `• Tasa de ahorro: ${summary.savingsRate}%`
      : `• Balance mensual: ${summary.savingsRate}%`,
  ];
  if (summary.budgetsTotal > 0) {
    lines.push(`• Presupuestos cumplidos: ${summary.budgetsMet} de ${summary.budgetsTotal}`);
  }
  if (summary.topCategories.length > 0) {
    const topStr = summary.topCategories
      .map((c) => `${c.name} (${c.sharePercent}%)`)
      .join(', ');
    lines.push(`• Top categorías: ${topStr}`);
  }
  lines.push('Generado con Caudal · Privacidad primero');
  return lines.join('\n');
}
