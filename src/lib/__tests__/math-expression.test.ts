import { evaluateMathExpression, isMathExpression } from '../math-expression';

describe('math-expression evaluator', () => {
  describe('isMathExpression', () => {
    it('detects simple arithmetic expressions', () => {
      expect(isMathExpression('15000+4500')).toBe(true);
      expect(isMathExpression('20000-5000')).toBe(true);
      expect(isMathExpression('12000*2')).toBe(true);
      expect(isMathExpression('12000x2')).toBe(true);
      expect(isMathExpression('12000X2')).toBe(true);
      expect(isMathExpression('12000×2')).toBe(true);
      expect(isMathExpression('50000/2')).toBe(true);
      expect(isMathExpression('50000÷2')).toBe(true);
      expect(isMathExpression('(100 + 50) * 2')).toBe(true);
    });

    it('rejects plain numbers or non-math strings', () => {
      expect(isMathExpression('15000')).toBe(false);
      expect(isMathExpression('-15000')).toBe(false);
      expect(isMathExpression('+15000')).toBe(false);
      expect(isMathExpression('15000.50')).toBe(false);
      expect(isMathExpression('')).toBe(false);
      expect(isMathExpression('hello world')).toBe(false);
    });
  });

  describe('evaluateMathExpression', () => {
    it('evaluates basic addition', () => {
      expect(evaluateMathExpression('15000+4500')).toBe('19500');
      expect(evaluateMathExpression('15000 + 4500')).toBe('19500');
      expect(evaluateMathExpression('100 + 200 + 300')).toBe('600');
    });

    it('evaluates basic subtraction', () => {
      expect(evaluateMathExpression('20000-5000')).toBe('15000');
      expect(evaluateMathExpression('20000 - 5000')).toBe('15000');
      expect(evaluateMathExpression('100 - 20 - 30')).toBe('50');
    });

    it('evaluates multiplication with various symbols (*, x, X, ×)', () => {
      expect(evaluateMathExpression('12000*2')).toBe('24000');
      expect(evaluateMathExpression('12000 * 2')).toBe('24000');
      expect(evaluateMathExpression('12000x2')).toBe('24000');
      expect(evaluateMathExpression('12000X3')).toBe('36000');
      expect(evaluateMathExpression('12000×2')).toBe('24000');
    });

    it('evaluates division with / and ÷', () => {
      expect(evaluateMathExpression('50000/2')).toBe('25000');
      expect(evaluateMathExpression('50000 / 2')).toBe('25000');
      expect(evaluateMathExpression('50000÷2')).toBe('25000');
      expect(evaluateMathExpression('100 / 3')).toBe('33.33');
    });

    it('respects operator precedence (* and / over + and -)', () => {
      expect(evaluateMathExpression('10 + 5 * 2')).toBe('20');
      expect(evaluateMathExpression('100 - 20 / 2')).toBe('90');
      expect(evaluateMathExpression('2 * 3 + 4 * 5')).toBe('26');
    });

    it('respects parenthesis grouping', () => {
      expect(evaluateMathExpression('(10 + 5) * 2')).toBe('30');
      expect(evaluateMathExpression('(100 - 20) / 2')).toBe('40');
      expect(evaluateMathExpression('2 * (3 + (4 * 5))')).toBe('46');
    });

    it('handles decimal values and comma decimal separator', () => {
      expect(evaluateMathExpression('15.5 + 4.5')).toBe('20');
      expect(evaluateMathExpression('15,5 + 4,5')).toBe('20');
      expect(evaluateMathExpression('10.25 * 3')).toBe('30.75');
      expect(evaluateMathExpression('0.1 + 0.2')).toBe('0.3');
    });

    it('handles unary minus and plus', () => {
      expect(evaluateMathExpression('-500 + 1000')).toBe('500');
      expect(evaluateMathExpression('1000 + -500')).toBe('500');
    });

    it('returns unmodified input for plain numbers', () => {
      expect(evaluateMathExpression('15000')).toBe('15000');
      expect(evaluateMathExpression('15000.50')).toBe('15000.50');
      expect(evaluateMathExpression('-5000')).toBe('-5000');
      expect(evaluateMathExpression('')).toBe('');
    });

    it('returns unmodified input for invalid or incomplete expressions without throwing', () => {
      expect(evaluateMathExpression('15000+')).toBe('15000+');
      expect(evaluateMathExpression('12000*')).toBe('12000*');
      expect(evaluateMathExpression('(100+50')).toBe('(100+50');
      expect(evaluateMathExpression('100/0')).toBe('100/0');
      expect(evaluateMathExpression('abc + def')).toBe('abc + def');
    });
  });
});
