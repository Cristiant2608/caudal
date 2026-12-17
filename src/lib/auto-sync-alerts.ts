export const AUTO_SYNC_WATERMARK_PREFIX = 'caudal:auto-sync-watermark:v1:';
export const LOCAL_MANUAL_IDS_KEY = 'caudal:local-manual-tx-ids:v1';
export const AUTO_SYNC_NOTIFICATION_SOURCE = 'caudal-auto-sync-alert';
export const MAX_INDIVIDUAL_NOTIFICATIONS = 3;
export const MAX_TRACKED_IDS = 120;

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface AutoSyncTransactionInput {
  id: string;
  type: 'withdrawal' | 'deposit' | 'transfer' | string;
  description: string;
  amount: number;
  currencyCode: string;
  currencySymbol: string;
  sourceName: string;
  destinationName: string;
  categoryName: string;
  tags: string[];
  externalId: string | null;
  date: string;
  createdAt: string;
}

export interface AutoSyncWatermark {
  lastSeenAt: string;
  seenIds: string[];
}

export interface AutoSyncNotificationItem {
  id: string;
  title: string;
  body: string;
  data: {
    source: string;
    transactionId?: string;
    count: number;
  };
}

export interface AutoSyncFormatOptions {
  hideBalance?: boolean;
  hideMerchants?: boolean;
}

export interface DetectAutoSyncResult {
  newTransactions: AutoSyncTransactionInput[];
  nextWatermark: AutoSyncWatermark;
  initialized: boolean;
}

type ExpoNotificationsModule = typeof import('expo-notifications');

const AUTO_TAG_PATTERNS = [
  'auto-sync',
  'apple-pay',
  'canal-email',
  'canal-wallet',
  'import',
  'webhook',
  'recurrente',
  'recurring',
];

function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/^#+/, '');
}

function parseNumericAmount(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.abs(raw);
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,/g, '.');
    const parsed = parseFloat(cleaned);
    if (Number.isFinite(parsed)) {
      return Math.abs(parsed);
    }
  }
  return 0;
}

function toTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getEffectiveTimestamp(tx: AutoSyncTransactionInput): string {
  return tx.createdAt || tx.date || '';
}

function formatAmountText(
  amount: number,
  currencySymbol: string,
  type: string,
  hideBalance: boolean,
): string {
  if (hideBalance) {
    return '••••';
  }
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const hasDecimals = Math.round(safe * 100) % 100 !== 0;
  const formatted = safe.toLocaleString('es-ES', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
  const symbol = currencySymbol || '$';
  if (type === 'withdrawal') return `-${symbol}${formatted}`;
  if (type === 'deposit') return `+${symbol}${formatted}`;
  return `${symbol}${formatted}`;
}

export function normalizeAutoSyncTransactions(rawResponse: unknown): AutoSyncTransactionInput[] {
  if (!rawResponse || typeof rawResponse !== 'object') {
    return [];
  }
  const container = rawResponse as { data?: unknown };
  const rows = Array.isArray(container.data)
    ? container.data
    : Array.isArray(rawResponse)
      ? rawResponse
      : [];

  const result: AutoSyncTransactionInput[] = [];

  rows.forEach((row) => {
    if (!row || typeof row !== 'object') return;
    const item = row as Record<string, unknown>;
    const attrs = (item.attributes && typeof item.attributes === 'object')
      ? item.attributes as Record<string, unknown>
      : item;
    const splits = Array.isArray(attrs.transactions) ? attrs.transactions : [];
    const first = (splits[0] && typeof splits[0] === 'object')
      ? splits[0] as Record<string, unknown>
      : attrs;

    const id = String(item.id ?? first.transaction_journal_id ?? first.transactionJournalId ?? '').trim();
    if (!id) return;

    const rawTags = Array.isArray(first.tags) ? first.tags : [];
    const tags = rawTags
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map((t) => t.trim());

    const externalIdRaw = first.external_id ?? first.externalId ?? null;
    const externalId = typeof externalIdRaw === 'string' && externalIdRaw.trim().length > 0
      ? externalIdRaw.trim()
      : null;

    result.push({
      id,
      type: String(first.type ?? 'withdrawal').toLowerCase(),
      description: String(first.description ?? attrs.group_title ?? attrs.groupTitle ?? '').trim(),
      amount: parseNumericAmount(first.amount),
      currencyCode: String(first.currency_code ?? first.currencyCode ?? 'COP').trim().toUpperCase(),
      currencySymbol: String(first.currency_symbol ?? first.currencySymbol ?? '$').trim() || '$',
      sourceName: String(first.source_name ?? first.sourceName ?? '').trim(),
      destinationName: String(first.destination_name ?? first.destinationName ?? '').trim(),
      categoryName: String(first.category_name ?? first.categoryName ?? '').trim(),
      tags,
      externalId,
      date: String(first.date ?? '').trim(),
      createdAt: String(attrs.created_at ?? attrs.createdAt ?? first.date ?? '').trim(),
    });
  });

  return result;
}

export function isAutomaticTransaction(
  tx: AutoSyncTransactionInput,
  locallyCreatedIds: ReadonlySet<string> = new Set(),
  treatAllExternalAsAuto = true,
): boolean {
  if (!tx.id || locallyCreatedIds.has(tx.id)) {
    return false;
  }

  const normalizedTags = tx.tags.map(normalizeTag);
  if (normalizedTags.some((tag) => AUTO_TAG_PATTERNS.some((pattern) => tag.includes(pattern)))) {
    return true;
  }

  if (tx.externalId) {
    return true;
  }

  return treatAllExternalAsAuto;
}

export function findNewAutoTransactions(
  transactions: AutoSyncTransactionInput[],
  watermark: AutoSyncWatermark | null,
  locallyCreatedIds: ReadonlySet<string> = new Set(),
): DetectAutoSyncResult {
  const sorted = [...transactions].sort(
    (a, b) => toTimestampMs(getEffectiveTimestamp(b)) - toTimestampMs(getEffectiveTimestamp(a)),
  );

  const newestTimestamp = sorted.length > 0
    ? getEffectiveTimestamp(sorted[0])
    : (watermark?.lastSeenAt || new Date().toISOString());

  if (!watermark) {
    return {
      newTransactions: [],
      nextWatermark: {
        lastSeenAt: newestTimestamp,
        seenIds: sorted.slice(0, MAX_TRACKED_IDS).map((tx) => tx.id),
      },
      initialized: true,
    };
  }

  const seenSet = new Set(watermark.seenIds);
  const watermarkMs = toTimestampMs(watermark.lastSeenAt);

  const newTransactions = sorted.filter((tx) => {
    if (seenSet.has(tx.id)) return false;
    const txMs = toTimestampMs(getEffectiveTimestamp(tx));
    if (watermarkMs > 0 && txMs > 0 && txMs < watermarkMs - 60_000) {
      return false;
    }
    return isAutomaticTransaction(tx, locallyCreatedIds);
  });

  const mergedIds: string[] = [];
  const added = new Set<string>();
  [...sorted.map((tx) => tx.id), ...watermark.seenIds].forEach((id) => {
    if (!id || added.has(id)) return;
    added.add(id);
    mergedIds.push(id);
  });

  const nextLastSeenAt = toTimestampMs(newestTimestamp) >= watermarkMs
    ? newestTimestamp
    : watermark.lastSeenAt;

  return {
    newTransactions,
    nextWatermark: {
      lastSeenAt: nextLastSeenAt,
      seenIds: mergedIds.slice(0, MAX_TRACKED_IDS),
    },
    initialized: false,
  };
}

export function formatAutoTransactionNotification(
  tx: AutoSyncTransactionInput,
  options: AutoSyncFormatOptions = {},
): AutoSyncNotificationItem {
  const hideBalance = Boolean(options.hideBalance);
  const hideMerchants = Boolean(options.hideMerchants);

  let title = 'Caudal · Nuevo movimiento automático';
  if (tx.type === 'withdrawal') {
    title = 'Caudal · Nuevo gasto registrado';
  } else if (tx.type === 'deposit') {
    title = 'Caudal · Nuevo ingreso registrado';
  } else if (tx.type === 'transfer') {
    title = 'Caudal · Nueva transferencia registrada';
  }

  const amountPart = formatAmountText(tx.amount, tx.currencySymbol, tx.type, hideBalance);
  const descriptionPart = hideBalance && hideMerchants
    ? 'Movimiento automático'
    : (tx.description || 'Movimiento sin descripción');

  let accountPart = '';
  if (tx.type === 'withdrawal') {
    accountPart = tx.sourceName;
  } else if (tx.type === 'deposit') {
    accountPart = tx.destinationName;
  } else if (tx.type === 'transfer') {
    accountPart = [tx.sourceName, tx.destinationName].filter(Boolean).join(' → ');
  }

  const bodyParts = [
    amountPart,
    descriptionPart,
    hideBalance && hideMerchants ? '' : accountPart,
    tx.categoryName,
  ].filter((part) => part && part.trim().length > 0);

  return {
    id: `caudal:auto:${tx.id}`,
    title,
    body: bodyParts.join(' · '),
    data: {
      source: AUTO_SYNC_NOTIFICATION_SOURCE,
      transactionId: tx.id,
      count: 1,
    },
  };
}

export function buildAutoTransactionNotifications(
  newTransactions: AutoSyncTransactionInput[],
  options: AutoSyncFormatOptions = {},
): AutoSyncNotificationItem[] {
  if (newTransactions.length === 0) {
    return [];
  }

  if (newTransactions.length <= MAX_INDIVIDUAL_NOTIFICATIONS) {
    return newTransactions.map((tx) => formatAutoTransactionNotification(tx, options));
  }

  const latest = newTransactions[0];
  const hideBalance = Boolean(options.hideBalance);
  const hideMerchants = Boolean(options.hideMerchants);
  const restCount = newTransactions.length - 1;

  let body = 'Toca para revisar tus movimientos automáticos recientes.';
  if (!hideBalance) {
    const amountText = formatAmountText(latest.amount, latest.currencySymbol, latest.type, false);
    const merchantText = latest.description || 'Movimiento';
    body = `Último: ${merchantText} (${amountText}) y ${restCount} más · Toca para revisar.`;
  } else if (!hideMerchants && latest.description) {
    body = `Último: ${latest.description} (••••) y ${restCount} más · Toca para revisar.`;
  }

  return [{
    id: `caudal:auto:batch:${latest.id}:${newTransactions.length}`,
    title: `Caudal · ${newTransactions.length} movimientos automáticos registrados`,
    body,
    data: {
      source: AUTO_SYNC_NOTIFICATION_SOURCE,
      transactionId: latest.id,
      count: newTransactions.length,
    },
  }];
}

async function getNotificationsModule(
  injected?: ExpoNotificationsModule,
): Promise<ExpoNotificationsModule | null> {
  if (injected) return injected;
  try {
    return await import('expo-notifications');
  } catch {
    return null;
  }
}

export async function dispatchAutoSyncNotifications(
  notifications: AutoSyncNotificationItem[],
  injectedModule?: ExpoNotificationsModule,
): Promise<number> {
  if (notifications.length === 0) return 0;
  const Notifications = await getNotificationsModule(injectedModule);
  if (!Notifications || typeof Notifications.scheduleNotificationAsync !== 'function') {
    return 0;
  }

  if (typeof Notifications.setNotificationHandler === 'function') {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  }

  const results = await Promise.all(notifications.map(async (item) => {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: item.id,
        content: {
          title: item.title,
          body: item.body,
          sound: true,
          data: item.data,
        },
        trigger: null,
      });
      return 1;
    } catch {
      return 0;
    }
  }));

  return results.reduce<number>((acc, val) => acc + val, 0);
}

export async function sendTestAutoSyncNotification(
  options?: AutoSyncFormatOptions,
  injectedModule?: ExpoNotificationsModule,
): Promise<boolean> {
  const sample: AutoSyncTransactionInput = {
    id: `test-${Date.now()}`,
    type: 'withdrawal',
    description: 'Café Central',
    amount: 24000,
    currencyCode: 'COP',
    currencySymbol: '$',
    sourceName: 'Cuenta Principal',
    destinationName: 'Café Central',
    categoryName: 'Comida',
    tags: ['#auto-sync'],
    externalId: null,
    date: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  const item = formatAutoTransactionNotification(sample, options);
  const sent = await dispatchAutoSyncNotifications([item], injectedModule);
  return sent > 0;
}

async function resolveDefaultStorage(storage?: KeyValueStorage): Promise<KeyValueStorage | null> {
  if (storage) return storage;
  try {
    const mod = await import('@react-native-async-storage/async-storage');
    return (mod.default || mod) as KeyValueStorage;
  } catch {
    return null;
  }
}

export async function loadAutoSyncWatermark(
  profileScope: string,
  storage?: KeyValueStorage,
): Promise<AutoSyncWatermark | null> {
  if (!profileScope) return null;
  try {
    const target = await resolveDefaultStorage(storage);
    if (!target) return null;
    const raw = await target.getItem(`${AUTO_SYNC_WATERMARK_PREFIX}${profileScope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutoSyncWatermark>;
    if (!parsed || typeof parsed.lastSeenAt !== 'string' || !Array.isArray(parsed.seenIds)) {
      return null;
    }
    return {
      lastSeenAt: parsed.lastSeenAt,
      seenIds: parsed.seenIds.filter((id): id is string => typeof id === 'string').slice(0, MAX_TRACKED_IDS),
    };
  } catch {
    return null;
  }
}

export async function saveAutoSyncWatermark(
  profileScope: string,
  watermark: AutoSyncWatermark,
  storage?: KeyValueStorage,
): Promise<void> {
  if (!profileScope) return;
  try {
    const target = await resolveDefaultStorage(storage);
    if (!target) return;
    await target.setItem(
      `${AUTO_SYNC_WATERMARK_PREFIX}${profileScope}`,
      JSON.stringify({
        lastSeenAt: watermark.lastSeenAt,
        seenIds: watermark.seenIds.slice(0, MAX_TRACKED_IDS),
      }),
    );
  } catch {
    // Non-fatal storage error
  }
}

export async function loadLocalManualTransactionIds(
  storage?: KeyValueStorage,
): Promise<Set<string>> {
  try {
    const target = await resolveDefaultStorage(storage);
    if (!target) return new Set();
    const raw = await target.getItem(LOCAL_MANUAL_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export async function markLocalManualTransactionId(
  txId: string,
  storage?: KeyValueStorage,
): Promise<void> {
  const clean = String(txId || '').trim();
  if (!clean) return;
  try {
    const target = await resolveDefaultStorage(storage);
    if (!target) return;
    const current = await loadLocalManualTransactionIds(target);
    const next = [clean, ...Array.from(current).filter((id) => id !== clean)].slice(0, MAX_TRACKED_IDS);
    await target.setItem(LOCAL_MANUAL_IDS_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal storage error
  }
}
