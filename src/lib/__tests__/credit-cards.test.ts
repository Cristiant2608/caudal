import { AccountType } from '../../models/accounts';
import {
  buildCreditCardPaymentSplit,
  extractCreditCards,
  findDefaultFundingAccount,
} from '../credit-cards';

function makeAccount(
  overrides: {
    id?: string;
    name?: string;
    type?: string;
    accountRole?: string;
    active?: boolean;
    currencyCode?: string;
    currencySymbol?: string;
    currentBalance?: string;
    virtualBalance?: string;
    monthlyPaymentDate?: string;
  } = {},
): Partial<AccountType> {
  return {
    id: overrides.id ?? '1',
    type: 'accounts',
    display: true,
    attributes: {
      name: overrides.name ?? 'Cuenta Test',
      type: overrides.type ?? 'asset',
      accountRole: overrides.accountRole ?? 'defaultAsset',
      active: overrides.active ?? true,
      currencyCode: overrides.currencyCode ?? 'COP',
      currencySymbol: overrides.currencySymbol ?? '$',
      currentBalance: overrides.currentBalance ?? '0',
      virtualBalance: overrides.virtualBalance ?? '0',
      monthlyPaymentDate: overrides.monthlyPaymentDate ?? '',
    } as AccountType['attributes'],
  };
}

describe('credit-cards helpers', () => {
  describe('extractCreditCards', () => {
    it('computes debt, available credit, limit, and utilization for ccAsset with virtualBalance', () => {
      const now = new Date(2026, 4, 10); // 2026-05-10
      const accounts = [
        makeAccount({
          id: '10',
          name: 'Nu Mastercard',
          accountRole: 'ccAsset',
          currentBalance: '1954251',
          virtualBalance: '2500000',
          currencyCode: 'COP',
          currencySymbol: '$',
          monthlyPaymentDate: '2024-01-20T00:00:00+00:00',
        }),
        makeAccount({
          id: '11',
          name: 'Bancolombia Ahorros',
          accountRole: 'defaultAsset',
          currentBalance: '3500000',
        }),
        makeAccount({
          id: '12',
          name: 'Tarjeta Inactiva',
          accountRole: 'ccAsset',
          active: false,
          currentBalance: '100000',
          virtualBalance: '1000000',
        }),
      ];

      const cards = extractCreditCards(accounts, now);
      expect(cards).toHaveLength(1);
      expect(cards[0]).toEqual({
        id: '10',
        name: 'Nu Mastercard',
        currencyCode: 'COP',
        currencySymbol: '$',
        creditLimit: 2500000,
        usedDebt: 545749,
        availableCredit: 1954251,
        utilizationPercent: (545749 / 2500000) * 100,
        monthlyPaymentDate: '2026-05-20',
        daysUntilDue: 10,
        status: 'healthy',
      });
    });

    it('handles zero-debt and overpaid cards as paid with zero debt', () => {
      const cards = extractCreditCards([
        makeAccount({
          id: '20',
          name: 'Exact Paid Card',
          accountRole: 'ccAsset',
          currentBalance: '2000000',
          virtualBalance: '2000000',
        }),
        makeAccount({
          id: '21',
          name: 'Overpaid Card',
          accountRole: 'ccAsset',
          currentBalance: '2150000',
          virtualBalance: '2000000',
        }),
      ]);

      expect(cards).toHaveLength(2);
      const exact = cards.find((c) => c.id === '20');
      const overpaid = cards.find((c) => c.id === '21');

      expect(exact?.usedDebt).toBe(0);
      expect(exact?.availableCredit).toBe(2000000);
      expect(exact?.utilizationPercent).toBe(0);
      expect(exact?.status).toBe('paid');

      expect(overpaid?.usedDebt).toBe(0);
      expect(overpaid?.availableCredit).toBe(2150000);
      expect(overpaid?.utilizationPercent).toBe(0);
      expect(overpaid?.status).toBe('paid');
    });

    it('handles no-limit ccAsset cards (virtualBalance <= 0)', () => {
      const cards = extractCreditCards([
        makeAccount({
          id: '30',
          name: 'Sin Cupo Configurado',
          accountRole: 'ccAsset',
          currentBalance: '-320000',
          virtualBalance: '0',
        }),
        makeAccount({
          id: '31',
          name: 'Sin Cupo Al Dia',
          accountRole: 'ccAsset',
          currentBalance: '50000',
          virtualBalance: '0',
        }),
      ]);

      const owed = cards.find((c) => c.id === '30');
      const clear = cards.find((c) => c.id === '31');

      expect(owed?.creditLimit).toBe(0);
      expect(owed?.usedDebt).toBe(320000);
      expect(owed?.availableCredit).toBe(0);
      expect(owed?.utilizationPercent).toBe(0);
      expect(owed?.status).toBe('healthy');

      expect(clear?.creditLimit).toBe(0);
      expect(clear?.usedDebt).toBe(0);
      expect(clear?.availableCredit).toBe(0);
      expect(clear?.status).toBe('paid');
    });

    it('classifies utilization status thresholds accurately and caps utilization at 100%', () => {
      const cards = extractCreditCards([
        makeAccount({
          id: '1',
          name: 'Paid',
          accountRole: 'ccAsset',
          virtualBalance: '1000',
          currentBalance: '1000',
        }),
        makeAccount({
          id: '2',
          name: 'Healthy 29%',
          accountRole: 'ccAsset',
          virtualBalance: '1000',
          currentBalance: '710',
        }),
        makeAccount({
          id: '3',
          name: 'High 30%',
          accountRole: 'ccAsset',
          virtualBalance: '1000',
          currentBalance: '700',
        }),
        makeAccount({
          id: '4',
          name: 'High 70%',
          accountRole: 'ccAsset',
          virtualBalance: '1000',
          currentBalance: '300',
        }),
        makeAccount({
          id: '5',
          name: 'Critical 71%',
          accountRole: 'ccAsset',
          virtualBalance: '1000',
          currentBalance: '290',
        }),
        makeAccount({
          id: '6',
          name: 'Over Limit',
          accountRole: 'ccAsset',
          virtualBalance: '1000',
          currentBalance: '-250',
        }),
      ]);

      const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
      expect(byId['1'].status).toBe('paid');
      expect(byId['2'].status).toBe('healthy');
      expect(byId['3'].status).toBe('high');
      expect(byId['4'].status).toBe('high');
      expect(byId['5'].status).toBe('critical');
      expect(byId['6'].status).toBe('critical');
      expect(byId['6'].utilizationPercent).toBe(100);
      expect(byId['6'].availableCredit).toBe(0);
      expect(byId['6'].usedDebt).toBe(1250);
    });

    it('calculates daysUntilDue for today, upcoming, past-day rollover, year rollover, and short months', () => {
      // Today is 2026-05-15
      const may15 = new Date(2026, 4, 15);
      const cardsMay = extractCreditCards([
        makeAccount({
          id: '1', name: 'Due Today', accountRole: 'ccAsset', monthlyPaymentDate: '2025-02-15T00:00:00+00:00',
        }),
        makeAccount({
          id: '2', name: 'Due In 5 Days', accountRole: 'ccAsset', monthlyPaymentDate: '2026-05-20',
        }),
        makeAccount({
          id: '3', name: 'Passed Day', accountRole: 'ccAsset', monthlyPaymentDate: '2026-05-10',
        }),
        makeAccount({
          id: '4', name: 'No Date', accountRole: 'ccAsset', monthlyPaymentDate: '',
        }),
      ], may15);

      const byId = Object.fromEntries(cardsMay.map((c) => [c.id, c]));
      expect(byId['1'].daysUntilDue).toBe(0);
      expect(byId['1'].monthlyPaymentDate).toBe('2026-05-15');
      expect(byId['2'].daysUntilDue).toBe(5);
      expect(byId['2'].monthlyPaymentDate).toBe('2026-05-20');
      expect(byId['3'].daysUntilDue).toBe(26); // May 15 -> June 10 = 16 + 10 = 26 days
      expect(byId['3'].monthlyPaymentDate).toBe('2026-06-10');
      expect(byId['4'].daysUntilDue).toBeNull();
      expect(byId['4'].monthlyPaymentDate).toBeNull();

      // Year rollover: Dec 20 -> Jan 5 = 16 days
      const dec20 = new Date(2026, 11, 20);
      const [rollover] = extractCreditCards([
        makeAccount({
          id: '5', name: 'Jan Card', accountRole: 'ccAsset', monthlyPaymentDate: '2025-06-05',
        }),
      ], dec20);
      expect(rollover.monthlyPaymentDate).toBe('2027-01-05');
      expect(rollover.daysUntilDue).toBe(16);

      // Short month clamping: Feb 2026 has 28 days, payment day 31 clamps to Feb 28
      const feb10 = new Date(2026, 1, 10);
      const [clamped] = extractCreditCards([
        makeAccount({
          id: '6', name: 'End Month Card', accountRole: 'ccAsset', monthlyPaymentDate: '2025-01-31',
        }),
      ], feb10);
      expect(clamped.monthlyPaymentDate).toBe('2026-02-28');
      expect(clamped.daysUntilDue).toBe(18);
    });

    it('returns empty array for empty or nullish inputs', () => {
      expect(extractCreditCards([])).toEqual([]);
      expect(extractCreditCards(null)).toEqual([]);
      expect(extractCreditCards(undefined)).toEqual([]);
    });
  });

  describe('findDefaultFundingAccount', () => {
    it('picks the active non-ccAsset asset account with highest positive balance in matching currency', () => {
      const accounts = [
        makeAccount({
          id: '1', name: 'Nu CC', type: 'asset', accountRole: 'ccAsset', currencyCode: 'COP', currentBalance: '9000000',
        }),
        makeAccount({
          id: '2', name: 'USD Checking', type: 'asset', accountRole: 'defaultAsset', currencyCode: 'USD', currentBalance: '5000000',
        }),
        makeAccount({
          id: '3', name: 'Wallet', type: 'asset', accountRole: 'defaultAsset', currencyCode: 'COP', currentBalance: '450000',
        }),
        makeAccount({
          id: '4', name: 'Primary Checking', type: 'asset', accountRole: 'defaultAsset', currencyCode: 'COP', currentBalance: '3200000',
        }),
        makeAccount({
          id: '5', name: 'Inactive Rich', type: 'asset', accountRole: 'defaultAsset', currencyCode: 'COP', currentBalance: '9999999', active: false,
        }),
        makeAccount({
          id: '6', name: 'Loan', type: 'liabilities', accountRole: 'loan', currencyCode: 'COP', currentBalance: '8000000',
        }),
      ];

      const bestCop = findDefaultFundingAccount(accounts, 'COP');
      expect(bestCop?.id).toBe('4');
      expect(bestCop?.attributes.name).toBe('Primary Checking');

      const bestUsd = findDefaultFundingAccount(accounts, 'usd');
      expect(bestUsd?.id).toBe('2');

      const bestEur = findDefaultFundingAccount(accounts, 'EUR');
      expect(bestEur).toBeNull();
    });

    it('returns null when only zero or negative balance accounts exist', () => {
      const accounts = [
        makeAccount({
          id: '1', name: 'Empty', type: 'asset', currencyCode: 'COP', currentBalance: '0',
        }),
        makeAccount({
          id: '2', name: 'Overdrawn', type: 'asset', currencyCode: 'COP', currentBalance: '-15000',
        }),
      ];

      expect(findDefaultFundingAccount(accounts, 'COP')).toBeNull();
    });
  });

  describe('buildCreditCardPaymentSplit', () => {
    it('builds a transfer split pre-filled with funding account and card destination', () => {
      const fixedNow = new Date('2026-05-15T14:30:00.000Z');
      const [card] = extractCreditCards([
        makeAccount({
          id: '42',
          name: 'Mastercard Black',
          accountRole: 'ccAsset',
          currencyCode: 'COP',
          currencySymbol: '$',
          virtualBalance: '5000000',
          currentBalance: '4125500.5',
        }),
      ], fixedNow);

      const funding = makeAccount({
        id: '7',
        name: 'Bancolombia Ahorros',
        type: 'asset',
        currencyCode: 'COP',
        currentBalance: '6000000',
      });

      const split = buildCreditCardPaymentSplit(card, funding, fixedNow);

      expect(split.type).toBe('transfer');
      expect(split.amount).toBe('874499.50');
      expect(split.description).toBe('Pago Mastercard Black');
      expect(split.sourceId).toBe(7);
      expect(split.sourceName).toBe('Bancolombia Ahorros');
      expect(split.destinationId).toBe(42);
      expect(split.destinationName).toBe('Mastercard Black');
      expect(split.currencyCode).toBe('COP');
      expect(split.currencySymbol).toBe('$');
      expect(split.date).toBe('2026-05-15T14:30:00.000Z');
    });

    it('omits sourceId and leaves sourceName empty when no funding account is provided', () => {
      const fixedNow = new Date('2026-05-15T14:30:00.000Z');
      const [card] = extractCreditCards([
        makeAccount({
          id: '42',
          name: 'Visa Oro',
          accountRole: 'ccAsset',
          currencyCode: 'USD',
          currencySymbol: '$',
          virtualBalance: '1000',
          currentBalance: '750',
        }),
      ], fixedNow);

      const split = buildCreditCardPaymentSplit(card, null, fixedNow);

      expect(split.type).toBe('transfer');
      expect(split.amount).toBe('250.00');
      expect(split.description).toBe('Pago Visa Oro');
      expect(split.sourceId).toBeUndefined();
      expect(split.sourceName).toBe('');
      expect(split.destinationId).toBe(42);
      expect(split.destinationName).toBe('Visa Oro');
      expect(split.currencyCode).toBe('USD');
      expect(split.currencySymbol).toBe('$');
    });
  });
});
