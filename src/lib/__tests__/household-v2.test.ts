import axios from 'axios';
import {
  buildHouseholdSettlementPlan,
  contributeToHouseholdGoal,
  fetchHouseholdBudgets,
  fetchHouseholdGoals,
  HouseholdHttpClient,
  upsertHouseholdBudgetLimit,
} from '../household-v2';
import {
  calculateHouseholdMonthlyMetrics,
  PartnerConfig,
} from '../household-split';

type MockHouseholdClient = {
  client: HouseholdHttpClient;
  get: jest.Mock;
  post: jest.Mock;
  put: jest.Mock;
};

function createMockHouseholdClient(): MockHouseholdClient {
  const get = jest.fn();
  const post = jest.fn();
  const put = jest.fn();
  return {
    client: { get, post, put },
    get,
    post,
    put,
  };
}

describe('Household Fund 2.0 (household-v2)', () => {
  const partnerA: PartnerConfig = {
    id: 'partnerA',
    name: 'Partner A',
    monthlyIncome: 3600,
  };
  const partnerB: PartnerConfig = {
    id: 'partnerB',
    name: 'Partner B',
    monthlyIncome: 2400,
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('fetchHouseholdBudgets', () => {
    it('fetches and normalizes household budgets and limits from the household client', async () => {
      const { client, get } = createMockHouseholdClient();
      get
        .mockResolvedValueOnce({
          data: {
            data: [
              {
                id: '2',
                attributes: {
                  name: 'Utilities',
                  active: true,
                  order: 2,
                  spent: [{ sum: '-180.00', currency_code: 'USD', currency_symbol: '$' }],
                },
              },
              {
                id: '1',
                attributes: {
                  name: 'Groceries',
                  active: true,
                  order: 1,
                  spent: [{ sum: '-450.50', currency_code: 'USD', currency_symbol: '$' }],
                },
              },
              {
                id: '3',
                attributes: {
                  name: 'Archived Budget',
                  active: false,
                  order: 3,
                  spent: [],
                },
              },
            ],
          },
        })
        .mockResolvedValueOnce({
          data: {
            data: [
              {
                id: '101',
                attributes: {
                  budget_id: '1',
                  amount: '600.00',
                  currency_code: 'USD',
                  currency_symbol: '$',
                },
              },
              {
                id: '102',
                attributes: {
                  budget_id: '2',
                  amount: '150.00',
                  currency_code: 'USD',
                  currency_symbol: '$',
                },
              },
            ],
          },
        });

      const result = await fetchHouseholdBudgets(client, '2026-11-01', '2026-11-30');

      expect(get).toHaveBeenNthCalledWith(1, '/api/v1/budgets?start=2026-11-01&end=2026-11-30');
      expect(get).toHaveBeenNthCalledWith(2, '/api/v1/budget-limits?start=2026-11-01&end=2026-11-30');
      expect(result).toEqual([
        {
          id: '1',
          limitId: '101',
          name: 'Groceries',
          limit: 600,
          spent: 450.5,
          remaining: 149.5,
          percentUsed: 75,
          currencyCode: 'USD',
          currencySymbol: '$',
        },
        {
          id: '2',
          limitId: '102',
          name: 'Utilities',
          limit: 150,
          spent: 180,
          remaining: -30,
          percentUsed: 120,
          currencyCode: 'USD',
          currencySymbol: '$',
        },
      ]);
    });
  });

  describe('upsertHouseholdBudgetLimit', () => {
    it('creates a new household budget limit with POST when limitId is omitted', async () => {
      const { client, post, put } = createMockHouseholdClient();
      post.mockResolvedValueOnce({ data: { data: { id: '205' } } });

      const result = await upsertHouseholdBudgetLimit(client, {
        budgetId: '1',
        amount: 650,
        currencyCode: 'usd',
        start: '2026-11-01',
        end: '2026-11-30',
      });

      expect(post).toHaveBeenCalledWith('/api/v1/budgets/1/limits', {
        amount: '650.00',
        currency_code: 'USD',
        start: '2026-11-01',
        end: '2026-11-30',
      });
      expect(put).not.toHaveBeenCalled();
      expect(result).toEqual({
        id: '205',
        budgetId: '1',
        amount: 650,
        currencyCode: 'USD',
        start: '2026-11-01',
        end: '2026-11-30',
      });
    });

    it('updates an existing household budget limit with PUT when limitId is provided', async () => {
      const { client, post, put } = createMockHouseholdClient();
      put.mockResolvedValueOnce({ data: { data: { id: '101' } } });

      const result = await upsertHouseholdBudgetLimit(client, {
        budgetId: '1',
        limitId: '101',
        amount: 725.5,
        currencyCode: 'USD',
        start: '2026-11-01',
        end: '2026-11-30',
      });

      expect(put).toHaveBeenCalledWith('/api/v1/budgets/1/limits/101', {
        amount: '725.50',
        currency_code: 'USD',
        start: '2026-11-01',
        end: '2026-11-30',
      });
      expect(post).not.toHaveBeenCalled();
      expect(result.id).toBe('101');
      expect(result.amount).toBe(725.5);
    });

    it('rejects invalid budgetId or negative amount without issuing network requests', async () => {
      const { client, post, put } = createMockHouseholdClient();
      await expect(
        upsertHouseholdBudgetLimit(client, {
          budgetId: '',
          amount: 100,
          currencyCode: 'USD',
          start: '2026-11-01',
          end: '2026-11-30',
        }),
      ).rejects.toThrow();

      await expect(
        upsertHouseholdBudgetLimit(client, {
          budgetId: '1',
          amount: -50,
          currencyCode: 'USD',
          start: '2026-11-01',
          end: '2026-11-30',
        }),
      ).rejects.toThrow();

      expect(post).not.toHaveBeenCalled();
      expect(put).not.toHaveBeenCalled();
    });
  });

  describe('fetchHouseholdGoals & contributeToHouseholdGoal', () => {
    it('fetches and normalizes active household goals from /api/v1/piggy-banks', async () => {
      const { client, get } = createMockHouseholdClient();
      get.mockResolvedValueOnce({
        data: {
          data: [
            {
              id: '10',
              attributes: {
                name: 'Summer Trip',
                active: true,
                current_amount: '1200.00',
                target_amount: '3000.00',
                percentage: 40,
                currency_code: 'USD',
                currency_symbol: '$',
                target_date: '2027-07-01',
              },
            },
            {
              id: '11',
              attributes: {
                name: 'Emergency Fund',
                active: true,
                current_amount: '500.00',
                target_amount: '2000.00',
                currency_code: 'USD',
                currency_symbol: '$',
                target_date: null,
              },
            },
            {
              id: '12',
              attributes: {
                name: 'Old Goal',
                active: false,
                current_amount: '100.00',
                target_amount: '100.00',
              },
            },
          ],
        },
      });

      const goals = await fetchHouseholdGoals(client);
      expect(get).toHaveBeenCalledWith('/api/v1/piggy-banks');
      expect(goals).toEqual([
        {
          id: '10',
          name: 'Summer Trip',
          currentAmount: 1200,
          targetAmount: 3000,
          percentage: 40,
          currencyCode: 'USD',
          currencySymbol: '$',
          targetDate: '2027-07-01',
        },
        {
          id: '11',
          name: 'Emergency Fund',
          currentAmount: 500,
          targetAmount: 2000,
          percentage: 25,
          currencyCode: 'USD',
          currencySymbol: '$',
          targetDate: null,
        },
      ]);
    });

    it('adds and withdraws from a household goal cleanly and clamps withdrawals at zero', async () => {
      const { client, put } = createMockHouseholdClient();
      put.mockResolvedValue({ data: {} });

      const added = await contributeToHouseholdGoal(client, {
        goalId: '10',
        currentAmount: 1200,
        delta: 250.5,
      });
      expect(put).toHaveBeenCalledWith('/api/v1/piggy-banks/10', {
        current_amount: '1450.50',
      });
      expect(added).toEqual({
        goalId: '10',
        previousAmount: 1200,
        newAmount: 1450.5,
        delta: 250.5,
      });

      const withdrawn = await contributeToHouseholdGoal(client, {
        goalId: '10',
        currentAmount: 100,
        delta: -250,
      });
      expect(put).toHaveBeenCalledWith('/api/v1/piggy-banks/10', {
        current_amount: '0.00',
      });
      expect(withdrawn.newAmount).toBe(0);
    });
  });

  describe('buildHouseholdSettlementPlan', () => {
    it('computes 50/50 settlement when Partner B owes Partner A and builds a Spanish receipt', () => {
      const metrics = calculateHouseholdMonthlyMetrics({
        partnerA,
        partnerB,
        splitMode: 'equal',
        monthlyTarget: 0,
        entries: [
          {
            id: 'tx-1',
            date: '2026-11-10',
            description: 'Groceries',
            amount: 400,
            kind: 'out_of_pocket',
            paidBy: 'partnerA',
            splitMode: 'equal',
          },
        ],
      });

      const plan = buildHouseholdSettlementPlan(metrics, partnerA, partnerB, '$');

      expect(plan.isSettled).toBe(false);
      expect(plan.fromPartnerId).toBe('partnerB');
      expect(plan.toPartnerId).toBe('partnerA');
      expect(plan.fromPartnerName).toBe('Partner B');
      expect(plan.toPartnerName).toBe('Partner A');
      expect(plan.amount).toBe(200);
      expect(plan.splitLabel).toBe('50/50');
      expect(plan.shareableSummaryText).toContain('Resumen Fondo Común (Caudal)');
      expect(plan.shareableSummaryText).toContain('Reparto: 50/50');
      expect(plan.shareableSummaryText).toContain('Partner B → Partner A: $200');
    });

    it('computes proportional 60/40 settlement when Partner A owes Partner B', () => {
      const metrics = calculateHouseholdMonthlyMetrics({
        partnerA,
        partnerB,
        splitMode: 'proportional',
        monthlyTarget: 2000,
        entries: [
          {
            id: 'tx-1',
            date: '2026-11-03',
            description: 'Monthly contribution',
            amount: 900,
            kind: 'contribution',
            paidBy: 'partnerA',
          },
          {
            id: 'tx-2',
            date: '2026-11-04',
            description: 'Monthly contribution',
            amount: 850,
            kind: 'contribution',
            paidBy: 'partnerB',
          },
        ],
      });

      const plan = buildHouseholdSettlementPlan(metrics, partnerA, partnerB, '$');

      expect(plan.isSettled).toBe(false);
      expect(plan.fromPartnerId).toBe('partnerA');
      expect(plan.toPartnerId).toBe('partnerB');
      expect(plan.fromPartnerName).toBe('Partner A');
      expect(plan.toPartnerName).toBe('Partner B');
      expect(plan.amount).toBe(175);
      expect(plan.splitLabel).toBe('Proporcional 60/40');
      expect(plan.shareableSummaryText).toContain('Reparto: Proporcional 60/40');
      expect(plan.shareableSummaryText).toContain('Partner A → Partner B: $175');
    });

    it('marks the household as settled when net balance is zero or metrics are missing', () => {
      const plan = buildHouseholdSettlementPlan(null, partnerA, partnerB, '$');

      expect(plan.isSettled).toBe(true);
      expect(plan.amount).toBe(0);
      expect(plan.fromPartnerId).toBeNull();
      expect(plan.toPartnerId).toBeNull();
      expect(plan.shareableSummaryText).toContain('Están al día');
    });
  });

  describe('strict isolation from personal ledger', () => {
    it('never calls global personal axios instance or personal endpoints', async () => {
      const globalGetSpy = jest.spyOn(axios, 'get').mockRejectedValue(new Error('Personal axios must not be called'));
      const globalPostSpy = jest.spyOn(axios, 'post').mockRejectedValue(new Error('Personal axios must not be called'));
      const globalPutSpy = jest.spyOn(axios, 'put').mockRejectedValue(new Error('Personal axios must not be called'));
      const globalRequestSpy = jest.spyOn(axios, 'request').mockRejectedValue(new Error('Personal axios must not be called'));

      const {
        client, get, post, put,
      } = createMockHouseholdClient();
      get.mockResolvedValue({ data: { data: [] } });
      post.mockResolvedValue({ data: { data: { id: '99' } } });
      put.mockResolvedValue({ data: { data: { id: '99' } } });

      await fetchHouseholdBudgets(client, '2026-11-01', '2026-11-30');
      await upsertHouseholdBudgetLimit(client, {
        budgetId: '1',
        amount: 500,
        currencyCode: 'USD',
        start: '2026-11-01',
        end: '2026-11-30',
      });
      await fetchHouseholdGoals(client);
      await contributeToHouseholdGoal(client, {
        goalId: '10',
        currentAmount: 200,
        delta: 50,
      });

      // Global personal axios was never touched
      expect(globalGetSpy).not.toHaveBeenCalled();
      expect(globalPostSpy).not.toHaveBeenCalled();
      expect(globalPutSpy).not.toHaveBeenCalled();
      expect(globalRequestSpy).not.toHaveBeenCalled();

      // Only dedicated household endpoints were requested via the injected household client
      const requestedUrls = [
        ...get.mock.calls.map((call) => String(call[0])),
        ...post.mock.calls.map((call) => String(call[0])),
        ...put.mock.calls.map((call) => String(call[0])),
      ];
      expect(requestedUrls.length).toBeGreaterThan(0);
      requestedUrls.forEach((url) => {
        expect(url).not.toContain('/api/v1/accounts');
        expect(url).not.toContain('/api/v1/summary');
        expect(url).not.toContain('/api/v1/transactions');
      });
    });
  });
});
