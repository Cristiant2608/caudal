import type { FrozenMonthlySummary } from '../monthly-summary';
import {
  formatHouseholdSettlementShareText,
  formatMonthlySummaryShareText,
  MASKED_AMOUNT,
} from '../summary-export';

const sampleMonthlySummary: FrozenMonthlySummary = {
  monthKey: '2026-11',
  createdAt: '2026-12-01T10:00:00.000Z',
  currencyCode: 'COP',
  earned: 8500000,
  spent: 5100000,
  netSavings: 3400000,
  savingsRate: 40,
  fixedSpent: 3000000,
  variableSpent: 2100000,
  generalSpent: 0,
  budgetsMet: 3,
  budgetsTotal: 4,
  overBudgetNames: ['Restaurantes'],
  topCategories: [
    { name: 'Vivienda', spent: 2550000, sharePercent: 50 },
    { name: 'Mercado', spent: 1530000, sharePercent: 30 },
    { name: 'Restaurantes', spent: 1020000, sharePercent: 20 },
  ],
  uncategorizedCount: 0,
  worthFiveMinutes: [],
};

describe('summary-export', () => {
  describe('formatMonthlySummaryShareText', () => {
    test('formats a complete unmasked monthly report with income, expenses, net cashflow, budgets, and top categories', () => {
      const text = formatMonthlySummaryShareText(sampleMonthlySummary, { hideAmounts: false });

      expect(text).toContain('Caudal · Resumen Mensual (Noviembre 2026)');
      expect(text).toContain('Moneda: COP');
      expect(text).toContain('• Ingresos:');
      expect(text).toContain('8.500.000');
      expect(text).toContain('• Gastos:');
      expect(text).toContain('5.100.000');
      expect(text).toContain('• Flujo neto: +');
      expect(text).toContain('3.400.000');
      expect(text).toContain('• Tasa de ahorro: 40%');
      expect(text).toContain('• Presupuestos cumplidos: 3/4');
      expect(text).toContain('Top categorías:');
      expect(text).toContain('• Vivienda:');
      expect(text).toContain('2.550.000');
      expect(text).toContain('(50%)');
      expect(text).toContain('• Mercado:');
      expect(text).toContain('(30%)');
      expect(text).toContain('Generado con Caudal');
      expect(text).not.toContain(MASKED_AMOUNT);
    });

    test('masks all monetary amounts when hideAmounts is true while preserving percentages and counts', () => {
      const text = formatMonthlySummaryShareText(sampleMonthlySummary, { hideAmounts: true });

      expect(text).toContain('Caudal · Resumen Mensual (Noviembre 2026)');
      expect(text).toContain(`• Ingresos: ${MASKED_AMOUNT}`);
      expect(text).toContain(`• Gastos: ${MASKED_AMOUNT}`);
      expect(text).toContain(`• Flujo neto: ${MASKED_AMOUNT}`);
      expect(text).toContain('• Tasa de ahorro: 40%');
      expect(text).toContain('• Presupuestos cumplidos: 3/4');
      expect(text).toContain(`• Vivienda: ${MASKED_AMOUNT} (50%)`);
      expect(text).toContain(`• Mercado: ${MASKED_AMOUNT} (30%)`);
      expect(text).toContain('Privacidad primero');

      expect(text).not.toContain('8.500.000');
      expect(text).not.toContain('5.100.000');
      expect(text).not.toContain('3.400.000');
      expect(text).not.toContain('2.550.000');
      expect(text).not.toContain('8500000');
    });

    test('handles negative net cashflow and omits empty budgets/categories sections', () => {
      const deficitSummary: FrozenMonthlySummary = {
        ...sampleMonthlySummary,
        monthKey: '2026-01',
        currencyCode: 'USD',
        earned: 2000,
        spent: 2500,
        netSavings: -500,
        savingsRate: -25,
        budgetsMet: 0,
        budgetsTotal: 0,
        topCategories: [],
      };

      const text = formatMonthlySummaryShareText(deficitSummary);

      expect(text).toContain('Enero 2026');
      expect(text).toContain('Moneda: USD');
      expect(text).toContain('• Flujo neto: -');
      expect(text).toContain('500');
      expect(text).toContain('• Tasa de ahorro: -25%');
      expect(text).not.toContain('Presupuestos cumplidos');
      expect(text).not.toContain('Top categorías');
    });
  });

  describe('formatHouseholdSettlementShareText', () => {
    test('formats settlement when partnerB owes partnerA with full unmasked amounts', () => {
      const text = formatHouseholdSettlementShareText(
        {
          accountName: 'Cuenta del Hogar',
          currencyCode: 'COP',
          fundBalance: 1450000,
          totalContributions: 3200000,
          totalFundExpenses: 1750000,
          effectiveContributionA: 2000000,
          effectiveContributionB: 1200000,
          netBalanceFromBToA: 240000,
          splitLabel: 'Proporcional 60/40',
        },
        {
          partnerAName: 'Cristian',
          partnerBName: 'Laura',
          hideAmounts: false,
        },
      );

      expect(text).toContain('Caudal · Fondo Común (Cuenta del Hogar · Proporcional 60/40)');
      expect(text).toContain('Moneda: COP');
      expect(text).toContain('• Saldo disponible:');
      expect(text).toContain('1.450.000');
      expect(text).toContain('• Aportes totales:');
      expect(text).toContain('3.200.000');
      expect(text).toContain('- Cristian:');
      expect(text).toContain('2.000.000');
      expect(text).toContain('- Laura:');
      expect(text).toContain('1.200.000');
      expect(text).toContain('• Gastos del hogar:');
      expect(text).toContain('1.750.000');
      expect(text).toContain('• Compensación: Laura debe compensar');
      expect(text).toContain('240.000');
      expect(text).toContain('a Cristian');
      expect(text).not.toContain(MASKED_AMOUNT);
    });

    test('formats settlement when partnerA owes partnerB', () => {
      const text = formatHouseholdSettlementShareText(
        {
          currencyCode: 'COP',
          fundBalance: 500000,
          totalContributions: 2000000,
          totalFundExpenses: 1500000,
          netBalanceFromBToA: -180000,
        },
        {
          partnerAName: 'Cristian',
          partnerBName: 'Laura',
        },
      );

      expect(text).toContain('• Compensación: Cristian debe compensar');
      expect(text).toContain('180.000');
      expect(text).toContain('a Laura');
    });

    test('reports settled state when net balance is within threshold', () => {
      const text = formatHouseholdSettlementShareText(
        {
          currencyCode: 'COP',
          fundBalance: 900000,
          totalContributions: 2000000,
          totalFundExpenses: 1100000,
          netBalanceFromBToA: 45,
        },
        {
          partnerAName: 'Cristian',
          partnerBName: 'Laura',
        },
      );

      expect(text).toContain('• Compensación: Al día (sin saldos pendientes)');
    });

    test('masks all household amounts when hideAmounts is true', () => {
      const text = formatHouseholdSettlementShareText(
        {
          accountName: 'Fondo Casa',
          currencyCode: 'COP',
          fundBalance: 1450000,
          totalContributions: 3200000,
          totalFundExpenses: 1750000,
          effectiveContributionA: 2000000,
          effectiveContributionB: 1200000,
          netBalanceFromBToA: 240000,
        },
        {
          partnerAName: 'Cristian',
          partnerBName: 'Laura',
          hideAmounts: true,
        },
      );

      expect(text).toContain(`• Saldo disponible: ${MASKED_AMOUNT}`);
      expect(text).toContain(`• Aportes totales: ${MASKED_AMOUNT}`);
      expect(text).toContain(`  - Cristian: ${MASKED_AMOUNT}`);
      expect(text).toContain(`  - Laura: ${MASKED_AMOUNT}`);
      expect(text).toContain(`• Gastos del hogar: ${MASKED_AMOUNT}`);
      expect(text).toContain(`• Compensación: Laura debe compensar ${MASKED_AMOUNT} a Cristian`);
      expect(text).toContain('Privacidad primero');

      expect(text).not.toContain('1.450.000');
      expect(text).not.toContain('3.200.000');
      expect(text).not.toContain('1.750.000');
      expect(text).not.toContain('240.000');
    });
  });
});
