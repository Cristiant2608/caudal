import { AccountType } from '../../models/accounts';
import { TransactionSplitType, TransactionType } from '../../models/transactions';
import {
  buildLiabilityPaymentPrefill,
  classifyUtilization,
  computePaymentCountdown,
  extractInstallmentItems,
  formatInterestPeriodLabel,
  parseLiabilityAccounts,
  summarizeInstallmentsByCurrency,
  summarizeLiabilitiesByCurrency,
} from '../liabilities-installments';

function makeAccount(
  overrides: {
    id?: string;
    name?: string;
    type?: string;
    accountRole?: string;
    active?: boolean;
    liabilityType?: string;
    currentBalance?: string;
    currentDebt?: string;
    interest?: string;
    interestPeriod?: string;
    currencyCode?: string;
    currencySymbol?: string;
  } = {},
): Partial<AccountType> {
  return {
    id: overrides.id ?? '1',
    type: 'accounts',
    display: true,
    attributes: {
      name: overrides.name ?? 'Primary Checking',
      type: overrides.type ?? 'asset',
      accountRole: overrides.accountRole ?? 'defaultAsset',
      active: overrides.active ?? true,
      liabilityType: overrides.liabilityType ?? '',
      currentBalance: overrides.currentBalance ?? '0',
      currentDebt: overrides.currentDebt ?? '',
      interest: overrides.interest ?? '0',
      interestPeriod: overrides.interestPeriod ?? '',
      currencyCode: overrides.currencyCode ?? 'USD',
      currencySymbol: overrides.currencySymbol ?? '$',
    } as AccountType['attributes'],
  };
}

function makeTransactionEnvelope(
  id: string,
  splits: Array<Partial<TransactionSplitType>>,
  groupTitle = '',
): Partial<TransactionType> {
  return {
    id,
    type: 'transactions',
    attributes: {
      groupTitle,
      transactions: splits as TransactionSplitType[],
      user: '1',
      createdAt: '2026-05-01T10:00:00+00:00',
      updatedAt: '2026-05-01T10:00:00+00:00',
    },
  };
}

describe('liabilities-installments helpers', () => {
  describe('computePaymentCountdown', () => {
    it('computes due_soon, upcoming, and normal urgency tiers accurately', () => {
      const ref = new Date(2026, 4, 10); // 2026-05-10

      expect(computePaymentCountdown('2025-01-10T00:00:00+00:00', ref)).toEqual({
        daysUntilPayment: 0,
        nextPaymentDate: '2026-05-10',
        urgency: 'due_soon',
      });

      expect(computePaymentCountdown('2026-05-15', ref)).toEqual({
        daysUntilPayment: 5,
        nextPaymentDate: '2026-05-15',
        urgency: 'due_soon',
      });

      expect(computePaymentCountdown('2026-05-16', ref)).toEqual({
        daysUntilPayment: 6,
        nextPaymentDate: '2026-05-16',
        urgency: 'upcoming',
      });

      expect(computePaymentCountdown('2026-05-22', ref)).toEqual({
        daysUntilPayment: 12,
        nextPaymentDate: '2026-05-22',
        urgency: 'upcoming',
      });

      expect(computePaymentCountdown('2026-05-25', ref)).toEqual({
        daysUntilPayment: 15,
        nextPaymentDate: '2026-05-25',
        urgency: 'normal',
      });
    });

    it('rolls over past days to next month, handles year rollover, and clamps short months', () => {
      const may20 = new Date(2026, 4, 20);
      expect(computePaymentCountdown('2026-05-05', may20)).toEqual({
        daysUntilPayment: 16,
        nextPaymentDate: '2026-06-05',
        urgency: 'normal',
      });

      const dec28 = new Date(2026, 11, 28);
      expect(computePaymentCountdown('2025-03-02', dec28)).toEqual({
        daysUntilPayment: 5,
        nextPaymentDate: '2027-01-02',
        urgency: 'due_soon',
      });

      const feb10 = new Date(2026, 1, 10);
      expect(computePaymentCountdown('31', feb10)).toEqual({
        daysUntilPayment: 18,
        nextPaymentDate: '2026-02-28',
        urgency: 'normal',
      });
    });

    it('returns null values with normal urgency for invalid or empty inputs', () => {
      const ref = new Date(2026, 4, 10);
      expect(computePaymentCountdown(null, ref)).toEqual({
        daysUntilPayment: null,
        nextPaymentDate: null,
        urgency: 'normal',
      });
      expect(computePaymentCountdown('', ref)).toEqual({
        daysUntilPayment: null,
        nextPaymentDate: null,
        urgency: 'normal',
      });
      expect(computePaymentCountdown('not-a-date', ref)).toEqual({
        daysUntilPayment: null,
        nextPaymentDate: null,
        urgency: 'normal',
      });
    });
  });

  describe('classifyUtilization', () => {
    it('classifies < 30% as healthy, 30-70% as elevated, and >= 70% as high', () => {
      expect(classifyUtilization(0)).toEqual({ tier: 'healthy', label: 'Saludable' });
      expect(classifyUtilization(29.9)).toEqual({ tier: 'healthy', label: 'Saludable' });
      expect(classifyUtilization(30)).toEqual({ tier: 'elevated', label: 'Uso moderado' });
      expect(classifyUtilization(69.9)).toEqual({ tier: 'elevated', label: 'Uso moderado' });
      expect(classifyUtilization(70)).toEqual({ tier: 'high', label: 'Uso alto' });
      expect(classifyUtilization(100)).toEqual({ tier: 'high', label: 'Uso alto' });
    });

    it('handles negative and non-finite inputs safely', () => {
      expect(classifyUtilization(-15)).toEqual({ tier: 'healthy', label: 'Saludable' });
      expect(classifyUtilization(Number.NaN)).toEqual({ tier: 'healthy', label: 'Saludable' });
    });
  });

  describe('extractInstallmentItems', () => {
    it('parses installments from tags, notes, and descriptions while ignoring dates like 12/2026', () => {
      const transactions = [
        makeTransactionEnvelope('101', [
          {
            description: 'Laptop',
            amount: '150.00',
            type: 'withdrawal',
            currencyCode: 'USD',
            sourceName: 'Main Credit Card',
            tags: ['cuotas:3/12', 'tech'],
            notes: '',
          },
        ]),
        makeTransactionEnvelope('102', [
          {
            description: 'Standing Desk',
            amount: '250000',
            type: 'withdrawal',
            currencyCode: 'COP',
            sourceName: 'Main Credit Card',
            tags: [],
            notes: 'Compra diferida cuota 2/6 sin intereses',
          },
        ]),
        makeTransactionEnvelope('103', [
          {
            description: 'Headphones 4/10',
            amount: '45.50',
            type: 'withdrawal',
            currencyCode: 'USD',
            sourceName: 'Travel Credit Card',
            tags: [],
            notes: '',
          },
        ]),
        // Should be ignored: non-installment dates
        makeTransactionEnvelope('104', [
          {
            description: 'Hosting renewal 12/2026',
            amount: '120.00',
            type: 'withdrawal',
            currencyCode: 'USD',
            sourceName: 'Main Credit Card',
            tags: ['invoice-05/2026'],
            notes: 'Paid on 15/03/2026',
          },
        ]),
        // Should be ignored: invalid installment ratio (current > total)
        makeTransactionEnvelope('105', [
          {
            description: 'Invalid item 15/12',
            amount: '50.00',
            type: 'withdrawal',
            currencyCode: 'USD',
            sourceName: 'Main Credit Card',
            tags: [],
            notes: '',
          },
        ]),
      ];

      const items = extractInstallmentItems(transactions);
      expect(items).toHaveLength(3);

      const desk = items.find((i) => i.id === '102');
      const laptop = items.find((i) => i.id === '101');
      const headphones = items.find((i) => i.id === '103');

      expect(laptop).toEqual({
        id: '101',
        description: 'Laptop',
        currentInstallment: 3,
        totalInstallments: 12,
        remainingInstallments: 9,
        monthlyAmount: 150,
        remainingTotal: 1350,
        currencyCode: 'USD',
        accountName: 'Main Credit Card',
      });

      expect(desk).toEqual({
        id: '102',
        description: 'Standing Desk',
        currentInstallment: 2,
        totalInstallments: 6,
        remainingInstallments: 4,
        monthlyAmount: 250000,
        remainingTotal: 1000000,
        currencyCode: 'COP',
        accountName: 'Main Credit Card',
      });

      expect(headphones).toEqual({
        id: '103',
        description: 'Headphones 4/10',
        currentInstallment: 4,
        totalInstallments: 10,
        remainingInstallments: 6,
        monthlyAmount: 45.5,
        remainingTotal: 273,
        currencyCode: 'USD',
        accountName: 'Travel Credit Card',
      });
    });

    it('deduplicates repeated monthly charges for the same purchase keeping the latest installment', () => {
      const transactions = [
        makeTransactionEnvelope('201', [
          {
            description: 'Laptop cuota 2/12',
            amount: '150.00',
            type: 'withdrawal',
            currencyCode: 'USD',
            sourceName: 'Main Credit Card',
          },
        ]),
        makeTransactionEnvelope('202', [
          {
            description: 'Laptop cuota 3/12',
            amount: '150.00',
            type: 'withdrawal',
            currencyCode: 'USD',
            sourceName: 'Main Credit Card',
          },
        ]),
      ];

      const items = extractInstallmentItems(transactions);
      expect(items).toHaveLength(1);
      expect(items[0].id).toBe('202');
      expect(items[0].currentInstallment).toBe(3);
      expect(items[0].remainingInstallments).toBe(9);
    });

    it('summarizes monthly and remaining installment totals strictly per currency', () => {
      const items = extractInstallmentItems([
        {
          description: 'Laptop cuota 3/12',
          amount: '150',
          currencyCode: 'USD',
          sourceName: 'Main Credit Card',
        },
        {
          description: 'Monitor 2/6',
          amount: '80',
          currencyCode: 'USD',
          sourceName: 'Main Credit Card',
        },
        {
          description: 'Bicycle cuota 1/12',
          amount: '200000',
          currencyCode: 'COP',
          sourceName: 'Main Credit Card',
        },
      ]);

      const summary = summarizeInstallmentsByCurrency(items);
      expect(summary).toEqual([
        {
          currencyCode: 'COP',
          monthlyTotal: 200000,
          remainingTotal: 2200000,
          count: 1,
        },
        {
          currencyCode: 'USD',
          monthlyTotal: 230,
          remainingTotal: 1670,
          count: 2,
        },
      ]);
    });

    it('returns empty array for nullish or empty input', () => {
      expect(extractInstallmentItems(null)).toEqual([]);
      expect(extractInstallmentItems(undefined)).toEqual([]);
      expect(extractInstallmentItems([])).toEqual([]);
    });
  });

  describe('parseLiabilityAccounts', () => {
    it('filters and normalizes loan, debt, and mortgage accounts with positive currentDebt', () => {
      const accounts = [
        makeAccount({
          id: '10',
          name: 'Car Loan',
          type: 'liabilities',
          liabilityType: 'loan',
          currentDebt: '-12500.50',
          currentBalance: '-12500.50',
          interest: '9.5',
          interestPeriod: 'yearly',
          currencyCode: 'USD',
          currencySymbol: '$',
          active: true,
        }),
        makeAccount({
          id: '11',
          name: 'Student Loan',
          type: 'liabilities',
          liabilityType: 'debt',
          currentDebt: '0',
          currentBalance: '-8400',
          interest: '4.2',
          interestPeriod: 'yearly',
          currencyCode: 'USD',
          currencySymbol: '$',
          active: true,
        }),
        makeAccount({
          id: '12',
          name: 'Home Mortgage',
          type: 'liability',
          liabilityType: 'mortgage',
          currentDebt: '185000000',
          interest: '12.5',
          interestPeriod: 'yearly',
          currencyCode: 'COP',
          currencySymbol: '$',
          active: true,
        }),
        makeAccount({
          id: '13',
          name: 'Paid Off Loan',
          type: 'liabilities',
          liabilityType: 'loan',
          currentDebt: '0',
          currentBalance: '0',
          active: false,
          currencyCode: 'USD',
        }),
        // Non-liability accounts must be ignored
        makeAccount({
          id: '14',
          name: 'Primary Checking',
          type: 'asset',
          accountRole: 'defaultAsset',
          currentBalance: '5000',
        }),
        makeAccount({
          id: '15',
          name: 'Main Credit Card',
          type: 'asset',
          accountRole: 'ccAsset',
          currentBalance: '1200',
        }),
      ];

      const parsed = parseLiabilityAccounts(accounts);
      expect(parsed).toHaveLength(4);

      const mortgage = parsed.find((a) => a.id === '12');
      const carLoan = parsed.find((a) => a.id === '10');
      const studentLoan = parsed.find((a) => a.id === '11');
      const paidOff = parsed.find((a) => a.id === '13');

      expect(mortgage).toEqual({
        id: '12',
        name: 'Home Mortgage',
        liabilityType: 'mortgage',
        currentDebt: 185000000,
        interest: 12.5,
        interestPeriod: 'yearly',
        currencyCode: 'COP',
        currencySymbol: '$',
        active: true,
      });

      expect(carLoan).toEqual({
        id: '10',
        name: 'Car Loan',
        liabilityType: 'loan',
        currentDebt: 12500.5,
        interest: 9.5,
        interestPeriod: 'yearly',
        currencyCode: 'USD',
        currencySymbol: '$',
        active: true,
      });

      expect(studentLoan?.currentDebt).toBe(8400);
      expect(studentLoan?.liabilityType).toBe('debt');
      expect(paidOff?.active).toBe(false);

      const totals = summarizeLiabilitiesByCurrency(parsed);
      expect(totals).toEqual([
        {
          currencyCode: 'COP',
          currencySymbol: '$',
          totalDebt: 185000000,
          count: 1,
        },
        {
          currencyCode: 'USD',
          currencySymbol: '$',
          totalDebt: 20900.5,
          count: 2,
        },
      ]);
    });

    it('formats interest periods cleanly into Spanish labels', () => {
      expect(formatInterestPeriodLabel('yearly')).toBe('anual');
      expect(formatInterestPeriodLabel('monthly')).toBe('mensual');
      expect(formatInterestPeriodLabel('daily')).toBe('diario');
      expect(formatInterestPeriodLabel('')).toBe('anual');
    });
  });

  describe('buildLiabilityPaymentPrefill', () => {
    it('builds TransactionCreateScreen params with withdrawal split, source account, and suggested amount', () => {
      const fixedNow = new Date('2026-05-15T12:00:00.000Z');
      const liabilityAccount = {
        id: '55',
        name: 'Car Loan',
        liabilityType: 'loan' as const,
        currentDebt: 12500,
        interest: 9.5,
        interestPeriod: 'yearly',
        currencyCode: 'USD',
        currencySymbol: '$',
        active: true,
      };
      const sourceAccount = makeAccount({
        id: '9',
        name: 'Primary Checking',
        type: 'asset',
        currencyCode: 'USD',
        currentBalance: '4000',
      });

      const params = buildLiabilityPaymentPrefill({
        liabilityAccount,
        sourceAccount,
        suggestedAmount: 450.25,
        now: fixedNow,
      });

      expect(params.payload.groupTitle).toBe('Abono Car Loan');
      expect(params.payload.splits).toHaveLength(1);
      expect(params.payload.splits[0]).toMatchObject({
        type: 'withdrawal',
        amount: '450.25',
        description: 'Abono Car Loan',
        sourceId: 9,
        sourceName: 'Primary Checking',
        destinationId: 55,
        destinationName: 'Car Loan',
        currencyCode: 'USD',
        currencySymbol: '$',
        date: '2026-05-15T12:00:00.000Z',
      });
    });

    it('falls back to currentDebt and omits sourceId when sourceAccount is not provided', () => {
      const fixedNow = new Date('2026-05-15T12:00:00.000Z');
      const liabilityAccount = {
        id: '77',
        name: 'Student Loan',
        liabilityType: 'debt' as const,
        currentDebt: 8400,
        interest: 4.2,
        interestPeriod: 'yearly',
        currencyCode: 'USD',
        currencySymbol: '$',
        active: true,
      };

      const params = buildLiabilityPaymentPrefill({
        liabilityAccount,
        sourceAccount: null,
        now: fixedNow,
      });

      expect(params.payload.groupTitle).toBe('Abono Student Loan');
      expect(params.payload.splits[0].amount).toBe('8400.00');
      expect(params.payload.splits[0].sourceId).toBeUndefined();
      expect(params.payload.splits[0].sourceName).toBe('');
      expect(params.payload.splits[0].destinationId).toBe(77);
      expect(params.payload.splits[0].destinationName).toBe('Student Loan');
    });
  });
});
