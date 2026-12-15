import type { TransactionSplitType, TransactionType } from '../../models/transactions';
import {
  absoluteAmount,
  compareMoneyToZero,
  fetchPaginatedWithCap,
  formatCurrencyAmount,
  formatGroupedCurrencyTotals,
  getAccountClosingBalancesByDay,
  getMovementNetTotals,
  getMovementRowTotals,
  getSavingsGoalsTotalsByCurrency,
  normalizeCurrencyCode,
  parseExactAmount,
  summarizeUncategorizedWithdrawals,
} from '../movement-totals';

function makeSplit(overrides: Partial<TransactionSplitType> = {}): TransactionSplitType {
  return {
    description: 'Sample',
    amount: '100',
    type: 'withdrawal',
    categoryId: '',
    categoryName: '',
    budgetId: '',
    budgetName: '',
    currencyCode: 'COP',
    currencySymbol: '$',
    date: '2026-12-10T10:00:00-05:00',
    sourceName: 'Checking',
    sourceId: 1,
    destinationName: 'Tiendas D1',
    destinationId: 99,
    tags: [],
    notes: '',
    foreignAmount: '',
    foreignCurrencyId: '',
    foreignCurrencyCode: '',
    ...overrides,
  };
}

function makeGroup(id: string, splits: TransactionSplitType[]): TransactionType {
  return {
    id,
    type: 'transactions',
    attributes: {
      groupTitle: '',
      transactions: splits,
      user: '1',
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
    },
  };
}

describe('movement-totals primitives', () => {
  test('normalizeCurrencyCode validates 3-letter ISO codes', () => {
    expect(normalizeCurrencyCode(' cop ')).toBe('COP');
    expect(normalizeCurrencyCode('usd')).toBe('USD');
    expect(normalizeCurrencyCode('')).toBe('');
    expect(normalizeCurrencyCode('US')).toBe('');
    expect(normalizeCurrencyCode('COP1')).toBe('');
    expect(normalizeCurrencyCode(undefined)).toBe('');
  });

  test('parseExactAmount, absoluteAmount and compareMoneyToZero avoid float drift', () => {
    expect(parseExactAmount(' 120.500 ')).toBe('120.5');
    expect(parseExactAmount(-42.25)).toBe('-42.25');
    expect(parseExactAmount('NaN')).toBe('');
    expect(parseExactAmount(Number.POSITIVE_INFINITY)).toBe('');
    expect(absoluteAmount('-99.90')).toBe('99.9');
    expect(compareMoneyToZero('-0.01')).toBe(-1);
    expect(compareMoneyToZero('0.00')).toBe(0);
    expect(compareMoneyToZero('0.0001')).toBe(1);
  });
});

describe('multi-currency movement totals', () => {
  test('getMovementNetTotals groups COP and USD separately without mixing and ignores transfers', () => {
    const groups = [
      makeGroup('1', [makeSplit({ type: 'withdrawal', amount: '640000', currencyCode: 'COP' })]),
      makeGroup('2', [makeSplit({ type: 'withdrawal', amount: '12.50', currencyCode: 'USD' })]),
      makeGroup('3', [makeSplit({ type: 'deposit', amount: '100000', currencyCode: 'COP' })]),
      makeGroup('4', [makeSplit({ type: 'transfer', amount: '500000', currencyCode: 'COP' })]),
      // Duplicate group id should be ignored
      makeGroup('2', [makeSplit({ type: 'withdrawal', amount: '12.50', currencyCode: 'USD' })]),
    ];

    expect(getMovementNetTotals(groups)).toEqual([
      { currencyCode: 'COP', amount: '-540000' },
      { currencyCode: 'USD', amount: '-12.5' },
    ]);
  });

  test('getMovementNetTotals isolates COP, USD, and EUR and ignores self-transfers', () => {
    const groups = [
      makeGroup('e1', [makeSplit({ type: 'withdrawal', amount: '50', currencyCode: 'EUR' })]),
      makeGroup('e2', [makeSplit({ type: 'deposit', amount: '200', currencyCode: 'USD' })]),
      makeGroup('e3', [makeSplit({ type: 'withdrawal', amount: '100000', currencyCode: 'COP' })]),
      makeGroup('e4', [makeSplit({
        type: 'transfer', sourceId: 1, destinationId: 2, amount: '999999', currencyCode: 'COP',
      })]),
      makeGroup('e5', [makeSplit({
        type: 'transfer', sourceId: 1, destinationId: 1, amount: '50000', currencyCode: 'COP',
      })]),
    ];

    expect(getMovementNetTotals(groups)).toEqual([
      { currencyCode: 'COP', amount: '-100000' },
      { currencyCode: 'EUR', amount: '-50' },
      { currencyCode: 'USD', amount: '200' },
    ]);

    const account = { id: '1', name: 'Checking', currencyCode: 'COP' };
    // Self-transfer (sourceId === destinationId) nets to 0, only e3 (-100000) and e4 (-999999) apply
    expect(getMovementNetTotals(groups, account)).toEqual([
      { currencyCode: 'COP', amount: '-1099999' },
    ]);
  });

  test('getMovementNetTotals scopes to selected account including transfers and foreign currency', () => {
    const account = { id: '1', name: 'Checking', currencyCode: 'COP' };
    const groups = [
      // Withdrawal from Checking in COP
      makeGroup('1', [makeSplit({
        type: 'withdrawal', sourceId: 1, sourceName: 'Checking', destinationId: 99, amount: '50000', currencyCode: 'COP',
      })]),
      // Transfer INTO Checking from Savings
      makeGroup('2', [makeSplit({
        type: 'transfer', sourceId: 2, sourceName: 'Savings', destinationId: 1, destinationName: 'Checking', amount: '200000', currencyCode: 'COP',
      })]),
      // Foreign USD purchase charged in COP via foreignAmount
      makeGroup('3', [makeSplit({
        type: 'withdrawal',
        sourceId: 1,
        sourceName: 'Checking',
        destinationId: 99,
        amount: '10',
        currencyCode: 'USD',
        foreignAmount: '42000',
        foreignCurrencyCode: 'COP',
      })]),
      // Unrelated account from substring match (e.g. "Checking Card")
      makeGroup('4', [makeSplit({
        type: 'withdrawal', sourceId: 5, sourceName: 'Checking Card', destinationId: 99, amount: '999999', currencyCode: 'COP',
      })]),
    ];

    expect(getMovementNetTotals(groups, account)).toEqual([
      { currencyCode: 'COP', amount: '108000' },
    ]);
  });

  test('getMovementRowTotals separates currencies and types in split transactions', () => {
    const splits = [
      makeSplit({ type: 'withdrawal', amount: '10.10', currencyCode: 'USD' }),
      makeSplit({ type: 'withdrawal', amount: '2.20', currencyCode: 'USD' }),
      makeSplit({ type: 'withdrawal', amount: '50000', currencyCode: 'COP' }),
    ];

    expect(getMovementRowTotals(splits)).toEqual([
      { currencyCode: 'USD', type: 'withdrawal', amount: '12.3' },
      { currencyCode: 'COP', type: 'withdrawal', amount: '50000' },
    ]);
  });

  test('formatCurrencyAmount and formatGroupedCurrencyTotals preserve privacy and never double-prefix', () => {
    const mockFormat = (code: string, amt: string) => {
      if (code === 'USD') return `$${amt}`;
      return `${code} ${amt}`;
    };
    const hiddenFormat = () => '••••';

    expect(formatCurrencyAmount('-12.5', 'USD', mockFormat, { showCurrencyCode: true, prefix: '-' }))
      .toBe('-$12.5 USD');
    expect(formatCurrencyAmount('640000', 'COP', mockFormat, { showCurrencyCode: true, prefix: '' }))
      .toBe('COP 640000');
    expect(formatGroupedCurrencyTotals([
      { currencyCode: 'COP', amount: '640000' },
      { currencyCode: 'USD', amount: '12' },
    ], mockFormat)).toBe('COP 640000 · $12 USD');
    expect(formatGroupedCurrencyTotals([
      { currencyCode: 'COP', amount: '640000' },
      { currencyCode: 'USD', amount: '12' },
    ], hiddenFormat)).toBe('••••');
  });
});

describe('historical running balance (getAccountClosingBalancesByDay)', () => {
  const account = {
    id: '1',
    name: 'Checking',
    currencyCode: 'COP',
    currentBalance: '1000000',
    currentBalanceDate: '2026-12-31',
  };

  const validTransactions = [
    makeGroup('t1', [makeSplit({
      date: '2026-12-10T14:00:00-05:00',
      type: 'withdrawal',
      sourceId: 1,
      sourceName: 'Checking',
      destinationId: 99,
      amount: '50000',
      currencyCode: 'COP',
    })]),
    makeGroup('t2', [makeSplit({
      date: '2026-12-08T09:00:00-05:00',
      type: 'deposit',
      sourceId: 88,
      sourceName: 'Employer',
      destinationId: 1,
      destinationName: 'Checking',
      amount: '200000',
      currencyCode: 'COP',
    })]),
    makeGroup('t3', [makeSplit({
      date: '2026-12-05T11:00:00-05:00',
      type: 'withdrawal',
      sourceId: 1,
      sourceName: 'Checking',
      destinationId: 99,
      amount: '30000',
      currencyCode: 'COP',
    })]),
    // Unrelated account on Dec 09 should be ignored and not get a balance entry
    makeGroup('t4', [makeSplit({
      date: '2026-12-09T11:00:00-05:00',
      type: 'withdrawal',
      sourceId: 5,
      sourceName: 'Checking Card',
      destinationId: 99,
      amount: '80000',
      currencyCode: 'COP',
    })]),
  ];

  test('computes exact daily closing balances backwards when unfiltered, complete and anchored', () => {
    const map = getAccountClosingBalancesByDay({
      transactions: validTransactions,
      account,
      startDate: '2026-12-01',
      today: '2026-12-10',
    });

    expect(map.get('2026-12-10')).toBe('1000000');
    expect(map.get('2026-12-08')).toBe('1050000');
    expect(map.get('2026-12-05')).toBe('850000');
    expect(map.has('2026-12-09')).toBe(false);
  });

  test('hides running balance when view is filtered, paginated, mutated, or past-period without current anchor', () => {
    expect(getAccountClosingBalancesByDay({
      transactions: validTransactions, account, hasSearch: true, today: '2026-12-10',
    }).size).toBe(0);

    expect(getAccountClosingBalancesByDay({
      transactions: validTransactions, account, hasTypeFilter: true, today: '2026-12-10',
    }).size).toBe(0);

    expect(getAccountClosingBalancesByDay({
      transactions: validTransactions, account, hasCurrencyFilter: true, today: '2026-12-10',
    }).size).toBe(0);

    expect(getAccountClosingBalancesByDay({
      transactions: validTransactions, account, hasMoreTransactions: true, today: '2026-12-10',
    }).size).toBe(0);

    expect(getAccountClosingBalancesByDay({
      transactions: validTransactions, account, hasLocalMutations: true, today: '2026-12-10',
    }).size).toBe(0);

    // Viewing a past period (anchorDate < today)
    expect(getAccountClosingBalancesByDay({
      transactions: validTransactions,
      account: { ...account, currentBalanceDate: '2026-11-30' },
      today: '2026-12-10',
    }).size).toBe(0);

    // Transaction after anchorDate
    expect(getAccountClosingBalancesByDay({
      transactions: [
        ...validTransactions,
        makeGroup('t-future', [makeSplit({
          date: '2027-01-02T10:00:00-05:00',
          sourceId: 1,
          sourceName: 'Checking',
          amount: '10000',
        })]),
      ],
      account,
      today: '2026-12-10',
    }).size).toBe(0);

    // Unresolvable foreign currency split on selected account
    expect(getAccountClosingBalancesByDay({
      transactions: [
        makeGroup('t-bad-fx', [makeSplit({
          date: '2026-12-10T10:00:00-05:00',
          sourceId: 1,
          sourceName: 'Checking',
          amount: '15',
          currencyCode: 'USD',
          foreignAmount: '',
          foreignCurrencyCode: '',
        })]),
      ],
      account,
      today: '2026-12-10',
    }).size).toBe(0);
  });

  test('reconciles ccAsset closing balances from true debt (currentBalance - virtualBalance) and handles zero anchor & same-day splits', () => {
    const ccAccount = {
      id: '10',
      name: 'Credit Card',
      currencyCode: 'COP',
      accountRole: 'ccAsset',
      currentBalance: '1905554',
      virtualBalance: '2000000',
      currentBalanceDate: '2026-12-31',
    };

    const ccTransactions = [
      // Two splits on Dec 10: -50,000 purchase and +10,000 refund => net -40,000
      makeGroup('cc1', [makeSplit({
        date: '2026-12-10T18:00:00-05:00',
        type: 'withdrawal',
        sourceId: 10,
        sourceName: 'Credit Card',
        destinationId: 99,
        amount: '50000',
        currencyCode: 'COP',
      })]),
      makeGroup('cc2', [makeSplit({
        date: '2026-12-10T12:00:00-05:00',
        type: 'deposit',
        sourceId: 99,
        sourceName: 'Merchant Refund',
        destinationId: 10,
        destinationName: 'Credit Card',
        amount: '10000',
        currencyCode: 'COP',
      })]),
      // Dec 08 payment transfer INTO card from Checking (+100,000)
      makeGroup('cc3', [makeSplit({
        date: '2026-12-08T09:00:00-05:00',
        type: 'transfer',
        sourceId: 1,
        sourceName: 'Checking',
        destinationId: 10,
        destinationName: 'Credit Card',
        amount: '100000',
        currencyCode: 'COP',
      })]),
    ];

    const map = getAccountClosingBalancesByDay({
      transactions: ccTransactions,
      account: ccAccount,
      startDate: '2026-12-01',
      today: '2026-12-10',
    });

    // End of Dec 10 true balance = 1,905,554 - 2,000,000 = -94,446
    expect(map.get('2026-12-10')).toBe('-94446');
    // End of Dec 08 (before Dec 10 net -40,000) = -94,446 - (-40,000) = -54,446
    expect(map.get('2026-12-08')).toBe('-54446');

    // Zero anchor balance works properly (truthy '0')
    const zeroAnchorMap = getAccountClosingBalancesByDay({
      transactions: [
        makeGroup('z1', [makeSplit({
          date: '2026-12-10T10:00:00-05:00',
          type: 'withdrawal',
          sourceId: 1,
          sourceName: 'Checking',
          amount: '25000',
          currencyCode: 'COP',
        })]),
        makeGroup('z2', [makeSplit({
          date: '2026-12-09T10:00:00-05:00',
          type: 'deposit',
          sourceId: 88,
          destinationId: 1,
          destinationName: 'Checking',
          amount: '25000',
          currencyCode: 'COP',
        })]),
      ],
      account: { ...account, currentBalance: '0' },
      today: '2026-12-10',
    });
    expect(zeroAnchorMap.get('2026-12-10')).toBe('0');
    expect(zeroAnchorMap.get('2026-12-09')).toBe('25000');
  });
});

describe('savings goals multi-currency totals', () => {
  test('getSavingsGoalsTotalsByCurrency groups goals per currency and never mixes COP + USD', () => {
    const totals = getSavingsGoalsTotalsByCurrency([
      {
        attributes: {
          active: true, currencyCode: 'COP', currentAmount: 1000000, targetAmount: 2000000,
        },
      },
      {
        attributes: {
          active: true, currencyCode: 'COP', currentAmount: 500000, targetAmount: 1000000,
        },
      },
      {
        attributes: {
          active: true, currencyCode: 'USD', currentAmount: 250, targetAmount: 500,
        },
      },
      {
        attributes: {
          active: false, currencyCode: 'USD', currentAmount: 999, targetAmount: 1000,
        },
      },
      {
        attributes: {
          active: true, currencyCode: '', currentAmount: 100, targetAmount: 200,
        },
      },
    ]);

    expect(totals).toEqual([
      {
        currencyCode: 'COP', saved: '1500000', target: '3000000', percent: 50,
      },
      {
        currencyCode: 'USD', saved: '250', target: '500', percent: 50,
      },
    ]);
  });
});

describe('paginated fetching & uncategorized withdrawals summary', () => {
  test('fetchPaginatedWithCap fetches all pages beyond 50 items and handles 0-page empty responses', async () => {
    const load = jest.fn(async (page: number) => ({
      data: Array.from({ length: 40 }, (_, i) => ({ id: `${page}-${i}` })),
      meta: { pagination: { totalPages: 3, total: 120 } },
    }));

    const result = await fetchPaginatedWithCap(load, { maxPages: 10, pageSize: 40 });
    expect(result.items).toHaveLength(120);
    expect(result.totalCount).toBe(120);
    expect(result.capped).toBe(false);
    expect(result.pagesFetched).toBe(3);
    expect(load).toHaveBeenCalledTimes(3);

    const empty = await fetchPaginatedWithCap(async () => ({
      data: [],
      meta: { pagination: { total_pages: 0, total: 0 } },
    }));
    expect(empty).toEqual({
      items: [], totalCount: 0, capped: false, pagesFetched: 1,
    });
  });

  test('fetchPaginatedWithCap sets capped=true when totalPages exceeds maxPages or pagination meta is missing on a full page', async () => {
    const cappedResult = await fetchPaginatedWithCap(async (page: number) => ({
      data: Array.from({ length: 50 }, (_, i) => `${page}-${i}`),
      meta: { pagination: { total_pages: 5, total: 250 } },
    }), { maxPages: 2, pageSize: 50 });

    expect(cappedResult.items).toHaveLength(100);
    expect(cappedResult.capped).toBe(true);
    expect(cappedResult.pagesFetched).toBe(2);

    const noMetaFull = await fetchPaginatedWithCap(async () => ({
      data: Array.from({ length: 50 }, (_, i) => i),
    }), { pageSize: 50 });
    expect(noMetaFull.capped).toBe(true);

    const noMetaPartial = await fetchPaginatedWithCap(async () => ({
      data: Array.from({ length: 12 }, (_, i) => i),
    }), { pageSize: 50 });
    expect(noMetaPartial.capped).toBe(false);
  });

  test('summarizeUncategorizedWithdrawals counts uncategorized withdrawal splits and groups totals per currency', () => {
    const groups = [
      makeGroup('1', [
        makeSplit({
          type: 'withdrawal', amount: '45000', currencyCode: 'COP', categoryName: '',
        }),
        makeSplit({
          type: 'withdrawal', amount: '15000', currencyCode: 'COP', categoryName: 'Comida',
        }),
      ]),
      makeGroup('2', [
        makeSplit({
          type: 'withdrawal', amount: '12.50', currencyCode: 'USD', categoryName: '',
        }),
      ]),
      makeGroup('3', [
        makeSplit({
          type: 'deposit', amount: '100', currencyCode: 'USD', categoryName: '',
        }),
      ]),
      makeGroup('1', [
        makeSplit({
          type: 'withdrawal', amount: '45000', currencyCode: 'COP', categoryName: '',
        }),
      ]),
    ];

    expect(summarizeUncategorizedWithdrawals(groups, true)).toEqual({
      count: 2,
      capped: true,
      totalsByCurrency: [
        { currencyCode: 'COP', amount: '45000' },
        { currencyCode: 'USD', amount: '12.5' },
      ],
    });
  });
});
