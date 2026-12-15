import { useEffect, useState } from 'react';
import { protectedQueue } from './secure-storage';

export const OFFLINE_QUEUE_STORAGE_KEY = '@caudal_offline_transaction_queue';

export interface OfflineTransactionItem<T = unknown> {
  // Entries written by older versions have no verified owner. Never auto-assign them.
  scope?: string;
  id: string;
  idempotencyKey: string;
  payload: T;
  endpoint: string;
  method: 'POST' | 'PUT';
  createdAt: string;
  retryCount: number;
  maxRetries: number;
  lastAttemptAt?: string;
  lastError?: string;
}

export interface EnqueueOptions {
  scope: string;
  id?: string;
  idempotencyKey?: string;
  endpoint?: string;
  method?: 'POST' | 'PUT';
  maxRetries?: number;
}

export interface FlushResult {
  total: number;
  succeeded: number;
  failed: number;
  remaining: number;
  errors: Array<{ id: string; error: string }>;
}

export type ApiFetchDispatch = (params: {
  url: string;
  method: 'POST' | 'PUT';
  body: unknown;
  data: unknown;
  scope: string;
  idempotencyKey: string;
  retryCount: number;
  checkpoint: (payload: unknown) => Promise<void>;
}) => Promise<unknown>;

type Queue = OfflineTransactionItem[];
type QueueListener = (queue: Queue) => void;
const listeners = new Set<QueueListener>();
const activeFlushes = new Map<string, Promise<FlushResult>>();
const targetedFlushes = new Map<string, Promise<FlushResult>>();

// Serialize local read/modify/write operations, never hold this lock during network I/O.
let storageTail = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = storageTail.then(operation);
  storageTail = result.then(() => undefined, () => undefined);
  return result;
}

function forScope(queue: Queue, scope: string): Queue {
  return scope?.trim() ? queue.filter((item) => item.scope === scope) : [];
}

export function subscribeOfflineQueue(listener: QueueListener, scope: string): () => void {
  const scopedListener = (queue: Queue) => listener(forScope(queue, scope));
  listeners.add(scopedListener);
  return () => {
    listeners.delete(scopedListener);
  };
}

export function isTransientError(error: unknown): boolean {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return !status || status >= 500 || status === 429 || status === 408;
}

async function readQueue(): Promise<Queue> {
  const raw = await protectedQueue.getItem(OFFLINE_QUEUE_STORAGE_KEY);
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((item) => !item || typeof item !== 'object')) {
    throw new Error('Invalid offline queue');
  }
  return parsed;
}

export function getOfflineQueue(scope: string): Promise<Queue> {
  return serialized(async () => forScope(await readQueue(), scope));
}

function updateQueue(scope: string, update: (queue: Queue) => Queue): Promise<Queue> {
  return serialized(async () => {
    if (!scope?.trim()) throw new Error('Missing offline queue owner');
    // Read failures must propagate: substituting [] would overwrite any pending transactions.
    const current = await readQueue();
    const updated = update(current);
    if (updated !== current) {
      await protectedQueue.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(updated));
      listeners.forEach((listener) => {
        try {
          listener(updated);
        } catch {
          // A failed UI update must not undo a successful write.
        }
      });
    }
    return forScope(updated, scope);
  });
}

export async function enqueueOfflineTransaction(
  transactionPayload: unknown,
  options: EnqueueOptions,
): Promise<OfflineTransactionItem> {
  const { scope, method = 'POST' } = options;
  const id = options.id || `offline_tx_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const payload = JSON.parse(JSON.stringify(transactionPayload)) as Record<string, unknown>;
  const idempotencyKey = options.idempotencyKey
    || (payload?.idempotencyKey as string)
    || `caudal_tx_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  // An edit must preserve the original external IDs, including absent ones.
  if (method === 'POST' && Array.isArray(payload?.transactions)) {
    const splits = payload.transactions as Array<Record<string, unknown>>;
    payload.transactions = splits.map((split, index) => ({
      ...split,
      external_id: split.external_id || (splits.length === 1 ? idempotencyKey : `${idempotencyKey}_${index}`),
    }));
    payload.error_if_duplicate_hash = true;
  }

  const item: OfflineTransactionItem = {
    scope,
    id,
    idempotencyKey,
    payload,
    endpoint: options.endpoint || '/api/v1/transactions',
    method,
    createdAt: new Date().toISOString(),
    retryCount: 0,
    maxRetries: options.maxRetries ?? 5,
  };
  const queue = await updateQueue(scope, (current) => {
    const existing = current.find((entry) => entry.scope === scope && (
      entry.id === id || entry.idempotencyKey === idempotencyKey
    ));
    if (!existing) return [...current, item];
    if (existing.idempotencyKey !== idempotencyKey || existing.method !== method
      || existing.endpoint !== item.endpoint || JSON.stringify(existing.payload) !== JSON.stringify(payload)) {
      throw new Error('Offline transaction key conflict');
    }
    return current;
  });
  return queue.find((entry) => entry.idempotencyKey === idempotencyKey) || item;
}

export function removeOfflineTransaction(id: string, scope: string): Promise<Queue> {
  return updateQueue(scope, (queue) => queue.filter((item) => item.scope !== scope || item.id !== id));
}

export async function clearOfflineQueue(scope: string): Promise<void> {
  await updateQueue(scope, (queue) => queue.filter((item) => item.scope !== scope));
}

function exhausted(item: OfflineTransactionItem): boolean {
  return item.retryCount >= item.maxRetries;
}

async function processQueue(
  dispatch: ApiFetchDispatch,
  scope: string,
  retryExhausted: boolean,
  retryId?: string,
): Promise<FlushResult> {
  const initial = await getOfflineQueue(scope);
  const selected = initial.filter((item) => (
    retryId !== undefined ? item.id === retryId : retryExhausted || !exhausted(item)
  ));
  const result: FlushResult = {
    total: selected.length,
    succeeded: 0,
    failed: 0,
    remaining: initial.length,
    errors: [],
  };

  // Persist each acknowledgement independently. A concurrent enqueue is not part of this batch.
  let index = 0;
  while (index < selected.length) {
    const item = selected[index];
    index += 1;
    const matches = (entry: OfflineTransactionItem) => entry.scope === scope
      && entry.id === item.id && entry.idempotencyKey === item.idempotencyKey;
    // eslint-disable-next-line no-await-in-loop
    const queue = await getOfflineQueue(scope);
    const position = queue.findIndex(matches);
    // An older edit must not be replayed after a newer one to the same transaction.
    const blocked = item.method === 'PUT' && queue.slice(0, position).some((earlier) => (
      earlier.method === 'PUT' && earlier.endpoint === item.endpoint
    ));
    if (position >= 0 && !blocked) {
      const checkpoint = async (payload: unknown) => {
        await updateQueue(scope, (current) => {
          if (!current.some(matches)) throw new Error('Missing offline transaction');
          return current.map((entry) => (matches(entry) ? { ...entry, payload } : entry));
        });
      };
      let success = false;
      try {
        // Only the caller can verify an existing remote transaction. A 409/422 alone proves nothing.
        // eslint-disable-next-line no-await-in-loop
        await dispatch({
          url: item.endpoint,
          method: item.method,
          body: item.payload,
          data: item.payload,
          scope,
          idempotencyKey: item.idempotencyKey,
          retryCount: item.retryCount,
          checkpoint,
        });
        success = true;
      } catch (error: unknown) {
        const errorMessage = (error as Error)?.message || 'Sync failed';
        result.failed += 1;
        result.errors.push({ id: item.id, error: errorMessage });
        // Merge into the latest version, including any completed steps saved by checkpoint.
        // eslint-disable-next-line no-await-in-loop
        await updateQueue(scope, (current) => current.map((entry) => (matches(entry) ? {
          ...entry,
          retryCount: entry.retryCount + 1,
          lastAttemptAt: new Date().toISOString(),
          lastError: errorMessage,
        } : entry)));
        if (isTransientError(error)) break;
      }
      if (success) {
        // eslint-disable-next-line no-await-in-loop
        await updateQueue(scope, (current) => current.filter((entry) => !matches(entry)));
        result.succeeded += 1;
      }
    }
  }
  result.remaining = (await getOfflineQueue(scope)).length;
  return result;
}

export function flushOfflineQueue(
  dispatch: ApiFetchDispatch,
  scope: string,
  retryExhausted?: boolean,
  retryId?: string,
): Promise<FlushResult> {
  const active = activeFlushes.get(scope);
  if (active && retryId === undefined) return active;
  const key = JSON.stringify([scope, retryId]);
  const targeting = targetedFlushes.get(key);
  if (targeting) return targeting;

  // A newly queued shared expense may arrive during a background sync. Wait for
  // that batch to finish before checking whether this specific entry is still pending.
  const start = () => processQueue(dispatch, scope, Boolean(retryExhausted), retryId);
  const run = (active ? active.then(start, start) : start()).finally(() => {
    if (activeFlushes.get(scope) === run) activeFlushes.delete(scope);
    targetedFlushes.delete(key);
  });
  if (retryId !== undefined) targetedFlushes.set(key, run);
  activeFlushes.set(scope, run);
  return run;
}

export function useOfflineQueue(scope: string) {
  const [snapshot, setSnapshot] = useState<{ scope: string; items: Queue }>({ scope, items: [] });
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const queue = snapshot.scope === scope ? snapshot.items : [];

  useEffect(() => {
    let isMounted = true;
    const apply = (items: Queue) => {
      if (isMounted) {
        setSnapshot({ scope, items });
        setStorageError(false);
      }
    };
    const unsubscribe = subscribeOfflineQueue(apply, scope);
    getOfflineQueue(scope).then(apply).catch(() => {
      if (isMounted) setStorageError(true);
    });
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [scope]);

  const syncQueue = async (dispatch: ApiFetchDispatch, retryExhausted?: boolean, retryId?: string) => {
    setIsSyncing(true);
    try {
      const result = await flushOfflineQueue(dispatch, scope, retryExhausted, retryId);
      setStorageError(false);
      return result;
    } catch (error) {
      setStorageError(true);
      throw error;
    } finally {
      setIsSyncing(false);
    }
  };

  const removeTransaction = async (id: string): Promise<void> => {
    await removeOfflineTransaction(id, scope);
  };

  const refreshQueue = async (): Promise<Queue> => {
    const items = await getOfflineQueue(scope);
    setSnapshot({ scope, items });
    setStorageError(false);
    return items;
  };

  return {
    queue,
    pendingCount: queue.length,
    exhaustedCount: queue.filter(exhausted).length,
    storageError,
    isSyncing,
    syncQueue,
    removeTransaction,
    refreshQueue,
  };
}
