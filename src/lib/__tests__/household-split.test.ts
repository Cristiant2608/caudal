import {
  buildHouseholdTags,
  calculateHouseholdMonthlyMetrics,
  computeExpenseShares,
  computePartnerRatios,
  parseHouseholdTags,
  PartnerConfig,
} from '../household-split';

describe('Household Couples Split & Mixed Fund Engine', () => {
  const partnerA: PartnerConfig = {
    id: 'partnerA',
    name: 'Partner A',
    monthlyIncome: 3600000,
  };
  const partnerB: PartnerConfig = {
    id: 'partnerB',
    name: 'Partner B',
    monthlyIncome: 2400000,
  };

  it('computes proportional income ratios accurately (60/40)', () => {
    const { ratioA, ratioB } = computePartnerRatios(partnerA, partnerB, 'proportional');
    expect(ratioA).toBeCloseTo(0.6, 5);
    expect(ratioB).toBeCloseTo(0.4, 5);
  });

  it('computes equal 50/50 split and handles zero income safely', () => {
    expect(computePartnerRatios(partnerA, partnerB, 'equal')).toEqual({ ratioA: 0.5, ratioB: 0.5 });
    expect(
      computePartnerRatios(
        { id: 'partnerA', name: 'A', monthlyIncome: 0 },
        { id: 'partnerB', name: 'B', monthlyIncome: 0 },
        'proportional',
      ),
    ).toEqual({ ratioA: 0.5, ratioB: 0.5 });
  });

  it('handles mixed contributions + out-of-pocket personal expenses proportionally', () => {
    const metrics = calculateHouseholdMonthlyMetrics({
      partnerA,
      partnerB,
      splitMode: 'proportional',
      monthlyTarget: 2000000,
      entries: [
        // Partner A transfers 900k from Checking to Cuenta del Hogar
        {
          id: '1',
          date: '2026-11-03',
          description: 'Aporte mensual Partner A',
          amount: 900000,
          kind: 'contribution',
          paidBy: 'partnerA',
        },
        // Partner A pays 200k groceries from Checking directly
        {
          id: '2',
          date: '2026-11-06',
          description: 'Mercado D1',
          amount: 200000,
          kind: 'out_of_pocket',
          paidBy: 'partnerA',
          splitMode: 'proportional',
        },
        // Partner B transfers 600k from Savings to Cuenta del Hogar
        {
          id: '3',
          date: '2026-11-04',
          description: 'Aporte mensual Partner B',
          amount: 600000,
          kind: 'contribution',
          paidBy: 'partnerB',
        },
        // Partner B pays 250k utilities from Savings directly
        {
          id: '4',
          date: '2026-11-08',
          description: 'Recibo Energía y Agua',
          amount: 250000,
          kind: 'out_of_pocket',
          paidBy: 'partnerB',
          splitMode: 'proportional',
        },
      ],
    });

    expect(metrics.ratioAPercent).toBe(60);
    expect(metrics.ratioBPercent).toBe(40);
    expect(metrics.expectedA).toBeCloseTo(1200000, 2);
    expect(metrics.expectedB).toBeCloseTo(800000, 2);
    expect(metrics.effectiveContributionA).toBe(1100000);
    expect(metrics.effectiveContributionB).toBe(850000);
    expect(metrics.remainingToFundA).toBeCloseTo(100000, 2);
    expect(metrics.remainingToFundB).toBe(0);
    // Partner B overpaid by 50k while Partner A underpaid by 100k => net balance favors Partner B (< 0)
    expect(metrics.netBalanceFromBToA).toBeCloseTo(-75000, 2);
  });

  it('supports variable/free mode without a fixed monthly target', () => {
    const metrics = calculateHouseholdMonthlyMetrics({
      partnerA,
      partnerB,
      splitMode: 'variable',
      monthlyTarget: 0,
      entries: [
        {
          id: '10',
          date: '2026-11-10',
          description: 'Cena aniversario (50/50)',
          amount: 100000,
          kind: 'out_of_pocket',
          paidBy: 'partnerA',
          splitMode: 'equal',
        },
      ],
    });

    expect(metrics.expectedA).toBe(50000);
    expect(metrics.expectedB).toBe(50000);
    expect(metrics.netBalanceFromBToA).toBe(50000);
  });

  it('computes exact and custom expense shares properly', () => {
    expect(computeExpenseShares(100000, 0.6, 'exact', 70)).toEqual({ shareA: 70000, shareB: 30000 });
    expect(computeExpenseShares(100000, 0.6, 'exact', undefined, 25000)).toEqual({ shareA: 25000, shareB: 75000 });
    expect(computeExpenseShares(100000, 0.6, 'full_b')).toEqual({ shareA: 0, shareB: 100000 });
  });

  it('round-trips household Firefly tags reliably', () => {
    const tags = buildHouseholdTags({
      kind: 'out_of_pocket',
      paidBy: 'partnerB',
      splitMode: 'equal',
      partnerAPercent: 50,
    });
    const parsed = parseHouseholdTags(tags);
    expect(parsed.kind).toBe('out_of_pocket');
    expect(parsed.paidBy).toBe('partnerB');
    expect(parsed.splitMode).toBe('equal');
    expect(parsed.partnerAPercent).toBe(50);
  });
});
