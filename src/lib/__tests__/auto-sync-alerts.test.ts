import {
  AutoSyncTransactionInput,
  AutoSyncWatermark,
  buildAutoTransactionNotifications,
  dispatchAutoSyncNotifications,
  findNewAutoTransactions,
  formatAutoTransactionNotification,
  isAutomaticTransaction,
  KeyValueStorage,
  loadAutoSyncWatermark,
  loadLocalManualTransactionIds,
  markLocalManualTransactionId,
  normalizeAutoSyncTransactions,
  saveAutoSyncWatermark,
} from '../auto-sync-alerts';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    async getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function makeTx(overrides: Partial<AutoSyncTransactionInput> = {}): AutoSyncTransactionInput {
  return {
    id: '101',
    type: 'withdrawal',
    description: 'Coffee Shop',
    amount: 24000,
    currencyCode: 'COP',
    currencySymbol: '$',
    sourceName: 'Primary Checking',
    destinationName: 'Coffee Shop',
    categoryName: 'Dining',
    tags: ['#auto-sync'],
    externalId: 'ext-101',
    date: '2026-12-17T10:00:00-05:00',
    createdAt: '2026-12-17T10:00:05-05:00',
    ...overrides,
  };
}

describe('auto-sync-alerts', () => {
  it('normalizes Firefly III snake_case and camelCase transaction responses', () => {
    const normalized = normalizeAutoSyncTransactions({
      data: [
        {
          id: '501',
          attributes: {
            created_at: '2026-12-17T11:00:00-05:00',
            transactions: [
              {
                type: 'withdrawal',
                description: 'Supermarket',
                amount: '85000.00',
                currency_code: 'COP',
                currency_symbol: '$',
                source_name: 'Primary Checking',
                destination_name: 'Supermarket',
                category_name: 'Groceries',
                tags: ['#auto-sync', '#canal-email'],
                external_id: 'mail-501',
                date: '2026-12-17T10:59:00-05:00',
              },
            ],
          },
        },
      ],
    });

    expect(normalized).toHaveLength(1);
    expect(normalized[0]).toMatchObject({
      id: '501',
      type: 'withdrawal',
      description: 'Supermarket',
      amount: 85000,
      currencyCode: 'COP',
      currencySymbol: '$',
      sourceName: 'Primary Checking',
      categoryName: 'Groceries',
      externalId: 'mail-501',
    });
  });

  it('excludes transactions created manually on this device', () => {
    const manualIds = new Set(['101']);
    expect(isAutomaticTransaction(makeTx({ id: '101' }), manualIds)).toBe(false);
    expect(isAutomaticTransaction(makeTx({ id: '102' }), manualIds)).toBe(true);
  });

  it('initializes watermark on first run without spamming old transactions', () => {
    const txs = [
      makeTx({ id: '101', createdAt: '2026-12-17T09:00:00-05:00' }),
      makeTx({ id: '102', createdAt: '2026-12-17T10:00:00-05:00' }),
    ];

    const result = findNewAutoTransactions(txs, null);
    expect(result.initialized).toBe(true);
    expect(result.newTransactions).toHaveLength(0);
    expect(result.nextWatermark.seenIds).toEqual(['102', '101']);
    expect(result.nextWatermark.lastSeenAt).toBe('2026-12-17T10:00:00-05:00');
  });

  it('detects only unseen automatic transactions newer than the watermark', () => {
    const watermark: AutoSyncWatermark = {
      lastSeenAt: '2026-12-17T10:00:00-05:00',
      seenIds: ['102', '101'],
    };
    const manualIds = new Set(['104']);

    const txs = [
      makeTx({ id: '105', description: 'Transit', createdAt: '2026-12-17T10:15:00-05:00' }),
      makeTx({ id: '104', description: 'Manual Lunch', createdAt: '2026-12-17T10:10:00-05:00' }),
      makeTx({ id: '103', description: 'Old Import', createdAt: '2026-12-16T08:00:00-05:00' }),
      makeTx({ id: '102', createdAt: '2026-12-17T10:00:00-05:00' }),
    ];

    const result = findNewAutoTransactions(txs, watermark, manualIds);
    expect(result.initialized).toBe(false);
    expect(result.newTransactions.map((t) => t.id)).toEqual(['105']);
    expect(result.nextWatermark.seenIds).toContain('105');
    expect(result.nextWatermark.lastSeenAt).toBe('2026-12-17T10:15:00-05:00');
  });

  it('formats detailed withdrawal, deposit, and transfer notifications cleanly', () => {
    const withdrawal = formatAutoTransactionNotification(makeTx());
    expect(withdrawal.title).toBe('Caudal · Nuevo gasto registrado');
    expect(withdrawal.body).toContain('-$');
    expect(withdrawal.body).toContain('Coffee Shop');
    expect(withdrawal.body).toContain('Primary Checking');
    expect(withdrawal.body).toContain('Dining');

    const deposit = formatAutoTransactionNotification(makeTx({
      id: '200',
      type: 'deposit',
      description: 'Payroll',
      amount: 1500,
      destinationName: 'Primary Checking',
      categoryName: 'Salary',
    }));
    expect(deposit.title).toBe('Caudal · Nuevo ingreso registrado');
    expect(deposit.body).toContain('+$');
    expect(deposit.body).toContain('Payroll');

    const transfer = formatAutoTransactionNotification(makeTx({
      id: '201',
      type: 'transfer',
      description: 'Card Payment',
      sourceName: 'Primary Checking',
      destinationName: 'Credit Card',
      categoryName: '',
    }));
    expect(transfer.title).toBe('Caudal · Nueva transferencia registrada');
    expect(transfer.body).toContain('Primary Checking → Credit Card');
  });

  it('masks amounts and merchants when Privacy Mode options are active', () => {
    const maskedAmount = formatAutoTransactionNotification(makeTx(), {
      hideBalance: true,
      hideMerchants: false,
    });
    expect(maskedAmount.body).toContain('••••');
    expect(maskedAmount.body).not.toContain('24');
    expect(maskedAmount.body).toContain('Coffee Shop');

    const maskedBoth = formatAutoTransactionNotification(makeTx(), {
      hideBalance: true,
      hideMerchants: true,
    });
    expect(maskedBoth.body).toContain('••••');
    expect(maskedBoth.body).toContain('Movimiento automático');
    expect(maskedBoth.body).not.toContain('Coffee Shop');
    expect(maskedBoth.body).not.toContain('Primary Checking');
  });

  it('batches more than 3 new transactions into a single summary notification', () => {
    const batch = [1, 2, 3, 4, 5].map((n) => makeTx({
      id: String(300 + n),
      description: `Merchant ${n}`,
    }));

    const items = buildAutoTransactionNotifications(batch);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Caudal · 5 movimientos automáticos registrados');
    expect(items[0].body).toContain('Merchant 1');
    expect(items[0].body).toContain('4 más');
    expect(items[0].data.count).toBe(5);
  });

  it('persists watermark and manual IDs via injectable storage', async () => {
    const storage = createMemoryStorage();
    await saveAutoSyncWatermark('profile-a', {
      lastSeenAt: '2026-12-17T10:00:00-05:00',
      seenIds: ['10', '9'],
    }, storage);

    const loaded = await loadAutoSyncWatermark('profile-a', storage);
    expect(loaded).toEqual({
      lastSeenAt: '2026-12-17T10:00:00-05:00',
      seenIds: ['10', '9'],
    });

    await markLocalManualTransactionId('777', storage);
    const manualIds = await loadLocalManualTransactionIds(storage);
    expect(manualIds.has('777')).toBe(true);
  });

  it('dispatches immediate notifications through expo-notifications mock', async () => {
    const scheduleNotificationAsync = jest.fn().mockResolvedValue('notif-id');
    const setNotificationHandler = jest.fn();
    const mockNotifications = {
      scheduleNotificationAsync,
      setNotificationHandler,
    } as unknown as typeof import('expo-notifications');

    const items = buildAutoTransactionNotifications([makeTx()]);
    const sent = await dispatchAutoSyncNotifications(items, mockNotifications);

    expect(sent).toBe(1);
    expect(setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(scheduleNotificationAsync).toHaveBeenCalledWith(expect.objectContaining({
      identifier: 'caudal:auto:101',
      trigger: null,
    }));
  });
});
