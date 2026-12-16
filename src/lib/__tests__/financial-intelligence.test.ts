import {
  computeRealRunway,
  detectSpendingAnomalies,
  projectMonthEndCashFlow,
} from '../financial-intelligence';

describe('Financial Intelligence Engine', () => {
  describe('projectMonthEndCashFlow', () => {
    it('projects a healthy surplus combining MTD cash flow, recurring items, and linear discretionary pace', () => {
      const result = projectMonthEndCashFlow({
        currentIncome: 3000,
        currentExpense: 750,
        remainingRecurringIncome: 1500,
        remainingRecurringExpense: 500,
        dayOfMonth: 15,
        daysInMonth: 30,
        currencyCode: 'usd',
      });

      // MTD expense 750 over 15 days => 50/day * 15 remaining = 750 discretionary remaining
      // Projected expense = 750 + 500 + 750 = 2000; Projected income = 4500; Net = 2500 (56%)
      expect(result.currencyCode).toBe('USD');
      expect(result.projectedIncome).toBe(4500);
      expect(result.projectedExpense).toBe(2000);
      expect(result.projectedNet).toBe(2500);
      expect(result.projectedSavingsRate).toBe(56);
      expect(result.riskLevel).toBe('healthy');
    });

    it('classifies positive but slim savings rate (<10%) as tight', () => {
      const result = projectMonthEndCashFlow({
        currentIncome: 2000,
        currentExpense: 950,
        remainingRecurringIncome: 0,
        remainingRecurringExpense: 0,
        dayOfMonth: 15,
        daysInMonth: 30,
        currencyCode: 'EUR',
      });

      // Projected expense = 1900, net = 100, savings rate = 5%
      expect(result.projectedNet).toBe(100);
      expect(result.projectedSavingsRate).toBe(5);
      expect(result.riskLevel).toBe('tight');
    });

    it('classifies negative projected net cash flow as deficit', () => {
      const result = projectMonthEndCashFlow({
        currentIncome: 1800,
        currentExpense: 1200,
        remainingRecurringIncome: 0,
        remainingRecurringExpense: 300,
        dayOfMonth: 15,
        daysInMonth: 30,
        currencyCode: 'USD',
      });

      // Projected expense = 1200 + 300 + 1200 = 2700; Net = -900
      expect(result.projectedExpense).toBe(2700);
      expect(result.projectedNet).toBe(-900);
      expect(result.projectedSavingsRate).toBe(-50);
      expect(result.riskLevel).toBe('deficit');
    });

    it('adds zero discretionary remainder on the last day of the month', () => {
      const result = projectMonthEndCashFlow({
        currentIncome: 4000,
        currentExpense: 2500,
        remainingRecurringIncome: 0,
        remainingRecurringExpense: 200,
        dayOfMonth: 31,
        daysInMonth: 31,
        currencyCode: 'USD',
      });

      expect(result.projectedExpense).toBe(2700);
      expect(result.projectedNet).toBe(1300);
      expect(result.riskLevel).toBe('healthy');
    });

    it('handles invalid days, zero income, and non-finite values safely', () => {
      const result = projectMonthEndCashFlow({
        currentIncome: 0,
        currentExpense: Number.NaN,
        remainingRecurringIncome: 0,
        remainingRecurringExpense: 0,
        dayOfMonth: 0,
        daysInMonth: 0,
        currencyCode: 'USD',
      });

      expect(result.projectedIncome).toBe(0);
      expect(result.projectedExpense).toBe(0);
      expect(result.projectedNet).toBe(0);
      expect(result.projectedSavingsRate).toBe(0);
      expect(result.riskLevel).toBe('tight');
    });
  });

  describe('detectSpendingAnomalies', () => {
    it('detects and sorts spending spikes against the 3-month rolling average', () => {
      const anomalies = detectSpendingAnomalies({
        currencyCode: 'USD',
        currentMonthByCategory: [
          { categoryName: 'Dining', amount: 300, currencyCode: 'USD' },
          { categoryName: 'Transport', amount: 185, currencyCode: 'USD' },
          { categoryName: 'Groceries', amount: 420, currencyCode: 'USD' },
        ],
        priorMonthsByCategory: [
          [
            { categoryName: 'Dining', amount: 140, currencyCode: 'USD' },
            { categoryName: 'Transport', amount: 100, currencyCode: 'USD' },
            { categoryName: 'Groceries', amount: 400, currencyCode: 'USD' },
          ],
          [
            { categoryName: 'Dining', amount: 150, currencyCode: 'USD' },
            { categoryName: 'Transport', amount: 120, currencyCode: 'USD' },
            { categoryName: 'Groceries', amount: 410, currencyCode: 'USD' },
          ],
          [
            { categoryName: 'Dining', amount: 160, currencyCode: 'USD' },
            { categoryName: 'Transport', amount: 140, currencyCode: 'USD' },
            { categoryName: 'Groceries', amount: 390, currencyCode: 'USD' },
          ],
        ],
      });

      // Dining: avg 150, current 300 => +100% (alert)
      // Transport: avg 120, current 185 => +54.2% (warning)
      // Groceries: avg 400, current 420 => +5% (ignored)
      expect(anomalies).toHaveLength(2);
      expect(anomalies[0]).toEqual({
        categoryName: 'Dining',
        currentSpend: 300,
        threeMonthAvg: 150,
        deltaAmount: 150,
        deltaPercent: 100,
        severity: 'alert',
      });
      expect(anomalies[1]).toEqual({
        categoryName: 'Transport',
        currentSpend: 185,
        threeMonthAvg: 120,
        deltaAmount: 65,
        deltaPercent: 54.2,
        severity: 'warning',
      });
    });

    it('strictly filters out entries in other currencies', () => {
      const anomalies = detectSpendingAnomalies({
        currencyCode: 'USD',
        currentMonthByCategory: [
          { categoryName: 'Utilities', amount: 500000, currencyCode: 'COP' },
          { categoryName: 'Utilities', amount: 110, currencyCode: 'USD' },
        ],
        priorMonthsByCategory: [
          [{ categoryName: 'Utilities', amount: 100, currencyCode: 'USD' }],
          [{ categoryName: 'Utilities', amount: 100, currencyCode: 'USD' }],
          [{ categoryName: 'Utilities', amount: 100, currencyCode: 'USD' }],
        ],
      });

      expect(anomalies).toHaveLength(0);
    });

    it('ignores small absolute deltas even when percentage spike is high', () => {
      const anomalies = detectSpendingAnomalies({
        currencyCode: 'USD',
        minSpikePercent: 35,
        minAbsoluteDelta: 25,
        currentMonthByCategory: [
          { categoryName: 'Transport', amount: 20, currencyCode: 'USD' },
        ],
        priorMonthsByCategory: [
          [{ categoryName: 'Transport', amount: 10, currencyCode: 'USD' }],
          [{ categoryName: 'Transport', amount: 10, currencyCode: 'USD' }],
          [{ categoryName: 'Transport', amount: 10, currencyCode: 'USD' }],
        ],
      });

      expect(anomalies).toHaveLength(0);
    });

    it('ignores zero-baseline categories unless spending is huge', () => {
      const anomalies = detectSpendingAnomalies({
        currencyCode: 'USD',
        minAbsoluteDelta: 10,
        currentMonthByCategory: [
          { categoryName: 'Transport', amount: 45, currencyCode: 'USD' },
          { categoryName: 'Utilities', amount: 250, currencyCode: 'USD' },
        ],
        priorMonthsByCategory: [
          [{ categoryName: 'Groceries', amount: 300, currencyCode: 'USD' }],
          [{ categoryName: 'Groceries', amount: 300, currencyCode: 'USD' }],
          [{ categoryName: 'Groceries', amount: 300, currencyCode: 'USD' }],
        ],
      });

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0]).toEqual({
        categoryName: 'Utilities',
        currentSpend: 250,
        threeMonthAvg: 0,
        deltaAmount: 250,
        deltaPercent: 100,
        severity: 'alert',
      });
    });

    it('aggregates duplicate category entries case-insensitively and uses only the last 3 prior months', () => {
      const anomalies = detectSpendingAnomalies({
        currencyCode: 'USD',
        currentMonthByCategory: [
          { categoryName: 'Dining', amount: 100, currencyCode: 'USD' },
          { categoryName: 'dining', amount: 80, currencyCode: 'USD' },
        ],
        priorMonthsByCategory: [
          // Older 4th month (should be ignored)
          [{ categoryName: 'Dining', amount: 900, currencyCode: 'USD' }],
          [{ categoryName: 'Dining', amount: 100, currencyCode: 'USD' }],
          [{ categoryName: 'Dining', amount: 100, currencyCode: 'USD' }],
          [{ categoryName: 'Dining', amount: 100, currencyCode: 'USD' }],
        ],
      });

      expect(anomalies).toHaveLength(1);
      expect(anomalies[0].currentSpend).toBe(180);
      expect(anomalies[0].threeMonthAvg).toBe(100);
      expect(anomalies[0].deltaPercent).toBe(80);
      expect(anomalies[0].severity).toBe('alert');
    });
  });

  describe('computeRealRunway', () => {
    it('computes strong runway (>= 6 months) after excluding household fund balance', () => {
      const result = computeRealRunway({
        liquidAssets: 15000,
        monthlyBurnRate: 2000,
        excludedHouseholdBalance: 3000,
        currencyCode: 'usd',
      });

      expect(result).toEqual({
        months: 6,
        status: 'strong',
        effectiveLiquidAssets: 12000,
        currencyCode: 'USD',
      });
    });

    it('computes moderate runway (3 to <6 months)', () => {
      const result = computeRealRunway({
        liquidAssets: 9000,
        monthlyBurnRate: 2000,
        excludedHouseholdBalance: 1000,
        currencyCode: 'USD',
      });

      expect(result.months).toBe(4);
      expect(result.status).toBe('moderate');
    });

    it('computes low runway (<3 months) and clamps effective liquid assets at zero', () => {
      const result = computeRealRunway({
        liquidAssets: 1500,
        monthlyBurnRate: 2000,
        excludedHouseholdBalance: 2500,
        currencyCode: 'USD',
      });

      expect(result.effectiveLiquidAssets).toBe(0);
      expect(result.months).toBe(0);
      expect(result.status).toBe('low');
    });

    it('returns null months without Infinity when monthly burn rate is zero or negative', () => {
      const withCash = computeRealRunway({
        liquidAssets: 5000,
        monthlyBurnRate: 0,
        currencyCode: 'USD',
      });
      const withoutCash = computeRealRunway({
        liquidAssets: 0,
        monthlyBurnRate: -100,
        currencyCode: 'USD',
      });

      expect(withCash.months).toBeNull();
      expect(withCash.status).toBe('strong');
      expect(withoutCash.months).toBeNull();
      expect(withoutCash.status).toBe('low');
    });
  });
});
