import moment from 'moment';
import { addMoney, negateMoney } from './finance-summary';
import { compareMoneyToZero, normalizeCurrencyCode, parseNonNegativeAmount } from './movement-totals';

export type GoalPacingStatus = 'reached' | 'ahead' | 'on_track' | 'behind';

export interface GoalPacingResult {
  status: GoalPacingStatus;
  percent: number;
  leftToSave: number;
  suggestedMonthly: number | null;
}

export interface BillTimelineItem {
  id: string;
  name: string;
  amountMin: number;
  amountMax: number;
  amountPaid: number;
  currencyCode: string;
  nextDate: string | null;
  daysUntilDue: number | null;
  status: 'paid' | 'overdue' | 'due_soon' | 'upcoming';
}

export interface BillCurrencyTotal {
  currencyCode: string;
  totalExpected: string;
  totalPaid: string;
  totalRemaining: string;
  paidPercent: number;
}

const MERCHANT_RULES: Array<[RegExp, string]> = [
  [/\b(tienda\s*d1|tiendas\s*d1|d1\s+sas|koba)\b/i, 'Tiendas D1'],
  [/\b(tiendas\s*ara|jer[oó]nimo\s*martins|ara\s+\d+)\b/i, 'Tiendas Ara'],
  [/\b(almacenes\s*)?[eé]xito\b/i, 'Éxito'],
  [/\bcarulla\b/i, 'Carulla'],
  [/\bjumbo\b/i, 'Jumbo'],
  [/\bol[ií]mpica\b/i, 'Olímpica'],
  [/\bmakro\b/i, 'Makro'],
  [/\boxxo\b/i, 'OXXO'],
  [/\bcrepes\s*(&|y)?\s*waffles\b/i, 'Crepes & Waffles'],
  [/\brappi\b/i, 'Rappi'],
  [/\buber\s*eats\b/i, 'Uber Eats'],
  [/\buber\b/i, 'Uber'],
  [/\bdidi\b/i, 'DiDi'],
  [/\bterpel\b/i, 'Terpel'],
  [/\btexaco\b/i, 'Texaco'],
  [/\bprimax\b/i, 'Primax'],
  [/\bbiomax\b/i, 'Biomax'],
  [/\bdistracom\b/i, 'Distracom'],
  [/\b(openai|chatgpt)\b/i, 'OpenAI · ChatGPT'],
  [/\bnetflix\b/i, 'Netflix'],
  [/\bspotify\b/i, 'Spotify'],
  [/\bapple\.com|itunes\b/i, 'Apple'],
  [/\bamazon\s*prime\b/i, 'Amazon Prime'],
  [/\bamazon\b/i, 'Amazon'],
  [/\bgoogle\b/i, 'Google'],
  [/\bclaro\b/i, 'Claro'],
  [/\bmovistar\b/i, 'Movistar'],
  [/\btigo\b/i, 'Tigo'],
  [/\b(eaab|acueducto)\b/i, 'Acueducto EAAB'],
  [/\b(enel|codensa)\b/i, 'Enel Codensa'],
  [/\bvanti\b/i, 'Vanti Gas'],
  [/\bcruz\s*verde\b/i, 'Cruz Verde'],
  [/\bfarmatodo\b/i, 'Farmatodo'],
  [/\bkfc\b/i, 'KFC'],
  [/\bmcdonald/i, "McDonald's"],
  [/\bstarbucks\b/i, 'Starbucks'],
  [/\bjuan\s*valdez\b/i, 'Juan Valdez'],
  [/\bgou\s*payments\b/i, 'Administración (GOU)'],
];

/**
 * Cleans cryptic bank statement merchant strings (e.g. "COMPRA ESTAB TIENDA D1 0439 BOGOTA")
 * into crisp, scannable brand names while preserving unknown descriptions intact.
 */
export function cleanMerchantName(rawDescription?: string): string {
  const original = String(rawDescription || '').trim();
  if (!original) {
    return '';
  }

  for (let i = 0; i < MERCHANT_RULES.length; i += 1) {
    const [pattern, label] = MERCHANT_RULES[i];
    if (pattern.test(original)) {
      return label;
    }
  }

  // Strip noisy Colombian bank prefixes and trailing terminal codes
  let cleaned = original
    .replace(/^(compra\s+(estab\.?|establecimiento|pos|nal\.?|nacional|int\.?)?\s*)/i, '')
    .replace(/^(pago\s+(pse|qr|servicio)\s+)/i, '')
    .replace(/\s+\b(bogota|medellin|cali|barranquilla|col|co)\b\s*$/i, '')
    .replace(/\s+[#*]\d{3,}$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) {
    return original;
  }

  // Convert ALL CAPS strings into readable Title Case
  if (cleaned === cleaned.toUpperCase() && cleaned.length > 3) {
    cleaned = cleaned
      .toLowerCase()
      .replace(/(^|\s)([a-záéíóúñ])/g, (_, sep, ch) => `${sep}${ch.toUpperCase()}`);
  }

  return cleaned;
}

/**
 * Computes Whisper-Money-style savings goal pacing (reached / ahead / on_track / behind)
 * using startDate and targetDate when available.
 */
export function computeGoalPacing({
  currentAmount,
  targetAmount,
  startDate,
  targetDate,
  savePerMonth,
  now = new Date(),
}: {
  currentAmount: number;
  targetAmount: number;
  startDate?: string | null;
  targetDate?: string | null;
  savePerMonth?: number | null;
  now?: Date;
}): GoalPacingResult {
  const safeTarget = Math.max(0, Number(targetAmount) || 0);
  const safeCurrent = Math.max(0, Number(currentAmount) || 0);
  const leftToSave = Math.max(0, safeTarget - safeCurrent);
  const percent = safeTarget > 0 ? Math.min(100, Math.round((safeCurrent / safeTarget) * 100)) : 0;

  if (safeTarget > 0 && safeCurrent >= safeTarget) {
    return {
      status: 'reached',
      percent: 100,
      leftToSave: 0,
      suggestedMonthly: 0,
    };
  }

  let suggestedMonthly: number | null = savePerMonth && savePerMonth > 0 ? savePerMonth : null;
  let status: GoalPacingStatus = 'on_track';

  const nowMoment = moment(now);
  const endMoment = targetDate ? moment(targetDate) : null;
  const startMoment = startDate ? moment(startDate) : null;

  if (endMoment && endMoment.isValid()) {
    const monthsLeft = Math.max(1, endMoment.diff(nowMoment, 'days') / 30);
    if (!suggestedMonthly && leftToSave > 0) {
      suggestedMonthly = Math.ceil(leftToSave / monthsLeft);
    }

    if (startMoment && startMoment.isValid() && endMoment.isAfter(startMoment)) {
      const totalDays = Math.max(1, endMoment.diff(startMoment, 'days'));
      const elapsedDays = Math.max(0, Math.min(totalDays, nowMoment.diff(startMoment, 'days')));
      const expectedPercent = (elapsedDays / totalDays) * 100;

      if (percent >= expectedPercent + 8) {
        status = 'ahead';
      } else if (percent + 8 < expectedPercent) {
        status = 'behind';
      } else {
        status = 'on_track';
      }
    } else if (endMoment.isBefore(nowMoment, 'day')) {
      status = 'behind';
    }
  }

  return {
    status,
    percent,
    leftToSave,
    suggestedMonthly,
  };
}

/**
 * Normalizes Firefly III bills into a timeline summary (paid, due soon <= 7d, overdue, upcoming).
 */
export function buildBillsTimeline(
  bills: Array<{
    id: string;
    attributes: {
      name: string;
      amountMin: string;
      amountMax: string;
      currencyCode: string;
      nextExpectedMatch: string | null;
      currentPaidAmount?: string;
    };
  }>,
  now = new Date(),
): {
  totalExpected: number | null;
  totalPaid: number | null;
  totalRemaining: number | null;
  totalsByCurrency: BillCurrencyTotal[];
  dueSoonCount: number;
  items: BillTimelineItem[];
} {
  const today = moment(now).startOf('day');
  const currencyBuckets = new Map<string, { expected: string; paid: string; remaining: string }>();
  let dueSoonCount = 0;

  const items: BillTimelineItem[] = (bills || []).map((bill) => {
    const exactMin = parseNonNegativeAmount(bill.attributes.amountMin);
    const exactMaxRaw = parseNonNegativeAmount(bill.attributes.amountMax);
    const exactMax = compareMoneyToZero(exactMaxRaw) > 0 ? exactMaxRaw : exactMin;
    const exactPaidRaw = parseNonNegativeAmount(bill.attributes.currentPaidAmount || '0');

    const amountMin = parseFloat(exactMin) || 0;
    const amountMax = parseFloat(exactMax) || amountMin;
    const amountPaid = parseFloat(exactPaidRaw) || 0;
    const isPaid = amountMin > 0 && amountPaid >= amountMin;

    const paidDiffMax = addMoney(exactPaidRaw, negateMoney(exactMax));
    const cappedPaid = compareMoneyToZero(paidDiffMax) > 0 ? exactMax : exactPaidRaw;
    const remDiff = addMoney(exactMin, negateMoney(exactPaidRaw));
    const billRemaining = compareMoneyToZero(remDiff) > 0 ? remDiff : '0';

    const normalizedCurrency = normalizeCurrencyCode(bill.attributes.currencyCode);
    if (normalizedCurrency) {
      const bucket = currencyBuckets.get(normalizedCurrency) ?? {
        expected: '0',
        paid: '0',
        remaining: '0',
      };
      currencyBuckets.set(normalizedCurrency, {
        expected: addMoney(bucket.expected, exactMin),
        paid: addMoney(bucket.paid, cappedPaid),
        remaining: addMoney(bucket.remaining, billRemaining),
      });
    }

    const nextDate = bill.attributes.nextExpectedMatch || null;
    const nextMoment = nextDate ? moment(nextDate).startOf('day') : null;
    const daysUntilDue = nextMoment && nextMoment.isValid() ? nextMoment.diff(today, 'days') : null;

    let status: BillTimelineItem['status'] = 'upcoming';
    if (isPaid) {
      status = 'paid';
    } else if (daysUntilDue !== null && daysUntilDue < 0) {
      status = 'overdue';
      dueSoonCount += 1;
    } else if (daysUntilDue !== null && daysUntilDue <= 7) {
      status = 'due_soon';
      dueSoonCount += 1;
    }

    return {
      id: bill.id,
      name: bill.attributes.name,
      amountMin,
      amountMax,
      amountPaid,
      currencyCode: normalizedCurrency || bill.attributes.currencyCode || '',
      nextDate,
      daysUntilDue,
      status,
    };
  });

  items.sort((a, b) => {
    const order = {
      overdue: 0, due_soon: 1, upcoming: 2, paid: 3,
    };
    if (order[a.status] !== order[b.status]) {
      return order[a.status] - order[b.status];
    }
    return (a.daysUntilDue ?? 999) - (b.daysUntilDue ?? 999);
  });

  const totalsByCurrency: BillCurrencyTotal[] = Array.from(
    currencyBuckets,
    ([currencyCode, { expected, paid, remaining }]) => {
      const expectedNum = parseFloat(expected) || 0;
      const remainingNum = parseFloat(remaining) || 0;
      const paidPercent = expectedNum > 0
        ? Math.min(100, Math.max(0, Math.round(((expectedNum - remainingNum) / expectedNum) * 100)))
        : 0;
      return {
        currencyCode,
        totalExpected: expected,
        totalPaid: paid,
        totalRemaining: remaining,
        paidPercent,
      };
    },
  ).sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));

  const singleCurrency = totalsByCurrency.length === 1 ? totalsByCurrency[0] : null;
  const isEmpty = totalsByCurrency.length === 0;

  return {
    totalExpected: isEmpty ? 0 : (singleCurrency ? (parseFloat(singleCurrency.totalExpected) || 0) : null),
    totalPaid: isEmpty ? 0 : (singleCurrency ? (parseFloat(singleCurrency.totalPaid) || 0) : null),
    totalRemaining: isEmpty ? 0 : (singleCurrency ? (parseFloat(singleCurrency.totalRemaining) || 0) : null),
    totalsByCurrency,
    dueSoonCount,
    items,
  };
}
