import {
  buildDuplicatePairKey,
  buildReconcileTransactionPayload,
  computeDescriptionSimilarity,
  detectDuplicateCandidates,
  DISMISSED_DUPLICATES_STORAGE_KEY,
  filterUnreconciledTransactions,
  KeyValueStorage,
  loadDismissedDuplicatePairs,
  normalizeMerchantText,
  ReconciliationSplitInput,
  ReconciliationTransactionInput,
  saveDismissedDuplicatePair,
} from '../reconciliation';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

function makeSplit(overrides: Partial<ReconciliationSplitInput> = {}): ReconciliationSplitInput {
  return {
    transactionJournalId: '1001',
    type: 'withdrawal',
    description: 'Coffee Shop Downtown',
    amount: '12.50',
    currencyCode: 'USD',
    currencySymbol: '$',
    date: '2026-04-10T10:00:00Z',
    sourceId: '10',
    sourceName: 'Primary Checking',
    destinationId: '200',
    destinationName: 'Coffee Shop',
    categoryName: '',
    tags: [],
    reconciled: false,
    notes: '',
    ...overrides,
  };
}

function makeTx(
  id: string,
  splitOverrides: Partial<ReconciliationSplitInput> = {},
  extraSplits: ReconciliationSplitInput[] = [],
): ReconciliationTransactionInput {
  const primary = makeSplit({
    transactionJournalId: `${id}0`,
    ...splitOverrides,
  });
  return {
    id,
    type: 'transactions',
    attributes: {
      groupTitle: '',
      createdAt: String(primary.date || '2026-04-10T10:00:00Z'),
      updatedAt: String(primary.date || '2026-04-10T10:00:00Z'),
      transactions: [primary, ...extraSplits],
    },
  };
}

function createMemoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    async getItem(key: string): Promise<string | null> {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    async setItem(key: string, value: string): Promise<void> {
      store.set(key, value);
    },
  };
}

describe('normalizeMerchantText', () => {
  it('lowercases, removes accents, strips punctuation, and removes noise tokens', () => {
    expect(normalizeMerchantText('COMPRA POS #4921 — Café Central S.A.S. (VISA)')).toBe('cafe central');
    expect(normalizeMerchantText('Payment: Electric Utility Online Ref 8821')).toBe('electric utility');
  });

  it('returns an empty string for blank or noise-only inputs', () => {
    expect(normalizeMerchantText('')).toBe('');
    expect(normalizeMerchantText('   ')).toBe('');
    expect(normalizeMerchantText('POS VISA 12345')).toBe('');
  });
});

describe('computeDescriptionSimilarity', () => {
  it('returns 1 for equivalent normalized descriptions', () => {
    expect(computeDescriptionSimilarity('POS Coffee Shop #102', 'coffee shop')).toBe(1);
    expect(computeDescriptionSimilarity('Súpermarket Express', 'Supermarket Express')).toBe(1);
  });

  it('adds a substring bonus for partial merchant names', () => {
    const score = computeDescriptionSimilarity('Supermarket', 'Supermarket Central North');
    expect(score).toBeGreaterThanOrEqual(0.5);
    expect(score).toBeLessThanOrEqual(1);
  });

  it('returns 0 for disjoint or empty descriptions', () => {
    expect(computeDescriptionSimilarity('Coffee Shop', 'Electric Utility')).toBe(0);
    expect(computeDescriptionSimilarity('', 'Coffee Shop')).toBe(0);
    expect(computeDescriptionSimilarity('POS 9999', 'Coffee Shop')).toBe(0);
  });
});

describe('detectDuplicateCandidates', () => {
  it('flags high-confidence duplicate pairs with same currency, type, account, and similar description', () => {
    const txA = makeTx('101', {
      description: 'Coffee Shop Downtown',
      amount: '15.00',
      date: '2026-04-10T09:15:00Z',
      categoryName: 'Dining',
    });
    const txB = makeTx('102', {
      description: 'POS Coffee Shop #042',
      amount: '15.00',
      date: '2026-04-10T11:30:00Z',
      categoryName: '',
    });

    const candidates = detectDuplicateCandidates([txA, txB]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].pairKey).toBe(buildDuplicatePairKey('101', '102'));
    expect(candidates[0].primary.id).toBe('101');
    expect(candidates[0].duplicate.id).toBe('102');
    expect(candidates[0].confidence).toBe('high');
    expect(candidates[0].reasons).toEqual(
      expect.arrayContaining(['Mismo importe', 'Mismo día', 'Misma cuenta']),
    );
  });

  it('does not pair transactions across different currencies or different types', () => {
    const usdTx = makeTx('201', { currencyCode: 'USD', type: 'withdrawal', amount: '50.00' });
    const eurTx = makeTx('202', { currencyCode: 'EUR', type: 'withdrawal', amount: '50.00' });
    const depositTx = makeTx('203', { currencyCode: 'USD', type: 'deposit', amount: '50.00' });
    const transferTx = makeTx('204', { currencyCode: 'USD', type: 'transfer', amount: '50.00' });

    const candidates = detectDuplicateCandidates([usdTx, eurTx, depositTx, transferTx]);
    expect(candidates).toEqual([]);
  });

  it('enforces amount tolerance and maxDaysApart thresholds', () => {
    const base = makeTx('301', { amount: '100.00', date: '2026-04-10T10:00:00Z' });
    const withinTol = makeTx('302', { amount: '100.01', date: '2026-04-12T09:00:00Z' });
    const overTol = makeTx('303', { amount: '100.05', date: '2026-04-10T12:00:00Z' });
    const tooLate = makeTx('304', { amount: '100.00', date: '2026-04-15T10:00:00Z' });

    const candidates = detectDuplicateCandidates([base, withinTol, overTol, tooLate]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].pairKey).toBe('301:302');
  });

  it('flags medium-confidence duplicates when description matches across different accounts', () => {
    const txA = makeTx('401', {
      description: 'Electric Utility Monthly Bill',
      amount: '82.40',
      sourceId: '10',
      sourceName: 'Primary Checking',
      destinationId: '301',
      destinationName: 'Utility Provider A',
      date: '2026-04-10T10:00:00Z',
    });
    const txB = makeTx('402', {
      description: 'Electric Utility Monthly Bill',
      amount: '82.40',
      sourceId: '20',
      sourceName: 'Credit Card',
      destinationId: '302',
      destinationName: 'Utility Provider B',
      date: '2026-04-12T08:00:00Z',
    });

    const candidates = detectDuplicateCandidates([txA, txB]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].confidence).toBe('medium');
    expect(candidates[0].similarity).toBe(1);
  });

  it('excludes pairs present in dismissedPairKeys', () => {
    const txA = makeTx('501', { amount: '24.00' });
    const txB = makeTx('502', { amount: '24.00' });

    const pairKey = buildDuplicatePairKey('502', '501');
    const candidates = detectDuplicateCandidates([txA, txB], {
      dismissedPairKeys: [pairKey],
    });

    expect(candidates).toEqual([]);
  });

  it('prefers keeping reconciled transactions as primary and sorts high confidence first', () => {
    const unreconciled = makeTx('601', {
      description: 'Supermarket Fresh',
      amount: '64.20',
      reconciled: false,
      date: '2026-04-10T08:00:00Z',
    });
    const reconciled = makeTx('602', {
      description: 'Supermarket Fresh',
      amount: '64.20',
      reconciled: true,
      date: '2026-04-10T12:00:00Z',
    });

    const mediumA = makeTx('701', {
      description: 'Generic Corner Store',
      amount: '19.99',
      sourceId: '10',
      sourceName: 'Primary Checking',
      destinationId: '401',
      destinationName: 'Vendor Alpha',
      date: '2026-04-11T10:00:00Z',
    });
    const mediumB = makeTx('702', {
      description: 'Completely Different Text',
      amount: '19.99',
      sourceId: '10',
      sourceName: 'Primary Checking',
      destinationId: '402',
      destinationName: 'Vendor Beta',
      date: '2026-04-12T10:00:00Z',
    });

    const candidates = detectDuplicateCandidates([mediumA, mediumB, unreconciled, reconciled]);

    expect(candidates).toHaveLength(2);
    expect(candidates[0].confidence).toBe('high');
    expect(candidates[0].primary.id).toBe('602');
    expect(candidates[0].duplicate.id).toBe('601');
    expect(candidates[1].confidence).toBe('medium');
  });

  it('handles empty or nullish inputs safely', () => {
    expect(detectDuplicateCandidates([])).toEqual([]);
    expect(detectDuplicateCandidates(null)).toEqual([]);
    expect(detectDuplicateCandidates(undefined)).toEqual([]);
  });
});

describe('filterUnreconciledTransactions', () => {
  it('returns only transactions where reconciled is not true, sorted newest-first', () => {
    const olderUnrec = makeTx('801', {
      reconciled: false,
      date: '2026-04-08T10:00:00Z',
      categoryName: 'Groceries',
    });
    const newerUnrec = makeTx('802', {
      reconciled: undefined,
      date: '2026-04-12T10:00:00Z',
      categoryName: '',
    });
    const reconciledTx = makeTx('803', {
      reconciled: true,
      date: '2026-04-13T10:00:00Z',
      categoryName: 'Utilities',
    });

    const allUnreconciled = filterUnreconciledTransactions([olderUnrec, reconciledTx, newerUnrec]);
    expect(allUnreconciled.map((item) => item.id)).toEqual(['802', '801']);

    const onlyUncat = filterUnreconciledTransactions([olderUnrec, reconciledTx, newerUnrec], {
      onlyUncategorized: true,
    });
    expect(onlyUncat.map((item) => item.id)).toEqual(['802']);
  });
});

describe('buildReconcileTransactionPayload', () => {
  it('builds minimal safe payload with only transaction_journal_id and reconciled: true', () => {
    const tx = makeTx('901', {
      transactionJournalId: '7777',
      description: 'Supermarket Weekly',
      amount: '120.00',
      categoryName: 'Groceries',
      tags: ['weekly'],
    });

    const payload = buildReconcileTransactionPayload(tx);

    expect(payload).toEqual({
      transactions: [
        {
          transaction_journal_id: '7777',
          reconciled: true,
        },
      ],
    });
    expect(Object.keys(payload.transactions[0])).toEqual(['transaction_journal_id', 'reconciled']);
  });

  it('supports multi-split transactions and normalized summaries', () => {
    const tx = makeTx(
      '902',
      { transactionJournalId: undefined, transaction_journal_id: '8801' },
      [makeSplit({
        transactionJournalId: undefined,
        transaction_journal_id: '8802',
        description: 'Tip',
        amount: '3.00',
      })],
    );

    const payloadFromRaw = buildReconcileTransactionPayload(tx);
    expect(payloadFromRaw).toEqual({
      transactions: [
        { transaction_journal_id: '8801', reconciled: true },
        { transaction_journal_id: '8802', reconciled: true },
      ],
    });

    const [summary] = filterUnreconciledTransactions([tx]);
    const payloadFromSummary = buildReconcileTransactionPayload(summary);
    expect(payloadFromSummary).toEqual(payloadFromRaw);
  });
});

describe('dismissed duplicate pair persistence', () => {
  it('loads empty list initially, saves unique pair keys, and persists them', async () => {
    const storage = createMemoryStorage();

    expect(await loadDismissedDuplicatePairs(storage)).toEqual([]);

    const afterFirst = await saveDismissedDuplicatePair('101:102', storage);
    expect(afterFirst).toEqual(['101:102']);

    const afterDuplicate = await saveDismissedDuplicatePair('101:102', storage);
    expect(afterDuplicate).toEqual(['101:102']);

    const afterSecond = await saveDismissedDuplicatePair('201:202', storage);
    expect(afterSecond).toEqual(['101:102', '201:202']);

    expect(await loadDismissedDuplicatePairs(storage)).toEqual(['101:102', '201:202']);
  });

  it('recovers cleanly from corrupt JSON in storage', async () => {
    const storage = createMemoryStorage({
      [DISMISSED_DUPLICATES_STORAGE_KEY]: '{invalid-json',
    });

    expect(await loadDismissedDuplicatePairs(storage)).toEqual([]);
  });
});
