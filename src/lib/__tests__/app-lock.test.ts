import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AppState, AppStateStatus } from 'react-native';
import { authenticateAsync } from 'expo-local-authentication';
import useAppLock from '../use-app-lock';

jest.mock('expo-local-authentication', () => ({ authenticateAsync: jest.fn() }));
jest.mock('../../i18n/locale', () => (key: string) => key);

const authenticate = authenticateAsync as jest.Mock;
const originalState = AppState.currentState;
let lock: ReturnType<typeof useAppLock>;
let tree: { unmount(): void };
let change: (state: AppStateStatus) => void;

function Probe({ enabled }: { enabled: boolean }) {
  lock = useAppLock(enabled);
  return null;
}

async function start(enabled = true) {
  await act(async () => {
    tree = renderer.create(React.createElement(Probe, { enabled }));
  });
}

async function transition(state: AppStateStatus) {
  await act(async () => {
    AppState.currentState = state;
    change(state);
  });
}

beforeEach(() => {
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, callback) => {
    change = callback as typeof change;
    return { remove: jest.fn() };
  });
  authenticate.mockReset().mockResolvedValue({ success: true });
});

afterEach(() => {
  act(() => tree?.unmount());
  AppState.currentState = originalState;
  jest.restoreAllMocks();
});

it('keeps routes unmounted on cold start after cancellation or an exception until explicit retry', async () => {
  authenticate.mockResolvedValueOnce({ success: false }).mockRejectedValueOnce(new Error('Unavailable'));
  await start();
  expect(lock.started).toBe(false);
  expect(lock.access.canAccess()).toBe(false);
  await transition('inactive');
  await transition('active');
  expect(authenticate).toHaveBeenCalledTimes(1);
  await act(async () => { await lock.unlock(); });
  expect(lock.started).toBe(false);
  await act(async () => { await lock.unlock(); });
  expect(lock.started).toBe(true);
  expect(lock.access.canAccess()).toBe(true);
});

it('covers inactive screens, blocks shortcut claims, then requires a new unlock after background', async () => {
  await start();
  const { canAccess } = lock.access;
  await transition('inactive');
  expect(lock.visible).toBe(false);
  expect(canAccess()).toBe(false);
  await transition('active');
  expect(lock.visible).toBe(true);
  expect(authenticate).toHaveBeenCalledTimes(1);
  await transition('background');
  authenticate.mockResolvedValueOnce({ success: false });
  await transition('active');
  expect(authenticate).toHaveBeenCalledTimes(2);
  expect(lock.started).toBe(true);
  expect(lock.visible).toBe(false);
  expect(canAccess()).toBe(false);
  await act(async () => { await lock.unlock(); });
  expect(canAccess()).toBe(true);
});

it('does not prompt when biometrics are disabled but still hides the screen', async () => {
  await start(false);
  await transition('inactive');
  expect(lock.visible).toBe(false);
  await transition('background');
  await transition('active');
  expect(lock.visible).toBe(true);
  expect(authenticate).not.toHaveBeenCalled();
});

it('rejects late success from an earlier session and cannot double prompt', async () => {
  let resolve: (value: { success: boolean }) => void;
  authenticate.mockReturnValueOnce(new Promise((finish) => { resolve = finish; }))
    .mockResolvedValueOnce({ success: false });
  await start();
  await lock.unlock();
  expect(authenticate).toHaveBeenCalledTimes(1);
  await transition('background');
  await transition('active');
  await act(async () => { resolve({ success: true }); });
  expect(lock.visible).toBe(false);
  expect(lock.started).toBe(false);
  expect(authenticate).toHaveBeenCalledTimes(2);
});

it('does not allow a delayed authorization to disable the lock after backgrounding', async () => {
  await start();
  let resolve: (value: { success: boolean }) => void;
  authenticate.mockReturnValueOnce(new Promise((finish) => { resolve = finish; }));
  let verification: Promise<boolean>;
  act(() => { verification = lock.access.verifyChange(); });
  await transition('background');
  await act(async () => { resolve({ success: true }); });
  await expect(verification).resolves.toBe(false);
  expect(lock.visible).toBe(false);
});

it('waits for active status when launched by a background action', async () => {
  AppState.currentState = 'background';
  await start();
  expect(authenticate).not.toHaveBeenCalled();
  expect(lock.started).toBe(false);
  await transition('active');
  expect(lock.started).toBe(true);
});
