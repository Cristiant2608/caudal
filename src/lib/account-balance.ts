import { AccountType } from '../models/accounts';

function parseSafeBalance(raw: string | number | null | undefined): number {
  const parsed = typeof raw === 'number' ? raw : parseFloat(raw || '0');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getAccountDisplayBalance(
  account: Partial<AccountType> | null | undefined,
  useCreditCardRunningBalance = false,
): number {
  const currentBalance = parseSafeBalance(account?.attributes?.currentBalance);
  if (useCreditCardRunningBalance && account?.attributes?.accountRole === 'ccAsset') {
    const virtualBalance = parseSafeBalance(account?.attributes?.virtualBalance);
    return virtualBalance > 0 ? currentBalance - virtualBalance : currentBalance;
  }
  return currentBalance;
}

/**
 * Computes the true Net Worth contribution of an account.
 * For Firefly III `ccAsset` accounts with a positive `virtualBalance` (credit limit),
 * subtracts `virtualBalance` so the credit limit is never counted as positive cash.
 */
export function getAccountNetWorthBalance(
  account: Partial<AccountType> | null | undefined,
): number {
  const attrs = account?.attributes;
  if (!attrs) return 0;

  const currentBalance = parseSafeBalance(attrs.currentBalance);
  const role = attrs.accountRole;
  const type = (attrs.type || '').toLowerCase();

  if (role === 'ccAsset') {
    const virtualBalance = parseSafeBalance(attrs.virtualBalance);
    return virtualBalance > 0 ? currentBalance - virtualBalance : currentBalance;
  }

  if (type === 'liability' || type === 'liabilities' || role === 'creditCard') {
    if ((attrs.liabilityDirection || '').toLowerCase() === 'credit') {
      return Math.abs(currentBalance);
    }
    return -Math.abs(currentBalance);
  }

  return currentBalance;
}

export default getAccountDisplayBalance;
