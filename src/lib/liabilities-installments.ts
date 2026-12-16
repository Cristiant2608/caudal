import { AccountType } from '../models/accounts';
import {
  initialSplit,
  TransactionSplitType,
  TransactionType,
} from '../models/transactions';

export type PaymentCountdownUrgency = 'due_soon' | 'upcoming' | 'normal';

export interface PaymentCountdownResult {
  daysUntilPayment: number | null;
  nextPaymentDate: string | null;
  urgency: PaymentCountdownUrgency;
}

export type UtilizationTier = 'healthy' | 'elevated' | 'high';

export interface UtilizationClassification {
  tier: UtilizationTier;
  label: string;
}

export interface InstallmentItem {
  id: string;
  description: string;
  currentInstallment: number;
  totalInstallments: number;
  remainingInstallments: number;
  monthlyAmount: number;
  remainingTotal: number;
  currencyCode: string;
  accountName: string;
}

export interface CurrencyInstallmentSummary {
  currencyCode: string;
  monthlyTotal: number;
  remainingTotal: number;
  count: number;
}

export type NormalizedLiabilityType = 'loan' | 'debt' | 'mortgage';

export interface LiabilityAccountSummary {
  id: string;
  name: string;
  liabilityType: NormalizedLiabilityType;
  currentDebt: number;
  interest: number;
  interestPeriod: string;
  currencyCode: string;
  currencySymbol: string;
  active: boolean;
}

export interface CurrencyLiabilitySummary {
  currencyCode: string;
  currencySymbol: string;
  totalDebt: number;
  count: number;
}

export interface BuildLiabilityPaymentPrefillInput {
  liabilityAccount: LiabilityAccountSummary;
  sourceAccount?: Partial<AccountType> | null;
  suggestedAmount?: number;
  now?: Date;
}

export interface TransactionCreateNavParams {
  payload: {
    groupTitle: string;
    splits: TransactionSplitType[];
  };
}

type RawTransactionInput = Partial<TransactionType> | Partial<TransactionSplitType>;

interface RawSplitLike {
  id?: string | number;
  description?: string | null;
  amount?: string | number | null;
  type?: string | null;
  currencyCode?: string | null;
  sourceName?: string | null;
  destinationName?: string | null;
  tags?: ReadonlyArray<string> | null;
  notes?: string | null;
  [key: string]: unknown;
}

interface RawAccountAttributesLike {
  name?: string | null;
  type?: string | null;
  active?: boolean | null;
  liabilityType?: string | null;
  currentDebt?: string | number | null;
  currentBalance?: string | number | null;
  interest?: string | number | null;
  interestPeriod?: string | null;
  currencyCode?: string | null;
  currencySymbol?: string | null;
  [key: string]: unknown;
}

function readStringField(
  record: Record<string, unknown>,
  camelKey: string,
  snakeKey: string,
): string {
  const val = record[camelKey] ?? record[snakeKey];
  return typeof val === 'string' ? val : '';
}

function readNumericField(
  record: Record<string, unknown>,
  camelKey: string,
  snakeKey: string,
): string | number | null | undefined {
  const val = record[camelKey] ?? record[snakeKey];
  if (typeof val === 'number' || typeof val === 'string') {
    return val;
  }
  return undefined;
}

const VALID_LIABILITY_TYPES: ReadonlySet<string> = new Set(['loan', 'debt', 'mortgage']);

const KEYWORD_INSTALLMENT_REGEX = /(?:cuotas?|installments?|msi|meses)\s*[:#-]?\s*(\d{1,2})\s*(?:\/|de|of)\s*(\d{1,2})(?![\d/.-])/i;
const STANDALONE_INSTALLMENT_REGEX = /(?<![\d/.-])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d/.-])/;

const MIN_TOTAL_INSTALLMENTS = 2;
const MAX_TOTAL_INSTALLMENTS = 60;

function parseFiniteNumber(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const parsed = parseFloat(trimmed);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function formatLocalDateISO(year: number, monthIndex: number, day: number): string {
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function parsePaymentDayOfMonth(rawDate: string | null | undefined): number | null {
  if (!rawDate || typeof rawDate !== 'string') {
    return null;
  }

  const trimmed = rawDate.trim();
  if (!trimmed) {
    return null;
  }

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year >= 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return day;
    }
    return null;
  }

  if (/^\d{1,2}$/.test(trimmed)) {
    const day = Number(trimmed);
    return day >= 1 && day <= 31 ? day : null;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.getDate();
  }

  return null;
}

/**
 * Computes days until the next monthly statement/payment date, the next ISO date
 * (`YYYY-MM-DD`), and an urgency classification (`due_soon`, `upcoming`, `normal`).
 */
export function computePaymentCountdown(
  monthlyPaymentDate: string | null | undefined,
  referenceDate: Date = new Date(),
): PaymentCountdownResult {
  const dayOfMonth = parsePaymentDayOfMonth(monthlyPaymentDate);
  if (dayOfMonth === null || Number.isNaN(referenceDate.getTime())) {
    return {
      daysUntilPayment: null,
      nextPaymentDate: null,
      urgency: 'normal',
    };
  }

  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();
  const refStart = new Date(refYear, refMonth, refDay);

  let targetYear = refYear;
  let targetMonth = refMonth;
  let targetDay = Math.min(dayOfMonth, daysInMonth(targetYear, targetMonth));
  let candidate = new Date(targetYear, targetMonth, targetDay);

  if (candidate.getTime() < refStart.getTime()) {
    targetMonth += 1;
    if (targetMonth > 11) {
      targetMonth = 0;
      targetYear += 1;
    }
    targetDay = Math.min(dayOfMonth, daysInMonth(targetYear, targetMonth));
    candidate = new Date(targetYear, targetMonth, targetDay);
  }

  const msPerDay = 24 * 60 * 60 * 1000;
  const daysUntilPayment = Math.round((candidate.getTime() - refStart.getTime()) / msPerDay);

  let urgency: PaymentCountdownUrgency = 'normal';
  if (daysUntilPayment <= 5) {
    urgency = 'due_soon';
  } else if (daysUntilPayment <= 12) {
    urgency = 'upcoming';
  }

  return {
    daysUntilPayment,
    nextPaymentDate: formatLocalDateISO(targetYear, targetMonth, targetDay),
    urgency,
  };
}

/**
 * Classifies credit card utilization into three tiers:
 * `< 30%` -> healthy, `30%–70%` -> elevated, `>= 70%` -> high.
 */
export function classifyUtilization(utilizationPercent: number): UtilizationClassification {
  const safePercent = Number.isFinite(utilizationPercent) ? Math.max(0, utilizationPercent) : 0;

  if (safePercent < 30) {
    return { tier: 'healthy', label: 'Saludable' };
  }
  if (safePercent < 70) {
    return { tier: 'elevated', label: 'Uso moderado' };
  }
  return { tier: 'high', label: 'Uso alto' };
}

function parseInstallmentPairFromText(text: string): { current: number; total: number } | null {
  if (!text) return null;

  const keywordMatch = KEYWORD_INSTALLMENT_REGEX.exec(text);
  if (keywordMatch) {
    const current = Number(keywordMatch[1]);
    const total = Number(keywordMatch[2]);
    if (
      total >= MIN_TOTAL_INSTALLMENTS
      && total <= MAX_TOTAL_INSTALLMENTS
      && current >= 1
      && current <= total
    ) {
      return { current, total };
    }
  }

  const standaloneMatch = STANDALONE_INSTALLMENT_REGEX.exec(text);
  if (standaloneMatch) {
    const current = Number(standaloneMatch[1]);
    const total = Number(standaloneMatch[2]);
    if (
      total >= MIN_TOTAL_INSTALLMENTS
      && total <= MAX_TOTAL_INSTALLMENTS
      && current >= 1
      && current <= total
    ) {
      return { current, total };
    }
  }

  return null;
}

function extractInstallmentPairFromSplit(split: RawSplitLike): { current: number; total: number } | null {
  if (Array.isArray(split.tags)) {
    for (let i = 0; i < split.tags.length; i += 1) {
      const tag = split.tags[i];
      if (typeof tag === 'string') {
        const parsed = parseInstallmentPairFromText(tag);
        if (parsed) return parsed;
      }
    }
  }

  if (typeof split.notes === 'string' && split.notes.trim()) {
    const parsed = parseInstallmentPairFromText(split.notes);
    if (parsed) return parsed;
  }

  if (typeof split.description === 'string' && split.description.trim()) {
    const parsed = parseInstallmentPairFromText(split.description);
    if (parsed) return parsed;
  }

  return null;
}

function normalizeInstallmentKey(description: string, accountName: string, currencyCode: string): string {
  const cleaned = description
    .replace(KEYWORD_INSTALLMENT_REGEX, '')
    .replace(STANDALONE_INSTALLMENT_REGEX, '')
    .replace(/[()[\]:-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  return `${cleaned}|${accountName.trim().toLowerCase()}|${currencyCode}`;
}

function isTransactionEnvelope(item: RawTransactionInput): item is Partial<TransactionType> {
  return Boolean(
    item
    && typeof item === 'object'
    && 'attributes' in item
    && item.attributes
    && Array.isArray(item.attributes.transactions),
  );
}

/**
 * Extracts installment metadata from Firefly III transactions (either grouped
 * `TransactionType` envelopes or flat `TransactionSplitType` objects).
 * Supports patterns like `cuota 3/12`, `3/12`, `cuotas:3/12`, while ignoring
 * non-installment dates like `12/2026` or `15/03/2026`.
 */
export function extractInstallmentItems(
  transactions: ReadonlyArray<RawTransactionInput> | null | undefined,
): InstallmentItem[] {
  if (!Array.isArray(transactions) || transactions.length === 0) {
    return [];
  }

  const deduped = new Map<string, InstallmentItem>();

  transactions.forEach((entry, entryIndex) => {
    if (!entry || typeof entry !== 'object') return;

    const splits: Array<{ split: RawSplitLike; fallbackId: string; groupTitle?: string }> = [];

    if (isTransactionEnvelope(entry)) {
      const groupTitle = entry.attributes?.groupTitle;
      const baseId = String(entry.id ?? entryIndex);
      (entry.attributes?.transactions || []).forEach((split, splitIndex) => {
        splits.push({
          split: split as RawSplitLike,
          fallbackId: splitIndex === 0 ? baseId : `${baseId}-${splitIndex}`,
          groupTitle,
        });
      });
    } else {
      const splitObj = entry as RawSplitLike;
      splits.push({
        split: splitObj,
        fallbackId: String(splitObj.id ?? entryIndex),
      });
    }

    splits.forEach(({ split, fallbackId, groupTitle }) => {
      const parsed = extractInstallmentPairFromSplit(split);
      if (!parsed) return;

      const monthlyAmount = roundTwoDecimals(Math.abs(parseFiniteNumber(split.amount)));
      const remainingInstallments = Math.max(0, parsed.total - parsed.current);
      const remainingTotal = roundTwoDecimals(monthlyAmount * remainingInstallments);
      const currencyCode = (readStringField(split, 'currencyCode', 'currency_code') || 'COP')
        .trim()
        .toUpperCase();
      const rawDescription = (split.description || groupTitle || 'Compra a cuotas').trim();
      const txType = (split.type || '').toLowerCase();
      const sourceName = readStringField(split, 'sourceName', 'source_name').trim();
      const destinationName = readStringField(split, 'destinationName', 'destination_name').trim();
      const accountName = txType === 'deposit'
        ? (destinationName || sourceName)
        : (sourceName || destinationName);

      const candidate: InstallmentItem = {
        id: String(split.id ?? fallbackId),
        description: rawDescription,
        currentInstallment: parsed.current,
        totalInstallments: parsed.total,
        remainingInstallments,
        monthlyAmount,
        remainingTotal,
        currencyCode,
        accountName,
      };

      const dedupeKey = normalizeInstallmentKey(rawDescription, accountName, currencyCode);
      const existing = deduped.get(dedupeKey);
      if (!existing || candidate.currentInstallment > existing.currentInstallment) {
        deduped.set(dedupeKey, candidate);
      }
    });
  });

  return Array.from(deduped.values()).sort((a, b) => {
    if (b.remainingTotal !== a.remainingTotal) {
      return b.remainingTotal - a.remainingTotal;
    }
    return a.description.localeCompare(b.description);
  });
}

/**
 * Summarizes active installments strictly per currency without ever mixing currencies.
 */
export function summarizeInstallmentsByCurrency(
  items: ReadonlyArray<InstallmentItem> | null | undefined,
): CurrencyInstallmentSummary[] {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }

  const byCurrency = new Map<string, CurrencyInstallmentSummary>();

  items.forEach((item) => {
    const code = (item.currencyCode || 'COP').trim().toUpperCase();
    const current = byCurrency.get(code) || {
      currencyCode: code,
      monthlyTotal: 0,
      remainingTotal: 0,
      count: 0,
    };

    current.monthlyTotal = roundTwoDecimals(current.monthlyTotal + item.monthlyAmount);
    current.remainingTotal = roundTwoDecimals(current.remainingTotal + item.remainingTotal);
    current.count += 1;
    byCurrency.set(code, current);
  });

  return Array.from(byCurrency.values()).sort((a, b) => b.monthlyTotal - a.monthlyTotal);
}

/**
 * Filters and normalizes Firefly III `liabilities` accounts (`loan`, `debt`, `mortgage`).
 */
export function parseLiabilityAccounts(
  accounts: ReadonlyArray<Partial<AccountType>> | null | undefined,
): LiabilityAccountSummary[] {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    return [];
  }

  const normalized: LiabilityAccountSummary[] = [];

  accounts.forEach((account) => {
    const attrs = account?.attributes as RawAccountAttributesLike | undefined;
    if (!attrs) return;

    const rawType = (attrs.type || '').trim().toLowerCase();
    const rawLiabilityType = readStringField(attrs, 'liabilityType', 'liability_type')
      .trim()
      .toLowerCase();

    const isLiabilityAccountType = rawType === 'liabilities' || rawType === 'liability';
    const hasValidLiabilitySubtype = VALID_LIABILITY_TYPES.has(rawLiabilityType);

    if (!isLiabilityAccountType && !hasValidLiabilitySubtype) {
      return;
    }

    const liabilityType: NormalizedLiabilityType = hasValidLiabilitySubtype
      ? (rawLiabilityType as NormalizedLiabilityType)
      : 'debt';

    const debtFromField = Math.abs(
      parseFiniteNumber(readNumericField(attrs, 'currentDebt', 'current_debt')),
    );
    const debtFromBalance = Math.abs(
      parseFiniteNumber(readNumericField(attrs, 'currentBalance', 'current_balance')),
    );
    const currentDebt = roundTwoDecimals(debtFromField > 0 ? debtFromField : debtFromBalance);

    const interest = Math.max(0, parseFiniteNumber(attrs.interest));
    const interestPeriod = readStringField(attrs, 'interestPeriod', 'interest_period')
      .trim()
      .toLowerCase();
    const currencyCode = (readStringField(attrs, 'currencyCode', 'currency_code') || 'COP')
      .trim()
      .toUpperCase();
    const currencySymbol = readStringField(attrs, 'currencySymbol', 'currency_symbol').trim() || '$';
    const active = attrs.active !== false;

    normalized.push({
      id: String(account.id ?? ''),
      name: (attrs.name || 'Pasivo').trim(),
      liabilityType,
      currentDebt,
      interest,
      interestPeriod,
      currencyCode,
      currencySymbol,
      active,
    });
  });

  return normalized.sort((a, b) => {
    if (a.active !== b.active) {
      return a.active ? -1 : 1;
    }
    if (b.currentDebt !== a.currentDebt) {
      return b.currentDebt - a.currentDebt;
    }
    return a.name.localeCompare(b.name);
  });
}

/**
 * Summarizes active liability debt strictly per currency.
 */
export function summarizeLiabilitiesByCurrency(
  accounts: ReadonlyArray<LiabilityAccountSummary> | null | undefined,
): CurrencyLiabilitySummary[] {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    return [];
  }

  const byCurrency = new Map<string, CurrencyLiabilitySummary>();

  accounts.forEach((account) => {
    if (!account.active) return;

    const code = (account.currencyCode || 'COP').trim().toUpperCase();
    const current = byCurrency.get(code) || {
      currencyCode: code,
      currencySymbol: account.currencySymbol || '$',
      totalDebt: 0,
      count: 0,
    };

    current.totalDebt = roundTwoDecimals(current.totalDebt + account.currentDebt);
    current.count += 1;
    byCurrency.set(code, current);
  });

  return Array.from(byCurrency.values()).sort((a, b) => b.totalDebt - a.totalDebt);
}

/**
 * Formats Firefly III `interestPeriod` values into Spanish UI labels.
 */
export function formatInterestPeriodLabel(interestPeriod: string | null | undefined): string {
  const normalized = (interestPeriod || '').trim().toLowerCase();
  switch (normalized) {
    case 'yearly':
    case 'annual':
    case 'per_year':
      return 'anual';
    case 'monthly':
    case 'per_month':
      return 'mensual';
    case 'daily':
    case 'per_day':
      return 'diario';
    case 'weekly':
      return 'semanal';
    case 'quarterly':
      return 'trimestral';
    case 'half-year':
    case 'semiannual':
      return 'semestral';
    default:
      return normalized || 'anual';
  }
}

/**
 * Builds navigation params for `TransactionCreateScreen` to record a payment/abono
 * toward a Firefly III liability account (`withdrawal` from asset account to liability).
 */
export function buildLiabilityPaymentPrefill({
  liabilityAccount,
  sourceAccount,
  suggestedAmount,
  now = new Date(),
}: BuildLiabilityPaymentPrefillInput): TransactionCreateNavParams {
  const base = initialSplit();
  const rawAmount = suggestedAmount !== undefined && Number.isFinite(suggestedAmount) && suggestedAmount > 0
    ? suggestedAmount
    : Math.max(0, Number.isFinite(liabilityAccount.currentDebt) ? liabilityAccount.currentDebt : 0);

  const parsedSourceId = sourceAccount?.id !== undefined ? Number(sourceAccount.id) : Number.NaN;
  const parsedDestinationId = Number(liabilityAccount.id);
  const description = `Abono ${liabilityAccount.name}`;

  const split: TransactionSplitType = {
    ...base,
    type: 'withdrawal',
    amount: rawAmount > 0 ? rawAmount.toFixed(2) : '',
    description,
    ...(Number.isFinite(parsedSourceId) && parsedSourceId > 0 ? { sourceId: parsedSourceId } : {}),
    sourceName: sourceAccount?.attributes?.name || '',
    destinationId: Number.isFinite(parsedDestinationId) ? parsedDestinationId : 0,
    destinationName: liabilityAccount.name,
    currencyCode: liabilityAccount.currencyCode,
    currencySymbol: liabilityAccount.currencySymbol,
    date: now.toISOString(),
  };

  return {
    payload: {
      groupTitle: description,
      splits: [split],
    },
  };
}
