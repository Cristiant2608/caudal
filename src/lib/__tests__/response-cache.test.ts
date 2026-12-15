import {
  cacheResponse,
  cachedResponse,
  canUseCache,
  ResponseCache,
} from '../response-cache';

describe('response-cache module', () => {
  it('saves and retrieves cached response data correctly', () => {
    let cache: ResponseCache = {};
    const sampleData = {
      accounts: [
        { id: 1, name: 'Checking' },
        { id: 2, name: 'Savings' },
      ],
    };

    cache = cacheResponse(cache, '/api/v1/accounts', sampleData);

    expect(canUseCache(cache, '/api/v1/accounts')).toBe(true);
    expect(cachedResponse(cache, '/api/v1/accounts')).toEqual(sampleData);
  });

  it('returns undefined and false for non-existent or null keys', () => {
    const cache: ResponseCache = {};

    expect(canUseCache(cache, '/api/v1/missing')).toBe(false);
    expect(cachedResponse(cache, '/api/v1/missing')).toBeUndefined();

    expect(canUseCache(null, '/api/v1/missing')).toBe(false);
    expect(cachedResponse(null, '/api/v1/missing')).toBeUndefined();

    expect(canUseCache(cache, null)).toBe(false);
    expect(cachedResponse(cache, null)).toBeUndefined();
  });

  it('does not mutate original cache object (immutability)', () => {
    const initialCache: ResponseCache = {};
    const nextCache = cacheResponse(initialCache, '/test', { ok: true });

    expect(initialCache).toEqual({});
    expect(nextCache['/test']).toBeDefined();
    expect(nextCache['/test'].data).toEqual({ ok: true });
  });

  it('updates existing keys with new data and does not increase cache size', () => {
    let cache: ResponseCache = {};
    cache = cacheResponse(cache, '/api/key', { version: 1 });
    expect(cachedResponse(cache, '/api/key')).toEqual({ version: 1 });

    cache = cacheResponse(cache, '/api/key', { version: 2 });
    expect(cachedResponse(cache, '/api/key')).toEqual({ version: 2 });
    expect(Object.keys(cache).length).toBe(1);
  });

  it('enforces maximum cache size limit and evicts oldest entries', () => {
    let cache: ResponseCache = {};
    const MAX_ITEMS = 3;

    // Insert 3 items with simulated sequential timestamps
    cache = {
      ...cache,
      key1: { data: 'first', timestamp: 1000 },
      key2: { data: 'second', timestamp: 2000 },
      key3: { data: 'third', timestamp: 3000 },
    };

    expect(Object.keys(cache).length).toBe(3);

    // Insert 4th item with maxEntries = 3
    cache = cacheResponse(cache, 'key4', 'fourth', MAX_ITEMS);

    expect(Object.keys(cache).length).toBe(3);
    // key1 (oldest, timestamp 1000) should be evicted
    expect(canUseCache(cache, 'key1')).toBe(false);
    expect(cachedResponse(cache, 'key1')).toBeUndefined();

    // key2, key3, key4 should remain
    expect(cachedResponse(cache, 'key2')).toBe('second');
    expect(cachedResponse(cache, 'key3')).toBe('third');
    expect(cachedResponse(cache, 'key4')).toBe('fourth');
  });

  it('respects maxAgeMs expiration parameter', () => {
    const now = Date.now();
    const cache: ResponseCache = {
      freshKey: { data: 'fresh', timestamp: now - 1000 }, // 1s ago
      staleKey: { data: 'stale', timestamp: now - 100000 }, // 100s ago
    };

    const MAX_AGE = 5000; // 5 seconds

    expect(canUseCache(cache, 'freshKey', MAX_AGE)).toBe(true);
    expect(cachedResponse(cache, 'freshKey', MAX_AGE)).toBe('fresh');

    expect(canUseCache(cache, 'staleKey', MAX_AGE)).toBe(false);
    expect(cachedResponse(cache, 'staleKey', MAX_AGE)).toBeUndefined();
  });

  it('handles empty key gracefully without crashing', () => {
    const cache: ResponseCache = { existing: { data: 'val', timestamp: 123 } };
    const res = cacheResponse(cache, '', 'data');
    expect(res).toBe(cache);
  });
});
