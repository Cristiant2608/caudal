import { useCallback, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { RootState } from '../store';
import { localNumberFormat } from './common';

export function usePrivateNumberFormat(): (currencyCode: string, value: number | bigint | string) => string;
export function usePrivateNumberFormat(currencyCode: string, value: number | bigint | string): string;
export function usePrivateNumberFormat(currencyCode?: string, value?: number | bigint | string) {
  const hideBalance = useSelector((state: RootState) => state?.configuration?.hideBalance);

  const formatter = useCallback(
    (code: string, val: number | bigint | string) => {
      if (hideBalance) {
        return '••••';
      }
      const numVal = typeof val === 'string' ? parseFloat(val) || 0 : val;
      return localNumberFormat(code, numVal);
    },
    [hideBalance],
  );

  if (currencyCode !== undefined && value !== undefined) {
    if (hideBalance) {
      return '••••';
    }
    const numVal = typeof value === 'string' ? parseFloat(value) || 0 : value;
    return localNumberFormat(currencyCode, numVal);
  }

  return formatter;
}

/**
 * Granular Whisper-Money-style privacy reveal per dashboard card:
 * When global hideBalance is ON, a single card can temporarily reveal its amounts
 * without revealing the rest of the dashboard. Automatically re-hides if global
 * privacy mode is toggled.
 */
export function useBlockPrivateNumberFormat() {
  const hideBalance = useSelector((state: RootState) => Boolean(state?.configuration?.hideBalance));
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!hideBalance) {
      setRevealed(false);
    }
  }, [hideBalance]);

  const effectiveHidden = hideBalance && !revealed;

  const formatAmount = useCallback(
    (code: string, val: number | bigint | string) => {
      if (effectiveHidden) {
        return '••••';
      }
      const numVal = typeof val === 'string' ? parseFloat(val) || 0 : val;
      return localNumberFormat(code, numVal);
    },
    [effectiveHidden],
  );

  const toggleReveal = useCallback(() => {
    setRevealed((prev) => !prev);
  }, []);

  return {
    formatAmount,
    isGloballyHidden: hideBalance,
    isRevealed: revealed,
    effectiveHidden,
    toggleReveal,
  };
}

export default usePrivateNumberFormat;
