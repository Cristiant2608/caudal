import AsyncStorage from '@react-native-async-storage/async-storage';

export type ReconciliationTransactionType = 'withdrawal' | 'deposit' | 'transfer';

export type DuplicateConfidence = 'high' | 'medium';

/* eslint-disable camelcase */
export interface ReconciliationSplitInput {
  transactionJournalId?: string | number;
  transaction_journal_id?: string | number;
  order?: number;
  type?: string;
  description?: string;
  amount?: string | number;
  currencyCode?: string;
  currency_code?: string;
  currencySymbol?: string;
  currency_symbol?: string;
  date?: string | Date;
  sourceId?: string | number;
  source_id?: string | number;
  sourceName?: string;
  source_name?: string;
  destinationId?: string | number;
  destination_id?: string | number;
  destinationName?: string;
  destination_name?: string;
  categoryId?: string | number | null;
  category_id?: string | number | null;
  categoryName?: string | null;
  category_name?: string | null;
  tags?: string[] | null;
  reconciled?: boolean;
  notes?: string | null;
}
/* eslint-enable camelcase */

export interface ReconciliationTransactionInput {
  id: string;
  type?: string;
  attributes?: {
    groupTitle?: string | null;
    createdAt?: string;
    updatedAt?: string;
    transactions?: ReconciliationSplitInput[];
  };
}

export interface ReconciliationTransactionSummary {
  id: string;
  transactionJournalId: string;
  type: ReconciliationTransactionType;
  description: string;
  amount: number;
  amountRaw: string;
  currencyCode: string;
  currencySymbol: string;
  date: string;
  timestampMs: number;
  sourceId: string;
  sourceName: string;
  destinationId: string;
  destinationName: string;
  categoryName: string;
  tags: string[];
  reconciled: boolean;
  notes: string;
  journalIds: string[];
}

export interface DuplicateCandidate {
  pairKey: string;
  primary: ReconciliationTransactionSummary;
  duplicate: ReconciliationTransactionSummary;
  confidence: DuplicateConfidence;
  reasons: string[];
  similarity: number;
  daysApart: number;
}

export interface DetectDuplicatesOptions {
  tolerance?: number;
  maxDaysApart?: number;
  similarityThreshold?: number;
  dismissedPairKeys?: ReadonlySet<string> | ReadonlyArray<string>;
}

export interface FilterUnreconciledOptions {
  onlyUncategorized?: boolean;
}

/* eslint-disable camelcase */
export interface ReconcileTransactionSplitPayload {
  transaction_journal_id: string;
  reconciled: true;
}

export interface ReconcileTransactionPayload {
  transactions: ReconcileTransactionSplitPayload[];
}
/* eslint-enable camelcase */

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export const DISMISSED_DUPLICATES_STORAGE_KEY = 'caudal:reconciliation:dismissed_duplicates:v1';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const FLOAT_EPSILON = 1e-9;

const SUPPORTED_TYPES = new Set<ReconciliationTransactionType>([
  'withdrawal',
  'deposit',
  'transfer',
]);

const NOISE_TOKENS = new Set([
  'a',
  'at',
  'by',
  'de',
  'del',
  'el',
  'en',
  'for',
  'in',
  'la',
  'las',
  'los',
  'of',
  'on',
  'para',
  'por',
  'the',
  'to',
  'y',
  'o',
  'sa',
  'sas',
  'ltda',
  'inc',
  'llc',
  'ltd',
  'co',
  'corp',
  'pos',
  'nal',
  'int',
  'suc',
  'ref',
  'auth',
  'terminal',
  'compra',
  'compras',
  'aprobada',
  'aprobado',
  'pago',
  'pagos',
  'payment',
  'purchase',
  'charge',
  'estab',
  'establecimiento',
  'comercio',
  'tarjeta',
  'card',
  'debit',
  'credit',
  'debito',
  'credito',
  'visa',
  'mastercard',
  'amex',
  'apple',
  'pay',
  'wallet',
  'transaction',
  'transaccion',
  'movimiento',
  'online',
  'pse',
  'qr',
]);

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

function normalizeBasicText(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseAmount(raw?: string | number): number {
  const num = typeof raw === 'number' ? raw : parseFloat(String(raw ?? ''));
  return Number.isFinite(num) ? Math.abs(num) : NaN;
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

function isSupportedType(type: string): type is ReconciliationTransactionType {
  return SUPPORTED_TYPES.has(type as ReconciliationTransactionType);
}

/**
 * Normalizes a merchant or transaction description for deterministic matching:
 * lowercases, strips accents/punctuation, and removes generic noise tokens.
 */
export function normalizeMerchantText(text: string): string {
  const basic = normalizeBasicText(text);
  if (!basic) {
    return '';
  }

  const tokens = basic
    .split(' ')
    .filter((token) => token.length >= 2 && !NOISE_TOKENS.has(token) && !/^\d+$/.test(token));

  return tokens.join(' ');
}

/**
 * Computes a deterministic 0..1 similarity score between two transaction
 * descriptions using token Jaccard similarity plus a substring bonus.
 */
export function computeDescriptionSimilarity(a: string, b: string): number {
  const normA = normalizeMerchantText(a);
  const normB = normalizeMerchantText(b);

  if (!normA || !normB) {
    return 0;
  }
  if (normA === normB) {
    return 1;
  }

  const tokensA = new Set(normA.split(' '));
  const tokensB = new Set(normB.split(' '));

  let intersection = 0;
  tokensA.forEach((token) => {
    if (tokensB.has(token)) {
      intersection += 1;
    }
  });

  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  const shorter = normA.length <= normB.length ? normA : normB;
  const longer = normA.length <= normB.length ? normB : normA;
  const hasSubstringMatch = shorter.length >= 3 && longer.includes(shorter);
  const bonus = hasSubstringMatch ? 0.25 : 0;

  const score = Math.min(1, Math.max(0, jaccard + bonus));
  return Math.round(score * 1000) / 1000;
}

export function buildDuplicatePairKey(idA: string, idB: string): string {
  return [String(idA).trim(), String(idB).trim()].sort((x, y) => x.localeCompare(y)).join(':');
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
  const normA = normalizeBasicText(nameA);
  const normB = normalizeBasicText(nameB);
  if (normA && normB) {
    return normA === normB;
  }
  return false;
}

export function normalizeReconciliationTransaction(
  tx: ReconciliationTransactionInput | null | undefined,
): ReconciliationTransactionSummary | null {
  if (!tx || !tx.id) {
    return null;
  }

  const splits = Array.isArray(tx.attributes?.transactions) ? tx.attributes.transactions : [];
  if (splits.length === 0) {
    return null;
  }

  const primarySplit = splits[0];
  const rawType = String(primarySplit?.type || '').trim().toLowerCase();
  if (!isSupportedType(rawType)) {
    return null;
  }

  const amount = parseAmount(primarySplit?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  const currencyCode = String(
    primarySplit?.currencyCode ?? primarySplit?.currency_code ?? '',
  ).trim().toUpperCase();
  if (!currencyCode) {
    return null;
  }

  const parsedTime = parseTimestamp(primarySplit?.date)
    || parseTimestamp(tx.attributes?.createdAt)
    || parseTimestamp(tx.attributes?.updatedAt);
  if (!parsedTime) {
    return null;
  }

  const groupId = String(tx.id).trim();
  const journalIds = splits
    .map((split) => normalizeId(split?.transactionJournalId ?? split?.transaction_journal_id))
    .filter(Boolean);
  const primaryJournalId = journalIds[0] || groupId;

  const description = String(
    primarySplit?.description ?? tx.attributes?.groupTitle ?? '',
  ).trim();
  const currencySymbol = String(
    primarySplit?.currencySymbol ?? primarySplit?.currency_symbol ?? '',
  ).trim();
  const sourceId = normalizeId(primarySplit?.sourceId ?? primarySplit?.source_id);
  const sourceName = String(
    primarySplit?.sourceName ?? primarySplit?.source_name ?? '',
  ).trim();
  const destinationId = normalizeId(primarySplit?.destinationId ?? primarySplit?.destination_id);
  const destinationName = String(
    primarySplit?.destinationName ?? primarySplit?.destination_name ?? '',
  ).trim();
  const categoryName = String(
    primarySplit?.categoryName ?? primarySplit?.category_name ?? '',
  ).trim();
  const notes = String(primarySplit?.notes ?? '').trim();

  const tagSet = new Set<string>();
  splits.forEach((split) => {
    if (Array.isArray(split?.tags)) {
      split.tags.forEach((tag) => {
        const clean = String(tag || '').trim();
        if (clean) {
          tagSet.add(clean);
        }
      });
    }
  });

  const reconciled = splits.every((split) => split?.reconciled === true);

  return {
    id: groupId,
    transactionJournalId: primaryJournalId,
    type: rawType,
    description,
    amount,
    amountRaw: String(primarySplit?.amount ?? amount),
    currencyCode,
    currencySymbol,
    date: parsedTime.iso,
    timestampMs: parsedTime.ms,
    sourceId,
    sourceName,
    destinationId,
    destinationName,
    categoryName,
    tags: Array.from(tagSet),
    reconciled,
    notes,
    journalIds: journalIds.length > 0 ? journalIds : [primaryJournalId],
  };
}

function choosePrimaryAndDuplicate(
  a: ReconciliationTransactionSummary,
  b: ReconciliationTransactionSummary,
): { primary: ReconciliationTransactionSummary; duplicate: ReconciliationTransactionSummary } {
  // Prefer keeping a reconciled transaction as primary.
  if (a.reconciled !== b.reconciled) {
    return a.reconciled ? { primary: a, duplicate: b } : { primary: b, duplicate: a };
  }

  // Prefer keeping the one that already has a category assigned.
  const aHasCat = Boolean(a.categoryName);
  const bHasCat = Boolean(b.categoryName);
  if (aHasCat !== bHasCat) {
    return aHasCat ? { primary: a, duplicate: b } : { primary: b, duplicate: a };
  }

  // Otherwise prefer the earlier timestamp, breaking ties by ID.
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs < b.timestampMs
      ? { primary: a, duplicate: b }
      : { primary: b, duplicate: a };
  }

  return a.id.localeCompare(b.id) <= 0
    ? { primary: a, duplicate: b }
    : { primary: b, duplicate: a };
}

/**
 * Detects potential duplicate transaction pairs strictly within the same
 * currencyCode and transaction type.
 */
export function detectDuplicateCandidates(
  transactions: ReadonlyArray<ReconciliationTransactionInput> | null | undefined,
  options: DetectDuplicatesOptions = {},
): DuplicateCandidate[] {
  if (!Array.isArray(transactions) || transactions.length < 2) {
    return [];
  }

  const tolerance = options.tolerance ?? 0.01;
  const maxDaysApart = options.maxDaysApart ?? 2;
  const similarityThreshold = options.similarityThreshold ?? 0.45;
  const dismissedSet = new Set<string>(
    options.dismissedPairKeys ? Array.from(options.dismissedPairKeys) : [],
  );

  const normalized: ReconciliationTransactionSummary[] = [];
  transactions.forEach((tx) => {
    const item = normalizeReconciliationTransaction(tx);
    if (item) {
      normalized.push(item);
    }
  });

  const candidates: DuplicateCandidate[] = [];

  for (let i = 0; i < normalized.length; i += 1) {
    const a = normalized[i];
    for (let j = i + 1; j < normalized.length; j += 1) {
      const b = normalized[j];

      if (a.id !== b.id && a.currencyCode === b.currencyCode && a.type === b.type) {
        const pairKey = buildDuplicatePairKey(a.id, b.id);
        if (!dismissedSet.has(pairKey)) {
          const amountDiff = Math.abs(a.amount - b.amount);
          const daysApart = Math.abs(a.timestampMs - b.timestampMs) / MS_PER_DAY;

          if (amountDiff <= tolerance + FLOAT_EPSILON && daysApart <= maxDaysApart + FLOAT_EPSILON) {
            const sameSource = accountsMatch(a.sourceId, a.sourceName, b.sourceId, b.sourceName);
            const sameDestination = accountsMatch(
              a.destinationId,
              a.destinationName,
              b.destinationId,
              b.destinationName,
            );
            const sameAccount = sameSource || sameDestination;
            const similarity = computeDescriptionSimilarity(a.description, b.description);

            if (sameAccount || similarity >= similarityThreshold) {
              const { primary, duplicate } = choosePrimaryAndDuplicate(a, b);
              const roundedDays = Math.round(daysApart * 10) / 10;

              const reasons: string[] = [];
              if (amountDiff <= 0.001) {
                reasons.push('Mismo importe');
              } else {
                reasons.push('Importe casi idéntico');
              }

              if (daysApart < 1) {
                reasons.push('Mismo día');
              } else {
                const wholeDays = Math.max(1, Math.round(daysApart));
                reasons.push(`Separados por ${wholeDays} ${wholeDays === 1 ? 'día' : 'días'}`);
              }

              if (sameAccount) {
                reasons.push('Misma cuenta');
              }

              if (similarity >= similarityThreshold) {
                reasons.push(`Descripción similar (${Math.round(similarity * 100)}%)`);
              }

              const isHighConfidence = (sameAccount && similarity >= similarityThreshold)
                || (amountDiff <= 0.001 && daysApart <= 1 && (similarity >= 0.7 || (sameSource && sameDestination)));

              candidates.push({
                pairKey,
                primary,
                duplicate,
                confidence: isHighConfidence ? 'high' : 'medium',
                reasons,
                similarity,
                daysApart: roundedDays,
              });
            }
          }
        }
      }
    }
  }

  return candidates.sort((left, right) => {
    if (left.confidence !== right.confidence) {
      return left.confidence === 'high' ? -1 : 1;
    }
    if (right.similarity !== left.similarity) {
      return right.similarity - left.similarity;
    }
    if (left.daysApart !== right.daysApart) {
      return left.daysApart - right.daysApart;
    }
    if (right.primary.timestampMs !== left.primary.timestampMs) {
      return right.primary.timestampMs - left.primary.timestampMs;
    }
    return left.pairKey.localeCompare(right.pairKey);
  });
}

/**
 * Returns normalized transactions whose reconciled flag is not true,
 * sorted newest-first, with an optional filter for uncategorized items.
 */
export function filterUnreconciledTransactions(
  transactions: ReadonlyArray<ReconciliationTransactionInput> | null | undefined,
  options: FilterUnreconciledOptions = {},
): ReconciliationTransactionSummary[] {
  if (!Array.isArray(transactions) || transactions.length === 0) {
    return [];
  }

  const onlyUncategorized = Boolean(options.onlyUncategorized);
  const result: ReconciliationTransactionSummary[] = [];

  transactions.forEach((tx) => {
    const item = normalizeReconciliationTransaction(tx);
    if (!item || item.reconciled) {
      return;
    }
    if (onlyUncategorized && item.categoryName.length > 0) {
      return;
    }
    result.push(item);
  });

  return result.sort((a, b) => {
    if (b.timestampMs !== a.timestampMs) {
      return b.timestampMs - a.timestampMs;
    }
    return a.id.localeCompare(b.id);
  });
}

function isSummaryTransaction(
  tx: ReconciliationTransactionInput | ReconciliationTransactionSummary,
): tx is ReconciliationTransactionSummary {
  return 'transactionJournalId' in tx && 'journalIds' in tx;
}

/**
 * Builds the minimal safe PUT /api/v1/transactions/{groupId} payload so
 * Firefly III marks the journal(s) as reconciled without wiping any other field.
 */
export function buildReconcileTransactionPayload(
  tx: ReconciliationTransactionInput | ReconciliationTransactionSummary,
): ReconcileTransactionPayload {
  if (isSummaryTransaction(tx)) {
    const ids = tx.journalIds.length > 0
      ? tx.journalIds
      : [tx.transactionJournalId || tx.id];

    return {
      transactions: ids.map((journalId) => ({
        transaction_journal_id: String(journalId),
        reconciled: true,
      })),
    };
  }

  const splits = Array.isArray(tx?.attributes?.transactions) ? tx.attributes.transactions : [];
  const journalIds = splits
    .map((split) => normalizeId(split?.transactionJournalId ?? split?.transaction_journal_id))
    .filter(Boolean);

  const resolvedIds = journalIds.length > 0 ? journalIds : [String(tx?.id || '')];

  return {
    transactions: resolvedIds.map((journalId) => ({
      transaction_journal_id: journalId,
      reconciled: true,
    })),
  };
}

/**
 * Loads the persisted list of dismissed duplicate pair keys from storage.
 */
export async function loadDismissedDuplicatePairs(
  storage: KeyValueStorage = AsyncStorage,
): Promise<string[]> {
  try {
    const raw = await storage.getItem(DISMISSED_DUPLICATES_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const unique = new Set<string>();
    parsed.forEach((entry) => {
      if (typeof entry === 'string') {
        const clean = entry.trim();
        if (clean) {
          unique.add(clean);
        }
      }
    });
    return Array.from(unique);
  } catch {
    return [];
  }
}

/**
 * Persists a dismissed duplicate pair key in storage and returns the updated list.
 */
export async function saveDismissedDuplicatePair(
  pairKey: string,
  storage: KeyValueStorage = AsyncStorage,
): Promise<string[]> {
  const cleanKey = String(pairKey || '').trim();
  const existing = await loadDismissedDuplicatePairs(storage);

  if (!cleanKey || existing.includes(cleanKey)) {
    return existing;
  }

  const updated = [...existing, cleanKey];
  await storage.setItem(DISMISSED_DUPLICATES_STORAGE_KEY, JSON.stringify(updated));
  return updated;
}
