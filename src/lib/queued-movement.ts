import axios from 'axios';
import type { ApiFetchDispatch } from './offline-queue';
import type { ExpenseSplitMode, PartnerId } from './household-split';
import type { RootState, RootDispatch } from '../store';
import type buildTransactionPayload from './transaction-payload';
import { selectProfileScope } from './profile-scope';
import { findExistingExternalIds } from './firefly-external-ids';

export interface SharedDraft {
  householdUserId: string;
  paidBy: PartnerId;
  categoryName: string;
  splitMode: ExpenseSplitMode;
}

export type HouseholdOperation = {
  householdUserId: string;
  paidBy: PartnerId;
  date: string;
  amount: number;
} & (
  | { action: 'contribute'; personalSourceAccountId: string; description: string }
  | { action: 'settle'; fromPartner: PartnerId; personalAccountId?: string }
  | {
    action: 'expense'; paidFrom: 'fund' | 'personal'; personalSourceAccountId?: string;
    description: string; categoryName: string; splitMode: ExpenseSplitMode; partnerAPercent?: number;
  }
);

export type QueuedMovement = ReturnType<typeof buildTransactionPayload> & {
  sharedDraft?: SharedDraft;
  personalSaved?: boolean;
};

export function queuedMovementSender(getState: () => RootState, dispatch: RootDispatch): ApiFetchDispatch {
  return async ({
    scope, url, method, body, checkpoint, idempotencyKey,
  }) => {
    const { sharedDraft, personalSaved, ...payload } = body as QueuedMovement;
    const { householdOperation } = body as { householdOperation?: HouseholdOperation };
    const target = householdOperation || sharedDraft;
    const assertActive = () => {
      const state = getState();
      if (!scope || selectProfileScope(state) !== scope) throw new Error('profile_changed');
      if (target) {
        const home = state.household;
        if (!home.enabled || home.profileKey !== scope || !home.householdUserId
          || home.householdUserId !== target.householdUserId || home.myPartnerId !== target.paidBy) {
          throw new Error('household_changed');
        }
      }
      return state.configuration.backendURL;
    };

    assertActive();
    if (householdOperation) {
      const op = householdOperation;
      if (!idempotencyKey || !Number.isFinite(op.amount) || op.amount <= 0) throw new Error('invalid_movement');
      const reference = { date: op.date, externalId: idempotencyKey, amount: op.amount };
      switch (op.action) {
        case 'contribute':
          return dispatch.household.recordContribution({ ...op, ...reference });
        case 'settle':
          return dispatch.household.recordSettlement({ ...op, ...reference, recordInPersonal: Boolean(op.personalAccountId) });
        case 'expense':
          return dispatch.household.recordSharedExpense({ ...op, ...reference, destinationName: op.description });
        default:
          throw new Error('invalid_movement');
      }
    }
    if (method === 'PUT' && /^\/api\/v1\/transactions\/\d+$/.test(url) && !sharedDraft) {
      return dispatch.configuration.apiPut({ url, body: payload });
    }
    const { transactions } = payload;
    if (url !== '/api/v1/transactions' || method !== 'POST' || !transactions?.length
      || (sharedDraft && (transactions.length !== 1 || transactions[0].type !== 'withdrawal'))) {
      throw new Error('invalid_movement');
    }
    const split = transactions[0];
    const externalIds = transactions.map((tx) => tx.external_id);
    if (externalIds.some((id) => !id) || new Set(externalIds).size !== transactions.length) {
      throw new Error('invalid_reference');
    }
    // A timed out POST may already have committed. Never replay a partly matched group.
    if (!personalSaved) {
      const days = Array.from(new Set(transactions.map((tx) => String(tx.date).slice(0, 10))));
      const found = new Set<string>();
      for (let index = 0; index < days.length; index += 1) {
        // eslint-disable-next-line no-await-in-loop
        const matches = await findExistingExternalIds(async (path) => (
          await axios.get(`${assertActive()}${path}`)
        ).data, days[index], externalIds);
        matches.forEach((id) => found.add(id));
      }
      assertActive();
      if (found.size === 0) {
        await dispatch.configuration.apiPost({ url, body: payload });
      } else if (found.size !== transactions.length) {
        throw new Error('partial_group');
      }
      if (sharedDraft) await checkpoint({ ...payload, sharedDraft, personalSaved: true });
    }
    if (sharedDraft) {
      assertActive();
      await dispatch.household.recordSharedExpense({
        paidFrom: 'personal',
        skipPersonalWrite: true,
        splitMode: sharedDraft.splitMode,
        categoryName: sharedDraft.categoryName,
        amount: Number(split.amount),
        date: String(split.date),
        externalId: `${split.external_id}-home`,
        description: split.description,
        destinationName: split.destination_name || split.description,
      });
    }
    return undefined;
  };
}
