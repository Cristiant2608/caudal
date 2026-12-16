import { Models } from '@rematch/core';
import accounts from './accounts';
import bills from './bills';
import budgets from './budgets';
import categories from './categories';
import configuration from './configuration';
import currencies from './currencies';
import firefly from './firefly';
import transactions from './transactions';
import piggyBanks from './piggyBanks';
import quickAccess from './quickAccess';
import household from './household';
import recurrences from './recurrences';

export interface RootModel extends Models<RootModel> {
  quickAccess: typeof quickAccess
  household: typeof household
  accounts: typeof accounts
  bills: typeof bills
  recurrences: typeof recurrences
  piggyBanks : typeof piggyBanks
  budgets: typeof budgets
  categories: typeof categories
  configuration: typeof configuration
  currencies: typeof currencies
  firefly: typeof firefly
  transactions: typeof transactions
}

export const models: RootModel = {
  quickAccess,
  household,
  accounts,
  bills,
  recurrences,
  piggyBanks,
  budgets,
  categories,
  configuration,
  currencies,
  firefly,
  transactions,
};
