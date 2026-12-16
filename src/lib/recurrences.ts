import moment from 'moment/moment';
import { SubscriptionItem, SubscriptionStatus } from './subscriptions-adapter';

export type RecurrenceTransactionType = 'withdrawal' | 'deposit' | 'transfer';

export interface RecurrenceRepetition {
  id: string;
  type: string;
  moment: string;
  skip: number;
  weekend: number;
  description: string;
  occurrences: string[];
}

export interface RecurrenceTransactionSplit {
  description: string;
  amount: number;
  currencyId: string;
  currencyCode: string;
  currencySymbol: string;
  sourceId: string;
  sourceName: string;
  destinationId: string;
  destinationName: string;
  categoryId: string | null;
  categoryName: string | null;
  budgetId: string | null;
  budgetName: string | null;
  tags: string[];
}

export interface RecurrenceItem {
  id: string;
  title: string;
  description: string;
  type: RecurrenceTransactionType;
  active: boolean;
  applyRules: boolean;
  firstDate: string | null;
  latestDate: string | null;
  repeatUntil: string | null;
  repetitions: RecurrenceRepetition[];
  occurrences: string[];
  nextExpectedDate: string | null;
  transactions: RecurrenceTransactionSplit[];
  amount: number;
  currencyCode: string;
  currencySymbol: string;
  sourceName: string;
  destinationName: string;
  categoryName: string | null;
}

export interface UpcomingPaymentItem {
  id: string;
  sourceId: string;
  kind: 'subscription' | 'recurrence';
  title: string;
  subtitle: string;
  date: string;
  daysUntil: number;
  amount: number;
  currencyCode: string;
  currencySymbol: string;
  status: SubscriptionStatus;
  active: boolean;
  recurrenceType?: RecurrenceTransactionType;
}

export interface CurrencyUpcomingTotal {
  currencyCode: string;
  currencySymbol: string;
  total: number;
  count: number;
}

export interface UpcomingPaymentsTimeline {
  items: UpcomingPaymentItem[];
  totalsByCurrency: CurrencyUpcomingTotal[];
  upcomingCount: number;
}

export interface CreateRecurrenceInput {
  type: RecurrenceTransactionType;
  title: string;
  description?: string;
  firstDate: string;
  repeatUntil?: string | null;
  active?: boolean;
  applyRules?: boolean;
  repetitionType: 'daily' | 'weekly' | 'ndom' | 'monthly' | 'yearly';
  repetitionMoment: string;
  skip?: number;
  weekend?: number;
  transactionDescription: string;
  amount: string | number;
  currencyCode?: string;
  sourceId?: string;
  sourceName?: string;
  destinationId?: string;
  destinationName?: string;
  categoryName?: string;
}

export type FireflyApiPost = (params: { url: string; body?: unknown }) => Promise<unknown>;
export type FireflyApiPut = (params: { url: string; body?: unknown }) => Promise<unknown>;

type UnknownRecord = Record<string, unknown>;

function toStringOrEmpty(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function toStringOrNull(value: unknown): string | null {
  const str = toStringOrEmpty(value);
  return str.length > 0 ? str : null;
}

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

function normalizeRecurrenceType(value: unknown): RecurrenceTransactionType {
  const normalized = toStringOrEmpty(value).toLowerCase();
  if (normalized === 'deposit') return 'deposit';
  if (normalized === 'transfer') return 'transfer';
  return 'withdrawal';
}

function parseRepetition(raw: unknown): RecurrenceRepetition {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as UnknownRecord;
  const occurrencesRaw = rec.occurrences;
  const occurrences = Array.isArray(occurrencesRaw)
    ? occurrencesRaw.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
    : [];

  return {
    id: toStringOrEmpty(rec.id),
    type: toStringOrEmpty(rec.type) || 'monthly',
    moment: toStringOrEmpty(rec.moment) || '1',
    skip: Math.max(0, Math.trunc(toNumber(rec.skip))),
    weekend: Math.max(1, Math.trunc(toNumber(rec.weekend) || 1)),
    description: toStringOrEmpty(rec.description),
    occurrences,
  };
}

function parseTransactionSplit(raw: unknown): RecurrenceTransactionSplit {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as UnknownRecord;
  const tagsRaw = rec.tags;
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];

  return {
    description: toStringOrEmpty(rec.description),
    amount: Math.abs(toNumber(rec.amount)),
    currencyId: toStringOrEmpty(rec.currencyId ?? rec.currency_id),
    currencyCode: toStringOrEmpty(rec.currencyCode ?? rec.currency_code) || 'USD',
    currencySymbol: toStringOrEmpty(rec.currencySymbol ?? rec.currency_symbol) || '$',
    sourceId: toStringOrEmpty(rec.sourceId ?? rec.source_id),
    sourceName: toStringOrEmpty(rec.sourceName ?? rec.source_name),
    destinationId: toStringOrEmpty(rec.destinationId ?? rec.destination_id),
    destinationName: toStringOrEmpty(rec.destinationName ?? rec.destination_name),
    categoryId: toStringOrNull(rec.categoryId ?? rec.category_id),
    categoryName: toStringOrNull(rec.categoryName ?? rec.category_name),
    budgetId: toStringOrNull(rec.budgetId ?? rec.budget_id),
    budgetName: toStringOrNull(rec.budgetName ?? rec.budget_name),
    tags,
  };
}

function collectSortedOccurrences(
  repetitions: RecurrenceRepetition[],
  topLevelOccurrences: unknown,
): string[] {
  const seen = new Set<string>();
  const dates: string[] = [];

  const pushDate = (dateValue: unknown) => {
    if (typeof dateValue !== 'string') return;
    const trimmed = dateValue.trim();
    if (!trimmed) return;
    const m = moment(trimmed);
    if (!m.isValid()) return;
    const dayKey = m.format('YYYY-MM-DD');
    if (!seen.has(dayKey)) {
      seen.add(dayKey);
      dates.push(trimmed);
    }
  };

  if (Array.isArray(topLevelOccurrences)) {
    topLevelOccurrences.forEach(pushDate);
  }
  repetitions.forEach((rep) => {
    rep.occurrences.forEach(pushDate);
  });

  return dates.sort((a, b) => moment(a).valueOf() - moment(b).valueOf());
}

/**
 * Parses a single Firefly III `/api/v1/recurrences` item (camelCase or snake_case).
 */
export function parseRecurrenceItem(
  raw: unknown,
  referenceDate: Date | string = new Date(),
): RecurrenceItem | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const record = raw as UnknownRecord;
  const id = toStringOrEmpty(record.id);
  if (!id) {
    return null;
  }

  const attrs = (record.attributes && typeof record.attributes === 'object'
    ? record.attributes
    : {}) as UnknownRecord;

  const repetitionsRaw = attrs.repetitions;
  const repetitions = Array.isArray(repetitionsRaw)
    ? repetitionsRaw.map(parseRepetition)
    : [];

  const transactionsRaw = attrs.transactions;
  const transactions = Array.isArray(transactionsRaw)
    ? transactionsRaw.map(parseTransactionSplit)
    : [];

  const primarySplit = transactions[0];
  const occurrences = collectSortedOccurrences(repetitions, attrs.occurrences);
  const refStart = moment(referenceDate).startOf('day');
  const nextExpectedDate = occurrences.find((d) => !moment(d).isBefore(refStart, 'day'))
    || occurrences[0]
    || null;

  return {
    id,
    title: toStringOrEmpty(attrs.title) || primarySplit?.description || `Recurrence #${id}`,
    description: toStringOrEmpty(attrs.description),
    type: normalizeRecurrenceType(attrs.type),
    active: attrs.active !== undefined ? Boolean(attrs.active) : true,
    applyRules: attrs.applyRules !== undefined
      ? Boolean(attrs.applyRules)
      : (attrs.apply_rules !== undefined ? Boolean(attrs.apply_rules) : true),
    firstDate: toStringOrNull(attrs.firstDate ?? attrs.first_date),
    latestDate: toStringOrNull(attrs.latestDate ?? attrs.latest_date),
    repeatUntil: toStringOrNull(attrs.repeatUntil ?? attrs.repeat_until),
    repetitions,
    occurrences,
    nextExpectedDate,
    transactions,
    amount: primarySplit?.amount ?? 0,
    currencyCode: primarySplit?.currencyCode || 'USD',
    currencySymbol: primarySplit?.currencySymbol || '$',
    sourceName: primarySplit?.sourceName || '',
    destinationName: primarySplit?.destinationName || '',
    categoryName: primarySplit?.categoryName ?? null,
  };
}

/**
 * Parses a full `/api/v1/recurrences` API response into normalized `RecurrenceItem[]`.
 */
export function parseRecurrencesResponse(
  response: unknown,
  referenceDate: Date | string = new Date(),
): RecurrenceItem[] {
  if (!response || typeof response !== 'object') {
    return [];
  }
  const { data } = response as { data?: unknown };
  if (!Array.isArray(data)) {
    return [];
  }
  return data
    .map((entry) => parseRecurrenceItem(entry, referenceDate))
    .filter((item): item is RecurrenceItem => item !== null);
}

/**
 * Builds a unified 30-day upcoming timeline combining active subscriptions and
 * active recurring transactions. Totals are strictly isolated per currency.
 */
export function buildUpcomingPaymentsTimeline(
  subscriptions: SubscriptionItem[],
  recurrences: RecurrenceItem[],
  referenceDate: Date | string = new Date(),
  windowDays = 30,
): UpcomingPaymentsTimeline {
  const refStart = moment(referenceDate).startOf('day');
  const windowEnd = moment(refStart).add(windowDays, 'days').endOf('day');

  const items: UpcomingPaymentItem[] = [];

  subscriptions.forEach((sub) => {
    if (!sub.active) return;

    const candidateDate = sub.nextExpectedMatch || sub.payDates[0] || sub.paidDates[0]?.date || null;
    if (!candidateDate) return;

    const dateMoment = moment(candidateDate);
    if (!dateMoment.isValid()) return;

    const inWindow = !dateMoment.isBefore(refStart, 'day') && !dateMoment.isAfter(windowEnd, 'day');
    const isOverdue = sub.status === 'overdue';
    const isPaidInWindow = sub.status === 'paid' && inWindow;

    if (!inWindow && !isOverdue && !isPaidInWindow) {
      return;
    }

    const daysUntil = dateMoment.startOf('day').diff(refStart, 'days');
    const amount = sub.status === 'paid' && sub.currentPaidAmount > 0
      ? sub.currentPaidAmount
      : sub.expectedAmount;

    items.push({
      id: `sub-${sub.id}-${dateMoment.format('YYYY-MM-DD')}`,
      sourceId: sub.id,
      kind: 'subscription',
      title: sub.name,
      subtitle: sub.status === 'paid' ? 'Pagado este ciclo' : 'Suscripción',
      date: dateMoment.format('YYYY-MM-DD'),
      daysUntil,
      amount,
      currencyCode: sub.currencyCode,
      currencySymbol: sub.currencySymbol,
      status: sub.status,
      active: sub.active,
    });
  });

  recurrences.forEach((rec) => {
    if (!rec.active) return;

    const inWindowDates = rec.occurrences.filter((occ) => {
      const m = moment(occ);
      return m.isValid() && !m.isBefore(refStart, 'day') && !m.isAfter(windowEnd, 'day');
    });

    const datesToInclude = inWindowDates.length > 0
      ? inWindowDates
      : (rec.nextExpectedDate
        && moment(rec.nextExpectedDate).isValid()
        && !moment(rec.nextExpectedDate).isBefore(refStart, 'day')
        && !moment(rec.nextExpectedDate).isAfter(windowEnd, 'day')
        ? [rec.nextExpectedDate]
        : []);

    datesToInclude.forEach((occDate) => {
      const dateMoment = moment(occDate);
      const daysUntil = dateMoment.startOf('day').diff(refStart, 'days');
      const subtitleParts = [rec.sourceName, rec.destinationName].filter(Boolean);

      items.push({
        id: `rec-${rec.id}-${dateMoment.format('YYYY-MM-DD')}`,
        sourceId: rec.id,
        kind: 'recurrence',
        title: rec.title,
        subtitle: subtitleParts.join(' → ') || rec.categoryName || 'Transacción recurrente',
        date: dateMoment.format('YYYY-MM-DD'),
        daysUntil,
        amount: rec.amount,
        currencyCode: rec.currencyCode,
        currencySymbol: rec.currencySymbol,
        status: 'upcoming',
        active: rec.active,
        recurrenceType: rec.type,
      });
    });
  });

  items.sort((a, b) => {
    if (a.status === 'paid' && b.status !== 'paid') return 1;
    if (a.status !== 'paid' && b.status === 'paid') return -1;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.title.localeCompare(b.title);
  });

  // Multi-currency isolated totals for unpaid outgoing payments (subscriptions + withdrawal/transfer recurrences)
  const currencyMap = new Map<string, CurrencyUpcomingTotal>();
  let upcomingCount = 0;

  items.forEach((item) => {
    if (item.status === 'paid') return;
    if (item.kind === 'recurrence' && item.recurrenceType === 'deposit') return;

    upcomingCount += 1;
    const code = item.currencyCode || 'USD';
    const existing = currencyMap.get(code);
    if (existing) {
      existing.total += item.amount;
      existing.count += 1;
    } else {
      currencyMap.set(code, {
        currencyCode: code,
        currencySymbol: item.currencySymbol || '$',
        total: item.amount,
        count: 1,
      });
    }
  });

  const totalsByCurrency = Array.from(currencyMap.values()).sort((a, b) => b.total - a.total);

  return {
    items,
    totalsByCurrency,
    upcomingCount,
  };
}

/**
 * Creates a new recurring transaction via `POST /api/v1/recurrences`.
 */
export async function createRecurrenceRequest(
  apiPost: FireflyApiPost,
  input: CreateRecurrenceInput,
): Promise<unknown> {
  const body = {
    type: input.type,
    title: input.title.trim(),
    description: input.description?.trim() || '',
    first_date: input.firstDate,
    repeat_until: input.repeatUntil || null,
    apply_rules: input.applyRules ?? true,
    active: input.active ?? true,
    repetitions: [
      {
        type: input.repetitionType,
        moment: input.repetitionMoment,
        skip: input.skip ?? 0,
        weekend: input.weekend ?? 1,
      },
    ],
    transactions: [
      {
        description: input.transactionDescription.trim() || input.title.trim(),
        amount: String(input.amount),
        currency_code: input.currencyCode || 'USD',
        source_id: input.sourceId || undefined,
        source_name: input.sourceName || undefined,
        destination_id: input.destinationId || undefined,
        destination_name: input.destinationName || undefined,
        category_name: input.categoryName || undefined,
      },
    ],
  };

  return apiPost({
    url: '/api/v1/recurrences',
    body,
  });
}

/**
 * Toggles a recurring transaction's `active` status via `PUT /api/v1/recurrences/{id}`.
 */
export async function toggleRecurrenceRequest(
  apiPut: FireflyApiPut,
  recurrence: Pick<RecurrenceItem, 'id' | 'title' | 'firstDate' | 'applyRules'>,
  nextActive: boolean,
): Promise<unknown> {
  return apiPut({
    url: `/api/v1/recurrences/${recurrence.id}`,
    body: {
      title: recurrence.title,
      active: nextActive,
      apply_rules: recurrence.applyRules,
      ...(recurrence.firstDate ? { first_date: recurrence.firstDate } : {}),
    },
  });
}

/**
 * Triggers immediate execution of a recurring transaction via
 * `POST /api/v1/recurrences/{id}/trigger`.
 */
export async function triggerRecurrenceRequest(
  apiPost: FireflyApiPost,
  recurrenceId: string,
): Promise<unknown> {
  return apiPost({
    url: `/api/v1/recurrences/${recurrenceId}/trigger`,
    body: {},
  });
}
