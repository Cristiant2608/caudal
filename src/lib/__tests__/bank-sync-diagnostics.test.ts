import {
  analyzeBankSyncDiagnostics,
  areMerchantsPotentiallySame,
  detectSyncChannelFromTags,
  DiagnosticTransactionInput,
} from '../bank-sync-diagnostics';

function makeTx(
  id: string,
  overrides: {
    type?: string;
    description?: string;
    amount?: string;
    currencyCode?: string;
    date?: string;
    sourceId?: number;
    sourceName?: string;
    destinationId?: number;
    destinationName?: string;
    tags?: string[];
  } = {},
): DiagnosticTransactionInput {
  return {
    id,
    attributes: {
      transactions: [
        {
          type: overrides.type ?? 'withdrawal',
          description: overrides.description ?? 'Tiendas D1',
          amount: overrides.amount ?? '45000.00',
          currencyCode: overrides.currencyCode ?? 'COP',
          date: overrides.date ?? '2026-12-14T12:00:00-05:00',
          sourceId: overrides.sourceId ?? 10,
          sourceName: overrides.sourceName ?? 'Credit Card',
          destinationId: overrides.destinationId ?? 99,
          destinationName: overrides.destinationName ?? 'Tiendas D1',
          tags: overrides.tags ?? [],
        },
      ],
    },
  };
}

describe('bank-sync-diagnostics', () => {
  describe('detectSyncChannelFromTags', () => {
    test('detects apple_pay, email, sms, statement, other, and manual', () => {
      expect(detectSyncChannelFromTags(['auto-sync', 'canal-apple_pay'])).toBe('apple_pay');
      expect(detectSyncChannelFromTags(['AUTO-SYNC', 'CANAL-EMAIL'])).toBe('email');
      expect(detectSyncChannelFromTags(['canal-sms'])).toBe('sms');
      expect(detectSyncChannelFromTags(['auto-sync', 'canal-statement'])).toBe('statement');
      expect(detectSyncChannelFromTags(['auto-sync'])).toBe('other');
      expect(detectSyncChannelFromTags(['hogar', 'supermercado'])).toBeNull();
      expect(detectSyncChannelFromTags([])).toBeNull();
      expect(detectSyncChannelFromTags(undefined)).toBeNull();
    });
  });

  describe('areMerchantsPotentiallySame', () => {
    test('matches raw bank alert and cleaned merchant name', () => {
      expect(areMerchantsPotentiallySame('COMPRA ESTAB TIENDA D1 0439 BOGOTA', 'Tiendas D1')).toBe(true);
      expect(areMerchantsPotentiallySame('D1', 'Tiendas D1')).toBe(true);
      expect(areMerchantsPotentiallySame('CREPES & WAFFLES', 'Crepes y Waffles')).toBe(true);
      expect(areMerchantsPotentiallySame('Compra Banco', 'Starbucks')).toBe(true);
    });

    test('distinguishes clearly different merchants', () => {
      expect(areMerchantsPotentiallySame('Tiendas D1', 'Farmatodo')).toBe(false);
      expect(areMerchantsPotentiallySame('Uber', 'Juan Valdez')).toBe(false);
      expect(areMerchantsPotentiallySame('Starbucks', 'OXXO')).toBe(false);
    });
  });

  describe('analyzeBankSyncDiagnostics', () => {
    test('handles empty state cleanly', () => {
      const result = analyzeBankSyncDiagnostics({});
      expect(result).toEqual({
        lastAutoSyncAt: null,
        lastAutoSyncChannel: null,
        countsByChannel: {
          applePay: 0,
          email: 0,
          sms: 0,
          manual: 0,
          total: 0,
        },
        needsReviewCount: 0,
        possibleDuplicates: [],
        possibleDuplicatesCount: 0,
        pendingOfflineCount: 0,
        activeRulesCount: 0,
        totalRulesCount: 0,
      });
    });

    test('computes channel counts, latest auto-sync timestamp (ignoring newer manual tx), review tags, offline queue and rules', () => {
      const transactions: DiagnosticTransactionInput[] = [
        makeTx('1', {
          description: 'Tiendas D1',
          amount: '32000',
          date: '2026-12-12T09:15:00-05:00',
          tags: ['auto-sync', 'canal-email', 'pendiente-revision'],
        }),
        makeTx('2', {
          description: 'Starbucks',
          amount: '18500',
          date: '2026-12-14T10:30:00-05:00',
          tags: ['auto-sync', 'canal-apple_pay'],
        }),
        makeTx('3', {
          description: 'Rappi',
          amount: '54000',
          date: '2026-12-13T19:00:00-05:00',
          tags: ['auto-sync', 'canal-sms', 'needs-review'],
        }),
        makeTx('4', {
          description: 'Almuerzo efectivo',
          amount: '25000',
          date: '2026-12-14T16:45:00-05:00',
          tags: ['comida'],
        }),
      ];

      const result = analyzeBankSyncDiagnostics({
        transactions,
        offlineQueue: [{ id: 'off-1' }, { id: 'off-2' }],
        rules: [
          { id: 'r1', attributes: { active: true } },
          { id: 'r2', attributes: { active: false } },
          { id: 'r3', attributes: { active: true } },
        ],
      });

      expect(result.lastAutoSyncAt).toBe('2026-12-14T10:30:00-05:00');
      expect(result.lastAutoSyncChannel).toBe('apple_pay');
      expect(result.countsByChannel).toEqual({
        applePay: 1,
        email: 1,
        sms: 1,
        manual: 1,
        total: 4,
      });
      expect(result.needsReviewCount).toBe(2);
      expect(result.possibleDuplicatesCount).toBe(0);
      expect(result.pendingOfflineCount).toBe(2);
      expect(result.activeRulesCount).toBe(2);
      expect(result.totalRulesCount).toBe(3);
    });

    test('detects cross-channel duplicates within 24h on the same account and amount within 0.01', () => {
      const transactions: DiagnosticTransactionInput[] = [
        makeTx('101', {
          description: 'D1',
          amount: '48900.00',
          date: '2026-12-14T11:00:00-05:00',
          sourceId: 10,
          sourceName: 'Credit Card',
          tags: ['auto-sync', 'canal-apple_pay'],
        }),
        makeTx('102', {
          description: 'COMPRA ESTAB TIENDA D1 0439 BOGOTA',
          amount: '48900.01',
          date: '2026-12-14T13:30:00-05:00',
          sourceId: 10,
          sourceName: 'Credit Card',
          tags: ['auto-sync', 'canal-email'],
        }),
      ];

      const result = analyzeBankSyncDiagnostics({ transactions });

      expect(result.possibleDuplicatesCount).toBe(1);
      expect(result.possibleDuplicates[0].first.id).toBe('101');
      expect(result.possibleDuplicates[0].second.id).toBe('102');
      expect(result.possibleDuplicates[0].first.amount).toBe(48900);
      expect(result.possibleDuplicates[0].first.currencyCode).toBe('COP');
      expect(result.possibleDuplicates[0].hoursApart).toBe(2.5);
    });

    test('does NOT flag two same-day purchases of equal amount at clearly distinct merchants', () => {
      const transactions: DiagnosticTransactionInput[] = [
        makeTx('201', {
          description: 'Tiendas D1',
          amount: '20000.00',
          date: '2026-12-14T09:00:00-05:00',
          sourceId: 10,
          tags: ['auto-sync', 'canal-apple_pay'],
        }),
        makeTx('202', {
          description: 'Farmatodo',
          amount: '20000.00',
          date: '2026-12-14T11:00:00-05:00',
          sourceId: 10,
          tags: ['auto-sync', 'canal-email'],
        }),
        makeTx('203', {
          description: 'Uber',
          amount: '20000.00',
          date: '2026-12-14T14:00:00-05:00',
          sourceId: 10,
          tags: ['auto-sync', 'canal-apple_pay'],
        }),
      ];

      const result = analyzeBankSyncDiagnostics({ transactions });
      expect(result.possibleDuplicatesCount).toBe(0);
      expect(result.possibleDuplicates).toEqual([]);
    });

    test('ignores pairs separated by >24h, on different accounts, different currencies, or different types', () => {
      const transactions: DiagnosticTransactionInput[] = [
        makeTx('301', {
          description: 'Rappi',
          amount: '35000.00',
          currencyCode: 'COP',
          type: 'withdrawal',
          sourceId: 10,
          date: '2026-12-10T10:00:00-05:00',
        }),
        // > 24 hours apart
        makeTx('302', {
          description: 'Rappi',
          amount: '35000.00',
          currencyCode: 'COP',
          type: 'withdrawal',
          sourceId: 10,
          date: '2026-12-11T11:00:00-05:00',
        }),
        // different account
        makeTx('303', {
          description: 'Rappi',
          amount: '35000.00',
          currencyCode: 'COP',
          type: 'withdrawal',
          sourceId: 22,
          sourceName: 'Savings',
          date: '2026-12-10T12:00:00-05:00',
        }),
        // different currency
        makeTx('304', {
          description: 'Rappi',
          amount: '35000.00',
          currencyCode: 'USD',
          type: 'withdrawal',
          sourceId: 10,
          date: '2026-12-10T12:00:00-05:00',
        }),
        // different type
        makeTx('305', {
          description: 'Rappi',
          amount: '35000.00',
          currencyCode: 'COP',
          type: 'deposit',
          destinationId: 10,
          date: '2026-12-10T12:00:00-05:00',
        }),
      ];

      const result = analyzeBankSyncDiagnostics({ transactions });
      expect(result.possibleDuplicatesCount).toBe(0);
    });

    test('detects deposit duplicates using destination account', () => {
      const transactions: DiagnosticTransactionInput[] = [
        makeTx('401', {
          type: 'deposit',
          description: 'Transferencia recibida',
          amount: '150000.00',
          sourceId: 0,
          sourceName: 'Remitente',
          destinationId: 5,
          destinationName: 'Checking',
          date: '2026-12-14T08:00:00-05:00',
          tags: ['auto-sync', 'canal-email'],
        }),
        makeTx('402', {
          type: 'deposit',
          description: 'Transferencia recibida',
          amount: '150000.00',
          sourceId: 0,
          sourceName: 'Remitente',
          destinationId: 5,
          destinationName: 'Checking',
          date: '2026-12-14T08:15:00-05:00',
          tags: ['auto-sync', 'canal-sms'],
        }),
      ];

      const result = analyzeBankSyncDiagnostics({ transactions });
      expect(result.possibleDuplicatesCount).toBe(1);
    });
  });
});
