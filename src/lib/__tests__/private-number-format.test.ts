import React from 'react';
import renderer, { act } from 'react-test-renderer';
import * as reactRedux from 'react-redux';
import { usePrivateNumberFormat } from '../use-private-number-format';

type MockState = {
  configuration: {
    hideBalance: boolean;
  };
};

type FormatterFn = (currencyCode: string, value: number | bigint | string) => string;

function renderFormatter(): FormatterFn {
  const ref: { current: FormatterFn | null } = { current: null };

  function TestComponent() {
    ref.current = usePrivateNumberFormat();
    return null;
  }

  act(() => {
    renderer.create(React.createElement(TestComponent));
  });

  expect(ref.current).toBeDefined();
  if (!ref.current) {
    throw new Error('Expected usePrivateNumberFormat to return a formatter function');
  }

  return ref.current;
}

describe('usePrivateNumberFormat hook', () => {
  let useSelectorMock: jest.SpyInstance;

  beforeEach(() => {
    useSelectorMock = jest.spyOn(reactRedux, 'useSelector');
  });

  afterEach(() => {
    useSelectorMock.mockRestore();
  });

  describe('when hideBalance is false', () => {
    beforeEach(() => {
      useSelectorMock.mockImplementation((selector: (state: MockState) => unknown) => selector({
        configuration: { hideBalance: false },
      }));
    });

    test('returns a formatter function when called without arguments', () => {
      const formatter = renderFormatter();

      expect(typeof formatter).toBe('function');
      const formatted = formatter('USD', 123.45);
      expect(formatted).not.toBe('••••');
      expect(formatted).toMatch(/123/);
    });

    test('returns formatted currency when called with direct arguments', () => {
      let result = '';

      function TestComponent() {
        result = usePrivateNumberFormat('USD', 99.99);
        return null;
      }

      act(() => {
        renderer.create(React.createElement(TestComponent));
      });

      expect(result).not.toBe('••••');
      expect(result).toMatch(/99\.99|99,99/);
    });

    test('handles negative values and zero correctly', () => {
      const formatFn = renderFormatter();

      const negativeResult = formatFn('USD', -50);
      expect(negativeResult).not.toBe('••••');
      expect(negativeResult).toMatch(/50/);

      const zeroResult = formatFn('USD', 0);
      expect(zeroResult).not.toBe('••••');
      expect(zeroResult).toMatch(/0/);
    });

    test('handles string value amounts correctly', () => {
      const formatFn = renderFormatter();

      const strResult = formatFn('EUR', '250.75');
      expect(strResult).not.toBe('••••');
      expect(strResult).toMatch(/250/);
    });
  });

  describe('when hideBalance is true', () => {
    beforeEach(() => {
      useSelectorMock.mockImplementation((selector: (state: MockState) => unknown) => selector({
        configuration: { hideBalance: true },
      }));
    });

    test('returns "••••" from formatter function', () => {
      const formatFn = renderFormatter();

      expect(formatFn('USD', 123.45)).toBe('••••');
      expect(formatFn('EUR', 0)).toBe('••••');
      expect(formatFn('GBP', -100)).toBe('••••');
    });

    test('returns "••••" when called directly with arguments', () => {
      let result = '';

      function TestComponent() {
        result = usePrivateNumberFormat('USD', 500);
        return null;
      }

      act(() => {
        renderer.create(React.createElement(TestComponent));
      });

      expect(result).toBe('••••');
    });
  });

  describe('reactivity on hideBalance change', () => {
    test('updates returned value when hideBalance changes', () => {
      let isHidden = false;
      useSelectorMock.mockImplementation((selector: (state: MockState) => unknown) => selector({
        configuration: { hideBalance: isHidden },
      }));

      let currentFormatted = '';

      function TestComponent() {
        const format = usePrivateNumberFormat();
        currentFormatted = format('USD', 75);
        return null;
      }

      let testInstance: renderer.ReactTestRenderer;
      act(() => {
        testInstance = renderer.create(React.createElement(TestComponent));
      });

      expect(currentFormatted).not.toBe('••••');
      expect(currentFormatted).toMatch(/75/);

      // Toggle hideBalance to true
      isHidden = true;
      act(() => {
        testInstance.update(React.createElement(TestComponent));
      });

      expect(currentFormatted).toBe('••••');
    });
  });
});
