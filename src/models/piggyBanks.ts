import { createModel } from '@rematch/core';
import { RootModel } from './index';

export type PiggyBank = {
  id: string;
  type: string;
  attributes: {
    createdAt: string;
    updatedAt: string;
    accountId: string;
    accountName: string;
    name: string;
    currencyId: string;
    currencyCode: string;
    currencySymbol: string;
    targetAmount: number;
    percentage: number;
    currentAmount: number;
    leftToSave: number;
    savePerMonth: number;
    startDate?: string | null;
    targetDate?: string | null;
    active: boolean;
  };
};

type PiggyBankState = {
  piggyBanks: PiggyBank[];
};

const INITIAL_STATE: PiggyBankState = { piggyBanks: [] };

export default createModel<RootModel>()({
  state: INITIAL_STATE,
  reducers: {
    setPiggyBanks(state, payload): PiggyBankState {
      return { ...state, piggyBanks: payload.piggyBanks };
    },

    resetState() {
      return INITIAL_STATE;
    },
  },

  effects: (dispatch) => ({
    async getPiggyBanks(): Promise<void> {
      const { data: piggyBanks } = await dispatch.configuration.apiFetch({ url: '/api/v1/piggy-banks' }) as {
        data: PiggyBank[];
      };
      dispatch.piggyBanks.setPiggyBanks({ piggyBanks });
    },

    async contributeToPiggyBank({ id, newCurrentAmount }: { id: string; newCurrentAmount: number }): Promise<void> {
      await dispatch.configuration.apiPut({
        url: `/api/v1/piggy-banks/${id}`,
        body: {
          current_amount: newCurrentAmount.toFixed(2),
        },
      });
      await dispatch.piggyBanks.getPiggyBanks();
    },
  }),
});
