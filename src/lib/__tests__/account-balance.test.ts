import { getAccountDisplayBalance, getAccountNetWorthBalance } from '../account-balance';
import { AccountType } from '../../models/accounts';

describe('getAccountDisplayBalance', () => {
  const assetAccount: AccountType = {
    id: '1',
    type: 'accounts',
    display: true,
    links: { 0: { rel: 'self', uri: '/api/v1/accounts/1' }, self: '/api/v1/accounts/1' },
    attributes: {
      accountNumber: '123',
      accountRole: 'defaultAsset',
      active: true,
      balanceDifference: '0',
      bic: null,
      createdAt: new Date(),
      creditCardType: '',
      currencyCode: 'USD',
      currencyDecimalPlaces: 2,
      currencyId: '1',
      currencySymbol: '$',
      currentBalance: '1500.75',
      currentBalanceDate: new Date(),
      currentDebt: '0',
      iban: '',
      includeNetWorth: true,
      interest: '0',
      interestPeriod: 'monthly',
      liabilityDirection: '',
      liabilityType: '',
      latitude: '',
      longitude: '',
      monthlyPaymentDate: '',
      name: 'Checking Account',
      notes: '',
      openingBalance: '0',
      openingBalanceDate: '',
      order: 1,
      type: 'asset',
      updatedAt: new Date(),
      virtualBalance: '0',
      zoomLevel: null,
    },
  };

  const creditCardAccount: AccountType = {
    ...assetAccount,
    id: '2',
    attributes: {
      ...assetAccount.attributes,
      name: 'Visa Credit Card',
      accountRole: 'ccAsset',
      currentBalance: '750.00',
      virtualBalance: '1000.00',
    },
  };

  test('returns current balance for standard asset accounts regardless of toggle', () => {
    expect(getAccountDisplayBalance(assetAccount, false)).toBe(1500.75);
    expect(getAccountDisplayBalance(assetAccount, true)).toBe(1500.75);
  });

  test('returns standard available balance for credit card when toggle is false', () => {
    expect(getAccountDisplayBalance(creditCardAccount, false)).toBe(750);
  });

  test('calculates running balance (current - virtual) for ccAsset when toggle is true', () => {
    // 750 available on a 1000 limit card means 250 in debt
    expect(getAccountDisplayBalance(creditCardAccount, true)).toBe(-250);
  });

  test('handles credit card with zero balance or paid off', () => {
    const paidOff: AccountType = {
      ...creditCardAccount,
      attributes: {
        ...creditCardAccount.attributes,
        currentBalance: '1000.00',
        virtualBalance: '1000.00',
      },
    };
    expect(getAccountDisplayBalance(paidOff, true)).toBe(0);

    const maxedOut: AccountType = {
      ...creditCardAccount,
      attributes: {
        ...creditCardAccount.attributes,
        currentBalance: '0.00',
        virtualBalance: '1000.00',
      },
    };
    expect(getAccountDisplayBalance(maxedOut, true)).toBe(-1000);
  });

  test('handles missing or undefined virtualBalance gracefully', () => {
    const missingVirtual: AccountType = {
      ...creditCardAccount,
      attributes: {
        ...creditCardAccount.attributes,
        currentBalance: '300.00',
        virtualBalance: '',
      },
    };
    expect(getAccountDisplayBalance(missingVirtual, true)).toBe(300);
  });

  test('handles empty or undefined accounts safely', () => {
    expect(getAccountDisplayBalance(null, true)).toBe(0);
    expect(getAccountDisplayBalance(undefined, false)).toBe(0);
    expect(getAccountDisplayBalance({ attributes: undefined } as unknown as AccountType, true)).toBe(0);
  });

  test('guards against non-numeric or NaN balances without producing NaN', () => {
    const malformed: AccountType = {
      ...creditCardAccount,
      attributes: {
        ...creditCardAccount.attributes,
        currentBalance: 'NaN',
        virtualBalance: 'not-a-number',
      },
    };
    expect(getAccountDisplayBalance(malformed, true)).toBe(0);
    expect(getAccountNetWorthBalance(malformed)).toBe(0);
  });

  test('getAccountNetWorthBalance subtracts virtualBalance for ccAsset so credit limit is never positive cash', () => {
    const colombianCard: AccountType = {
      ...creditCardAccount,
      attributes: {
        ...creditCardAccount.attributes,
        currencyCode: 'COP',
        currentBalance: '1905554',
        virtualBalance: '2000000',
      },
    };
    expect(getAccountDisplayBalance(colombianCard, true)).toBe(-94446);
    expect(getAccountNetWorthBalance(colombianCard)).toBe(-94446);

    const overpaidCard: AccountType = {
      ...colombianCard,
      attributes: {
        ...colombianCard.attributes,
        currentBalance: '2050000',
        virtualBalance: '2000000',
      },
    };
    expect(getAccountNetWorthBalance(overpaidCard)).toBe(50000);

    const noLimitCard: AccountType = {
      ...colombianCard,
      attributes: {
        ...colombianCard.attributes,
        currentBalance: '-94446',
        virtualBalance: '0',
      },
    };
    expect(getAccountNetWorthBalance(noLimitCard)).toBe(-94446);
  });

  test('getAccountNetWorthBalance handles debt and credit liabilities accurately', () => {
    const debtLoan: AccountType = {
      ...assetAccount,
      attributes: {
        ...assetAccount.attributes,
        type: 'liabilities',
        accountRole: '',
        liabilityDirection: 'debt',
        currentBalance: '-350000',
      },
    };
    expect(getAccountNetWorthBalance(debtLoan)).toBe(-350000);

    const creditReceivable: AccountType = {
      ...assetAccount,
      attributes: {
        ...assetAccount.attributes,
        type: 'liabilities',
        accountRole: '',
        liabilityDirection: 'credit',
        currentBalance: '200000',
      },
    };
    expect(getAccountNetWorthBalance(creditReceivable)).toBe(200000);
  });
});
