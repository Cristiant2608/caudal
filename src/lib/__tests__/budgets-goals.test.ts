import {
  buildBudgetLimitPayload,
  buildPiggyBankAdjustPayload,
  buildPiggyBankCreatePayload,
  computeBudgetProgress,
  computeGoalProgress,
} from '../budgets-goals';

describe('budgets-goals helpers', () => {
  describe('buildBudgetLimitPayload', () => {
    it('builds a valid Firefly III budget limit payload with normalized fields', () => {
      const payload = buildBudgetLimitPayload({
        amount: 450.5,
        currencyCode: ' usd ',
        start: '2026-05-01',
        end: '2026-05-31',
      });

      expect(payload).toEqual({
        amount: '450.50',
        currency_code: 'USD',
        start: '2026-05-01',
        end: '2026-05-31',
      });
    });

    it('accepts numeric strings for amount', () => {
      const payload = buildBudgetLimitPayload({
        amount: '1200',
        currencyCode: 'EUR',
        start: '2026-06-01',
        end: '2026-06-30',
      });

      expect(payload).toEqual({
        amount: '1200.00',
        currency_code: 'EUR',
        start: '2026-06-01',
        end: '2026-06-30',
      });
    });

    it('rejects non-positive, NaN, or invalid inputs', () => {
      expect(() => buildBudgetLimitPayload({
        amount: 0,
        currencyCode: 'USD',
        start: '2026-05-01',
        end: '2026-05-31',
      })).toThrow();

      expect(() => buildBudgetLimitPayload({
        amount: -100,
        currencyCode: 'USD',
        start: '2026-05-01',
        end: '2026-05-31',
      })).toThrow();

      expect(() => buildBudgetLimitPayload({
        amount: Number.NaN,
        currencyCode: 'USD',
        start: '2026-05-01',
        end: '2026-05-31',
      })).toThrow();

      expect(() => buildBudgetLimitPayload({
        amount: 500,
        currencyCode: 'US',
        start: '2026-05-01',
        end: '2026-05-31',
      })).toThrow();

      expect(() => buildBudgetLimitPayload({
        amount: 500,
        currencyCode: 'USD',
        start: '2026-05-31',
        end: '2026-05-01',
      })).toThrow();

      expect(() => buildBudgetLimitPayload({
        amount: 500,
        currencyCode: 'USD',
        start: '05/01/2026',
        end: '2026-05-31',
      })).toThrow();
    });
  });

  describe('computeBudgetProgress', () => {
    it('computes ok status when under 80% used and normalizes negative Firefly spent values', () => {
      const result = computeBudgetProgress({ spent: '-250.00', limit: 1000 });
      expect(result).toEqual({
        spent: 250,
        limit: 1000,
        remaining: 750,
        percentUsed: 25,
        status: 'ok',
      });
    });

    it('computes warning status between 80% and 100%', () => {
      expect(computeBudgetProgress({ spent: 800, limit: 1000 })).toEqual({
        spent: 800,
        limit: 1000,
        remaining: 200,
        percentUsed: 80,
        status: 'warning',
      });

      expect(computeBudgetProgress({ spent: 1000, limit: 1000 })).toEqual({
        spent: 1000,
        limit: 1000,
        remaining: 0,
        percentUsed: 100,
        status: 'warning',
      });
    });

    it('computes exceeded status when spent surpasses limit', () => {
      const result = computeBudgetProgress({ spent: 1250, limit: 1000 });
      expect(result).toEqual({
        spent: 1250,
        limit: 1000,
        remaining: -250,
        percentUsed: 125,
        status: 'exceeded',
      });
    });

    it('handles zero limit cleanly', () => {
      expect(computeBudgetProgress({ spent: 0, limit: 0 })).toEqual({
        spent: 0,
        limit: 0,
        remaining: 0,
        percentUsed: 0,
        status: 'ok',
      });

      expect(computeBudgetProgress({ spent: 75, limit: 0 })).toEqual({
        spent: 75,
        limit: 0,
        remaining: -75,
        percentUsed: 100,
        status: 'exceeded',
      });
    });
  });

  describe('buildPiggyBankCreatePayload', () => {
    it('builds minimal required payload for POST /api/v1/piggy-banks', () => {
      const payload = buildPiggyBankCreatePayload({
        name: '  Emergency Fund  ',
        accountId: '12',
        targetAmount: 5000,
      });

      expect(payload).toEqual({
        name: 'Emergency Fund',
        account_id: '12',
        target_amount: '5000.00',
      });
    });

    it('includes optional currentAmount, targetDate, and notes when provided', () => {
      const payload = buildPiggyBankCreatePayload({
        name: 'Vacation',
        accountId: 7,
        targetAmount: '2500.5',
        currentAmount: '300',
        targetDate: '2026-12-15',
        notes: 'Summer trip fund',
      });

      expect(payload).toEqual({
        name: 'Vacation',
        account_id: '7',
        target_amount: '2500.50',
        current_amount: '300.00',
        target_date: '2026-12-15',
        notes: 'Summer trip fund',
      });
    });

    it('rejects invalid name, accountId, targetAmount, currentAmount, or targetDate', () => {
      expect(() => buildPiggyBankCreatePayload({
        name: '   ',
        accountId: '1',
        targetAmount: 100,
      })).toThrow();

      expect(() => buildPiggyBankCreatePayload({
        name: 'Groceries Reserve',
        accountId: '',
        targetAmount: 100,
      })).toThrow();

      expect(() => buildPiggyBankCreatePayload({
        name: 'Emergency Fund',
        accountId: '1',
        targetAmount: 0,
      })).toThrow();

      expect(() => buildPiggyBankCreatePayload({
        name: 'Emergency Fund',
        accountId: '1',
        targetAmount: 500,
        currentAmount: -10,
      })).toThrow();

      expect(() => buildPiggyBankCreatePayload({
        name: 'Emergency Fund',
        accountId: '1',
        targetAmount: 500,
        targetDate: '2026/12/15',
      })).toThrow();
    });
  });

  describe('buildPiggyBankAdjustPayload', () => {
    it('adds positive delta on contribution', () => {
      expect(buildPiggyBankAdjustPayload({
        currentAmount: 250.25,
        delta: 100.5,
      })).toEqual({
        current_amount: '350.75',
      });
    });

    it('subtracts negative delta on withdrawal and clamps at 0.00', () => {
      expect(buildPiggyBankAdjustPayload({
        currentAmount: 250,
        delta: -75,
      })).toEqual({
        current_amount: '175.00',
      });

      expect(buildPiggyBankAdjustPayload({
        currentAmount: 40,
        delta: -120,
      })).toEqual({
        current_amount: '0.00',
      });
    });

    it('rejects NaN or non-numeric inputs', () => {
      expect(() => buildPiggyBankAdjustPayload({
        currentAmount: Number.NaN,
        delta: 10,
      })).toThrow();

      expect(() => buildPiggyBankAdjustPayload({
        currentAmount: 100,
        delta: 'not-a-number',
      })).toThrow();

      expect(() => buildPiggyBankAdjustPayload({
        currentAmount: 100,
        delta: '',
      })).toThrow();
    });
  });

  describe('computeGoalProgress', () => {
    it('computes percentage, remaining, and completion state', () => {
      expect(computeGoalProgress({ currentAmount: 400, targetAmount: 1000 })).toEqual({
        percentage: 40,
        remaining: 600,
        completed: false,
      });

      expect(computeGoalProgress({ currentAmount: 1200, targetAmount: 1000 })).toEqual({
        percentage: 100,
        remaining: 0,
        completed: true,
      });
    });

    it('handles zero or negative targets safely', () => {
      expect(computeGoalProgress({ currentAmount: 100, targetAmount: 0 })).toEqual({
        percentage: 0,
        remaining: 0,
        completed: false,
      });
    });
  });
});
