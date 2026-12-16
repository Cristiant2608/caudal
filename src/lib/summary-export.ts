import type { FrozenMonthlySummary } from './monthly-summary';

export const MASKED_AMOUNT = '••••';

const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const ZERO_DECIMAL_CURRENCIES = new Set(['COP', 'CLP', 'JPY', 'KRW', 'PYG', 'VND']);

function normalizeCurrencyCode(code?: string): string {
  const clean = typeof code === 'string' ? code.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(clean) ? clean : 'COP';
}

function formatMonthKey(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || '').trim());
  if (!match) return monthKey || '';
  const year = match[1];
  const monthIdx = parseInt(match[2], 10) - 1;
  if (monthIdx < 0 || monthIdx >= SPANISH_MONTHS.length) return monthKey;
  return `${SPANISH_MONTHS[monthIdx]} ${year}`;
}

function formatMoney(currencyCode: string, amount: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_AMOUNT;
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const currency = normalizeCurrencyCode(currencyCode);
  const maxFractionDigits = ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2;

  try {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency,
      maximumFractionDigits: maxFractionDigits,
    }).format(safeAmount);
  } catch {
    return `${currency} ${Math.round(safeAmount)}`;
  }
}

function formatSignedMoney(currencyCode: string, amount: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_AMOUNT;
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const prefix = safeAmount >= 0 ? '+' : '-';
  return `${prefix}${formatMoney(currencyCode, Math.abs(safeAmount), false)}`;
}

export interface MonthlySummaryShareOptions {
  hideAmounts?: boolean;
}

/**
 * Formats a FrozenMonthlySummary into a crisp, WhatsApp/iMessage-friendly plain-text report.
 * Respects privacy mode by masking all monetary amounts as `••••` when `hideAmounts` is true.
 */
export function formatMonthlySummaryShareText(
  snapshot: FrozenMonthlySummary,
  options: MonthlySummaryShareOptions = {},
): string {
  const hideAmounts = Boolean(options.hideAmounts);
  const currency = normalizeCurrencyCode(snapshot.currencyCode);
  const monthLabel = formatMonthKey(snapshot.monthKey);
  const savingsRate = Number.isFinite(snapshot.savingsRate) ? snapshot.savingsRate : 0;

  const lines: string[] = [
    `Caudal · Resumen Mensual (${monthLabel})`,
    `Moneda: ${currency}`,
    '',
    `• Ingresos: ${formatMoney(currency, snapshot.earned, hideAmounts)}`,
    `• Gastos: ${formatMoney(currency, snapshot.spent, hideAmounts)}`,
    `• Flujo neto: ${formatSignedMoney(currency, snapshot.netSavings, hideAmounts)}`,
    `• Tasa de ahorro: ${savingsRate}%`,
  ];

  if (snapshot.budgetsTotal > 0) {
    const complianceLine = `• Presupuestos cumplidos: ${snapshot.budgetsMet}/${snapshot.budgetsTotal}`;
    lines.push(complianceLine);
  }

  if (Array.isArray(snapshot.topCategories) && snapshot.topCategories.length > 0) {
    lines.push('', 'Top categorías:');
    snapshot.topCategories.forEach((cat) => {
      const amountLabel = formatMoney(currency, cat.spent, hideAmounts);
      lines.push(`• ${cat.name}: ${amountLabel} (${cat.sharePercent}%)`);
    });
  }

  lines.push(
    '',
    hideAmounts ? 'Generado con Caudal · Privacidad primero' : 'Generado con Caudal',
  );

  return lines.join('\n');
}

export interface HouseholdSettlementExportSnapshot {
  accountName?: string;
  currencyCode?: string;
  fundBalance: number;
  totalContributions: number;
  totalFundExpenses: number;
  effectiveContributionA?: number;
  effectiveContributionB?: number;
  netBalanceFromBToA: number;
  splitLabel?: string;
}

export interface HouseholdSettlementShareOptions {
  partnerAName: string;
  partnerBName: string;
  hideAmounts?: boolean;
}

const SETTLEMENT_THRESHOLD = 100;

/**
 * Formats the couple's Household Fund settlement state into a concise, shareable plain-text summary.
 * Respects privacy mode by masking all monetary amounts as `••••` when `hideAmounts` is true.
 */
export function formatHouseholdSettlementShareText(
  snapshot: HouseholdSettlementExportSnapshot,
  options: HouseholdSettlementShareOptions,
): string {
  const hideAmounts = Boolean(options.hideAmounts);
  const currency = normalizeCurrencyCode(snapshot.currencyCode);
  const partnerA = (options.partnerAName || 'Partner A').trim() || 'Partner A';
  const partnerB = (options.partnerBName || 'Partner B').trim() || 'Partner B';
  const accountTitle = (snapshot.accountName || 'Cuenta del Hogar').trim() || 'Cuenta del Hogar';
  const headerSuffix = snapshot.splitLabel ? ` · ${snapshot.splitLabel}` : '';

  const lines: string[] = [
    `Caudal · Fondo Común (${accountTitle}${headerSuffix})`,
    `Moneda: ${currency}`,
    '',
    `• Saldo disponible: ${formatMoney(currency, snapshot.fundBalance, hideAmounts)}`,
    `• Aportes totales: ${formatMoney(currency, snapshot.totalContributions, hideAmounts)}`,
  ];

  if (
    typeof snapshot.effectiveContributionA === 'number'
    && typeof snapshot.effectiveContributionB === 'number'
  ) {
    lines.push(`  - ${partnerA}: ${formatMoney(currency, snapshot.effectiveContributionA, hideAmounts)}`);
    lines.push(`  - ${partnerB}: ${formatMoney(currency, snapshot.effectiveContributionB, hideAmounts)}`);
  }

  lines.push(`• Gastos del hogar: ${formatMoney(currency, snapshot.totalFundExpenses, hideAmounts)}`);

  const netSettlement = Number.isFinite(snapshot.netBalanceFromBToA) ? snapshot.netBalanceFromBToA : 0;
  if (Math.abs(netSettlement) >= SETTLEMENT_THRESHOLD) {
    const amountLabel = formatMoney(currency, Math.abs(netSettlement), hideAmounts);
    const debtor = netSettlement > 0 ? partnerB : partnerA;
    const creditor = netSettlement > 0 ? partnerA : partnerB;
    lines.push(`• Compensación: ${debtor} debe compensar ${amountLabel} a ${creditor}`);
  } else {
    lines.push('• Compensación: Al día (sin saldos pendientes)');
  }

  lines.push(
    '',
    hideAmounts ? 'Generado con Caudal · Privacidad primero' : 'Generado con Caudal',
  );

  return lines.join('\n');
}
