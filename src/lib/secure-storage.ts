import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { xchacha20poly1305 } from '@noble/ciphers/chacha';
import { fromByteArray, toByteArray } from 'base64-js';

const PREFIX = 'caudal.v1.';
const ROOT = 'persist:root';
const QUEUE = '@caudal_offline_transaction_queue';
const listeners = new Set<() => void>();
let failed = false;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useStorageFailure() {
  return useSyncExternalStore(subscribe, () => failed, () => failed);
}

function validate(name: string, value: string) {
  const parsed = JSON.parse(value);
  if (name === QUEUE) {
    if (!Array.isArray(parsed) || parsed.some((item) => !item || typeof item !== 'object')) {
      throw new Error('Invalid offline queue');
    }
  } else {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid state');
    // redux-persist decodes every slice separately. Verify before allowing any writes.
    Object.values(parsed).forEach((slice) => {
      if (typeof slice !== 'string') throw new Error('Invalid slice');
      JSON.parse(slice);
    });
  }
}

function encryptedStore(name: string, keyName: string) {
  const aad = new TextEncoder().encode(PREFIX + name);
  let tail = Promise.resolve();
  let ready = false;

  function run<T>(operation: () => Promise<T>): Promise<T> {
    const pending = tail.then(async () => {
      if (failed && name === ROOT) throw new Error('Storage locked');
      try {
        return await operation();
      } catch {
        // redux-persist normally rehydrates defaults after a read error and writes them back.
        if (name === ROOT) {
          failed = true;
          listeners.forEach((notify) => notify());
        }
        throw new Error('Protected storage unavailable');
      }
    });
    tail = pending.then(() => {}, () => {});
    return pending;
  }

  async function saveKey(secret: string) {
    await SecureStore.setItemAsync(keyName, secret, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }

  async function seal(raw: string, existing: string | null) {
    const key = existing?.replace(/^pending:/, '') || fromByteArray(await getRandomBytesAsync(32));
    // A pending key permits retrying an interrupted migration of the original plaintext.
    if (!existing) await saveKey(`pending:${key}`);
    const nonce = await getRandomBytesAsync(24);
    const cipher = xchacha20poly1305(toByteArray(key), nonce, aad);
    const ciphertext = cipher.encrypt(new TextEncoder().encode(raw));
    await AsyncStorage.setItem(name, PREFIX + fromByteArray(nonce) + fromByteArray(ciphertext));
    if (existing !== key) await saveKey(key);
  }

  return {
    getItem: (storageKey: string) => run(async () => {
      if (storageKey !== name) throw new Error('Wrong store');
      const raw = await AsyncStorage.getItem(name);
      const key = await SecureStore.getItemAsync(keyName);
      let result = raw;
      if (raw !== null && raw.startsWith(PREFIX)) {
        if (!key) throw new Error('Missing key');
        const secret = key.replace(/^pending:/, '');
        const bytes = toByteArray(raw.slice(PREFIX.length));
        const cipher = xchacha20poly1305(toByteArray(secret), bytes.subarray(0, 24), aad);
        result = new TextDecoder().decode(cipher.decrypt(bytes.subarray(24)));
        validate(name, result);
        if (secret !== key) await saveKey(secret);
      } else if (raw !== null) {
        if (key && !key.startsWith('pending:')) throw new Error('Unexpected plaintext');
        validate(name, raw);
        await seal(raw, key);
      }
      ready = true;
      return result;
    }),
    setItem: (storageKey: string, value: string) => run(async () => {
      if (!ready || storageKey !== name) throw new Error('Read required');
      const key = await SecureStore.getItemAsync(keyName);
      if (!key && (await AsyncStorage.getItem(name)) !== null) throw new Error('Missing key');
      await seal(value, key);
    }),
    removeItem: (storageKey: string) => run(async () => {
      if (!ready || storageKey !== name) throw new Error('Read required');
      await AsyncStorage.removeItem(name);
    }),
  };
}

export const protectedQueue = encryptedStore(QUEUE, 'caudal.storage.queue.v1');
export const protectedState = encryptedStore(ROOT, 'caudal.storage.root.v1');
