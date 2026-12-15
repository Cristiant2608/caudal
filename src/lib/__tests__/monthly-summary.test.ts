import configurationModel from '../../models/configuration';
import { profileScopeFor, summaryScopeFor } from '../profile-scope';
import {
  buildMonthlySummarySnapshot,
  buildPrivacySafeShareText,
  getPreviousClosedMonthKey,
} from '../monthly-summary';

jest.mock('../common', () => ({ convertKeysToCamelCase: (value: unknown) => value }));

describe('monthly-summary', () => {
  test('getPreviousClosedMonthKey returns previous YYYY-MM', () => {
    expect(getPreviousClosedMonthKey(new Date('2026-12-02T12:00:00Z'))).toBe('2026-11');
    expect(getPreviousClosedMonthKey(new Date('2026-01-05T12:00:00Z'))).toBe('2025-12');
  });

  test('buildMonthlySummarySnapshot freezes KPIs, budgets met, top 3 categories and worth-5-minutes todos', () => {
    const summary = buildMonthlySummarySnapshot({
      monthKey: '2026-11',
      currencyCode: 'COP',
      earned: 4000000,
      spent: 3000000,
      budgets: [
        {
          attributes: { name: 'Supermercado', active: true, notes: '[expense_type:variable]' },
          limit: 500000,
          differenceFloat: -400000,
        },
        {
          attributes: { name: 'Restaurantes', active: true, notes: '[expense_type:variable]' },
          limit: 200000,
          differenceFloat: -310000,
        },
      ],
      categories: [
        { name: 'Vivienda', expense: -1500000 },
        { name: 'Comida', expense: -800000 },
        { name: 'Moto', expense: -400000 },
        { name: 'Dulces', expense: -300000 },
      ],
      uncategorizedCount: 4,
      pendingHouseholdSettlement: 50000,
    });

    expect(summary.savingsRate).toBe(25);
    expect(summary.budgetsMet).toBe(1);
    expect(summary.budgetsTotal).toBe(2);
    expect(summary.overBudgetNames).toEqual(['Restaurantes']);
    expect(summary.topCategories).toHaveLength(3);
    expect(summary.topCategories[0].name).toBe('Vivienda');
    expect(summary.worthFiveMinutes).toHaveLength(3);

    const shareText = buildPrivacySafeShareText(summary);
    expect(shareText).toContain('25%');
    expect(shareText).toContain('1 de 2');
    expect(shareText).not.toContain('4000000');
    expect(shareText).not.toContain('3000000');
  });

  test('buildMonthlySummarySnapshot preserves uncategorizedCapped with + suffix and grouped totals', () => {
    const summary = buildMonthlySummarySnapshot({
      monthKey: '2026-11',
      currencyCode: 'COP',
      earned: 2000000,
      spent: 1000000,
      budgets: [],
      categories: [],
      uncategorizedCount: 50,
      uncategorizedCapped: true,
      uncategorizedTotalsByCurrency: [
        { currencyCode: 'COP', amount: '640000' },
        { currencyCode: 'USD', amount: '12' },
      ],
    });

    expect(summary.uncategorizedCount).toBe(50);
    expect(summary.uncategorizedCapped).toBe(true);
    expect(summary.uncategorizedTotalsByCurrency).toEqual([
      { currencyCode: 'COP', amount: '640000' },
      { currencyCode: 'USD', amount: '12' },
    ]);
    expect(summary.worthFiveMinutes[0].title).toContain('50+');
  });

  test('buildMonthlySummarySnapshot filters out foreign currency budgets/categories, transfers, and positive refunds', () => {
    const summary = buildMonthlySummarySnapshot({
      monthKey: '2026-11',
      currencyCode: 'cop',
      earned: 3000000,
      spent: 1500000,
      budgets: [
        {
          attributes: { name: 'Supermercado', active: true, notes: '[expense_type:variable]' },
          currencyCode: 'COP',
          limit: 600000,
          differenceFloat: -500000,
        },
        {
          attributes: { name: 'SaaS USD', active: true, notes: '[expense_type:fixed]' },
          currencyCode: 'USD',
          limit: 50,
          differenceFloat: -80,
        },
        {
          attributes: { name: 'Archivado', active: false, notes: '[expense_type:fixed]' },
          currencyCode: 'COP',
          limit: 100000,
          differenceFloat: -200000,
        },
      ],
      categories: [
        { name: 'Vivienda', expense: -1000000, currencyCode: 'COP' },
        { name: 'Comida', expense: -500000, currencyCode: 'COP' },
        { name: 'Software USD', expense: -200, currencyCode: 'USD' },
        {
          name: 'Transferencia',
          expense: -400000,
          currencyCode: 'COP',
          type: 'transfer',
        },
        { name: 'Reembolso', expense: 150000, currencyCode: 'COP' },
      ],
    });

    expect(summary.currencyCode).toBe('COP');
    expect(summary.budgetsTotal).toBe(1);
    expect(summary.budgetsMet).toBe(1);
    expect(summary.overBudgetNames).toEqual([]);
    expect(summary.fixedSpent).toBe(0);
    expect(summary.variableSpent).toBe(500000);
    expect(summary.generalSpent).toBe(1000000);
    expect(summary.topCategories).toEqual([
      { name: 'Vivienda', spent: 1000000, sharePercent: 67 },
      { name: 'Comida', spent: 500000, sharePercent: 33 },
    ]);
  });

  test('buildMonthlySummarySnapshot handles zero and non-finite inputs without NaN or Infinity', () => {
    const summary = buildMonthlySummarySnapshot({
      monthKey: '2026-11',
      currencyCode: 'COP',
      earned: Number.NaN,
      spent: Number.POSITIVE_INFINITY,
      budgets: [
        {
          attributes: { name: 'Zero Limit', active: true },
          limit: 0,
          differenceFloat: Number.NaN,
        },
        {
          attributes: { name: 'Infinite Limit', active: true },
          limit: 'Infinity',
          differenceFloat: Number.NEGATIVE_INFINITY,
        },
      ],
      categories: [
        { name: 'Broken', expense: Number.NEGATIVE_INFINITY },
        { name: 'NaN Cat', expense: Number.NaN },
      ],
      pendingHouseholdSettlement: Number.POSITIVE_INFINITY,
    });

    expect(summary.earned).toBe(0);
    expect(summary.spent).toBe(0);
    expect(summary.netSavings).toBe(0);
    expect(summary.savingsRate).toBe(0);
    expect(summary.budgetsTotal).toBe(0);
    expect(summary.budgetsMet).toBe(0);
    expect(summary.topCategories).toEqual([]);
    expect(summary.worthFiveMinutes).toEqual([]);
    expect(Number.isFinite(summary.savingsRate)).toBe(true);
  });

  test('configuration summary reducers enforce profile+currency+monthKey scoping and reject legacy unscoped keys', () => {
    const profileA = { backendURL: 'https://firefly.example.com', verifiedUserId: 'user-a' };
    const profileB = { backendURL: 'https://firefly.example.com', verifiedUserId: 'user-b' };
    const stateA = configurationModel.reducers.useProfile(configurationModel.state, profileA);
    const scopeACop = summaryScopeFor(profileScopeFor(profileA.backendURL, profileA.verifiedUserId), 'COP');
    const scopeAUsd = summaryScopeFor(profileScopeFor(profileA.backendURL, profileA.verifiedUserId), 'USD');
    const scopeBCop = summaryScopeFor(profileScopeFor(profileB.backendURL, profileB.verifiedUserId), 'COP');

    const snapshot = buildMonthlySummarySnapshot({
      monthKey: '2026-11',
      currencyCode: 'COP',
      earned: 2000000,
      spent: 1000000,
      budgets: [],
      categories: [],
    });

    // Rejects legacy unscoped key and invalid monthKey
    expect(configurationModel.reducers.saveFrozenMonthlySummary(stateA, { scope: '2026-11', summary: snapshot })).toBe(stateA);
    expect(configurationModel.reducers.saveFrozenMonthlySummary(stateA, {
      scope: scopeACop,
      summary: { ...snapshot, monthKey: 'invalid' },
    })).toBe(stateA);
    expect(configurationModel.reducers.setDismissedSummaryMonth(stateA, { scope: '2026-11', monthKey: '2026-11' })).toBe(stateA);
    expect(configurationModel.reducers.setDismissedSummaryMonth(stateA, { scope: scopeBCop, monthKey: '2026-11' })).toBe(stateA);

    // Saves under matching profile + currency scope
    const saved = configurationModel.reducers.saveFrozenMonthlySummary(stateA, { scope: scopeACop, summary: snapshot });
    expect(saved.summariesByScope[scopeACop]['2026-11']).toEqual(snapshot);
    expect(saved.summariesByScope[scopeAUsd]).toBeUndefined();

    // Cross-profile delete is rejected
    const stateB = configurationModel.reducers.useProfile(saved, profileB);
    expect(configurationModel.reducers.deleteFrozenMonthlySummary(stateB, { scope: scopeACop, monthKey: '2026-11' })).toBe(stateB);

    // Active-profile scoped delete removes only that month
    const deleted = configurationModel.reducers.deleteFrozenMonthlySummary(saved, { scope: scopeACop, monthKey: '2026-11' });
    expect(deleted.summariesByScope[scopeACop]['2026-11']).toBeUndefined();
  });
});
