import { AccountType } from '../models/accounts';
import { initialSplit, TransactionSplitType } from '../models/transactions';
import { calculateCreditCardDebt } from './sure-metrics';

export type CreditCardStatus = 'paid' | 'healthy' | 'high' | 'critical';

export interface CreditCardSummary {
  id: string;
  name: string;
  currencyCode: string;
  currencySymbol: string;
  creditLimit: number;
  usedDebt: number;
  availableCredit: number;
  utilizationPercent: number;
  monthlyPaymentDate: string | null;
  daysUntilDue: number | null;
  status: CreditCardStatus;
}

function parseFiniteNumber(raw: string | number | null | undefined): number {
  const parsed = typeof raw === 'number' ? raw : parseFloat(raw || '0');
  return Number.isFinite(parsed) ? parsed : 0;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function formatLocalDateISO(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/**
 * Parses Firefly III's `monthlyPaymentDate` (typically an ISO date string like
 * "2024-05-15T00:00:00+00:00" or "2026-05-15") and resolves the next monthly
 * payment occurrence on or after `now`.
 */
function resolveMonthlyPayment(
  rawDate: string | null | undefined,
  now: Date,
): { monthlyPaymentDate: string | null; daysUntilDue: number | null } {
  if (!rawDate || typeof rawDate !== 'string') {
    return { monthlyPaymentDate: null, daysUntilDue: null };
  }

  const trimmed = rawDate.trim();
  if (!trimmed) {
    return { monthlyPaymentDate: null, daysUntilDue: null };
  }

  let dayOfMonth: number | null = null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 1900) {
      dayOfMonth = day;
    }
  } else if (/^\d{1,2}$/.test(trimmed)) {
    const day = Number(trimmed);
    if (day >= 1 && day <= 31) {
      dayOfMonth = day;
    }
  } else {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      dayOfMonth = parsed.getDate();
    }
  }

  if (dayOfMonth === null) {
    return { monthlyPaymentDate: null, daysUntilDue: null };
  }

  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth();
  const todayDay = now.getDate();
  const todayStart = new Date(todayYear, todayMonth, todayDay);

  let targetYear = todayYear;
  let targetMonth = todayMonth;
  let targetDay = Math.min(dayOfMonth, daysInMonth(targetYear, targetMonth));
  let candidate = new Date(targetYear, targetMonth, targetDay);

  if (candidate.getTime() < todayStart.getTime()) {
    targetMonth += 1;
    if (targetMonth > 11) {
      targetMonth = 0;
      targetYear += 1;
    }
    targetDay = Math.min(dayOfMonth, daysInMonth(targetYear, targetMonth));
    candidate = new Date(targetYear, targetMonth, targetDay);
  }

  const msPerDay = 24 * 60 * 60 * 1000;
  const daysUntilDue = Math.round((candidate.getTime() - todayStart.getTime()) / msPerDay);

  return {
    monthlyPaymentDate: formatLocalDateISO(targetYear, targetMonth, targetDay),
    daysUntilDue,
  };
}

function classifyCreditCardStatus(usedDebt: number, utilizationPercent: number): CreditCardStatus {
  if (usedDebt <= 0) {
    return 'paid';
  }
  if (utilizationPercent < 30) {
    return 'healthy';
  }
  if (utilizationPercent <= 70) {
    return 'high';
  }
  return 'critical';
}

/**
 * Extracts active Firefly III credit card accounts (`accountRole === 'ccAsset'`)
 * and computes debt, available credit, utilization, payment due countdown, and status.
 */
export function extractCreditCards(
  accounts: ReadonlyArray<Partial<AccountType>> | null | undefined,
  now: Date = new Date(),
): CreditCardSummary[] {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    return [];
  }

  return accounts
    .filter((account): account is Partial<AccountType> & { attributes: NonNullable<AccountType['attributes']> } => (
      Boolean(account?.attributes)
      && account?.attributes?.active !== false
      && account?.attributes?.accountRole === 'ccAsset'
    ))
    .map((account) => {
      const attrs = account.attributes;
      const currentBalance = parseFiniteNumber(attrs.currentBalance);
      const virtualBalance = parseFiniteNumber(attrs.virtualBalance);

      const creditLimit = virtualBalance > 0 ? virtualBalance : 0;
      const usedDebt = calculateCreditCardDebt(currentBalance, virtualBalance);
      const availableCredit = virtualBalance > 0 ? Math.max(0, currentBalance) : 0;
      const utilizationPercent = creditLimit > 0
        ? Math.min(100, Math.max(0, (usedDebt / creditLimit) * 100))
        : 0;

      const { monthlyPaymentDate, daysUntilDue } = resolveMonthlyPayment(attrs.monthlyPaymentDate, now);
      const status = classifyCreditCardStatus(usedDebt, utilizationPercent);

      return {
        id: String(account.id ?? ''),
        name: attrs.name || 'Tarjeta de crédito',
        currencyCode: attrs.currencyCode || 'COP',
        currencySymbol: attrs.currencySymbol || '$',
        creditLimit,
        usedDebt,
        availableCredit,
        utilizationPercent,
        monthlyPaymentDate,
        daysUntilDue,
        status,
      };
    })
    .sort((a, b) => {
      if (b.usedDebt !== a.usedDebt) {
        return b.usedDebt - a.usedDebt;
      }
      return a.name.localeCompare(b.name);
    });
}

/**
 * Picks the best active non-ccAsset asset account in the same currency
 * (highest positive current balance) to pre-fill as the funding source
 * when paying a credit card.
 */
export function findDefaultFundingAccount(
  accounts: ReadonlyArray<Partial<AccountType>> | null | undefined,
  currencyCode: string,
): AccountType | null {
  if (!Array.isArray(accounts) || accounts.length === 0 || !currencyCode) {
    return null;
  }

  const normalizedCurrency = currencyCode.trim().toUpperCase();
  let best: AccountType | null = null;
  let bestBalance = 0;

  accounts.forEach((account) => {
    const attrs = account?.attributes;
    if (!attrs) return;
    if (attrs.active === false) return;
    if (attrs.accountRole === 'ccAsset') return;

    const accountType = (attrs.type || '').toLowerCase();
    if (accountType !== 'asset') return;

    const accountCurrency = (attrs.currencyCode || '').trim().toUpperCase();
    if (accountCurrency !== normalizedCurrency) return;

    const balance = parseFiniteNumber(attrs.currentBalance);
    if (balance > bestBalance) {
      bestBalance = balance;
      best = account as AccountType;
    }
  });

  return best;
}

/**
 * Builds a pre-filled `TransactionSplitType` transfer split to pay off
 * a credit card's current used debt from an optional funding asset account.
 */
export function buildCreditCardPaymentSplit(
  card: CreditCardSummary,
  fundingAccount?: Partial<AccountType> | null,
  now: Date = new Date(),
): TransactionSplitType {
  const base = initialSplit();
  const safeDebt = Math.max(0, Number.isFinite(card.usedDebt) ? card.usedDebt : 0);
  const parsedFundingId = fundingAccount?.id !== undefined ? Number(fundingAccount.id) : Number.NaN;
  const parsedDestinationId = Number(card.id);

  return {
    ...base,
    type: 'transfer',
    amount: safeDebt.toFixed(2),
    description: `Pago ${card.name}`,
    ...(Number.isFinite(parsedFundingId) && parsedFundingId > 0 ? { sourceId: parsedFundingId } : {}),
    sourceName: fundingAccount?.attributes?.name || '',
    destinationId: Number.isFinite(parsedDestinationId) ? parsedDestinationId : 0,
    destinationName: card.name,
    currencyCode: card.currencyCode,
    currencySymbol: card.currencySymbol,
    date: now.toISOString(),
  };
}
