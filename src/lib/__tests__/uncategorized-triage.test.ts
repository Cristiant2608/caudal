import { initialSplit, TransactionSplitType, TransactionType } from '../../models/transactions';
import {
  buildAutoCategoryRulePayload,
  buildCategoryUpdatePayload,
  extractUncategorizedTransactions,
} from '../uncategorized-triage';

const makeSplit = (overrides: Partial<TransactionSplitType> = {}): TransactionSplitType => ({
  ...initialSplit(),
  order: 0,
  type: 'withdrawal',
  description: 'COMPRA ESTAB TIENDA D1 0439 BOGOTA',
  amount: '45200.00',
  currencyCode: 'COP',
  currencySymbol: '$',
  date: '2026-04-10T14:30:00-05:00',
  sourceId: 12,
  sourceName: 'Bancolombia Ahorros',
  destinationId: 99,
  destinationName: 'Tienda D1',
  categoryId: '',
  categoryName: '',
  budgetId: '4',
  budgetName: 'Mercado',
  billId: '7',
  billName: 'Factura Mensual',
  tags: ['auto-sync', 'bogota'],
  notes: 'Compra semanal',
  foreignAmount: '',
  foreignCurrencyId: '',
  ...overrides,
});

const makeTransaction = (
  id: string,
  splits: TransactionSplitType[],
  groupTitle = '',
): TransactionType => ({
  id,
  type: 'transactions',
  attributes: {
    groupTitle,
    transactions: splits,
    user: '1',
    createdAt: '2026-04-10T14:30:00-05:00',
    updatedAt: '2026-04-10T14:30:00-05:00',
  },
});

describe('extractUncategorizedTransactions', () => {
  it('extracts uncategorized withdrawals and deposits and normalizes fields', () => {
    const withdrawal = makeTransaction('101', [makeSplit()]);
    const deposit = makeTransaction('102', [
      makeSplit({
        type: 'deposit',
        description: 'PAGO NOMINA EMPRESA',
        amount: '3500000',
        categoryName: '   ',
        sourceName: 'Empresa SAS',
        destinationName: 'Bancolombia Ahorros',
      }),
    ]);
    const categorized = makeTransaction('103', [
      makeSplit({ categoryName: 'Alimentación', categoryId: '5' }),
    ]);
    const transfer = makeTransaction('104', [
      makeSplit({ type: 'transfer', categoryName: '' }),
    ]);
    const opening = makeTransaction('105', [
      makeSplit({ type: 'opening balance', categoryName: '' }),
    ]);

    const result = extractUncategorizedTransactions([
      withdrawal,
      deposit,
      categorized,
      transfer,
      opening,
    ]);

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: '101',
      description: 'COMPRA ESTAB TIENDA D1 0439 BOGOTA',
      cleanMerchant: 'Tiendas D1',
      amount: '45200.00',
      currencyCode: 'COP',
      currencySymbol: '$',
      date: '2026-04-10T14:30:00-05:00',
      sourceName: 'Bancolombia Ahorros',
      destinationName: 'Tienda D1',
      type: 'withdrawal',
      rawSplits: withdrawal.attributes.transactions,
    });
    expect(result[1].id).toBe('102');
    expect(result[1].type).toBe('deposit');
    expect(result[1].destinationName).toBe('Bancolombia Ahorros');
  });

  it('handles empty, nullish, and malformed transactions gracefully', () => {
    expect(extractUncategorizedTransactions([])).toEqual([]);
    expect(extractUncategorizedTransactions(null)).toEqual([]);
    expect(extractUncategorizedTransactions(undefined)).toEqual([]);

    const malformed = {
      id: '200',
      type: 'transactions',
      attributes: {
        groupTitle: '',
        transactions: [],
        user: '1',
        createdAt: '',
        updatedAt: '',
      },
    } as TransactionType;

    expect(extractUncategorizedTransactions([malformed])).toEqual([]);
  });

  it('converts Date instances in split.date into ISO strings', () => {
    const dt = new Date('2026-04-12T10:15:00.000Z');
    const tx = makeTransaction('301', [makeSplit({ date: dt })]);
    const [item] = extractUncategorizedTransactions([tx]);

    expect(item.date).toBe('2026-04-12T10:15:00.000Z');
  });
});

describe('buildCategoryUpdatePayload', () => {
  it('preserves every split and its fields while setting category_name and category_id', () => {
    const split1 = makeSplit({
      order: 0,
      amount: '45.200,50',
      foreignAmount: '11,25',
      foreignCurrencyId: '2',
      foreignCurrencyCode: 'USD',
    });
    const split2 = makeSplit({
      order: 1,
      description: 'Propina',
      amount: '5000',
      tags: ['tip'],
      notes: 'Efectivo',
      budgetId: '',
      budgetName: '',
    });

    const payload = buildCategoryUpdatePayload([split1, split2], '  Mercado  ', ' 18 ');

    expect(payload.apply_rules).toBe(false);
    expect(payload.fire_webhooks).toBe(true);
    expect(payload.transactions).toHaveLength(2);

    expect(payload.transactions[0]).toEqual({
      order: 0,
      type: 'withdrawal',
      date: '2026-04-10T14:30:00-05:00',
      amount: '45200.50',
      description: 'COMPRA ESTAB TIENDA D1 0439 BOGOTA',
      currency_code: 'COP',
      source_id: 12,
      source_name: 'Bancolombia Ahorros',
      destination_id: 99,
      destination_name: 'Tienda D1',
      category_name: 'Mercado',
      category_id: '18',
      budget_id: '4',
      budget_name: 'Mercado',
      bill_id: '7',
      bill_name: 'Factura Mensual',
      tags: ['auto-sync', 'bogota'],
      notes: 'Compra semanal',
      foreign_amount: '11.25',
      foreign_currency_id: '2',
      foreign_currency_code: 'USD',
    });

    expect(payload.transactions[1].order).toBe(1);
    expect(payload.transactions[1].description).toBe('Propina');
    expect(payload.transactions[1].category_name).toBe('Mercado');
    expect(payload.transactions[1].category_id).toBe('18');
    expect(payload.transactions[1].tags).toEqual(['tip']);
    expect(payload.transactions[1].foreign_amount).toBeNull();
  });

  it('omits category_id when categoryId is not provided or blank', () => {
    const split = makeSplit();
    const withoutId = buildCategoryUpdatePayload([split], 'Transporte');
    const withBlankId = buildCategoryUpdatePayload([split], 'Transporte', '   ');

    expect(withoutId.transactions[0].category_name).toBe('Transporte');
    expect(withoutId.transactions[0].category_id).toBeUndefined();
    expect('category_id' in withoutId.transactions[0]).toBe(false);
    expect('category_id' in withBlankId.transactions[0]).toBe(false);
  });
});

describe('buildAutoCategoryRulePayload', () => {
  it('builds a Firefly III store-journal rule payload with description_contains and set_category', () => {
    const payload = buildAutoCategoryRulePayload('  Tiendas D1  ', '  Mercado  ', '3');

    expect(payload).toEqual({
      title: 'Auto: Tiendas D1 -> Mercado',
      rule_group_id: '3',
      trigger: 'store-journal',
      active: true,
      strict: false,
      stop_processing: false,
      triggers: [
        {
          type: 'description_contains',
          value: 'Tiendas D1',
          active: true,
        },
      ],
      actions: [
        {
          type: 'set_category',
          value: 'Mercado',
          active: true,
        },
      ],
    });
  });

  it('truncates long merchant triggers in title and defaults blank ruleGroupId to 1', () => {
    const longTrigger = 'COMPRA ESTABLECIMIENTO SUPERMERCADO MUY LARGO BOGOTA COLOMBIA';
    const payload = buildAutoCategoryRulePayload(longTrigger, 'Hogar', '');

    expect(payload.rule_group_id).toBe('1');
    expect(payload.title).toBe(`Auto: ${longTrigger.slice(0, 40)} -> Hogar`);
    expect(payload.triggers[0].value).toBe(longTrigger);
  });
});
