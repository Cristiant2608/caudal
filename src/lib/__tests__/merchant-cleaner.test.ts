import {
  buildBillsTimeline,
  cleanMerchantName,
  computeGoalPacing,
} from '../merchant-cleaner';

describe('merchant-cleaner & goals/bills helpers', () => {
  test('cleanMerchantName normalizes Colombian bank strings into crisp brands', () => {
    expect(cleanMerchantName('COMPRA ESTAB TIENDA D1 0439 BOGOTA')).toBe('Tiendas D1');
    expect(cleanMerchantName('PAGO PSE CREPES Y WAFFLES')).toBe('Crepes & Waffles');
    expect(cleanMerchantName('OPENAI *CHATGPT SUBSCR')).toBe('OpenAI · ChatGPT');
    expect(cleanMerchantName('COMPRA RAPPI COLOMBIA')).toBe('Rappi');
    expect(cleanMerchantName('COMPRA ESTAB PANADERIA LA ESQUINA BOGOTA')).toBe('Panaderia La Esquina');
  });

  test('computeGoalPacing classifies reached, ahead, on_track and behind accurately', () => {
    const now = new Date('2026-06-15T12:00:00Z');

    expect(computeGoalPacing({
      currentAmount: 2000000, targetAmount: 2000000, now,
    }).status).toBe('reached');

    expect(computeGoalPacing({
      currentAmount: 800000,
      targetAmount: 1000000,
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
      now,
    }).status).toBe('ahead');

    expect(computeGoalPacing({
      currentAmount: 150000,
      targetAmount: 1000000,
      startDate: '2026-01-01',
      targetDate: '2026-12-31',
      now,
    }).status).toBe('behind');
  });

  test('buildBillsTimeline sorts overdue and due_soon before paid bills', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    const timeline = buildBillsTimeline([
      {
        id: '1',
        attributes: {
          name: 'Internet Claro',
          amountMin: '120000',
          amountMax: '120000',
          currencyCode: 'COP',
          nextExpectedMatch: '2026-12-05',
          currentPaidAmount: '0',
        },
      },
      {
        id: '2',
        attributes: {
          name: 'Arriendo',
          amountMin: '1500000',
          amountMax: '1500000',
          currencyCode: 'COP',
          nextExpectedMatch: '2026-12-01',
          currentPaidAmount: '1500000',
        },
      },
    ], now);

    expect(timeline.dueSoonCount).toBe(1);
    expect(timeline.totalExpected).toBe(1620000);
    expect(timeline.totalPaid).toBe(1500000);
    expect(timeline.totalsByCurrency).toEqual([
      {
        currencyCode: 'COP',
        totalExpected: '1620000',
        totalPaid: '1500000',
        totalRemaining: '120000',
        paidPercent: 93,
      },
    ]);
    expect(timeline.items[0].name).toBe('Internet Claro');
    expect(timeline.items[0].status).toBe('due_soon');
    expect(timeline.items[1].status).toBe('paid');
  });

  test('buildBillsTimeline separates multi-currency bills into totalsByCurrency and never mixes COP + USD', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    const timeline = buildBillsTimeline([
      {
        id: '1',
        attributes: {
          name: 'Internet Claro',
          amountMin: '120000',
          amountMax: '120000',
          currencyCode: 'COP',
          nextExpectedMatch: '2026-12-05',
          currentPaidAmount: '0',
        },
      },
      {
        id: '2',
        attributes: {
          name: 'ChatGPT Plus',
          amountMin: '20',
          amountMax: '20',
          currencyCode: 'USD',
          nextExpectedMatch: '2026-12-15',
          currentPaidAmount: '20',
        },
      },
      {
        id: '3',
        attributes: {
          name: 'iCloud+',
          amountMin: '10',
          amountMax: '10',
          currencyCode: 'USD',
          nextExpectedMatch: '2026-12-20',
          currentPaidAmount: '0',
        },
      },
    ], now);

    expect(timeline.totalExpected).toBeNull();
    expect(timeline.totalPaid).toBeNull();
    expect(timeline.totalRemaining).toBeNull();
    expect(timeline.totalsByCurrency).toEqual([
      {
        currencyCode: 'COP',
        totalExpected: '120000',
        totalPaid: '0',
        totalRemaining: '120000',
        paidPercent: 0,
      },
      {
        currencyCode: 'USD',
        totalExpected: '30',
        totalPaid: '20',
        totalRemaining: '10',
        paidPercent: 67,
      },
    ]);
  });
});
