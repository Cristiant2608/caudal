import { applyPredictedTransaction } from '../transaction-autocomplete';
import transactionsModel, { initialSplit, TransactionType } from '../../models/transactions';

describe('Transaction predictive autocomplete and getTransaction', () => {
  const currentSplit = {
    ...initialSplit(),
    description: 'Starbucks Coffee',
    amount: '5.50',
  };

  const samplePreviousTransaction: TransactionType = {
    id: '123',
    type: 'transactions',
    attributes: {
      groupTitle: 'Starbucks',
      user: 'test-user',
      createdAt: '2026-10-26T12:00:00Z',
      updatedAt: '2026-10-26T12:00:00Z',
      transactions: [
        {
          ...initialSplit(),
          description: 'Starbucks Coffee',
          amount: '4.80',
          sourceId: 10,
          sourceName: 'Daily Checking',
          destinationId: 20,
          destinationName: 'Starbucks Expense',
          currencyCode: 'EUR',
          currencySymbol: '€',
          currencyDecimalPlaces: 2,
          categoryId: '30',
          categoryName: 'Coffee & Snacks',
          budgetId: '40',
          budgetName: 'Discretionary',
          billId: '50',
          billName: 'Monthly Coffee Club',
        },
      ],
    },
  };

  test('applies predicted fields from previous transaction to current split', () => {
    const updated = applyPredictedTransaction(currentSplit, samplePreviousTransaction);

    expect(updated.description).toBe('Starbucks Coffee');
    expect(updated.amount).toBe('5.50');
    expect(updated.sourceId).toBe(10);
    expect(updated.sourceName).toBe('Daily Checking');
    expect(updated.destinationId).toBe(20);
    expect(updated.destinationName).toBe('Starbucks Expense');
    expect(updated.currencyCode).toBe('EUR');
    expect(updated.currencySymbol).toBe('€');
    expect(updated.currencyDecimalPlaces).toBe(2);
    expect(updated.categoryId).toBe('30');
    expect(updated.categoryName).toBe('Coffee & Snacks');
    expect(updated.budgetId).toBe('40');
    expect(updated.budgetName).toBe('Discretionary');
    expect(updated.billId).toBe('50');
    expect(updated.billName).toBe('Monthly Coffee Club');
  });

  test('returns current split unchanged if previous transaction has no splits or is null', () => {
    expect(applyPredictedTransaction(currentSplit, null)).toEqual(currentSplit);
    expect(applyPredictedTransaction(currentSplit, undefined)).toEqual(currentSplit);
    expect(applyPredictedTransaction(currentSplit, { attributes: { transactions: [] } } as unknown as TransactionType)).toEqual(currentSplit);
  });

  test('handles previous transaction splits without optional budget or bill', () => {
    const withoutOptional: TransactionType = {
      ...samplePreviousTransaction,
      attributes: {
        ...samplePreviousTransaction.attributes,
        transactions: [
          {
            ...initialSplit(),
            description: 'Groceries',
            sourceId: 5,
            sourceName: 'Checking',
            destinationId: 6,
            destinationName: 'Supermarket',
            categoryId: '7',
            categoryName: 'Food',
            budgetId: '',
            budgetName: '',
            billId: '',
            billName: '',
          },
        ],
      },
    };

    const updated = applyPredictedTransaction(currentSplit, withoutOptional);
    expect(updated.sourceId).toBe(5);
    expect(updated.sourceName).toBe('Checking');
    expect(updated.categoryId).toBe('7');
    expect(updated.categoryName).toBe('Food');
    expect(updated.budgetId).toBe('');
    expect(updated.billId).toBe('');
  });

  test('getTransaction calls configuration.apiFetch with correct url and returns transaction', async () => {
    const mockApiFetch = jest.fn().mockResolvedValue({
      data: samplePreviousTransaction,
    });

    const dispatch = {
      configuration: {
        apiFetch: mockApiFetch,
      },
    };

    const effectsFactory = transactionsModel.effects as unknown as (d: unknown) => {
      getTransaction: (id: string) => Promise<TransactionType>
    };
    const effects = effectsFactory(dispatch);
    const result = await effects.getTransaction('123');

    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    expect(mockApiFetch).toHaveBeenCalledWith({
      url: '/api/v1/transactions/123',
    });
    expect(result).toEqual(samplePreviousTransaction);
  });
});
