export type BudgetProgressStatus = 'ok' | 'warning' | 'exceeded';

export interface BudgetLimitInput {
  amount: number | string;
  currencyCode: string;
  start: string;
  end: string;
}

/* eslint-disable camelcase */
export interface FireflyBudgetLimitPayload {
  amount: string;
  currency_code: string;
  start: string;
  end: string;
}
/* eslint-enable camelcase */

export interface BudgetProgressInput {
  spent: number | string;
  limit: number | string;
}

export interface BudgetProgressResult {
  spent: number;
  limit: number;
  remaining: number;
  percentUsed: number;
  status: BudgetProgressStatus;
}

export interface PiggyBankCreateInput {
  name: string;
  accountId: string | number;
  targetAmount: number | string;
  currentAmount?: number | string | null;
  targetDate?: string | null;
  notes?: string | null;
}

/* eslint-disable camelcase */
export interface FireflyPiggyBankCreatePayload {
  name: string;
  account_id: string;
  target_amount: string;
  current_amount?: string;
  target_date?: string;
  notes?: string;
}

export interface PiggyBankAdjustInput {
  currentAmount: number | string;
  delta: number | string;
}

export interface FireflyPiggyBankAdjustPayload {
  current_amount: string;
}
/* eslint-enable camelcase */

export interface GoalProgressInput {
  currentAmount: number | string;
  targetAmount: number | string;
}

export interface GoalProgressResult {
  percentage: number;
  remaining: number;
  completed: boolean;
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseStrictFiniteNumber(value: number | string, fieldName: string): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid ${fieldName}: must be a finite number`);
    }
    return value;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      throw new Error(`Invalid ${fieldName}: value is required`);
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      throw new Error(`Invalid ${fieldName}: must be a finite number`);
    }
    return parsed;
  }

  throw new Error(`Invalid ${fieldName}: must be a finite number`);
}

function parseFiniteOrZero(value: number | string | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function buildBudgetLimitPayload({
  amount,
  currencyCode,
  start,
  end,
}: BudgetLimitInput): FireflyBudgetLimitPayload {
  const numericAmount = parseStrictFiniteNumber(amount, 'amount');
  if (numericAmount <= 0) {
    throw new Error('Invalid amount: must be greater than zero');
  }

  const normalizedCurrency = typeof currencyCode === 'string'
    ? currencyCode.trim().toUpperCase()
    : '';
  if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
    throw new Error('Invalid currencyCode: must be a 3-letter ISO code');
  }

  const cleanStart = typeof start === 'string' ? start.trim() : '';
  const cleanEnd = typeof end === 'string' ? end.trim() : '';
  if (!ISO_DATE_REGEX.test(cleanStart) || !ISO_DATE_REGEX.test(cleanEnd)) {
    throw new Error('Invalid date range: start and end must use YYYY-MM-DD');
  }
  if (cleanStart > cleanEnd) {
    throw new Error('Invalid date range: start must be on or before end');
  }

  return {
    amount: round2(numericAmount).toFixed(2),
    currency_code: normalizedCurrency,
    start: cleanStart,
    end: cleanEnd,
  };
}

export function computeBudgetProgress({
  spent,
  limit,
}: BudgetProgressInput): BudgetProgressResult {
  const safeSpent = round2(Math.abs(parseFiniteOrZero(spent)));
  const safeLimit = round2(Math.max(0, parseFiniteOrZero(limit)));
  const remaining = round2(safeLimit - safeSpent);

  if (safeLimit <= 0) {
    return {
      spent: safeSpent,
      limit: 0,
      remaining,
      percentUsed: safeSpent > 0 ? 100 : 0,
      status: safeSpent > 0 ? 'exceeded' : 'ok',
    };
  }

  const percentUsed = round2((safeSpent / safeLimit) * 100);
  let status: BudgetProgressStatus = 'ok';
  if (safeSpent > safeLimit) {
    status = 'exceeded';
  } else if (percentUsed >= 80) {
    status = 'warning';
  }

  return {
    spent: safeSpent,
    limit: safeLimit,
    remaining,
    percentUsed,
    status,
  };
}

export function buildPiggyBankCreatePayload({
  name,
  accountId,
  targetAmount,
  currentAmount,
  targetDate,
  notes,
}: PiggyBankCreateInput): FireflyPiggyBankCreatePayload {
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (!cleanName) {
    throw new Error('Invalid name: piggy bank name is required');
  }

  const cleanAccountId = String(accountId ?? '').trim();
  if (!cleanAccountId) {
    throw new Error('Invalid accountId: linked asset account is required');
  }

  const numericTarget = parseStrictFiniteNumber(targetAmount, 'targetAmount');
  if (numericTarget <= 0) {
    throw new Error('Invalid targetAmount: must be greater than zero');
  }

  const payload: FireflyPiggyBankCreatePayload = {
    name: cleanName,
    account_id: cleanAccountId,
    target_amount: round2(numericTarget).toFixed(2),
  };

  if (currentAmount !== undefined && currentAmount !== null && String(currentAmount).trim() !== '') {
    const numericCurrent = parseStrictFiniteNumber(currentAmount, 'currentAmount');
    if (numericCurrent < 0) {
      throw new Error('Invalid currentAmount: cannot be negative');
    }
    payload.current_amount = round2(numericCurrent).toFixed(2);
  }

  if (typeof targetDate === 'string' && targetDate.trim() !== '') {
    const cleanDate = targetDate.trim();
    if (!ISO_DATE_REGEX.test(cleanDate)) {
      throw new Error('Invalid targetDate: must use YYYY-MM-DD');
    }
    payload.target_date = cleanDate;
  }

  if (typeof notes === 'string' && notes.trim() !== '') {
    payload.notes = notes.trim();
  }

  return payload;
}

export function buildPiggyBankAdjustPayload({
  currentAmount,
  delta,
}: PiggyBankAdjustInput): FireflyPiggyBankAdjustPayload {
  const numericCurrent = parseStrictFiniteNumber(currentAmount, 'currentAmount');
  const numericDelta = parseStrictFiniteNumber(delta, 'delta');
  const clampedNext = Math.max(0, round2(numericCurrent + numericDelta));

  return {
    current_amount: clampedNext.toFixed(2),
  };
}

export function computeGoalProgress({
  currentAmount,
  targetAmount,
}: GoalProgressInput): GoalProgressResult {
  const safeCurrent = round2(Math.max(0, parseFiniteOrZero(currentAmount)));
  const safeTarget = round2(Math.max(0, parseFiniteOrZero(targetAmount)));

  if (safeTarget <= 0) {
    return {
      percentage: 0,
      remaining: 0,
      completed: false,
    };
  }

  const remaining = round2(Math.max(0, safeTarget - safeCurrent));
  const completed = safeCurrent >= safeTarget;
  const percentage = Math.min(100, round2((safeCurrent / safeTarget) * 100));

  return {
    percentage,
    remaining,
    completed,
  };
}
