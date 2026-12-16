import {
  buildUpcomingPaymentsTimeline,
  createRecurrenceRequest,
  parseRecurrenceItem,
  parseRecurrencesResponse,
  toggleRecurrenceRequest,
  triggerRecurrenceRequest,
} from '../recurrences';
import { SubscriptionItem } from '../subscriptions-adapter';

describe('recurrences', () => {
  const referenceDate = '2026-05-10T12:00:00Z';

  describe('parseRecurrenceItem & parseRecurrencesResponse', () => {
    it('parses camelCase recurrence payloads with repetitions and transactions[0]', () => {
      const parsed = parseRecurrenceItem(
        {
          id: '42',
          type: 'recurrences',
          attributes: {
            title: 'Monthly Rent',
            description: 'Apartment lease',
            type: 'withdrawal',
            active: true,
            applyRules: true,
            firstDate: '2026-01-01',
            latestDate: '2026-05-01',
            repeatUntil: null,
            repetitions: [
              {
                id: '7',
                type: 'monthly',
                moment: '1',
                skip: 0,
                weekend: 1,
                description: 'Every month on the 1st',
                occurrences: ['2026-05-01', '2026-06-01', '2026-07-01'],
              },
            ],
            transactions: [
              {
                description: 'Rent payment',
                amount: '1500.00',
                currencyId: '1',
                currencyCode: 'USD',
                currencySymbol: '$',
                sourceId: '10',
                sourceName: 'Primary Checking',
                destinationId: '20',
                destinationName: 'Property Management',
                categoryId: '3',
                categoryName: 'Housing',
                tags: ['fixed'],
              },
            ],
          },
        },
        referenceDate,
      );

      expect(parsed).not.toBeNull();
      expect(parsed?.id).toBe('42');
      expect(parsed?.title).toBe('Monthly Rent');
      expect(parsed?.type).toBe('withdrawal');
      expect(parsed?.active).toBe(true);
      expect(parsed?.firstDate).toBe('2026-01-01');
      expect(parsed?.latestDate).toBe('2026-05-01');
      expect(parsed?.nextExpectedDate).toBe('2026-06-01');
      expect(parsed?.amount).toBe(1500);
      expect(parsed?.currencyCode).toBe('USD');
      expect(parsed?.sourceName).toBe('Primary Checking');
      expect(parsed?.destinationName).toBe('Property Management');
      expect(parsed?.categoryName).toBe('Housing');
    });

    it('parses snake_case responses via parseRecurrencesResponse', () => {
      const list = parseRecurrencesResponse(
        {
          data: [
            {
              id: '55',
              attributes: {
                title: 'Internet Bill',
                type: 'withdrawal',
                active: false,
                first_date: '2026-02-15',
                latest_date: '2026-04-15',
                repeat_until: '2027-02-15',
                repetitions: [
                  {
                    id: '8',
                    type: 'monthly',
                    moment: '15',
                    occurrences: ['2026-05-15'],
                  },
                ],
                transactions: [
                  {
                    description: 'Fiber Internet',
                    amount: '65.50',
                    currency_code: 'EUR',
                    currency_symbol: '€',
                    source_name: 'Primary Checking',
                    destination_name: 'ISP Provider',
                    category_name: 'Utilities',
                  },
                ],
              },
            },
          ],
        },
        referenceDate,
      );

      expect(list).toHaveLength(1);
      expect(list[0].active).toBe(false);
      expect(list[0].currencyCode).toBe('EUR');
      expect(list[0].repeatUntil).toBe('2027-02-15');
      expect(list[0].nextExpectedDate).toBe('2026-05-15');
    });
  });

  describe('buildUpcomingPaymentsTimeline', () => {
    it('combines active subscriptions and recurrences within 30 days with strict multi-currency isolation', () => {
      const subscriptions: SubscriptionItem[] = [
        {
          id: 'sub-1',
          name: 'Streaming Service',
          active: true,
          amountMin: 15,
          amountMax: 15,
          expectedAmount: 15,
          currentPaidAmount: 0,
          nextExpectedMatch: '2026-05-18',
          payDates: ['2026-05-18'],
          paidDates: [],
          currencyId: '1',
          currencyCode: 'USD',
          currencySymbol: '$',
          status: 'upcoming',
        },
        {
          id: 'sub-2',
          name: 'Internet',
          active: true,
          amountMin: 120000,
          amountMax: 120000,
          expectedAmount: 120000,
          currentPaidAmount: 120000,
          nextExpectedMatch: '2026-05-12',
          payDates: ['2026-05-12'],
          paidDates: [
            {
              transactionGroupId: '99',
              transactionJournalId: '100',
              date: '2026-05-11',
              amount: 120000,
            },
          ],
          currencyId: '2',
          currencyCode: 'COP',
          currencySymbol: '$',
          status: 'paid',
        },
        {
          id: 'sub-3',
          name: 'Inactive Plan',
          active: false,
          amountMin: 50,
          amountMax: 50,
          expectedAmount: 50,
          currentPaidAmount: 0,
          nextExpectedMatch: '2026-05-15',
          payDates: ['2026-05-15'],
          paidDates: [],
          currencyId: '1',
          currencyCode: 'USD',
          currencySymbol: '$',
          status: 'upcoming',
        },
      ];

      const recurrences = parseRecurrencesResponse(
        {
          data: [
            {
              id: 'rec-1',
              attributes: {
                title: 'Rent',
                type: 'withdrawal',
                active: true,
                repetitions: [
                  {
                    id: 'r1',
                    type: 'monthly',
                    moment: '1',
                    occurrences: ['2026-06-01', '2026-07-01'],
                  },
                ],
                transactions: [
                  {
                    description: 'Monthly Rent',
                    amount: '1500000',
                    currencyCode: 'COP',
                    currencySymbol: '$',
                    sourceName: 'Primary Checking',
                    destinationName: 'Landlord',
                  },
                ],
              },
            },
            {
              id: 'rec-2',
              attributes: {
                title: 'Cloud Backup',
                type: 'withdrawal',
                active: true,
                repetitions: [
                  {
                    id: 'r2',
                    type: 'monthly',
                    moment: '20',
                    occurrences: ['2026-05-20'],
                  },
                ],
                transactions: [
                  {
                    description: 'Cloud Backup',
                    amount: '10',
                    currencyCode: 'USD',
                    currencySymbol: '$',
                    sourceName: 'Primary Checking',
                    destinationName: 'Cloud Provider',
                  },
                ],
              },
            },
            {
              id: 'rec-3',
              attributes: {
                title: 'Monthly Salary',
                type: 'deposit',
                active: true,
                repetitions: [
                  {
                    id: 'r3',
                    type: 'monthly',
                    moment: '30',
                    occurrences: ['2026-05-30'],
                  },
                ],
                transactions: [
                  {
                    description: 'Salary',
                    amount: '3000',
                    currencyCode: 'USD',
                    currencySymbol: '$',
                    sourceName: 'Employer',
                    destinationName: 'Primary Checking',
                  },
                ],
              },
            },
          ],
        },
        referenceDate,
      );

      const timeline = buildUpcomingPaymentsTimeline(
        subscriptions,
        recurrences,
        referenceDate,
        30,
      );

      // Should include Streaming Service (May 18), Cloud Backup (May 20), Salary (May 30), Rent (Jun 1), and paid Internet (May 12, sorted to end)
      // Should exclude Inactive Plan and July 1 occurrence (beyond 30 days)
      expect(timeline.items.map((item) => item.title)).toEqual([
        'Streaming Service',
        'Cloud Backup',
        'Monthly Salary',
        'Rent',
        'Internet',
      ]);

      // Upcoming unpaid outgoing payments count: Streaming Service, Cloud Backup, Rent (excludes paid Internet and deposit Salary)
      expect(timeline.upcomingCount).toBe(3);

      // Multi-currency totals strictly separated: COP (1,500,000) and USD (15 + 10 = 25)
      expect(timeline.totalsByCurrency).toEqual([
        {
          currencyCode: 'COP',
          currencySymbol: '$',
          total: 1500000,
          count: 1,
        },
        {
          currencyCode: 'USD',
          currencySymbol: '$',
          total: 25,
          count: 2,
        },
      ]);
    });
  });

  describe('API request helpers', () => {
    it('sends POST /api/v1/recurrences with properly structured snake_case payload', async () => {
      const apiPost = jest.fn().mockResolvedValue({ data: { id: '99' } });

      await createRecurrenceRequest(apiPost, {
        type: 'withdrawal',
        title: 'Rent',
        firstDate: '2026-06-01',
        repetitionType: 'monthly',
        repetitionMoment: '1',
        transactionDescription: 'Monthly Rent',
        amount: '1200',
        currencyCode: 'USD',
        sourceName: 'Primary Checking',
        destinationName: 'Landlord',
        categoryName: 'Housing',
      });

      expect(apiPost).toHaveBeenCalledWith({
        url: '/api/v1/recurrences',
        body: {
          type: 'withdrawal',
          title: 'Rent',
          description: '',
          first_date: '2026-06-01',
          repeat_until: null,
          apply_rules: true,
          active: true,
          repetitions: [
            {
              type: 'monthly',
              moment: '1',
              skip: 0,
              weekend: 1,
            },
          ],
          transactions: [
            {
              description: 'Monthly Rent',
              amount: '1200',
              currency_code: 'USD',
              source_id: undefined,
              source_name: 'Primary Checking',
              destination_id: undefined,
              destination_name: 'Landlord',
              category_name: 'Housing',
            },
          ],
        },
      });
    });

    it('sends PUT /api/v1/recurrences/{id} when toggling active state', async () => {
      const apiPut = jest.fn().mockResolvedValue({ data: { id: '42' } });

      await toggleRecurrenceRequest(
        apiPut,
        {
          id: '42',
          title: 'Rent',
          firstDate: '2026-01-01',
          applyRules: true,
        },
        false,
      );

      expect(apiPut).toHaveBeenCalledWith({
        url: '/api/v1/recurrences/42',
        body: {
          title: 'Rent',
          active: false,
          apply_rules: true,
          first_date: '2026-01-01',
        },
      });
    });

    it('sends POST /api/v1/recurrences/{id}/trigger when triggering recurrence', async () => {
      const apiPost = jest.fn().mockResolvedValue({});

      await triggerRecurrenceRequest(apiPost, '42');

      expect(apiPost).toHaveBeenCalledWith({
        url: '/api/v1/recurrences/42/trigger',
        body: {},
      });
    });
  });
});
