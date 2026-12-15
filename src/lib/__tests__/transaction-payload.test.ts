import transactionPayload, { normalizeTransactionAmount } from '../transaction-payload';
import { initialSplit } from '../../models/transactions';

describe('normalizeTransactionAmount', () => {
  it('handles plain numbers and decimal formats', () => {
    expect(normalizeTransactionAmount('15000')).toBe('15000');
    expect(normalizeTransactionAmount('15000.50')).toBe('15000.50');
    expect(normalizeTransactionAmount('15000,50')).toBe('15000.50');
  });

  it('handles Colombian/US thousands separators while preserving 3-decimal amounts', () => {
    expect(normalizeTransactionAmount('3.125')).toBe('3.125');
    expect(normalizeTransactionAmount('1.250.000')).toBe('1250000');
    expect(normalizeTransactionAmount('1.250.000,75')).toBe('1250000.75');
    expect(normalizeTransactionAmount('1,250,000')).toBe('1250000');
    expect(normalizeTransactionAmount('1,250,000.75')).toBe('1250000.75');
    expect(normalizeTransactionAmount('$ 20000 COP')).toBe('20000');
  });

  it('evaluates math expressions before submit', () => {
    expect(normalizeTransactionAmount('15000+4500')).toBe('19500');
    expect(normalizeTransactionAmount('20000*2-5000')).toBe('35000');
  });

  it('normalizes amounts inside transactionPayload', () => {
    const split = {
      ...initialSplit(),
      amount: '15000+5000',
      foreignAmount: '12,50',
      description: 'Almuerzo',
      sourceName: 'Checking',
    };
    const payload = transactionPayload([split], 'Grupo');
    expect(payload.transactions[0].amount).toBe('20000');
    expect(payload.transactions[0].foreign_amount).toBe('12.50');
    expect(payload.apply_rules).toBe(true);
  });
});
