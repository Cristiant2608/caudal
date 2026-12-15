import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
} from 'react';
import { AppState, Keyboard } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import translate from '../i18n/locale';

type AppAccess = {
  accessible: boolean;
  canAccess: () => boolean;
  verifyChange: () => Promise<boolean>;
};

export const AppAccessContext = createContext<AppAccess>({
  accessible: false,
  canAccess: () => false,
  verifyChange: async () => false,
});

export const useAppAccess = () => useContext(AppAccessContext);

export default function useAppLock(enabled: boolean) {
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [locked, setLocked] = useState(enabled);
  const [started, setStarted] = useState(!enabled && active);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const generation = useRef(0);
  const verifying = useRef(false);
  const unlocked = useRef(!enabled);
  const lockEnabled = useRef(enabled);
  lockEnabled.current = enabled;

  useEffect(() => {
    if (!lockEnabled.current) unlocked.current = true;
    const update = (state: string) => {
      // iOS becomes inactive while Face ID is prompting. Only a background
      // transition ends the unlocked session and invalidates a pending prompt.
      if (state === 'background') {
        generation.current += 1;
        setAttempted(false);
        unlocked.current = !lockEnabled.current;
        setLocked(lockEnabled.current);
      }
      if (state !== 'active') Keyboard.dismiss();
      setActive(state === 'active');
    };
    const subscription = AppState.addEventListener('change', update);
    update(AppState.currentState);
    return () => {
      generation.current += 1;
      unlocked.current = false;
      subscription.remove();
    };
  }, []);

  const verify = useCallback(async (unlocking: boolean) => {
    if (verifying.current || AppState.currentState !== 'active') return false;
    const { current } = generation;
    verifying.current = true;
    setBusy(true);
    if (unlocking) setAttempted(true);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: translate('authenticate_label'),
        cancelLabel: translate('cancel'),
        biometricsSecurityLevel: 'strong',
      });
      if (!result.success || current !== generation.current) return false;
      if (unlocking) {
        unlocked.current = true;
        setLocked(false);
      }
      return true;
    } catch {
      return false;
    } finally {
      verifying.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (active && locked && !attempted && !busy) verify(true);
  }, [active, locked, attempted, busy, verify]);

  const visible = active && !locked;
  useEffect(() => {
    if (visible) setStarted(true);
  }, [visible]);

  const canAccess = useCallback(() => unlocked.current && AppState.currentState === 'active', []);
  const verifyChange = useCallback(() => (canAccess() ? verify(false) : Promise.resolve(false)), [canAccess, verify]);
  return {
    active,
    started,
    busy,
    visible,
    unlock: () => verify(true),
    access: { accessible: visible, canAccess, verifyChange },
  };
}
