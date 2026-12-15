import { localNumberFormat } from '../common';

describe('currency sanitization and formatting in localNumberFormat', () => {
  it('formats standard valid 3-letter currency codes', () => {
    const usd = localNumberFormat('USD', 123.45);
    expect(usd).toContain('123.45');

    const eur = localNumberFormat('EUR', 50);
    expect(eur).toContain('50');

    const gbp = localNumberFormat('GBP', 100);
    expect(gbp).toContain('100');
  });

  it('normalizes lowercase currency codes and trims whitespace', () => {
    const fromLower = localNumberFormat('usd', 42);
    expect(fromLower).toContain('42');

    const withSpaces = localNumberFormat('  EUR  ', 85);
    expect(withSpaces).toContain('85');
  });

  it('safely falls back to USD when currency code is empty, null, or undefined', () => {
    const empty = localNumberFormat('', 100);
    expect(empty).toContain('100');

    const spacesOnly = localNumberFormat('   ', 100);
    expect(spacesOnly).toContain('100');

    const nullValue = localNumberFormat(null as unknown as string, 100);
    expect(nullValue).toContain('100');

    const undefinedValue = localNumberFormat(undefined as unknown as string, 100);
    expect(undefinedValue).toContain('100');
  });

  it('safely falls back to USD for custom, corrupt, or invalid currency codes without throwing RangeError', () => {
    expect(() => localNumberFormat('CUSTOM', 150)).not.toThrow();
    const custom = localNumberFormat('CUSTOM', 150);
    expect(custom).toContain('150');

    expect(() => localNumberFormat('$$$', 75)).not.toThrow();
    const symbols = localNumberFormat('$$$', 75);
    expect(symbols).toContain('75');

    expect(() => localNumberFormat('123', 99)).not.toThrow();
    const numbers = localNumberFormat('123', 99);
    expect(numbers).toContain('99');

    expect(() => localNumberFormat('US', 25)).not.toThrow();
    const tooShort = localNumberFormat('US', 25);
    expect(tooShort).toContain('25');

    expect(() => localNumberFormat('USDD', 25)).not.toThrow();
    const tooLong = localNumberFormat('USDD', 25);
    expect(tooLong).toContain('25');

    expect(() => localNumberFormat('INVALID_CURRENCY', 300)).not.toThrow();
    const invalidLong = localNumberFormat('INVALID_CURRENCY', 300);
    expect(invalidLong).toContain('300');
  });

  it('handles zero, negative numbers, and BigInt amounts gracefully', () => {
    const zero = localNumberFormat('USD', 0);
    expect(zero).toContain('0');

    const negative = localNumberFormat('USD', -45.5);
    expect(negative).toContain('45.50');

    const bigintVal = localNumberFormat('USD', BigInt(1000));
    expect(bigintVal).toContain('1,000');
  });
});
