import moment from 'moment';
import type { TransactionSplitType, TransactionType } from '../models/transactions';
import { addMoney, negateMoney } from './finance-summary';

export type AccountReference = {
  id: string;
  name: string;
  currencyCode: string;
};

export type AccountBalanceAnchor = AccountReference & {
  currentBalance?: string | number | null;
  currentBalanceDate?: string | Date | null;
  accountRole?: string | null;
  virtualBalance?: string | number | null;
};

export type MoneyTotal = {
  currencyCode: string;
  amount: string;
};

export type RowTotal = MoneyTotal & {
  type: string;
};

export type SavingsGoalCurrencyTotal = {
  currencyCode: string;
  saved: string;
  target: string;
  percent: number;
};

export type PaginationMeta = {
  // eslint-disable-next-line camelcase
  total_pages?: number;
  totalPages?: number;
  total?: number;
  count?: number;
  // eslint-disable-next-line camelcase
  per_page?: number;
  perPage?: number;
  // eslint-disable-next-line camelcase
  current_page?: number;
  currentPage?: number;
};

export type PaginatedResponse<T> = {
  data?: T[];
  meta?: {
    pagination?: PaginationMeta;
  };
};

export type PaginatedFetchResult<T> = {
  items: T[];
  totalCount: number;
  capped: boolean;
  pagesFetched: number;
};

export type UncategorizedSummary = {
  count: number;
  capped: boolean;
  totalsByCurrency: MoneyTotal[];
};

const MAX_DECIMAL_LEN = 100;

export function normalizeCurrencyCode(value: string | undefined | null): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(code) ? code : '';
}

export function parseExactAmount(value: string | number | undefined | null): string {
  const normalized = typeof value === 'number'
    ? (Number.isFinite(value) ? String(value) : '')
    : (typeof value === 'string' ? value.trim() : '');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized) || normalized.length > MAX_DECIMAL_LEN) return '';
  return addMoney('0', normalized);
}

export function absoluteAmount(value: string | number | undefined | null): string {
  const exact = parseExactAmount(value);
  return exact ? exact.replace(/^-/, '') : '';
}

export function parseNonNegativeAmount(value: string | number | undefined | null): string {
  const exact = parseExactAmount(value);
  if (!exact || exact.startsWith('-')) return '0';
  return exact;
}

export function compareMoneyToZero(value: string): -1 | 0 | 1 {
  const exact = parseExactAmount(value);
  if (!exact || exact === '0') return 0;
  return exact.startsWith('-') ? -1 : 1;
}

function matchesAccount(id: number | string | undefined, name: string | undefined, account: AccountReference): boolean {
  if (id !== undefined && id !== null && String(id) !== '' && String(id) !== '0') {
    return String(id) === String(account.id);
  }
  return Boolean(name) && name === account.name;
}

function toDayKey(value: string | Date | undefined | null): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const parsed = moment(value.trim(), 'YYYY-MM-DD', true);
    return parsed.isValid() ? value.trim() : '';
  }
  const parsed = moment(value);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : '';
}

function resolveAccountSplitDelta(
  split: TransactionSplitType,
  account: AccountReference,
  accountCurrency: string,
): { matched: boolean; delta?: string } {
  const source = matchesAccount(split.sourceId, split.sourceName, account);
  const destination = matchesAccount(split.destinationId, split.destinationName, account);
  if (source === destination) {
    return { matched: false };
  }

  let currencyCode = normalizeCurrencyCode(split.currencyCode);
  let amount = absoluteAmount(split.amount);

  if (currencyCode !== accountCurrency) {
    const foreignCurrency = normalizeCurrencyCode(split.foreignCurrencyCode);
    if (foreignCurrency !== accountCurrency) {
      return { matched: true, delta: undefined };
    }
    currencyCode = foreignCurrency;
    amount = absoluteAmount(split.foreignAmount);
  }

  if (!currencyCode || !amount) {
    return { matched: true, delta: undefined };
  }

  const delta = source ? negateMoney(amount) : amount;
  return { matched: true, delta };
}

export function getMovementNetTotals(groups: TransactionType[], account?: AccountReference | null): MoneyTotal[] {
  const totals = new Map<string, string>();
  const seen = new Set<string>();
  const accountCurrency = account ? normalizeCurrencyCode(account.currencyCode) : '';

  (groups || []).forEach(({ id, attributes }) => {
    if (seen.has(id)) return;
    seen.add(id);
    (attributes?.transactions || []).forEach((split) => {
      if (account) {
        if (!accountCurrency) return;
        const resolved = resolveAccountSplitDelta(split, account, accountCurrency);
        if (!resolved.matched || !resolved.delta) return;
        totals.set(accountCurrency, addMoney(totals.get(accountCurrency) ?? '0', resolved.delta));
        return;
      }

      if (split.type !== 'deposit' && split.type !== 'withdrawal') return;
      const currencyCode = normalizeCurrencyCode(split.currencyCode);
      const amount = absoluteAmount(split.amount);
      if (!currencyCode || !amount) return;
      const signed = split.type === 'deposit' ? amount : negateMoney(amount);
      totals.set(currencyCode, addMoney(totals.get(currencyCode) ?? '0', signed));
    });
  });

  return Array.from(totals, ([currencyCode, amount]) => ({ currencyCode, amount }))
    .sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
}

export function getMovementRowTotals(splits: TransactionSplitType[]): RowTotal[] {
  const totals = new Map<string, RowTotal>();

  (splits || []).forEach((split) => {
    const currencyCode = normalizeCurrencyCode(split.currencyCode);
    const amount = absoluteAmount(split.amount);
    if (!currencyCode || !amount) return;

    const key = `${currencyCode}:${split.type}`;
    totals.set(key, {
      currencyCode,
      type: split.type,
      amount: addMoney(totals.get(key)?.amount ?? '0', amount),
    });
  });

  return Array.from(totals.values());
}

/**
 * Derives daily closing balances backwards from the account's anchored balance ONLY when
 * the loaded transaction window is unfiltered, complete (not paginated), unmutated, and
 * anchored at or after today with no later account transactions. Returns an empty Map
 * whenever accuracy cannot be guaranteed.
 */
export function getAccountClosingBalancesByDay({
  transactions,
  account,
  hasSearch = false,
  hasTypeFilter = false,
  hasCurrencyFilter = false,
  hasMoreTransactions = false,
  hasLocalMutations = false,
  startDate,
  today = new Date(),
}: {
  transactions: TransactionType[];
  account?: AccountBalanceAnchor | null;
  hasSearch?: boolean;
  hasTypeFilter?: boolean;
  hasCurrencyFilter?: boolean;
  hasMoreTransactions?: boolean;
  hasLocalMutations?: boolean;
  startDate?: string | Date | null;
  today?: string | Date;
}): Map<string, string> {
  const empty = new Map<string, string>();
  if (!account || !transactions || transactions.length === 0) return empty;
  if (hasSearch || hasTypeFilter || hasCurrencyFilter || hasMoreTransactions || hasLocalMutations) {
    return empty;
  }

  const accountCurrency = normalizeCurrencyCode(account.currencyCode);
  const rawAnchorBalance = parseExactAmount(account.currentBalance);
  const anchorDateKey = toDayKey(account.currentBalanceDate);
  const todayKey = toDayKey(today);

  if (!accountCurrency || !rawAnchorBalance || !anchorDateKey || !todayKey) {
    return empty;
  }

  let anchorBalance = rawAnchorBalance;
  if (account.accountRole === 'ccAsset') {
    const virtualBalance = parseExactAmount(account.virtualBalance);
    if (virtualBalance && compareMoneyToZero(virtualBalance) > 0) {
      anchorBalance = addMoney(rawAnchorBalance, negateMoney(virtualBalance));
    }
  }

  // Never derive backwards from a past-period anchor without coverage up to today.
  if (anchorDateKey < todayKey) {
    return empty;
  }

  const startDateKey = toDayKey(startDate);
  if (startDateKey && startDateKey > anchorDateKey) {
    return empty;
  }

  const netDeltaByDay = new Map<string, string>();
  const seen = new Set<string>();

  for (let i = 0; i < transactions.length; i += 1) {
    const group = transactions[i];
    if (!group || seen.has(group.id)) {
      // eslint-disable-next-line no-continue
      continue;
    }
    seen.add(group.id);

    const splits = group.attributes?.transactions || [];
    const groupDayKey = toDayKey(splits[0]?.date);

    for (let j = 0; j < splits.length; j += 1) {
      const split = splits[j];
      const resolved = resolveAccountSplitDelta(split, account, accountCurrency);
      if (!resolved.matched) {
        // eslint-disable-next-line no-continue
        continue;
      }

      const splitDayKey = toDayKey(split.date);
      if (!resolved.delta || !groupDayKey || !splitDayKey || splitDayKey !== groupDayKey) {
        return empty;
      }

      // If any account movement occurs after the balance anchor date, backwards derivation is invalid.
      if (splitDayKey > anchorDateKey) {
        return empty;
      }

      netDeltaByDay.set(
        splitDayKey,
        addMoney(netDeltaByDay.get(splitDayKey) ?? '0', resolved.delta),
      );
    }
  }

  const sortedDays = Array.from(netDeltaByDay.keys()).sort((a, b) => b.localeCompare(a));
  const result = new Map<string, string>();
  let running = anchorBalance;

  sortedDays.forEach((dayKey, index) => {
    if (index === 0) {
      result.set(dayKey, running);
    } else {
      const prevDelta = netDeltaByDay.get(sortedDays[index - 1]) ?? '0';
      running = addMoney(running, negateMoney(prevDelta));
      result.set(dayKey, running);
    }
  });

  return result;
}

export function formatCurrencyAmount(
  amount: string,
  currencyCode: string,
  formatAmount: (code: string, value: string) => string,
  options?: { showCurrencyCode?: boolean; prefix?: string },
): string {
  const code = normalizeCurrencyCode(currencyCode);
  if (!code) return '';

  const explicitPrefix = options?.prefix;
  const valueToFormat = explicitPrefix !== undefined && explicitPrefix !== ''
    ? (absoluteAmount(amount) || '0')
    : (parseExactAmount(amount) || '0');

  const formatted = formatAmount(code, valueToFormat);
  if (formatted === '••••') return formatted;

  const prefix = explicitPrefix !== undefined
    ? explicitPrefix
    : (compareMoneyToZero(valueToFormat) > 0 ? '+' : '');
  const needsCode = Boolean(options?.showCurrencyCode) && !formatted.toUpperCase().includes(code);
  return `${prefix}${formatted}${needsCode ? ` ${code}` : ''}`;
}

export function formatGroupedCurrencyTotals(
  totals: MoneyTotal[],
  formatAmount: (currencyCode: string, amount: string) => string,
  options?: { showSign?: boolean; alwaysShowCurrencyCode?: boolean },
): string {
  if (!totals || totals.length === 0) return '';

  const showCurrencyCode = Boolean(options?.alwaysShowCurrencyCode) || totals.length > 1;
  const parts = totals
    .map(({ currencyCode, amount }) => formatCurrencyAmount(amount, currencyCode, formatAmount, {
      showCurrencyCode,
      prefix: options?.showSign ? undefined : '',
    }))
    .filter(Boolean);

  if (parts.length === 0) return '';
  if (parts.every((part) => part === '••••')) return '••••';
  return parts.join(' · ');
}

export function getSavingsGoalsTotalsByCurrency(
  goals: Array<{
    attributes?: {
      active?: boolean;
      currencyCode?: string;
      currentAmount?: number | string;
      targetAmount?: number | string;
    };
  }>,
): SavingsGoalCurrencyTotal[] {
  const buckets = new Map<string, { saved: string; target: string }>();

  (goals || []).forEach((goal) => {
    const attrs = goal?.attributes;
    if (!attrs || attrs.active === false) return;

    const target = parseNonNegativeAmount(attrs.targetAmount);
    if (compareMoneyToZero(target) <= 0) return;

    const currencyCode = normalizeCurrencyCode(attrs.currencyCode);
    if (!currencyCode) return;

    const saved = parseNonNegativeAmount(attrs.currentAmount);
    const current = buckets.get(currencyCode) ?? { saved: '0', target: '0' };
    buckets.set(currencyCode, {
      saved: addMoney(current.saved, saved),
      target: addMoney(current.target, target),
    });
  });

  return Array.from(buckets, ([currencyCode, { saved, target }]) => {
    const savedNum = parseFloat(saved) || 0;
    const targetNum = parseFloat(target) || 0;
    const percent = targetNum > 0 ? Math.min(100, Math.round((savedNum / targetNum) * 100)) : 0;
    return {
      currencyCode,
      saved,
      target,
      percent,
    };
  }).sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
}

export async function fetchPaginatedWithCap<T>(
  load: (page: number) => Promise<PaginatedResponse<T>>,
  options?: { maxPages?: number; pageSize?: number },
): Promise<PaginatedFetchResult<T>> {
  const maxPages = Math.max(1, options?.maxPages ?? 20);
  const pageSize = Math.max(1, options?.pageSize ?? 100);
  const items: T[] = [];
  let page = 1;
  let pagesFetched = 0;
  let totalPages = 1;
  let capped = false;
  let reportedTotal: number | null = null;

  while (page <= totalPages && page <= maxPages) {
    // eslint-disable-next-line no-await-in-loop
    const response = await load(page);
    pagesFetched += 1;
    const pageData = Array.isArray(response?.data) ? response.data : [];
    const pagination = response?.meta?.pagination;
    const rawTotalPages = pagination?.totalPages ?? pagination?.total_pages;

    if (typeof pagination?.total === 'number' && Number.isInteger(pagination.total) && pagination.total >= 0) {
      reportedTotal = pagination.total;
    }

    if (rawTotalPages === 0 && page === 1 && pageData.length === 0) {
      return {
        items: [],
        totalCount: 0,
        capped: false,
        pagesFetched,
      };
    }

    items.push(...pageData);

    if (typeof rawTotalPages === 'number' && Number.isInteger(rawTotalPages) && rawTotalPages >= 1) {
      totalPages = rawTotalPages;
      if (page >= maxPages && totalPages > maxPages) {
        capped = true;
        break;
      }
      page += 1;
    } else {
      // Missing pagination metadata: if a full page came back, we cannot prove there are no more pages.
      if (pageData.length >= pageSize) {
        capped = true;
      }
      break;
    }
  }

  return {
    items,
    totalCount: !capped && reportedTotal !== null ? Math.max(items.length, reportedTotal) : items.length,
    capped,
    pagesFetched,
  };
}

export function summarizeUncategorizedWithdrawals(
  groups: Array<{
    id?: string;
    attributes?: {
      transactions?: Array<{
        type?: string;
        amount?: string | number;
        currencyCode?: string;
        // eslint-disable-next-line camelcase
        currency_code?: string;
        categoryName?: string | null;
        // eslint-disable-next-line camelcase
        category_name?: string | null;
      }>;
    };
  }>,
  capped = false,
): UncategorizedSummary {
  const totals = new Map<string, string>();
  const seen = new Set<string>();
  let count = 0;

  (groups || []).forEach((group, idx) => {
    const id = group?.id ? String(group.id) : `__idx_${idx}`;
    if (seen.has(id)) return;
    seen.add(id);

    const splits = group?.attributes?.transactions;
    if (!Array.isArray(splits)) {
      count += 1;
      return;
    }

    splits.forEach((split) => {
      if (split.type !== 'withdrawal') return;
      const category = (split.categoryName ?? split.category_name ?? '').trim();
      if (category) return;

      count += 1;
      const currencyCode = normalizeCurrencyCode(split.currencyCode ?? split.currency_code);
      const amount = absoluteAmount(split.amount);
      if (currencyCode && amount) {
        totals.set(currencyCode, addMoney(totals.get(currencyCode) ?? '0', amount));
      }
    });
  });

  return {
    count,
    capped,
    totalsByCurrency: Array.from(totals, ([currencyCode, amount]) => ({ currencyCode, amount }))
      .sort((a, b) => a.currencyCode.localeCompare(b.currencyCode)),
  };
}
