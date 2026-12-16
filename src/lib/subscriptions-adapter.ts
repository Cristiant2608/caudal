import moment from 'moment/moment';
import { FireflyApiFetch } from './firefly-version';

export type SubscriptionStatus = 'paid' | 'upcoming' | 'overdue';

export interface SubscriptionPaidDate {
  transactionGroupId: string;
  transactionJournalId: string;
  date: string;
  amount: number;
}

export interface SubscriptionItem {
  id: string;
  name: string;
  active: boolean;
  amountMin: number;
  amountMax: number;
  expectedAmount: number;
  currentPaidAmount: number;
  nextExpectedMatch: string | null;
  payDates: string[];
  paidDates: SubscriptionPaidDate[];
  currencyId: string;
  currencyCode: string;
  currencySymbol: string;
  status: SubscriptionStatus;
}

export interface RawBillLikeRecord {
  id: string;
  type: string;
  attributes: {
    name: string;
    active: boolean;
    amountMin: string;
    amountMax: string;
    currencyId: string;
    currencyCode: string;
    currencySymbol: string;
    nextExpectedMatch: string | null;
    payDates: string[];
    paidDates: Array<{
      transactionGroupId: string;
      transactionJournalId: string;
      date: string;
      amount: string;
    }>;
    currentPaidAmount: string;
  };
}

export interface SubscriptionsFetchResult {
  data: RawBillLikeRecord[];
  items: SubscriptionItem[];
  source: 'subscriptions' | 'bills';
  fellBack: boolean;
}

type UnknownRecord = Record<string, unknown>;

const FALLBACK_STATUS_CODES = new Set([404, 405, 501]);

function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toStringOrEmpty(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function toStringOrNull(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  return null;
}

function getHttpStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const errObj = error as { response?: { status?: unknown }; status?: unknown };
  if (typeof errObj.response?.status === 'number') {
    return errObj.response.status;
  }
  if (typeof errObj.status === 'number') {
    return errObj.status;
  }
  return null;
}

function formatQueryString(queryString?: string): string {
  if (!queryString) return '';
  const trimmed = queryString.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('?') ? trimmed : `?${trimmed}`;
}

function normalizeRawPaidDate(entry: unknown): {
  transactionGroupId: string;
  transactionJournalId: string;
  date: string;
  amount: string;
} {
  const record = (entry && typeof entry === 'object' ? entry : {}) as UnknownRecord;
  return {
    transactionGroupId: toStringOrEmpty(record.transactionGroupId ?? record.transaction_group_id),
    transactionJournalId: toStringOrEmpty(record.transactionJournalId ?? record.transaction_journal_id),
    date: toStringOrEmpty(record.date),
    amount: toStringOrEmpty(record.amount ?? '0') || '0',
  };
}

/**
 * Normalizes a raw Firefly III bill or subscription record (camelCase or snake_case)
 * into the legacy `RawBillLikeRecord` structure expected by existing screens/models.
 */
export function normalizeToRawBillRecord(raw: unknown): RawBillLikeRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const record = raw as UnknownRecord;
  const attrs = (record.attributes && typeof record.attributes === 'object'
    ? record.attributes
    : {}) as UnknownRecord;

  const id = toStringOrEmpty(record.id);
  if (!id) {
    return null;
  }

  const payDatesRaw = attrs.payDates ?? attrs.pay_dates;
  const payDates = Array.isArray(payDatesRaw)
    ? payDatesRaw.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
    : [];

  const paidDatesRaw = attrs.paidDates ?? attrs.paid_dates;
  const paidDates = Array.isArray(paidDatesRaw)
    ? paidDatesRaw.map(normalizeRawPaidDate)
    : [];

  const paidSum = paidDates.reduce((acc, item) => acc + toNumber(item.amount), 0);
  const currentPaidRaw = attrs.currentPaidAmount ?? attrs.current_paid_amount;
  const currentPaidAmount = currentPaidRaw !== undefined && currentPaidRaw !== null
    ? toStringOrEmpty(currentPaidRaw)
    : paidSum.toString();

  return {
    id,
    type: toStringOrEmpty(record.type) || 'subscriptions',
    attributes: {
      name: toStringOrEmpty(attrs.name),
      active: attrs.active !== undefined ? Boolean(attrs.active) : true,
      amountMin: toStringOrEmpty(attrs.amountMin ?? attrs.amount_min ?? '0') || '0',
      amountMax: toStringOrEmpty(attrs.amountMax ?? attrs.amount_max ?? '0') || '0',
      currencyId: toStringOrEmpty(attrs.currencyId ?? attrs.currency_id),
      currencyCode: toStringOrEmpty(attrs.currencyCode ?? attrs.currency_code) || 'USD',
      currencySymbol: toStringOrEmpty(attrs.currencySymbol ?? attrs.currency_symbol) || '$',
      nextExpectedMatch: toStringOrNull(attrs.nextExpectedMatch ?? attrs.next_expected_match),
      payDates,
      paidDates,
      currentPaidAmount,
    },
  };
}

/**
 * Computes subscription status ('paid' | 'upcoming' | 'overdue') relative to referenceDate.
 */
export function computeSubscriptionStatus(
  paidDates: SubscriptionPaidDate[],
  currentPaidAmount: number,
  nextExpectedMatch: string | null,
  referenceDate: Date | string = new Date(),
): SubscriptionStatus {
  if (paidDates.length > 0 || currentPaidAmount > 0) {
    return 'paid';
  }

  if (nextExpectedMatch) {
    const matchMoment = moment(nextExpectedMatch);
    const refStart = moment(referenceDate).startOf('day');
    if (matchMoment.isValid() && matchMoment.isBefore(refStart, 'day')) {
      return 'overdue';
    }
  }

  return 'upcoming';
}

/**
 * Normalizes a raw Firefly III subscription or bill object into `SubscriptionItem`.
 */
export function normalizeSubscriptionItem(
  raw: unknown,
  referenceDate: Date | string = new Date(),
): SubscriptionItem | null {
  const bill = normalizeToRawBillRecord(raw);
  if (!bill) {
    return null;
  }

  const amountMin = toNumber(bill.attributes.amountMin);
  const amountMax = toNumber(bill.attributes.amountMax);
  const expectedAmount = amountMin > 0 && amountMax > 0
    ? (amountMin + amountMax) / 2
    : Math.max(amountMin, amountMax);

  const paidDates: SubscriptionPaidDate[] = bill.attributes.paidDates.map((pd) => ({
    transactionGroupId: pd.transactionGroupId,
    transactionJournalId: pd.transactionJournalId,
    date: pd.date,
    amount: toNumber(pd.amount),
  }));

  const paidFromDates = paidDates.reduce((acc, pd) => acc + pd.amount, 0);
  const currentPaidAmount = Math.max(toNumber(bill.attributes.currentPaidAmount), paidFromDates);

  const status = computeSubscriptionStatus(
    paidDates,
    currentPaidAmount,
    bill.attributes.nextExpectedMatch,
    referenceDate,
  );

  return {
    id: bill.id,
    name: bill.attributes.name,
    active: bill.attributes.active,
    amountMin,
    amountMax,
    expectedAmount,
    currentPaidAmount,
    nextExpectedMatch: bill.attributes.nextExpectedMatch,
    payDates: bill.attributes.payDates,
    paidDates,
    currencyId: bill.attributes.currencyId,
    currencyCode: bill.attributes.currencyCode,
    currencySymbol: bill.attributes.currencySymbol,
    status,
  };
}

function extractResponseArray(response: unknown): unknown[] {
  if (!response || typeof response !== 'object') {
    return [];
  }
  const { data } = response as { data?: unknown };
  return Array.isArray(data) ? data : [];
}

/**
 * Fetches Firefly III subscriptions with transparent fallback to `/api/v1/bills`.
 * - When `preferSubscriptions` is true, requests `/api/v1/subscriptions` first and
 *   automatically falls back to `/api/v1/bills` on HTTP 404, 405, or 501.
 * - When `preferSubscriptions` is false, requests `/api/v1/bills` directly.
 */
export async function fetchSubscriptionsWithFallback(
  apiFetch: FireflyApiFetch,
  queryString = '',
  preferSubscriptions = true,
  referenceDate: Date | string = new Date(),
): Promise<SubscriptionsFetchResult> {
  const qs = formatQueryString(queryString);

  let rawResponse: unknown;
  let source: 'subscriptions' | 'bills' = preferSubscriptions ? 'subscriptions' : 'bills';
  let fellBack = false;

  if (preferSubscriptions) {
    try {
      rawResponse = await apiFetch({ url: `/api/v1/subscriptions${qs}` });
    } catch (error) {
      const status = getHttpStatus(error);
      if (status !== null && FALLBACK_STATUS_CODES.has(status)) {
        source = 'bills';
        fellBack = true;
        rawResponse = await apiFetch({ url: `/api/v1/bills${qs}` });
      } else {
        throw error;
      }
    }
  } else {
    rawResponse = await apiFetch({ url: `/api/v1/bills${qs}` });
  }

  const rawArray = extractResponseArray(rawResponse);
  const data = rawArray
    .map(normalizeToRawBillRecord)
    .filter((item): item is RawBillLikeRecord => item !== null);
  const items = rawArray
    .map((entry) => normalizeSubscriptionItem(entry, referenceDate))
    .filter((item): item is SubscriptionItem => item !== null);

  return {
    data,
    items,
    source,
    fellBack,
  };
}
