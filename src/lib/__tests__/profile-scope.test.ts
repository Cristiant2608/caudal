import axios from 'axios';
import type { RootState } from '../../store';
import model from '../../models/configuration';
import type { FrozenMonthlySummary } from '../monthly-summary';
import {
  profileScopeFor, selectProfileScope, selectSummaryScope, summaryScopeFor,
} from '../profile-scope';

jest.mock('../common', () => ({ convertKeysToCamelCase: (value: unknown) => value }));
jest.mock('axios', () => ({ get: jest.fn() }));

const first = { backendURL: 'https://example.org/firefly/', verifiedUserId: '7' };
const second = { ...first, verifiedUserId: '8' };
const config = model.reducers.useProfile(model.state, first);
const root = { configuration: config, currencies: { currentCode: 'COP' } } as RootState;

test('scopes require a verified user and distinguish servers, paths and users', () => {
  expect(selectProfileScope({ configuration: { backendURL: first.backendURL } } as RootState)).toBe('');
  expect(profileScopeFor('', '7')).toBe('');
  const scope = selectProfileScope(root);
  expect(scope).toEqual(profileScopeFor('https://example.org/firefly', '7'));
  expect(scope).not.toEqual(profileScopeFor('https://example.org/', '7'));
  expect(scope).not.toEqual(profileScopeFor(first.backendURL, '8'));
});

test('summary snapshots and banner dismissal stay isolated by profile and currency', () => {
  const scope = selectSummaryScope(root);
  const otherCurrency = summaryScopeFor(selectProfileScope(root), 'USD');
  const snapshot = { monthKey: '2026-02', currencyCode: 'COP' } as FrozenMonthlySummary;
  const saved = model.reducers.saveFrozenMonthlySummary(config, { scope, summary: snapshot });
  const dismissed = model.reducers.setDismissedSummaryMonth(saved, { scope, monthKey: snapshot.monthKey });
  const switched = model.reducers.useProfile(dismissed, second);
  const otherScope = summaryScopeFor(profileScopeFor(second.backendURL, second.verifiedUserId), 'COP');
  expect(switched.summariesByScope[scope][snapshot.monthKey]).toEqual(snapshot);
  expect(switched.summariesByScope[otherCurrency]).toBeUndefined();
  expect(switched.summariesByScope[otherScope]).toBeUndefined();
  expect(switched.dismissedByScope[otherScope]).toBeUndefined();
  expect(switched.dismissedByScope[otherCurrency]).toBeUndefined();
  expect(model.reducers.saveFrozenMonthlySummary(switched, { scope, summary: snapshot })).toBe(switched);
  expect(model.reducers.saveFrozenMonthlySummary(config, { scope: otherCurrency, summary: snapshot })).toBe(config);
});

test('a profile change clears cached responses and account preferences', () => {
  const previous = { ...config, hiddenDashboardAccountIds: ['1'], responseCache: { url: { data: 1, timestamp: 0 } } };
  expect(model.reducers.useProfile(previous, first)).toEqual(previous);
  expect(model.reducers.useProfile(previous, second)).toMatchObject({ responseCache: {}, hiddenDashboardAccountIds: [] });
});

test('a late response cannot populate the next profile or use the previous cache', async () => {
  const resetModel = { resetState: jest.fn() };
  const configuration = {
    clearUnavailableRequests: jest.fn(),
    clearResponseCache: jest.fn(),
    saveCachedResponse: jest.fn(),
  };
  const dispatch = {
    configuration,
    accounts: resetModel,
    bills: resetModel,
    budgets: resetModel,
    categories: resetModel,
    currencies: resetModel,
    firefly: resetModel,
    transactions: resetModel,
    piggyBanks: resetModel,
  };
  const effects = model.effects(dispatch as never);
  (axios.get as jest.Mock).mockResolvedValue({ data: { data: [{ id: 1 }] } });
  const pending = effects.apiFetch.call({}, { url: '/api/v1/accounts', config: {} }, root);
  await effects.resetAllStates.call({});
  await expect(pending).rejects.toThrow('Profile changed');
  expect(configuration.saveCachedResponse).not.toHaveBeenCalled();
});

test('switching users clears household state, same-profile re-entry preserves it', () => {
  const dispatch = {
    configuration: { resetAllStates: jest.fn(), useProfile: jest.fn() },
    quickAccess: { setProfile: jest.fn() },
    household: { resetHousehold: jest.fn(), setSnapshot: jest.fn() },
  };
  const effects = model.effects(dispatch as never);
  effects.activateProfile.call({}, { ...first, profileKey: 'personal' }, root);
  expect(dispatch.household.resetHousehold).not.toHaveBeenCalled();
  effects.activateProfile.call({}, { ...second, profileKey: 'other' }, root);
  expect(dispatch.household.resetHousehold).toHaveBeenCalledTimes(1);
  expect(dispatch.configuration.resetAllStates).toHaveBeenCalledTimes(1);
  expect(dispatch.configuration.useProfile).toHaveBeenLastCalledWith(second);
});

test('an authorization failure never falls back to cached financial data', async () => {
  const configuration = { setUnavailableRequest: jest.fn() };
  const effects = model.effects({ configuration } as never);
  const url = '/api/v1/accounts';
  const previous = { ...root, configuration: { ...config, responseCache: { [url]: { data: [], timestamp: 1 } } } };
  const error = { response: { status: 401 } };
  (axios.get as jest.Mock).mockRejectedValue(error);
  await expect(effects.apiFetch.call({}, { url }, previous)).rejects.toBe(error);
  expect(configuration.setUnavailableRequest).not.toHaveBeenCalled();
});
