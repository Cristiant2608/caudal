import axios from 'axios';
import * as SecureStore from 'expo-secure-store';
import {
  createHouseholdOutOfPocketExpense, fetchHouseholdSnapshot, getHouseholdToken, saveHouseholdToken, verifyHouseholdConnection,
} from '../household-client';
import { findExistingExternalIds } from '../firefly-external-ids';
import household from '../../models/household';
import { profileScopeFor } from '../profile-scope';
import type { RootDispatch } from '../../store';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn(),
}));

const backendURL = 'https://firefly.example';
const verifiedUserId = '1';
const profileKey = profileScopeFor(backendURL, verifiedUserId);
const householdUserId = '2';
const token = 'household-only';
const get = jest.fn();
const post = jest.fn();
const apiPost = jest.fn();
const fetchSnapshot = jest.fn();
type HouseholdEffects = ReturnType<typeof household.effects>;
const effects: { [K in keyof HouseholdEffects]: OmitThisParameter<HouseholdEffects[K]> } = household.effects({
  configuration: { apiPost },
  accounts: { getAccounts: jest.fn() },
  firefly: { getNetWorth: jest.fn() },
  household: {
    fetchSnapshot, setConfig: jest.fn(), setError: jest.fn(), setSnapshot: jest.fn(),
  },
} as unknown as RootDispatch);
type TestState = Parameters<HouseholdEffects['fetchSnapshot']>[1];
const root = {
  configuration: { backendURL, verifiedUserId },
  household: {
    ...household.state, enabled: true, profileKey, householdUserId,
  },
  currencies: { currentCode: 'COP' },
  firefly: { rangeDetails: {} },
} as unknown as TestState;
const date = '2026-11-30T23:00:00-05:00';
const expense = {
  amount: 30000,
  description: 'Mercado',
  destinationName: 'Tienda',
  paidBy: 'partnerA' as const,
  partnerName: 'Ana',
  date,
  externalId: 'expense-1',
};
const identity = (id: string) => ({ data: { data: { id, attributes: { email: 'shared@example.org' } } } });
const group = (id: string) => ({ attributes: { transactions: [{ external_id: id }] } });

beforeEach(() => {
  jest.resetAllMocks();
  axios.defaults.headers.Authorization = 'Bearer personal';
  jest.spyOn(axios, 'create').mockReturnValue({ get, post } as unknown as ReturnType<typeof axios.create>);
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(JSON.stringify({ token, profileKey, householdUserId }));
});

afterEach(() => jest.restoreAllMocks());

test('rejects a personal PAT before storing it or initializing a ledger', async () => {
  get.mockResolvedValue(identity(verifiedUserId));
  await expect(effects.connectHousehold({ token }, root)).rejects.toThrow('distinto');
  expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

test('requires both Firefly ids and rejects an unexpected identity', async () => {
  await expect(verifyHouseholdConnection(backendURL, token, '')).rejects.toThrow();
  expect(get).not.toHaveBeenCalled();
  get.mockResolvedValueOnce(identity('')).mockResolvedValueOnce(identity('3'));
  await expect(verifyHouseholdConnection(backendURL, token, verifiedUserId)).rejects.toThrow();
  await expect(effects.recordContribution({ amount: 5, personalSourceAccountId: '9' }, root)).rejects.toThrow();
  expect(apiPost).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

test('a stored token is scoped to its server, personal user and household', async () => {
  await saveHouseholdToken({ token, profileKey, householdUserId });
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(expect.any(String), JSON.stringify({ token, profileKey, householdUserId }));
  expect(await getHouseholdToken(profileKey, householdUserId)).toBe(token);
  await expect(getHouseholdToken(profileScopeFor('https://other.example', '1'), householdUserId)).rejects.toThrow();
  await expect(getHouseholdToken(profileScopeFor(backendURL, '3'), householdUserId)).rejects.toThrow();
  await expect(getHouseholdToken(profileKey, '3')).rejects.toThrow();
});

test('a legacy token or different server cannot be used even for snapshot reads', async () => {
  (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(token);
  await effects.fetchSnapshot(undefined, root);
  const changed = { ...root, configuration: { ...root.configuration, backendURL: 'https://other.example' } } as TestState;
  await effects.fetchSnapshot(undefined, changed);
  await expect(effects.recordSharedExpense({ ...expense, paidFrom: 'fund' }, changed)).rejects.toThrow();
  expect(axios.create).not.toHaveBeenCalled();
  expect(apiPost).not.toHaveBeenCalled();
});

test('a profile change while verifying the household prevents a personal debit', async () => {
  get.mockImplementation(() => {
    axios.defaults.headers.Authorization = 'Bearer different';
    return identity(householdUserId);
  });
  await expect(effects.recordContribution({ amount: 5, personalSourceAccountId: '9' }, root)).rejects.toThrow('perfil');
  expect(apiPost).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

test('a partial out-of-pocket retry posts only the missing side with the original date', async () => {
  get.mockResolvedValueOnce(identity(householdUserId))
    .mockResolvedValueOnce({ data: { data: [group('expense-1-offset')] } });
  await effects.recordSharedExpense({ ...expense, paidFrom: 'personal', skipPersonalWrite: true }, root);
  expect(apiPost).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith('/api/v1/transactions', expect.objectContaining({
    error_if_duplicate_hash: true,
    transactions: [expect.objectContaining({ date, external_id: 'expense-1', type: 'withdrawal' })],
  }));
});

test('new out-of-pocket expenses create two individually identifiable entries', async () => {
  get.mockResolvedValue({ data: { data: [] } });
  await createHouseholdOutOfPocketExpense(backendURL, token, expense);
  expect(post.mock.calls.map(([, body]) => body.transactions[0].external_id)).toEqual(['expense-1-offset', 'expense-1']);
  expect(post.mock.calls.map(([, body]) => body.transactions[0].date)).toEqual([date, date]);
});

test('a completed pair can be replayed without a new POST, including paginated responses', async () => {
  get.mockResolvedValueOnce({ data: { data: [group('expense-1')], meta: { pagination: { total_pages: 2 } } } })
    .mockResolvedValueOnce({ data: { data: [group('expense-1-offset')], meta: { pagination: { total_pages: 2 } } } });
  await createHouseholdOutOfPocketExpense(backendURL, token, expense);
  expect(get.mock.calls[1][0]).toContain('page=2');
  expect(post).not.toHaveBeenCalled();
});

test('a malformed or incomplete history cannot authorize a retry', async () => {
  await expect(findExistingExternalIds(async () => ({}), date, ['a'])).rejects.toThrow();
  await expect(findExistingExternalIds(async () => ({ data: [{}] }), date, ['a'])).rejects.toThrow();
  await expect(findExistingExternalIds(async () => ({ data: [] }), 'invalid', ['a'])).rejects.toThrow();
});

test('a household snapshot counts only the configured account and rejects a stale response', async () => {
  get.mockResolvedValueOnce(identity(householdUserId))
    .mockResolvedValueOnce({
      data: {
        data: [
          { id: '4', attributes: { name: 'Otra cuenta' } },
          { id: '5', attributes: { name: 'Cuenta del Hogar' } },
        ],
      },
    })
    .mockResolvedValueOnce({ data: { data: [] } })
    .mockResolvedValueOnce({
      data: {
        data: [{
          id: '6',
          attributes: {
            transactions: [
              { type: 'withdrawal', amount: '10', source_id: '4' },
              { type: 'deposit', amount: '20', destination_id: '5' },
            ],
          },
        }],
      },
    });
  const snapshot = await fetchHouseholdSnapshot(backendURL, token, { start: '2026-11-01', end: '2026-11-30' });
  expect(snapshot.entries.map((entry) => entry.amount)).toEqual([20]);
  const afterSwitch = household.reducers.setSnapshot(root.household, { snapshot, profileKey: 'other', householdUserId });
  expect(afterSwitch.snapshot).toBeNull();
});

test('contribution retries find the personal debit and keep the original date on the deposit', async () => {
  const payment = {
    amount: 5, personalSourceAccountId: '9', externalId: 'fund-1', date,
  };
  jest.spyOn(axios, 'get').mockResolvedValue({ data: { data: [group('fund-1')] } });
  get.mockResolvedValueOnce(identity(householdUserId)).mockResolvedValueOnce({ data: { data: [] } })
    .mockResolvedValueOnce(identity(householdUserId)).mockResolvedValueOnce({ data: { data: [group('fund-1-home')] } });
  await effects.recordContribution(payment, root);
  await effects.recordContribution(payment, root);
  expect(apiPost).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1].transactions[0]).toMatchObject({ type: 'deposit', date, external_id: 'fund-1-home' });
});

test('replaying a personal advance does not debit the personal account twice', async () => {
  const personalHistory = jest.spyOn(axios, 'get').mockResolvedValueOnce({ data: { data: [] } })
    .mockResolvedValueOnce({ data: { data: [group('expense-1')] } });
  const payment = { ...expense, paidFrom: 'personal' as const, personalSourceAccountId: '9' };
  get.mockResolvedValueOnce(identity(householdUserId)).mockResolvedValueOnce({ data: { data: [] } })
    .mockResolvedValueOnce(identity(householdUserId)).mockResolvedValueOnce({ data: { data: [group('expense-1-home-offset')] } });
  post.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({});
  await expect(effects.recordSharedExpense(payment, root)).rejects.toThrow('timeout');
  await effects.recordSharedExpense(payment, root);
  expect(personalHistory).toHaveBeenCalledTimes(2);
  expect(apiPost).toHaveBeenCalledTimes(1);
  expect(apiPost.mock.calls[0][0].body.transactions[0]).toMatchObject({ date, external_id: 'expense-1' });
  expect(post.mock.calls.map(([, body]) => body.transactions[0].external_id))
    .toEqual(['expense-1-home-offset', 'expense-1-home', 'expense-1-home']);
});

test('a partial settlement posts only the missing adjustment, not a new payment', async () => {
  const payment = {
    amount: 5, personalAccountId: '9', fromPartner: 'partnerA' as const, externalId: 'settle-1', date,
  };
  jest.spyOn(axios, 'get').mockResolvedValue({ data: { data: [group('settle-1')] } });
  get.mockResolvedValueOnce(identity(householdUserId)).mockResolvedValueOnce({ data: { data: [group('settle-1-home')] } });
  await effects.recordSettlement(payment, root);
  expect(apiPost).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1].transactions[0]).toMatchObject({ type: 'withdrawal', date, external_id: 'settle-1-home-offset' });
});

test('a fully posted fund expense can be retried without a debit', async () => {
  const personalHistory = jest.spyOn(axios, 'get');
  get.mockResolvedValueOnce(identity(householdUserId)).mockResolvedValueOnce({ data: { data: [group('expense-1-home')] } });
  await effects.recordSharedExpense({ ...expense, paidFrom: 'fund' }, root);
  expect(apiPost).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  expect(personalHistory).not.toHaveBeenCalled();
});
