/* eslint-disable global-require */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  OFFLINE_QUEUE_STORAGE_KEY,
  clearOfflineQueue,
  enqueueOfflineTransaction,
  flushOfflineQueue,
  getOfflineQueue,
  isTransientError,
  removeOfflineTransaction,
  subscribeOfflineQueue,
} from '../offline-queue';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

jest.mock('../secure-storage', () => ({
  protectedQueue: require('@react-native-async-storage/async-storage'),
}));

const scope = 'https://one.example/|123';
const other = 'https://one.example/|456';

describe('offline-queue', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  describe('getOfflineQueue', () => {
    it('returns empty array when queue is empty', async () => {
      const queue = await getOfflineQueue(scope);
      expect(queue).toEqual([]);
    });

    it('preserves corrupt storage and reports the problem instead of overwriting it', async () => {
      await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, 'invalid-json');
      await expect(getOfflineQueue(scope)).rejects.toThrow();
      await expect(enqueueOfflineTransaction({}, { scope })).rejects.toThrow();
      expect(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY)).toBe('invalid-json');
    });

    it('returns stored queue items', async () => {
      const mockItems = [
        {
          scope,
          id: '1',
          idempotencyKey: 'k1',
          payload: {},
          retryCount: 0,
        },
      ];
      await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(mockItems));
      const queue = await getOfflineQueue(scope);
      expect(queue).toHaveLength(1);
      expect(queue[0].id).toBe('1');
    });
  });

  describe('enqueueOfflineTransaction', () => {
    it('enqueues a payload and assigns idempotency keys', async () => {
      const payload = {
        group_title: 'Groceries',
        transactions: [
          { description: 'Milk', amount: '15.50' },
        ],
      };

      const item = await enqueueOfflineTransaction(payload, { scope });
      expect(item.id).toBeDefined();
      expect(item.idempotencyKey).toBeDefined();
      expect(item.payload).toMatchObject({ transactions: [{ external_id: item.idempotencyKey }], error_if_duplicate_hash: true });
      expect(item.retryCount).toBe(0);

      const queue = await getOfflineQueue(scope);
      expect(queue).toHaveLength(1);
      expect(queue[0].id).toBe(item.id);
    });

    it('handles multiple splits with indexed external_ids', async () => {
      const payload = {
        transactions: [
          { description: 'Part 1', amount: '10' },
          { description: 'Part 2', amount: '20' },
        ],
      };

      const item = await enqueueOfflineTransaction(payload, { scope });
      expect(item.payload).toMatchObject({
        transactions: [{ external_id: `${item.idempotencyKey}_0` }, { external_id: `${item.idempotencyKey}_1` }],
      });
    });

    it('preserves existing external_id if already specified', async () => {
      const payload = {
        transactions: [
          { description: 'Split', external_id: 'pre-existing-id' },
        ],
      };

      const item = await enqueueOfflineTransaction(payload, { scope });
      expect(item.payload).toMatchObject({ transactions: [{ external_id: 'pre-existing-id' }] });
    });

    it('supports custom options (method, endpoint, maxRetries)', async () => {
      const item = await enqueueOfflineTransaction(
        { amount: '50' },
        {
          scope, endpoint: '/api/v1/custom', method: 'PUT', maxRetries: 3,
        },
      );

      expect(item.endpoint).toBe('/api/v1/custom');
      expect(item.method).toBe('PUT');
      expect(item.maxRetries).toBe(3);
    });

    it('notifies subscribers on enqueue', async () => {
      const listener = jest.fn();
      const unsubscribe = subscribeOfflineQueue(listener, scope);

      await enqueueOfflineTransaction({ amount: '10' }, { scope });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0]).toHaveLength(1);

      unsubscribe();
    });
  });

  describe('removeOfflineTransaction', () => {
    it('removes item by ID and updates storage', async () => {
      const item1 = await enqueueOfflineTransaction({ tx: 1 }, { scope });
      const item2 = await enqueueOfflineTransaction({ tx: 2 }, { scope });

      let queue = await getOfflineQueue(scope);
      expect(queue).toHaveLength(2);

      await removeOfflineTransaction(item1.id, scope);
      queue = await getOfflineQueue(scope);
      expect(queue).toHaveLength(1);
      expect(queue[0].id).toBe(item2.id);
    });
  });

  describe('clearOfflineQueue', () => {
    it('clears all items from the queue', async () => {
      await enqueueOfflineTransaction({ tx: 1 }, { scope });
      await enqueueOfflineTransaction({ tx: 2 }, { scope });

      await clearOfflineQueue(scope);
      const queue = await getOfflineQueue(scope);
      expect(queue).toEqual([]);
    });
  });

  describe('isTransientError', () => {
    it('returns true for network errors with no response status', () => {
      expect(isTransientError(new Error('Network Error'))).toBe(true);
      expect(isTransientError({ code: 'ECONNABORTED' })).toBe(true);
      expect(isTransientError(null)).toBe(true);
    });

    it('returns true for 5xx and 429 status codes', () => {
      expect(isTransientError({ response: { status: 500 } })).toBe(true);
      expect(isTransientError({ response: { status: 503 } })).toBe(true);
      expect(isTransientError({ response: { status: 429 } })).toBe(true);
    });

    it('returns false for 4xx client errors like 400 or 401', () => {
      expect(isTransientError({ response: { status: 400 } })).toBe(false);
      expect(isTransientError({ response: { status: 401 } })).toBe(false);
      expect(isTransientError({ response: { status: 422 } })).toBe(false);
    });
  });

  describe('flushOfflineQueue', () => {
    it('processes items in FIFO order and removes succeeded items', async () => {
      const item1 = await enqueueOfflineTransaction({ description: 'Item 1' }, { scope });
      const item2 = await enqueueOfflineTransaction({ description: 'Item 2' }, { scope });
      expect(item1.id).toBeDefined();
      expect(item2.id).toBeDefined();

      const mockApiDispatch = jest.fn().mockResolvedValue({ data: { id: 100 } });

      const report = await flushOfflineQueue(mockApiDispatch, scope);
      expect(report.total).toBe(2);
      expect(report.succeeded).toBe(2);
      expect(report.failed).toBe(0);
      expect(report.remaining).toBe(0);

      expect(mockApiDispatch).toHaveBeenCalledTimes(2);
      expect(mockApiDispatch.mock.calls[0][0].body.description).toBe('Item 1');
      expect(mockApiDispatch.mock.calls[1][0].body.description).toBe('Item 2');

      const queue = await getOfflineQueue(scope);
      expect(queue).toHaveLength(0);
    });

    it('retains duplicate-hash responses until the remote transaction is verified', async () => {
      await enqueueOfflineTransaction({ description: 'Already created on server' }, { scope });

      const duplicateError = {
        response: {
          status: 422,
          data: { message: 'A transaction with this duplicate_hash already exists.' },
        },
      };

      const mockApiDispatch = jest.fn().mockRejectedValue(duplicateError);

      const report = await flushOfflineQueue(mockApiDispatch, scope);
      expect(report.succeeded).toBe(0);
      expect(report.failed).toBe(1);
      expect(report.remaining).toBe(1);

      const queue = await getOfflineQueue(scope);
      expect(queue).toHaveLength(1);
    });

    it('halts processing and preserves remaining items on transient network error', async () => {
      await enqueueOfflineTransaction({ description: 'First tx' }, { scope });
      await enqueueOfflineTransaction({ description: 'Second tx' }, { scope });

      const networkError = new Error('Network Error');
      const mockApiDispatch = jest.fn().mockRejectedValue(networkError);

      const report = await flushOfflineQueue(mockApiDispatch, scope);
      expect(report.succeeded).toBe(0);
      expect(report.failed).toBe(1);
      expect(report.remaining).toBe(2);
      // It halted after first failure so it didn't attempt the second while offline
      expect(mockApiDispatch).toHaveBeenCalledTimes(1);

      const queue = await getOfflineQueue(scope);
      expect(queue).toHaveLength(2);
      expect(queue[0].retryCount).toBe(1);
      expect(queue[0].lastError).toBe('Network Error');
      expect(queue[1].retryCount).toBe(0);
    });

    it('keeps exhausted items until an explicit retry succeeds', async () => {
      await enqueueOfflineTransaction(
        { description: 'Broken payload' },
        { scope, maxRetries: 1 },
      );

      const permanentError = {
        response: {
          status: 400,
          data: { error: 'Bad Request' },
        },
        message: 'Request failed with status code 400',
      };
      const mockApiDispatch = jest.fn().mockRejectedValue(permanentError);

      const report = await flushOfflineQueue(mockApiDispatch, scope);
      expect(report.failed).toBe(1);
      expect(report.remaining).toBe(1);
      expect(await getOfflineQueue(scope)).toHaveLength(1);
      await flushOfflineQueue(mockApiDispatch, scope);
      expect(mockApiDispatch).toHaveBeenCalledTimes(1);

      mockApiDispatch.mockResolvedValue({ data: { id: 1 } });
      const retried = await flushOfflineQueue(mockApiDispatch, scope, true);
      expect(retried.succeeded).toBe(1);
      expect(retried.remaining).toBe(0);
    });

    it('preserves legacy and foreign records without exposing or syncing them', async () => {
      const legacy = { id: 'unowned', payload: {} };
      await AsyncStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify([legacy]));
      await expect(enqueueOfflineTransaction({}, { scope: ' ' })).rejects.toThrow();
      const listener = jest.fn();
      const unsubscribe = subscribeOfflineQueue(listener, scope);
      await enqueueOfflineTransaction({ amount: '10' }, { scope: other, id: 'same' });
      expect(listener).toHaveBeenCalledWith([]);
      unsubscribe();
      await enqueueOfflineTransaction({ amount: '99' }, { scope, id: 'same' });
      const dispatch = jest.fn();
      await flushOfflineQueue(dispatch, '');
      expect(dispatch).not.toHaveBeenCalled();
      await flushOfflineQueue(dispatch, scope);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0].body.amount).toBe('99');
      await removeOfflineTransaction('same', scope);
      await clearOfflineQueue(scope);
      expect(await getOfflineQueue(other)).toHaveLength(1);
      expect(JSON.parse(await AsyncStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY) || '[]')).toContainEqual(legacy);
    });

    it('serializes concurrent writes and preserves PUT payloads', async () => {
      const payload = { transactions: [{ amount: '40' }] };
      const entries = await Promise.all(Array.from({ length: 10 }, (_, index) => (
        enqueueOfflineTransaction(payload, { scope, method: 'PUT', id: String(index) })
      )));
      expect(await getOfflineQueue(scope)).toEqual(entries);
      expect(entries[0].payload).toEqual(payload);
    });

    it('coalesces concurrent flushes without overwriting a new arrival', async () => {
      await enqueueOfflineTransaction({ tx: 1 }, { scope });
      const dispatch = jest.fn(async () => {
        await enqueueOfflineTransaction({ tx: 2 }, { scope });
      });
      const reports = await Promise.all([flushOfflineQueue(dispatch, scope), flushOfflineQueue(dispatch, scope)]);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(reports[0]).toEqual(reports[1]);
      expect(reports[0].remaining).toBe(1);
      expect(await getOfflineQueue(scope)).toMatchObject([{ payload: { tx: 2 } }]);
    });

    it('waits for a background flush before submitting a newly enqueued item once', async () => {
      await enqueueOfflineTransaction({ tx: 1 }, { scope });
      const dispatch = jest.fn();
      const reports: Array<ReturnType<typeof flushOfflineQueue>> = [];
      await flushOfflineQueue(async () => {
        const item = await enqueueOfflineTransaction({ tx: 2 }, { scope });
        reports.push(flushOfflineQueue(dispatch, scope, false, item.id));
        reports.push(flushOfflineQueue(dispatch, scope, false, item.id));
      }, scope);
      await Promise.all(reports);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0].body.tx).toBe(2);
      expect(await getOfflineQueue(scope)).toEqual([]);
    });

    it('resumes only the failed leg after a checkpoint, including exhausted retries', async () => {
      const item = await enqueueOfflineTransaction({ stage: 'personal' }, { scope, maxRetries: 1 });
      await enqueueOfflineTransaction({ tx: 2 }, { scope });
      const next = { stage: 'household' };
      await flushOfflineQueue(async ({ checkpoint }) => {
        await checkpoint(next);
        expect((await getOfflineQueue(scope))[0].payload).toEqual(next);
        throw new Error('Connection lost');
      }, scope);
      expect((await getOfflineQueue(scope))[0].payload).toEqual(next);
      const dispatch = jest.fn();
      const report = await flushOfflineQueue(dispatch, scope, false, item.id);
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toMatchObject({ body: next, retryCount: 1, idempotencyKey: item.idempotencyKey });
      expect(report.remaining).toBe(1);
    });

    it('does not let a later edit overtake a pending edit to the same transaction', async () => {
      const options = {
        scope, method: 'PUT' as const, endpoint: '/api/v1/transactions/17', maxRetries: 1,
      };
      await enqueueOfflineTransaction({ amount: 10 }, options);
      const newer = await enqueueOfflineTransaction({ amount: 20 }, options);
      await enqueueOfflineTransaction({ amount: 30 }, { ...options, endpoint: '/api/v1/transactions/18' });
      const dispatch = jest.fn().mockRejectedValueOnce({ response: { status: 422 } });
      await flushOfflineQueue(dispatch, scope);
      await flushOfflineQueue(dispatch, scope, false, newer.id);
      expect(dispatch.mock.calls.map(([request]) => request.body.amount)).toEqual([10, 30]);
      await flushOfflineQueue(dispatch, scope, true);
      expect(dispatch.mock.calls.map(([request]) => request.body.amount)).toEqual([10, 30, 10, 20]);
      expect(await getOfflineQueue(scope)).toEqual([]);
    });

    it('rejects conflicting idempotency keys and safely coalesces repeated enqueue requests', async () => {
      const options = { scope, idempotencyKey: 'fixed' };
      const first = await enqueueOfflineTransaction({ tx: 1 }, options);
      expect(await enqueueOfflineTransaction({ tx: 1 }, options)).toEqual(first);
      await expect(enqueueOfflineTransaction({ tx: 2 }, options)).rejects.toThrow();
      expect(await getOfflineQueue(scope)).toEqual([first]);
    });
  });
});
