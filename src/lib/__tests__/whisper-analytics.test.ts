import {
  buildAggregatedNetWorthHistory,
  buildSankeyOutflows,
  buildSparklineSummary,
  buildTopSpendingCategories,
  calculateWhisperCashflow,
  downsampleDatedPoints,
  downsamplePoints,
  maskDescriptionForPrivacy,
  parseBudgetExpenseType,
} from '../whisper-analytics';

describe('whisper-analytics', () => {
  test('parseBudgetExpenseType honors explicit note tag and falls back to name heuristics', () => {
    expect(parseBudgetExpenseType('[expense_type:fixed]', 'Comida')).toBe('fixed');
    expect(parseBudgetExpenseType('[expense_type:variable]', 'Arriendo')).toBe('variable');
    expect(parseBudgetExpenseType('', 'Suscripciones & Software')).toBe('fixed');
    expect(parseBudgetExpenseType('', 'Supermercado & Despensa')).toBe('variable');
  });

  test('calculateWhisperCashflow computes fixed, variable, general, reserved and free cashflow', () => {
    const result = calculateWhisperCashflow({
      earned: 5000000,
      totalSpent: 2500000,
      budgets: [
        {
          attributes: { name: 'Suscripciones & Software', active: true, notes: '[expense_type:fixed]' },
          limit: 200000,
          differenceFloat: -150000,
        },
        {
          attributes: { name: 'Supermercado & Despensa', active: true, notes: '[expense_type:variable]' },
          limit: 800000,
          differenceFloat: -500000,
        },
      ],
    });

    expect(result.netCashflow).toBe(2500000);
    expect(result.savingsRate).toBe(50);
    expect(result.fixedSpent).toBe(150000);
    expect(result.variableSpent).toBe(500000);
    expect(result.generalSpent).toBe(1850000);
    expect(result.reservedInBudgets).toBe(350000);
    expect(result.freeCashflow).toBe(2150000);

    const closedResult = calculateWhisperCashflow({
      earned: 5000000,
      totalSpent: 2500000,
      isClosedPeriod: true,
      budgets: [
        {
          attributes: { name: 'Suscripciones & Software', active: true, notes: '[expense_type:fixed]' },
          limit: 200000,
          differenceFloat: -150000,
        },
      ],
    });
    expect(closedResult.reservedInBudgets).toBe(0);
    expect(closedResult.freeCashflow).toBe(2500000);
  });

  test('buildSparklineSummary and buildAggregatedNetWorthHistory compute deltas accurately', () => {
    const summary = buildSparklineSummary({
      '2026-01-01': '1000',
      '2026-02-01': '1200',
      '2026-03-01': '1500',
    });
    expect(summary.points).toEqual([1000, 1200, 1500]);
    expect(summary.deltaAmount).toBe(500);
    expect(summary.deltaPercent).toBe(50);

    const net = buildAggregatedNetWorthHistory([
      { entries: { '2026-01-01': '1000', '2026-02-01': '1200' } },
      { entries: { '2026-01-01': '500', '2026-02-01': '600' } },
    ]);
    expect(net.latestValue).toBe(1800);
    expect(net.deltaAmount).toBe(300);
    expect(net.deltaPercent).toBe(20);
  });

  test('buildTopSpendingCategories sorts descending and calculates shares', () => {
    const res = buildTopSpendingCategories([
      {
        id: '1', name: 'COMIDA', expense: -600, currencyCode: 'COP',
      },
      {
        id: '2', name: 'MOTO', expense: -400, currencyCode: 'COP',
      },
      {
        id: 'total', name: 'total', expense: -1000, currencyCode: 'COP',
      },
    ]);
    expect(res.totalSpent).toBe(1000);
    expect(res.items[0].name).toBe('COMIDA');
    expect(res.items[0].sharePercent).toBe(60);
  });

  test('buildSankeyOutflows groups tiny categories into Otros when > 5 categories', () => {
    const flows = buildSankeyOutflows(
      [
        { name: 'Vivienda', expense: -1000 },
        { name: 'Mercado', expense: -600 },
        { name: 'Restaurantes', expense: -400 },
        { name: 'Transporte', expense: -200 },
        { name: 'Cafe', expense: -20 },
        { name: 'Farmacia', expense: -15 },
      ],
      100,
      300,
    );
    expect(flows.some((f) => f.name.startsWith('Otros'))).toBe(true);
    expect(flows.some((f) => f.kind === 'reserved')).toBe(true);
    expect(flows.some((f) => f.kind === 'free')).toBe(true);
  });

  test('maskDescriptionForPrivacy is deterministic for the same input', () => {
    const first = maskDescriptionForPrivacy('TIENDA D1 CEDRITOS');
    const second = maskDescriptionForPrivacy('TIENDA D1 CEDRITOS');
    expect(first).toBe(second);
    expect(first).not.toContain('D1');
  });

  test('calculateWhisperCashflow filters by currencyCode and guards against zero/NaN/Infinity inputs', () => {
    const filtered = calculateWhisperCashflow({
      earned: 3000000,
      totalSpent: 1200000,
      currencyCode: 'COP',
      budgets: [
        {
          attributes: { name: 'Arriendo', active: true, notes: '[expense_type:fixed]' },
          currencyCode: 'COP',
          limit: 1000000,
          differenceFloat: -1000000,
        },
        {
          attributes: { name: 'Cloud USD', active: true, notes: '[expense_type:fixed]' },
          currencyCode: 'USD',
          limit: 100,
          differenceFloat: -80,
        },
        {
          attributes: { name: 'Inactive', active: false },
          currencyCode: 'COP',
          limit: 500000,
          differenceFloat: -100000,
        },
      ],
    });
    expect(filtered.fixedSpent).toBe(1000000);
    expect(filtered.variableSpent).toBe(0);
    expect(filtered.generalSpent).toBe(200000);
    expect(filtered.reservedInBudgets).toBe(0);

    const safe = calculateWhisperCashflow({
      earned: Number.NaN,
      totalSpent: Number.POSITIVE_INFINITY,
      budgets: [
        {
          attributes: { name: 'Bad Budget', active: true },
          limit: 'Infinity',
          differenceFloat: Number.NEGATIVE_INFINITY,
        },
      ],
    });
    expect(safe).toEqual({
      earned: 0,
      totalSpent: 0,
      netCashflow: 0,
      savingsRate: 0,
      fixedSpent: 0,
      variableSpent: 0,
      generalSpent: 0,
      reservedInBudgets: 0,
      freeCashflow: 0,
    });
  });

  test('buildTopSpendingCategories and buildSankeyOutflows exclude transfers, foreign currencies, and non-finite values', () => {
    const categories = [
      {
        id: '1', name: 'COMIDA', expense: -600, currencyCode: 'COP',
      },
      {
        id: '2', name: 'MOTO', expense: -400, currencyCode: 'COP',
      },
      {
        id: '3', name: 'CLOUD', expense: -50, currencyCode: 'USD',
      },
      {
        id: '4', name: 'TRANSFER', expense: -900, currencyCode: 'COP', type: 'transfer',
      },
      {
        id: '5', name: 'REFUND', expense: 200, currencyCode: 'COP',
      },
      {
        id: '6', name: 'BROKEN', expense: Number.NEGATIVE_INFINITY, currencyCode: 'COP',
      },
    ];

    const top = buildTopSpendingCategories(categories, 6, 'COP');
    expect(top.totalSpent).toBe(1000);
    expect(top.items.map((i) => i.name)).toEqual(['COMIDA', 'MOTO']);
    expect(top.items.map((i) => i.sharePercent)).toEqual([60, 40]);

    const flows = buildSankeyOutflows(categories, Number.NaN, 500, 'COP');
    expect(flows.map((f) => f.name)).toEqual(['COMIDA', 'MOTO', 'Libre / Ahorro']);
    expect(flows.every((f) => Number.isFinite(f.amount) && Number.isFinite(f.sharePercent))).toBe(true);
  });

  test('downsampling and net worth aggregation handle edge cases cleanly', () => {
    expect(downsamplePoints([10, 20, 30], 0)).toEqual([]);
    expect(downsamplePoints([10, 20, 30], 1)).toEqual([30]);
    expect(downsampleDatedPoints([
      { date: '2026-01-01', value: 10 },
      { date: '2026-01-02', value: 20 },
    ], 1)).toEqual([{ date: '2026-01-02', value: 20 }]);

    const net = buildAggregatedNetWorthHistory([
      { currencyCode: 'COP', entries: { '2026-01-01': '1000', '2026-02-01': 'Infinity' } },
      { currencyCode: 'USD', entries: { '2026-01-01': '500', '2026-02-01': '600' } },
    ], 24, 'COP');
    expect(net.previousValue).toBe(1000);
    expect(net.latestValue).toBe(0);
    expect(Number.isFinite(net.deltaPercent)).toBe(true);
  });
});
