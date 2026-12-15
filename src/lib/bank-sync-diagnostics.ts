import { cleanMerchantName } from './merchant-cleaner';

export type SyncChannel = 'apple_pay' | 'email' | 'sms' | 'statement' | 'other';

export interface DiagnosticTransactionSplit {
  type?: string;
  description?: string;
  amount?: string | number;
  currencyCode?: string;
  date?: string | Date;
  sourceName?: string;
  sourceId?: string | number;
  destinationName?: string;
  destinationId?: string | number;
  tags?: string[] | null;
}

export interface DiagnosticTransactionInput {
  id: string;
  attributes?: {
    groupTitle?: string;
    createdAt?: string;
    updatedAt?: string;
    transactions?: DiagnosticTransactionSplit[];
  };
}

export interface DiagnosticRuleInput {
  id?: string;
  attributes?: {
    active?: boolean;
  };
}

export interface DuplicateTransactionSummary {
  id: string;
  description: string;
  amount: number;
  currencyCode: string;
  date: string;
  channel: SyncChannel | null;
}

export interface PossibleDuplicatePair {
  first: DuplicateTransactionSummary;
  second: DuplicateTransactionSummary;
  hoursApart: number;
}

export interface CountsByChannel {
  applePay: number;
  email: number;
  sms: number;
  manual: number;
  total: number;
}

export interface BankSyncDiagnostics {
  lastAutoSyncAt: string | null;
  lastAutoSyncChannel: SyncChannel | null;
  countsByChannel: CountsByChannel;
  needsReviewCount: number;
  possibleDuplicates: PossibleDuplicatePair[];
  possibleDuplicatesCount: number;
  pendingOfflineCount: number;
  activeRulesCount: number;
  totalRulesCount: number;
}

export interface AnalyzeBankSyncInput {
  transactions?: DiagnosticTransactionInput[] | null;
  offlineQueue?: ReadonlyArray<unknown> | null;
  rules?: ReadonlyArray<DiagnosticRuleInput> | null;
}

const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;
const AMOUNT_TOLERANCE = 0.01 + 1e-9;

const REVIEW_TAGS = new Set(['pendiente-revision', 'needs-review']);

const GENERIC_MERCHANT_TOKENS = new Set([
  'de',
  'la',
  'el',
  'los',
  'las',
  'en',
  'del',
  'por',
  'para',
  'con',
  'sin',
  'y',
  'o',
  'sa',
  'sas',
  'ltda',
  'co',
  'col',
  'pos',
  'nal',
  'int',
  'suc',
  'bogota',
  'medellin',
  'cali',
  'barranquilla',
  'compra',
  'compras',
  'aprobada',
  'aprobado',
  'pago',
  'pagos',
  'pse',
  'qr',
  'estab',
  'establecimiento',
  'comercio',
  'servicio',
  'servicios',
  'tarjeta',
  'credito',
  'debito',
  'banco',
  'transaccion',
  'transaction',
  'movimiento',
  'retiro',
  'cargo',
  'abono',
  'transferencia',
  'bank',
  'wallet',
  'card',
  'apple',
  'pay',
  'mastercard',
  'visa',
]);

function normalizeTag(tag: string): string {
  return String(tag || '').trim().toLowerCase();
}

export function detectSyncChannelFromTags(tags?: ReadonlyArray<string> | null): SyncChannel | null {
  if (!tags || tags.length === 0) {
    return null;
  }

  const normalized = tags.map(normalizeTag).filter(Boolean);
  if (normalized.length === 0) {
    return null;
  }

  if (normalized.includes('canal-apple_pay') || normalized.includes('canal-apple-pay')) {
    return 'apple_pay';
  }
  if (normalized.includes('canal-email')) {
    return 'email';
  }
  if (normalized.includes('canal-sms')) {
    return 'sms';
  }
  if (normalized.includes('canal-statement') || normalized.includes('canal-extracto')) {
    return 'statement';
  }
  if (normalized.includes('auto-sync') || normalized.some((t) => t.startsWith('canal-'))) {
    return 'other';
  }

  return null;
}

function hasNeedsReviewTag(tags: ReadonlyArray<string>): boolean {
  return tags.some((tag) => REVIEW_TAGS.has(normalizeTag(tag)));
}

function parseTimestamp(value?: string | Date | null): { iso: string; ms: number } | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isNaN(ms)) {
      return null;
    }
    return { iso: value.toISOString(), ms };
  }
  const trimmed = String(value).trim();
  if (!trimmed) {
    return null;
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    return null;
  }
  return { iso: trimmed, ms };
}

function normalizeText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractMeaningfulTokens(rawDescription: string): string[] {
  const cleaned = cleanMerchantName(rawDescription);
  const normalized = normalizeText(cleaned || rawDescription);
  if (!normalized) {
    return [];
  }
  return normalized
    .split(' ')
    .filter((token) => token.length >= 2 && !GENERIC_MERCHANT_TOKENS.has(token) && !/^\d+$/.test(token));
}

export function areMerchantsPotentiallySame(descA: string, descB: string): boolean {
  const cleanA = normalizeText(cleanMerchantName(descA) || descA);
  const cleanB = normalizeText(cleanMerchantName(descB) || descB);

  if (!cleanA || !cleanB) {
    return true;
  }
  if (cleanA === cleanB) {
    return true;
  }

  const tokensA = extractMeaningfulTokens(descA);
  const tokensB = extractMeaningfulTokens(descB);

  // Generic bank descriptions (e.g. "Compra Banco") cannot rule out a duplicate.
  if (tokensA.length === 0 || tokensB.length === 0) {
    return true;
  }

  const shorter = cleanA.length <= cleanB.length ? cleanA : cleanB;
  const longer = cleanA.length <= cleanB.length ? cleanB : cleanA;
  if (shorter.length >= 3 && longer.includes(shorter)) {
    return true;
  }

  const setB = new Set(tokensB);
  const hasOverlap = tokensA.some((tokenA) => {
    if (setB.has(tokenA)) {
      return true;
    }
    if (tokenA.length >= 4) {
      return tokensB.some(
        (tokenB) => tokenB.length >= 4 && (tokenA.startsWith(tokenB) || tokenB.startsWith(tokenA)),
      );
    }
    return false;
  });

  return hasOverlap;
}

interface NormalizedCandidate {
  id: string;
  type: string;
  description: string;
  amount: number;
  currencyCode: string;
  date: string;
  timestampMs: number;
  primaryAccountId: string;
  primaryAccountName: string;
  secondaryAccountId: string;
  secondaryAccountName: string;
  channel: SyncChannel | null;
}

function normalizeId(value?: string | number | null): string {
  if (value === undefined || value === null) {
    return '';
  }
  const str = String(value).trim();
  if (!str || str === '0') {
    return '';
  }
  return str;
}

function normalizeAccountName(value?: string | null): string {
  return normalizeText(value || '');
}

function accountsMatch(
  idA: string,
  nameA: string,
  idB: string,
  nameB: string,
): boolean {
  if (idA && idB) {
    return idA === idB;
  }
  if (nameA && nameB) {
    return nameA === nameB;
  }
  return false;
}

function samePrimaryAccount(a: NormalizedCandidate, b: NormalizedCandidate): boolean {
  if (!accountsMatch(a.primaryAccountId, a.primaryAccountName, b.primaryAccountId, b.primaryAccountName)) {
    return false;
  }
  if (a.type === 'transfer') {
    const hasSecondary = (a.secondaryAccountId || a.secondaryAccountName)
      && (b.secondaryAccountId || b.secondaryAccountName);
    if (hasSecondary) {
      return accountsMatch(
        a.secondaryAccountId,
        a.secondaryAccountName,
        b.secondaryAccountId,
        b.secondaryAccountName,
      );
    }
  }
  return true;
}

function extractPrimaryAccounts(split: DiagnosticTransactionSplit, type: string): {
  primaryId: string;
  primaryName: string;
  secondaryId: string;
  secondaryName: string;
} {
  const sourceId = normalizeId(split.sourceId);
  const sourceName = normalizeAccountName(split.sourceName);
  const destinationId = normalizeId(split.destinationId);
  const destinationName = normalizeAccountName(split.destinationName);

  if (type === 'deposit') {
    return {
      primaryId: destinationId,
      primaryName: destinationName,
      secondaryId: sourceId,
      secondaryName: sourceName,
    };
  }

  return {
    primaryId: sourceId,
    primaryName: sourceName,
    secondaryId: destinationId,
    secondaryName: destinationName,
  };
}

function toDuplicateSummary(item: NormalizedCandidate): DuplicateTransactionSummary {
  return {
    id: item.id,
    description: item.description,
    amount: item.amount,
    currencyCode: item.currencyCode,
    date: item.date,
    channel: item.channel,
  };
}

export function analyzeBankSyncDiagnostics(input: AnalyzeBankSyncInput): BankSyncDiagnostics {
  const transactions = Array.isArray(input.transactions) ? input.transactions : [];
  const offlineQueue = Array.isArray(input.offlineQueue) ? input.offlineQueue : [];
  const rules = Array.isArray(input.rules) ? input.rules : [];

  let lastAutoSyncAt: string | null = null;
  let lastAutoSyncMs = -Infinity;
  let lastAutoSyncChannel: SyncChannel | null = null;

  const countsByChannel: CountsByChannel = {
    applePay: 0,
    email: 0,
    sms: 0,
    manual: 0,
    total: 0,
  };

  let needsReviewCount = 0;
  const duplicateCandidates: NormalizedCandidate[] = [];

  transactions.forEach((tx) => {
    const splits = Array.isArray(tx?.attributes?.transactions) ? tx.attributes.transactions : [];
    if (splits.length === 0) {
      return;
    }

    countsByChannel.total += 1;

    const allTags: string[] = [];
    splits.forEach((split) => {
      if (Array.isArray(split?.tags)) {
        split.tags.forEach((tag) => {
          if (typeof tag === 'string' && tag.trim()) {
            allTags.push(tag);
          }
        });
      }
    });

    const channel = detectSyncChannelFromTags(allTags);
    if (channel === 'apple_pay') {
      countsByChannel.applePay += 1;
    } else if (channel === 'email') {
      countsByChannel.email += 1;
    } else if (channel === 'sms') {
      countsByChannel.sms += 1;
    } else if (channel === null) {
      countsByChannel.manual += 1;
    }

    if (hasNeedsReviewTag(allTags)) {
      needsReviewCount += 1;
    }

    const primarySplit = splits[0];
    const parsedTime = parseTimestamp(primarySplit?.date)
      || parseTimestamp(tx.attributes?.createdAt)
      || parseTimestamp(tx.attributes?.updatedAt);

    if (channel !== null && parsedTime && parsedTime.ms > lastAutoSyncMs) {
      lastAutoSyncMs = parsedTime.ms;
      lastAutoSyncAt = parsedTime.iso;
      lastAutoSyncChannel = channel;
    }

    // Only single-split transactions (or primary split when total amount is unambiguous) participate in duplicate checks.
    const rawAmount = typeof primarySplit?.amount === 'number'
      ? primarySplit.amount
      : parseFloat(String(primarySplit?.amount ?? ''));
    const amount = Number.isFinite(rawAmount) ? Math.abs(rawAmount) : 0;
    const type = String(primarySplit?.type || '').trim().toLowerCase();
    const currencyCode = String(primarySplit?.currencyCode ?? '')
      .trim()
      .toUpperCase();
    const description = String(
      tx.attributes?.groupTitle
      ?? primarySplit?.description
      ?? '',
    ).trim();

    if (splits.length === 1 && amount > 0 && type && currencyCode && parsedTime) {
      const accounts = extractPrimaryAccounts(primarySplit, type);
      duplicateCandidates.push({
        id: String(tx.id || ''),
        type,
        description,
        amount,
        currencyCode,
        date: parsedTime.iso,
        timestampMs: parsedTime.ms,
        primaryAccountId: accounts.primaryId,
        primaryAccountName: accounts.primaryName,
        secondaryAccountId: accounts.secondaryId,
        secondaryAccountName: accounts.secondaryName,
        channel,
      });
    }
  });

  const possibleDuplicates: PossibleDuplicatePair[] = [];
  for (let i = 0; i < duplicateCandidates.length; i += 1) {
    const a = duplicateCandidates[i];
    for (let j = i + 1; j < duplicateCandidates.length; j += 1) {
      const b = duplicateCandidates[j];
      const sameTypeAndCurrency = a.type === b.type && a.currencyCode === b.currencyCode;
      const withinAmount = Math.abs(a.amount - b.amount) <= AMOUNT_TOLERANCE;
      const diffMs = Math.abs(a.timestampMs - b.timestampMs);
      const withinWindow = diffMs <= DUPLICATE_WINDOW_MS;

      if (
        a.id !== b.id
        && sameTypeAndCurrency
        && withinAmount
        && withinWindow
        && samePrimaryAccount(a, b)
        && areMerchantsPotentiallySame(a.description, b.description)
      ) {
        const orderedFirst = a.timestampMs <= b.timestampMs ? a : b;
        const orderedSecond = a.timestampMs <= b.timestampMs ? b : a;
        possibleDuplicates.push({
          first: toDuplicateSummary(orderedFirst),
          second: toDuplicateSummary(orderedSecond),
          hoursApart: Math.round((diffMs / (60 * 60 * 1000)) * 10) / 10,
        });
      }
    }
  }

  const totalRulesCount = rules.length;
  const activeRulesCount = rules.filter((rule) => Boolean(rule?.attributes?.active)).length;

  return {
    lastAutoSyncAt,
    lastAutoSyncChannel,
    countsByChannel,
    needsReviewCount,
    possibleDuplicates,
    possibleDuplicatesCount: possibleDuplicates.length,
    pendingOfflineCount: offlineQueue.length,
    activeRulesCount,
    totalRulesCount,
  };
}
