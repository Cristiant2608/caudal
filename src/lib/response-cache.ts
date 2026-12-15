export type CachedResponseEntry<T = unknown> = {
  data: T;
  timestamp: number;
};

export type ResponseCache = Record<string, CachedResponseEntry<unknown>>;

export const DEFAULT_MAX_CACHE_SIZE = 100;

/**
 * Checks whether a cached response exists and is still valid (not expired if maxAgeMs is specified).
 */
export const canUseCache = (
  cache?: ResponseCache | null,
  key?: string | null,
  maxAgeMs?: number,
): boolean => {
  if (!cache || !key || !Object.prototype.hasOwnProperty.call(cache, key)) {
    return false;
  }

  const entry = cache[key];
  if (entry === undefined || entry === null) {
    return false;
  }

  const isEntryObject = typeof entry === 'object' && entry !== null && 'timestamp' in entry && 'data' in entry;
  const timestamp = isEntryObject ? entry.timestamp : 0;
  const data = isEntryObject ? entry.data : entry;

  if (data === undefined) {
    return false;
  }

  if (typeof maxAgeMs === 'number' && maxAgeMs > 0 && timestamp > 0) {
    if (Date.now() - timestamp > maxAgeMs) {
      return false;
    }
  }

  return true;
};

/**
 * Retrieves the cached response data for a given key, if available and valid.
 */
export const cachedResponse = <T = unknown>(
  cache?: ResponseCache | null,
  key?: string | null,
  maxAgeMs?: number,
): T | undefined => {
  if (!canUseCache(cache, key, maxAgeMs)) {
    return undefined;
  }

  const entry = (cache as ResponseCache)[key as string];
  if (typeof entry === 'object' && entry !== null && 'data' in entry) {
    return entry.data as T;
  }

  return entry as T;
};

/**
 * Saves or updates a cached response for a given key, enforcing maxEntries limit (evicting oldest entries).
 */
export const cacheResponse = <T = unknown>(
  cache: ResponseCache,
  key: string,
  data: T,
  maxEntries: number = DEFAULT_MAX_CACHE_SIZE,
): ResponseCache => {
  if (!key) {
    return cache || {};
  }

  const nextCache: ResponseCache = { ...(cache || {}) };
  nextCache[key] = {
    data,
    timestamp: Date.now(),
  };

  const keys = Object.keys(nextCache);
  if (typeof maxEntries === 'number' && maxEntries > 0 && keys.length > maxEntries) {
    const sortedEntries = keys.map((k) => {
      const entry = nextCache[k];
      const timestamp = (entry && typeof entry === 'object' && 'timestamp' in entry && typeof entry.timestamp === 'number')
        ? entry.timestamp
        : 0;
      return { key: k, timestamp };
    }).sort((a, b) => a.timestamp - b.timestamp);

    const toRemoveCount = keys.length - maxEntries;
    const toRemove = sortedEntries.slice(0, toRemoveCount);
    toRemove.forEach(({ key: removeKey }) => {
      delete nextCache[removeKey];
    });
  }

  return nextCache;
};
