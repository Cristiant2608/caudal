import {
  fetchSubscriptionsWithFallback,
  normalizeSubscriptionItem,
} from '../subscriptions-adapter';

describe('subscriptions-adapter', () => {
  const referenceDate = '2026-05-15T12:00:00Z';

  describe('normalizeSubscriptionItem', () => {
    it('normalizes camelCase subscription records and computes upcoming status', () => {
      const item = normalizeSubscriptionItem(
        {
          id: '10',
          type: 'subscriptions',
          attributes: {
            name: 'Streaming Service',
            active: true,
            amountMin: '14.00',
            amountMax: '16.00',
            currencyId: '1',
            currencyCode: 'USD',
            currencySymbol: '$',
            nextExpectedMatch: '2026-05-20T00:00:00Z',
            payDates: ['2026-05-20T00:00:00Z'],
            paidDates: [],
            currentPaidAmount: '0',
          },
        },
        referenceDate,
      );

      expect(item).toEqual({
        id: '10',
        name: 'Streaming Service',
        active: true,
        amountMin: 14,
        amountMax: 16,
        expectedAmount: 15,
        currentPaidAmount: 0,
        nextExpectedMatch: '2026-05-20T00:00:00Z',
        payDates: ['2026-05-20T00:00:00Z'],
        paidDates: [],
        currencyId: '1',
        currencyCode: 'USD',
        currencySymbol: '$',
        status: 'upcoming',
      });
    });

    it('normalizes snake_case bill records and marks paid when paid_dates is present', () => {
      const item = normalizeSubscriptionItem(
        {
          id: '22',
          type: 'bills',
          attributes: {
            name: 'Internet',
            active: true,
            amount_min: '50.00',
            amount_max: '50.00',
            currency_id: '2',
            currency_code: 'EUR',
            currency_symbol: '€',
            next_expected_match: '2026-06-01T00:00:00Z',
            pay_dates: ['2026-05-01T00:00:00Z'],
            paid_dates: [
              {
                transaction_group_id: '101',
                transaction_journal_id: '201',
                date: '2026-05-02T00:00:00Z',
                amount: '50.00',
              },
            ],
          },
        },
        referenceDate,
      );

      expect(item?.status).toBe('paid');
      expect(item?.currentPaidAmount).toBe(50);
      expect(item?.paidDates).toHaveLength(1);
      expect(item?.paidDates[0].transactionGroupId).toBe('101');
      expect(item?.currencyCode).toBe('EUR');
    });

    it('marks unpaid past-due subscriptions as overdue', () => {
      const item = normalizeSubscriptionItem(
        {
          id: '33',
          type: 'subscriptions',
          attributes: {
            name: 'Rent',
            active: true,
            amountMin: '1200.00',
            amountMax: '1200.00',
            currencyCode: 'USD',
            currencySymbol: '$',
            nextExpectedMatch: '2026-05-10T00:00:00Z',
            payDates: ['2026-05-10T00:00:00Z'],
            paidDates: [],
          },
        },
        referenceDate,
      );

      expect(item?.status).toBe('overdue');
    });
  });

  describe('fetchSubscriptionsWithFallback', () => {
    it('calls /api/v1/subscriptions when preferSubscriptions is true', async () => {
      const apiFetch = jest.fn().mockResolvedValue({
        data: [
          {
            id: '1',
            type: 'subscriptions',
            attributes: {
              name: 'Streaming Service',
              active: true,
              amountMin: '12.99',
              amountMax: '12.99',
              currencyCode: 'USD',
              currencySymbol: '$',
              nextExpectedMatch: '2026-05-22T00:00:00Z',
              payDates: ['2026-05-22T00:00:00Z'],
              paidDates: [],
            },
          },
        ],
      });

      const result = await fetchSubscriptionsWithFallback(
        apiFetch,
        'start=2026-05-01&end=2026-05-31',
        true,
        referenceDate,
      );

      expect(apiFetch).toHaveBeenCalledTimes(1);
      expect(apiFetch).toHaveBeenCalledWith({
        url: '/api/v1/subscriptions?start=2026-05-01&end=2026-05-31',
      });
      expect(result.source).toBe('subscriptions');
      expect(result.fellBack).toBe(false);
      expect(result.items).toHaveLength(1);
      expect(result.items[0].name).toBe('Streaming Service');
    });

    it.each([404, 405, 501])(
      'falls back to /api/v1/bills on HTTP %i from /api/v1/subscriptions',
      async (statusCode) => {
        const apiFetch = jest
          .fn()
          .mockRejectedValueOnce({ response: { status: statusCode } })
          .mockResolvedValueOnce({
            data: [
              {
                id: '2',
                type: 'bills',
                attributes: {
                  name: 'Internet',
                  active: true,
                  amountMin: '45.00',
                  amountMax: '45.00',
                  currencyCode: 'USD',
                  currencySymbol: '$',
                  nextExpectedMatch: '2026-05-25T00:00:00Z',
                  payDates: ['2026-05-25T00:00:00Z'],
                  paidDates: [],
                },
              },
            ],
          });

        const result = await fetchSubscriptionsWithFallback(
          apiFetch,
          'start=2026-05-01&end=2026-05-31',
          true,
          referenceDate,
        );

        expect(apiFetch).toHaveBeenCalledTimes(2);
        expect(apiFetch).toHaveBeenNthCalledWith(1, {
          url: '/api/v1/subscriptions?start=2026-05-01&end=2026-05-31',
        });
        expect(apiFetch).toHaveBeenNthCalledWith(2, {
          url: '/api/v1/bills?start=2026-05-01&end=2026-05-31',
        });
        expect(result.source).toBe('bills');
        expect(result.fellBack).toBe(true);
        expect(result.items).toHaveLength(1);
        expect(result.items[0].name).toBe('Internet');
      },
    );

    it('calls /api/v1/bills directly when preferSubscriptions is false', async () => {
      const apiFetch = jest.fn().mockResolvedValue({ data: [] });

      const result = await fetchSubscriptionsWithFallback(
        apiFetch,
        '?start=2026-05-01&end=2026-05-31',
        false,
        referenceDate,
      );

      expect(apiFetch).toHaveBeenCalledTimes(1);
      expect(apiFetch).toHaveBeenCalledWith({
        url: '/api/v1/bills?start=2026-05-01&end=2026-05-31',
      });
      expect(result.source).toBe('bills');
      expect(result.fellBack).toBe(false);
    });

    it('re-throws non-fallback errors such as 401 or 500', async () => {
      const apiFetch = jest.fn().mockRejectedValue({ response: { status: 401 } });

      await expect(
        fetchSubscriptionsWithFallback(apiFetch, 'start=2026-05-01&end=2026-05-31', true),
      ).rejects.toEqual({ response: { status: 401 } });
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
  });
});
