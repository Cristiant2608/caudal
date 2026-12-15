import {
  adjustNetWorthEvolutionSeries,
  calculateCashRunwayMonths,
  calculateCreditCardDebt,
  calculateDebtToAssetRatio,
  calculateMonthlyForecast,
  calculateSavingsRate,
  computeSureMetrics,
} from '../sure-metrics';

describe('Sure Metrics & Financial Engine Calculations', () => {
  it('calculates net worth correctly from assets and liabilities', () => {
    const assets = [
      { balance: 1500000 },
      { balance: 800000 },
      { balance: 250000 },
    ];
    const liabilities = [
      { balance: -350000 },
      { balance: -200000 },
    ];

    const totalAssets = assets.reduce((sum, a) => sum + a.balance, 0);
    const totalLiabilities = liabilities.reduce((sum, l) => sum + Math.abs(l.balance), 0);
    const netWorth = totalAssets - totalLiabilities;

    expect(totalAssets).toBe(2550000);
    expect(totalLiabilities).toBe(550000);
    expect(netWorth).toBe(2000000);
  });

  it('calculates debt-to-asset ratio percentage', () => {
    const totalAssets = 2500000;
    const totalLiabilities = 500000;
    const debtRatio = (totalLiabilities / totalAssets) * 100;

    expect(debtRatio).toBe(20);
  });

  it('handles zero assets gracefully in debt-to-asset ratio', () => {
    const totalAssets = 0;
    const totalLiabilities = 500000;
    const debtRatio = totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : 0;

    expect(debtRatio).toBe(0);
  });

  it('calculates savings rate percentage accurately', () => {
    const earned = 5000000;
    const spent = 3200000;
    const netSavings = earned - spent;
    const savingsRate = Math.round((netSavings / earned) * 100);

    expect(netSavings).toBe(1800000);
    expect(savingsRate).toBe(36);
  });

  it('calculates cash runway in months', () => {
    const liquidCash = 6000000;
    const totalSpentThisMonth = 1500000;
    const dayOfMonth = 15;
    const avgMonthlySpend = (totalSpentThisMonth / dayOfMonth) * 30; // 3,000,000 / month
    const runwayMonths = parseFloat((liquidCash / avgMonthlySpend).toFixed(1));

    expect(runwayMonths).toBe(2.0);
  });

  it('projects surplus accurately when start-of-month fixed bills are paid and budgets track variable pace', () => {
    const forecast = calculateMonthlyForecast({
      earned: 3410600,
      totalSpent: 3111690.14,
      spentOnBudgets: 145000,
      totalBudgetLimit: 1110000,
      dayOfMonth: 12,
      daysInMonth: 30,
    });

    expect(forecast.usesVariablePace).toBe(true);
    expect(forecast.isProjectedSurplus).toBe(true);
    expect(forecast.projectedSavings).toBeGreaterThan(0);
    expect(Math.round(forecast.projectedTotalSpend)).toBe(3329190);
  });

  it('falls back to linear spend projection when no budgets are configured', () => {
    const forecast = calculateMonthlyForecast({
      earned: 3000000,
      totalSpent: 1000000,
      spentOnBudgets: 0,
      totalBudgetLimit: 0,
      dayOfMonth: 10,
      daysInMonth: 30,
    });

    expect(forecast.usesVariablePace).toBe(false);
    expect(forecast.projectedTotalSpend).toBe(3000000);
    expect(forecast.projectedSavings).toBe(0);
    expect(forecast.isProjectedSurplus).toBe(true);
  });

  it('computes credit card debt as zero when paid off to virtual limit and handles edge cases', () => {
    expect(calculateCreditCardDebt(2500000, 2500000)).toBe(0);
    expect(calculateCreditCardDebt(1954251, 2500000)).toBe(545749);
    expect(calculateCreditCardDebt(1905554, 2000000)).toBe(94446);
    expect(calculateCreditCardDebt(2600000, 2500000)).toBe(0);
    // ccAsset without virtualBalance (balance goes negative directly)
    expect(calculateCreditCardDebt(-94446, 0)).toBe(94446);
    expect(calculateCreditCardDebt(50000, 0)).toBe(0);
    // Negative malformed virtualBalance falls back to negative balance check
    expect(calculateCreditCardDebt(-100, -500)).toBe(100);
    // Non-finite inputs never produce NaN
    expect(calculateCreditCardDebt(Number.NaN, 2000000)).toBe(2000000);
    expect(calculateCreditCardDebt(1000, Number.NaN)).toBe(0);
  });

  it('computes exact Net Worth for ccAsset with virtualBalance without double-counting limit as positive cash', () => {
    const accounts = [
      {
        attributes: {
          name: 'Checking',
          type: 'asset',
          accountRole: 'defaultAsset',
          currencyCode: 'COP',
          currentBalance: '5000000',
          virtualBalance: '0',
          active: true,
          includeNetWorth: true,
        },
      },
      {
        attributes: {
          name: 'Credit Card',
          type: 'asset',
          accountRole: 'ccAsset',
          currencyCode: 'COP',
          currentBalance: '1905554',
          virtualBalance: '2000000',
          active: true,
          includeNetWorth: true,
        },
      },
      {
        attributes: {
          name: 'Hipoteca',
          type: 'liabilities',
          accountRole: '',
          liabilityDirection: 'debt',
          currencyCode: 'COP',
          currentBalance: '-1000000',
          virtualBalance: '0',
          active: true,
          includeNetWorth: true,
        },
      },
      {
        attributes: {
          name: 'Excluded Account',
          type: 'asset',
          accountRole: 'savingAsset',
          currencyCode: 'COP',
          currentBalance: '9999999',
          active: true,
          includeNetWorth: false,
        },
      },
      {
        attributes: {
          name: 'Inactive Account',
          type: 'asset',
          accountRole: 'defaultAsset',
          currencyCode: 'COP',
          currentBalance: '8888888',
          active: false,
          includeNetWorth: true,
        },
      },
    ];

    const metrics = computeSureMetrics({
      accounts,
      currencyCode: 'COP',
      includeLiabilities: true,
      earned: 6000000,
      spent: 2500000,
    });

    // Total assets = 5,000,000 (ccAsset virtualBalance is NEVER counted as positive cash!)
    expect(metrics.totalAssets).toBe(5000000);
    expect(metrics.assetCount).toBe(1);
    expect(metrics.liquidCash).toBe(5000000);
    // Total liabilities = 94,446 (ccAsset debt) + 1,000,000 (mortgage) = 1,094,446
    expect(metrics.totalLiabilities).toBe(1094446);
    expect(metrics.liabilityCount).toBe(2);
    // Net worth = 5,000,000 - 1,094,446 = 3,905,554
    expect(metrics.netWorth).toBe(3905554);
    expect(metrics.savingsRate).toBe(58);
    expect(metrics.runwayMonths).toBe(2.0);
    expect(Number.isFinite(metrics.debtToAssetRatio)).toBe(true);
  });

  it('strictly isolates COP, USD, and EUR accounts in computeSureMetrics', () => {
    const multiCurrencyAccounts = [
      {
        attributes: {
          name: 'COP Checking', type: 'asset', accountRole: 'defaultAsset', currencyCode: 'COP', currentBalance: '4000000',
        },
      },
      {
        attributes: {
          name: 'USD Checking', type: 'asset', accountRole: 'defaultAsset', currencyCode: 'USD', currentBalance: '1200',
        },
      },
      {
        attributes: {
          name: 'EUR Savings', type: 'asset', accountRole: 'savingAsset', currencyCode: 'EUR', currentBalance: '800',
        },
      },
      {
        attributes: {
          name: 'USD Card', type: 'asset', accountRole: 'ccAsset', currencyCode: 'USD', currentBalance: '700', virtualBalance: '1000',
        },
      },
    ];

    const cop = computeSureMetrics({ accounts: multiCurrencyAccounts, currencyCode: 'cop' });
    expect(cop.currencyCode).toBe('COP');
    expect(cop.totalAssets).toBe(4000000);
    expect(cop.totalLiabilities).toBe(0);
    expect(cop.netWorth).toBe(4000000);

    const usd = computeSureMetrics({ accounts: multiCurrencyAccounts, currencyCode: 'USD' });
    expect(usd.totalAssets).toBe(1200);
    expect(usd.totalLiabilities).toBe(300);
    expect(usd.netWorth).toBe(900);

    const eur = computeSureMetrics({ accounts: multiCurrencyAccounts, currencyCode: 'EUR' });
    expect(eur.totalAssets).toBe(800);
    expect(eur.totalLiabilities).toBe(0);
    expect(eur.netWorth).toBe(800);
  });

  it('handles zero/negative income, zero burn, zero assets, and NaN/Infinity without NaN or Infinity', () => {
    expect(calculateSavingsRate(0, 500000)).toBe(0);
    expect(calculateSavingsRate(-100000, 500000)).toBe(0);
    expect(calculateSavingsRate(Number.NaN, 100)).toBe(0);
    expect(calculateSavingsRate(1000, 1500)).toBe(-50);

    expect(calculateDebtToAssetRatio(500000, 0)).toBe(0);
    expect(calculateDebtToAssetRatio(500000, -100)).toBe(0);
    expect(calculateDebtToAssetRatio(Number.POSITIVE_INFINITY, 1000)).toBe(0);

    expect(calculateCashRunwayMonths(6000000, 0)).toBeNull();
    expect(calculateCashRunwayMonths(6000000, -500)).toBeNull();
    expect(calculateCashRunwayMonths(-1000, 500)).toBe(0);
    expect(calculateCashRunwayMonths(6000000, Number.NaN)).toBeNull();

    const forecast = calculateMonthlyForecast({
      earned: 0,
      totalSpent: Number.NaN,
      spentOnBudgets: Number.POSITIVE_INFINITY,
      totalBudgetLimit: -10,
      dayOfMonth: 0,
      daysInMonth: 0,
    });
    expect(Number.isFinite(forecast.avgDailySpend)).toBe(true);
    expect(Number.isFinite(forecast.projectedTotalSpend)).toBe(true);
    expect(Number.isFinite(forecast.projectedSavings)).toBe(true);
    expect(forecast.elapsedDays).toBe(1);
    expect(forecast.daysRemaining).toBe(0);
  });

  it('adjustNetWorthEvolutionSeries filters foreign currencies and subtracts ccAsset virtualBalance', () => {
    const rawSeries = [
      {
        label: 'Checking',
        currencyCode: 'COP',
        entries: { '2026-11-01': '5000000', '2026-12-01': '5200000' },
      },
      {
        label: 'Credit Card',
        currencyCode: 'COP',
        entries: { '2026-11-01': '2000000', '2026-12-01': '1905554' },
      },
      {
        label: 'USD Checking',
        currencyCode: 'USD',
        entries: { '2026-11-01': '1500', '2026-12-01': '1800' },
      },
      {
        label: 'Unknown Currency Series',
        entries: { '2026-11-01': '999999', '2026-12-01': '999999' },
      },
      {
        label: 'Excluded Vault',
        currencyCode: 'COP',
        entries: { '2026-11-01': '10000000', '2026-12-01': '10000000' },
      },
    ];

    const accounts = [
      {
        attributes: {
          name: 'Checking', type: 'asset', accountRole: 'defaultAsset', currencyCode: 'COP', includeNetWorth: true,
        },
      },
      {
        attributes: {
          name: 'Credit Card',
          type: 'asset',
          accountRole: 'ccAsset',
          currencyCode: 'COP',
          virtualBalance: '2000000',
          includeNetWorth: true,
        },
      },
      {
        attributes: {
          name: 'Excluded Vault', type: 'asset', accountRole: 'savingAsset', currencyCode: 'COP', includeNetWorth: false,
        },
      },
    ];

    const { netWorthSeries, filteredSeries } = adjustNetWorthEvolutionSeries(rawSeries, accounts, 'COP');

    // USD and missing-currency series are excluded; Excluded Vault is excluded from netWorthSeries
    expect(filteredSeries.map((s) => s.label)).toEqual([
      'Checking',
      'Credit Card',
      'Excluded Vault',
    ]);
    expect(netWorthSeries).toHaveLength(2);
    // Credit card series had virtualBalance (2,000,000) subtracted: 2,000,000 -> 0, 1,905,554 -> -94,446
    expect(netWorthSeries[1].entries).toEqual({
      '2026-11-01': 0,
      '2026-12-01': -94446,
    });
  });
});
