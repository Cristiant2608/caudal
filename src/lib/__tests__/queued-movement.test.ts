import axios from 'axios';
import type { RootDispatch, RootState } from '../../store';
import { initialSplit } from '../../models/transactions';
import { queuedMovementSender } from '../queued-movement';
import transactionPayload from '../transaction-payload';
import { profileScopeFor } from '../profile-scope';

jest.mock('axios', () => ({ get: jest.fn() }));
const get = axios.get as jest.Mock;
const scope = profileScopeFor('https://example.org', '1');
const split = {
  ...initialSplit(), description: 'Lunch', date: '2026-11-30T20:30:00-05:00', amount: '21000',
};
const body = {
  ...transactionPayload([split], '', 'test-id'),
  sharedDraft: {
    householdUserId: '2', paidBy: 'partnerA', splitMode: 'equal', categoryName: 'Food',
  },
};
const page = (...ids: string[]) => ({
  data: { data: ids.map((externalId) => ({ attributes: { transactions: [{ external_id: externalId }] } })) },
});
function setup() {
  const state = {
    configuration: { backendURL: 'https://example.org', verifiedUserId: '1' },
    household: {
      enabled: true, profileKey: scope, householdUserId: '2', myPartnerId: 'partnerA',
    },
  };
  const apiPost = jest.fn();
  const recordSharedExpense = jest.fn();
  const recordContribution = jest.fn();
  const recordSettlement = jest.fn();
  const checkpoint = jest.fn();
  const send = queuedMovementSender(() => state as unknown as RootState, {
    configuration: { apiPost }, household: { recordSharedExpense, recordContribution, recordSettlement },
  } as unknown as RootDispatch);
  const args = {
    scope,
    method: 'POST' as const,
    url: '/api/v1/transactions',
    body,
    data: body,
    idempotencyKey: 'test-id',
    retryCount: 1,
    checkpoint,
  };
  return {
    send, args, apiPost, recordSharedExpense, checkpoint, state, recordContribution, recordSettlement,
  };
}

beforeEach(() => get.mockReset().mockResolvedValue(page()));

it('resumes only the household step after a partial failure, preserving the original date', async () => {
  const {
    send, args, apiPost, recordSharedExpense, checkpoint,
  } = setup();
  recordSharedExpense.mockRejectedValueOnce(new Error('Home offline'));
  await expect(send(args)).rejects.toThrow('Home offline');
  expect(checkpoint).toHaveBeenCalledWith({ ...body, personalSaved: true });
  expect(apiPost.mock.calls[0][0].body).not.toHaveProperty('sharedDraft');
  await send({ ...args, body: checkpoint.mock.calls[0][0] });
  expect(apiPost).toHaveBeenCalledTimes(1);
  expect(recordSharedExpense).toHaveBeenLastCalledWith(expect.objectContaining({
    skipPersonalWrite: true, date: split.date, amount: 21000, externalId: 'test-id-home',
  }));
});

it('recognizes a committed personal write after a lost response', async () => {
  const {
    send, args, apiPost, recordSharedExpense,
  } = setup();
  get.mockResolvedValue(page('test-id'));
  await send(args);
  expect(apiPost).not.toHaveBeenCalled();
  expect(recordSharedExpense).toHaveBeenCalledTimes(1);
});

it('does not repeat a partially matched group or reuse a reference across splits', async () => {
  const { send, args, apiPost } = setup();
  const group = transactionPayload([split, split], '', 'group');
  expect(group.transactions.map((tx) => tx.external_id)).toEqual(['group_0', 'group_1']);
  get.mockResolvedValue(page('group_0'));
  await expect(send({ ...args, body: group })).rejects.toThrow('partial_group');
  expect(apiPost).not.toHaveBeenCalled();
});

it('stops before writing if the active profile changes during lookup', async () => {
  const {
    send, args, apiPost, state,
  } = setup();
  get.mockImplementationOnce(async () => {
    state.configuration.verifiedUserId = '3';
    return page();
  });
  await expect(send(args)).rejects.toThrow('profile_changed');
  expect(apiPost).not.toHaveBeenCalled();
});

it('rejects another household or payer even when the personal payment is complete', async () => {
  const {
    send, args, state, recordSharedExpense,
  } = setup();
  state.household.householdUserId = '9';
  await expect(send({ ...args, body: { ...body, personalSaved: true } })).rejects.toThrow('household_changed');
  state.household.householdUserId = '2';
  state.household.myPartnerId = 'partnerB';
  await expect(send(args)).rejects.toThrow('household_changed');
  expect(recordSharedExpense).not.toHaveBeenCalled();
});

it('never posts when the duplicate check fails', async () => {
  const { send, args, apiPost } = setup();
  get.mockRejectedValueOnce(new Error('Offline'));
  await expect(send(args)).rejects.toThrow('Offline');
  expect(apiPost).not.toHaveBeenCalled();
});

it.each(['contribute', 'expense', 'settle'])('reuses the original reference and date for %s', async (action) => {
  const context = setup();
  const { args, send } = context;
  const householdOperation = {
    action,
    householdUserId: '2',
    paidBy: 'partnerA',
    amount: 200,
    date: split.date,
    personalSourceAccountId: '3',
    description: 'Food',
    paidFrom: 'personal',
    fromPartner: 'partnerA',
  };
  await send({ ...args, body: { householdOperation } });
  const post = action === 'contribute' ? context.recordContribution
    : action === 'settle' ? context.recordSettlement : context.recordSharedExpense;
  expect(post).toHaveBeenCalledWith(expect.objectContaining({ externalId: 'test-id', date: split.date }));
  expect(context.apiPost).not.toHaveBeenCalled();
});
