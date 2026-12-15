/* eslint-disable global-require */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { protectedQueue, protectedState } from '../secure-storage';
import { enqueueOfflineTransaction, getOfflineQueue, OFFLINE_QUEUE_STORAGE_KEY as queue } from '../offline-queue';

jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async (size: number) => new Uint8Array(require('crypto').randomBytes(size)),
}));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
}));

const keys = new Map<string, string>();
const root = 'persist:root';
const state = JSON.stringify({ configuration: JSON.stringify({ useBiometricAuth: true, label: 'Café ☕' }) });
const scope = 'example';
const legacy = JSON.stringify([{ id: 'old', payload: { description: 'private' } }]);

beforeEach(async () => {
  keys.clear();
  await AsyncStorage.clear();
  (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (name) => keys.get(name) ?? null);
  (SecureStore.setItemAsync as jest.Mock).mockImplementation(async (name, key) => keys.set(name, key));
});

it('migrates the existing state and preserves Unicode and biometric preferences', async () => {
  await AsyncStorage.setItem(root, state);
  expect(await protectedState.getItem(root)).toEqual(state);
  const raw = await AsyncStorage.getItem(root);
  expect(raw).toMatch(/^caudal\.v1\./);
  expect(raw).not.toContain('Café');
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(expect.any(String), expect.any(String), { keychainAccessible: 6 });
  await protectedState.setItem(root, state);
  expect(await AsyncStorage.getItem(root)).not.toEqual(raw);
  expect(await protectedState.getItem(root)).toEqual(state);
});

it('encrypts the actual queue, preserving legacy and other profile records', async () => {
  await AsyncStorage.setItem(queue, legacy);
  await enqueueOfflineTransaction({ description: 'Banco A' }, { scope });
  await enqueueOfflineTransaction({ description: 'Banco B' }, { scope: 'other' });
  expect(await AsyncStorage.getItem(queue)).not.toMatch(/Banco|private/);
  expect(await getOfflineQueue(scope)).toHaveLength(1);
  expect(JSON.parse(await protectedQueue.getItem(queue))).toContainEqual(JSON.parse(legacy)[0]);
});

it('retries an interrupted migration without losing the original', async () => {
  await AsyncStorage.setItem(queue, legacy);
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('storage unavailable'));
  await expect(protectedQueue.getItem(queue)).rejects.toThrow();
  expect(await AsyncStorage.getItem(queue)).toEqual(legacy);
  expect(await protectedQueue.getItem(queue)).toEqual(legacy);
  expect(await protectedQueue.getItem(queue)).toEqual(legacy);
});

it('blocks plaintext rollback after migration', async () => {
  await AsyncStorage.setItem(queue, legacy);
  await protectedQueue.getItem(queue);
  await AsyncStorage.setItem(queue, legacy);
  await expect(getOfflineQueue(scope)).rejects.toThrow();
});

it('rejects tampering and never replaces a missing key', async () => {
  await AsyncStorage.setItem(queue, legacy);
  await protectedQueue.getItem(queue);
  const raw = await AsyncStorage.getItem(queue);
  const altered = raw.slice(0, 50) + (raw[50] === 'A' ? 'B' : 'A') + raw.slice(51);
  await AsyncStorage.setItem(queue, altered);
  await expect(enqueueOfflineTransaction({}, { scope })).rejects.toThrow();
  expect(await AsyncStorage.getItem(queue)).toBe(altered);
  keys.clear();
  await AsyncStorage.setItem(queue, raw);
  await expect(getOfflineQueue(scope)).rejects.toThrow();
  expect(keys.size).toBe(0);
});

it('refuses Redux default writes after a failed keychain read', async () => {
  await AsyncStorage.setItem(root, state);
  (SecureStore.getItemAsync as jest.Mock).mockRejectedValueOnce(new Error('locked'));
  await expect(protectedState.getItem(root)).rejects.toThrow();
  await expect(protectedState.setItem(root, '{}')).rejects.toThrow();
  expect(await AsyncStorage.getItem(root)).toBe(state);
});
