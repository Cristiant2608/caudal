import { createModel } from '@rematch/core';
import axios, { AxiosResponse } from 'axios';

import { RootModel } from './index';
import { convertKeysToCamelCase } from '../lib/common';
import colors from '../constants/colors';
import {
  ResponseCache,
  cacheResponse,
  cachedResponse,
  canUseCache,
} from '../lib/response-cache';
import { profileScopeFor, summaryScopeFor } from '../lib/profile-scope';
import { FrozenMonthlySummary } from '../lib/monthly-summary';

export type ColorSchemePreference = 'system' | 'dark' | 'light';
export type LanguagePreference = 'system' | 'es' | 'en';
export type AccentColorPreference = 'emerald' | 'blue' | 'indigo' | 'charcoal';
export type DashboardBlockId =
  | 'cashflow'
  | 'household'
  | 'ai_widgets'
  | 'top_spending'
  | 'budgets'
  | 'liabilities'
  | 'accounts'
  | 'recent';

export const DEFAULT_DASHBOARD_BLOCK_ORDER: DashboardBlockId[] = [
  'cashflow',
  'household',
  'ai_widgets',
  'top_spending',
  'budgets',
  'liabilities',
  'accounts',
  'recent',
];

type ConfigurationStateType = {
  backendURL: string
  verifiedUserId: string
  hideBalance: boolean
  displayAllAccounts: boolean
  displayOnlyExpenseCategories: boolean
  displayForeignCurrency: boolean
  useBiometricAuth: boolean
  apiVersion: string
  serverVersion: string
  closeTransactionScreen: boolean
  selectedTheme: string
  selectedBrandStyle: string
  unavailableRequests: Record<string, boolean>
  responseCache: ResponseCache
  useCreditCardRunningBalance: boolean
  autocompleteTransaction: boolean
  includeLiabilitiesInNetWorth: boolean
  hiddenDashboardAccountIds: string[]
  hideTransactionDescriptions: boolean
  colorSchemePreference: ColorSchemePreference
  languagePreference: LanguagePreference
  accentColorPreference: AccentColorPreference
  summariesByScope: Record<string, Record<string, FrozenMonthlySummary>>
  dismissedByScope: Record<string, string>
  dashboardBlockOrder: DashboardBlockId[]
  hiddenDashboardBlocks: DashboardBlockId[]
  localRemindersEnabled: boolean
  autoSyncNotificationsEnabled: boolean
}

type FireflyIIIApiResponse = {
  data: unknown,
  meta?: {
    pagination: {
      currentPage: number
      totalPages: number
    }
  },
}

type AboutType = {
  data?: {
    apiVersion: string
    version: string
  }
}

// Requests started under an earlier profile must never populate the new cache.
let sessionGeneration = 0;

const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/;

function isSummaryScopeForProfile(scope: string, profile: string): boolean {
  if (!scope || !profile) return false;
  try {
    const parsed = JSON.parse(scope);
    return Array.isArray(parsed)
      && parsed.length === 2
      && parsed[0] === profile
      && typeof parsed[1] === 'string'
      && summaryScopeFor(profile, parsed[1]) === scope;
  } catch {
    return false;
  }
}

const INITIAL_STATE = {
  backendURL: '',
  verifiedUserId: '',
  hideBalance: false,
  displayAllAccounts: false,
  displayOnlyExpenseCategories: false,
  displayForeignCurrency: false,
  useBiometricAuth: false,
  apiVersion: '',
  serverVersion: '',
  closeTransactionScreen: true,
  selectedTheme: 'gradientOrange',
  selectedBrandStyle: colors.brandStyleOrange,
  unavailableRequests: {},
  responseCache: {},
  useCreditCardRunningBalance: false,
  autocompleteTransaction: true,
  includeLiabilitiesInNetWorth: true,
  hiddenDashboardAccountIds: [],
  hideTransactionDescriptions: false,
  colorSchemePreference: 'system',
  languagePreference: 'system',
  accentColorPreference: 'emerald',
  summariesByScope: {},
  dismissedByScope: {},
  dashboardBlockOrder: DEFAULT_DASHBOARD_BLOCK_ORDER,
  hiddenDashboardBlocks: [],
  localRemindersEnabled: false,
  autoSyncNotificationsEnabled: true,
} as ConfigurationStateType;

export default createModel<RootModel>()({

  state: INITIAL_STATE,

  reducers: {
    useProfile(state, profile: { backendURL: string; verifiedUserId: string }): ConfigurationStateType {
      const changed = profileScopeFor(state.backendURL, state.verifiedUserId)
        !== profileScopeFor(profile.backendURL, profile.verifiedUserId);
      return {
        ...state,
        ...profile,
        ...(changed && {
          apiVersion: '',
          serverVersion: '',
          hiddenDashboardAccountIds: [],
          responseCache: {},
          unavailableRequests: {},
        }),
      };
    },

    setVersions(state, { apiVersion, serverVersion }) {
      return {
        ...state,
        apiVersion,
        serverVersion,
      };
    },

    setUseBiometricAuth(state): ConfigurationStateType {
      return {
        ...state,
        useBiometricAuth: !state.useBiometricAuth,
      };
    },

    setHideBalance(state, hideBalance: boolean): ConfigurationStateType {
      return {
        ...state,
        hideBalance,
      };
    },

    setDisplayAllAccounts(state, displayAllAccounts: boolean): ConfigurationStateType {
      return {
        ...state,
        displayAllAccounts,
      };
    },

    setDisplayOnlyExpenseCategories(state, displayOnlyExpenseCategories: boolean): ConfigurationStateType {
      return {
        ...state,
        displayOnlyExpenseCategories,
      };
    },

    setDisplayForeignCurrency(state, displayForeignCurrency: boolean): ConfigurationStateType {
      return {
        ...state,
        displayForeignCurrency,
      };
    },

    setUseCreditCardRunningBalance(state, useCreditCardRunningBalance: boolean): ConfigurationStateType {
      return {
        ...state,
        useCreditCardRunningBalance,
      };
    },

    setAutocompleteTransaction(state, autocompleteTransaction: boolean): ConfigurationStateType {
      return {
        ...state,
        autocompleteTransaction,
      };
    },

    setIncludeLiabilitiesInNetWorth(state, includeLiabilitiesInNetWorth: boolean): ConfigurationStateType {
      return {
        ...state,
        includeLiabilitiesInNetWorth,
      };
    },

    toggleHiddenDashboardAccountId(state, accountId: string): ConfigurationStateType {
      const current = state.hiddenDashboardAccountIds || [];
      const exists = current.includes(accountId);
      return {
        ...state,
        hiddenDashboardAccountIds: exists
          ? current.filter((id) => id !== accountId)
          : [...current, accountId],
      };
    },

    setHideTransactionDescriptions(state, hideTransactionDescriptions: boolean): ConfigurationStateType {
      return {
        ...state,
        hideTransactionDescriptions,
      };
    },

    setColorSchemePreference(state, colorSchemePreference: ColorSchemePreference): ConfigurationStateType {
      return {
        ...state,
        colorSchemePreference,
      };
    },

    setLanguagePreference(state, languagePreference: LanguagePreference): ConfigurationStateType {
      return {
        ...state,
        languagePreference,
      };
    },

    setAccentColorPreference(state, accentColorPreference: AccentColorPreference): ConfigurationStateType {
      return {
        ...state,
        accentColorPreference,
      };
    },

    saveFrozenMonthlySummary(state, { scope, summary }: {
      scope: string; summary: FrozenMonthlySummary;
    }): ConfigurationStateType {
      const profile = profileScopeFor(state.backendURL, state.verifiedUserId);
      if (!scope || !summary?.monthKey || !MONTH_KEY_REGEX.test(summary.monthKey)) return state;
      if (scope !== summaryScopeFor(profile, summary.currencyCode)) return state;
      return {
        ...state,
        summariesByScope: {
          ...state.summariesByScope,
          [scope]: { ...state.summariesByScope?.[scope], [summary.monthKey]: summary },
        },
      };
    },

    deleteFrozenMonthlySummary(state, { scope, monthKey }: {
      scope: string; monthKey: string;
    }): ConfigurationStateType {
      const profile = profileScopeFor(state.backendURL, state.verifiedUserId);
      if (!isSummaryScopeForProfile(scope, profile) || !MONTH_KEY_REGEX.test(monthKey)) return state;
      const existing = state.summariesByScope?.[scope];
      if (!existing || !existing[monthKey]) return state;
      const updatedScope = { ...existing };
      delete updatedScope[monthKey];
      return {
        ...state,
        summariesByScope: {
          ...state.summariesByScope,
          [scope]: updatedScope,
        },
      };
    },

    setDismissedSummaryMonth(state, { scope, monthKey }: { scope: string; monthKey: string }): ConfigurationStateType {
      const profile = profileScopeFor(state.backendURL, state.verifiedUserId);
      if (!isSummaryScopeForProfile(scope, profile) || !MONTH_KEY_REGEX.test(monthKey)) return state;
      return {
        ...state,
        dismissedByScope: { ...state.dismissedByScope, [scope]: monthKey },
      };
    },

    setDashboardBlockOrder(state, dashboardBlockOrder: DashboardBlockId[]): ConfigurationStateType {
      return {
        ...state,
        dashboardBlockOrder,
      };
    },

    toggleHiddenDashboardBlock(state, blockId: DashboardBlockId): ConfigurationStateType {
      const current = state.hiddenDashboardBlocks || [];
      const exists = current.includes(blockId);
      return {
        ...state,
        hiddenDashboardBlocks: exists
          ? current.filter((id) => id !== blockId)
          : [...current, blockId],
      };
    },

    setLocalRemindersEnabled(state, localRemindersEnabled: boolean): ConfigurationStateType {
      return {
        ...state,
        localRemindersEnabled,
      };
    },

    setAutoSyncNotificationsEnabled(state, autoSyncNotificationsEnabled: boolean): ConfigurationStateType {
      return {
        ...state,
        autoSyncNotificationsEnabled,
      };
    },

    resetState() {
      return INITIAL_STATE;
    },

    setCloseTransactionScreen(state, closeTransactionScreen: boolean): ConfigurationStateType {
      return {
        ...state,
        closeTransactionScreen,
      };
    },
    setSelectedTheme(state, selectedTheme: string): ConfigurationStateType {
      return {
        ...state,
        selectedTheme,
      };
    },

    setSelectedBrandStyle(state, selectedBrandStyle: string): ConfigurationStateType {
      return {
        ...state,
        selectedBrandStyle,
      };
    },

    setUnavailableRequest(state, { key, unavailable }: { key: string; unavailable: boolean }): ConfigurationStateType {
      const updated = { ...(state.unavailableRequests || {}) };
      if (unavailable) {
        updated[key] = true;
      } else {
        delete updated[key];
      }
      return {
        ...state,
        unavailableRequests: updated,
      };
    },

    clearUnavailableRequests(state): ConfigurationStateType {
      return {
        ...state,
        unavailableRequests: {},
      };
    },

    setResponseCache(state, responseCache: ResponseCache): ConfigurationStateType {
      return {
        ...state,
        responseCache,
      };
    },

    saveCachedResponse(state, { key, data }: { key: string; data: unknown }): ConfigurationStateType {
      return {
        ...state,
        responseCache: cacheResponse(state.responseCache || {}, key, data),
      };
    },

    clearResponseCache(state): ConfigurationStateType {
      return {
        ...state,
        responseCache: {},
      };
    },
  },

  effects: (dispatch) => ({

    async apiFetch({ url, config }, rootState): Promise<FireflyIIIApiResponse> {
      const {
        configuration: {
          backendURL,
          responseCache,
        },
      } = rootState;

      const generation = sessionGeneration;
      if (backendURL) {
        // console.log('GET  ', `${backendURL}${url}`);
        try {
          const response = await axios.get(`${backendURL}${url}`, config);
          if (generation !== sessionGeneration) throw new Error('Profile changed');

          if (response.data) {
            const responseData = response.data.data || response.data;

            // recursively convert snake_case keys to camelCase
            const formatted: FireflyIIIApiResponse = {
              data: convertKeysToCamelCase(responseData),
              meta: convertKeysToCamelCase(response.data.meta),
            };

            dispatch.configuration.saveCachedResponse({ key: url, data: formatted });
            dispatch.configuration.clearUnavailableRequests();

            return formatted;
          }

          dispatch.configuration.clearUnavailableRequests();
          return response;
        } catch (error) {
          if (generation !== sessionGeneration) throw error;
          const httpStatus = (error as { response?: { status?: number } })?.response?.status;
          const isConnectivityError = !httpStatus || httpStatus >= 500;

          if (isConnectivityError && canUseCache(responseCache, url)) {
            dispatch.configuration.setUnavailableRequest({ key: url, unavailable: true });
            const cached = cachedResponse<FireflyIIIApiResponse>(responseCache, url);
            if (cached) {
              return cached;
            }
          }

          if (isConnectivityError) {
            dispatch.configuration.setUnavailableRequest({ key: url, unavailable: true });
          }
          throw error;
        }
      }

      throw new Error('No backend URL defined.');
    },

    async apiPost({ url, body, config }, rootState): Promise<AxiosResponse> {
      const {
        configuration: {
          backendURL,
        },
      } = rootState;

      if (backendURL) {
        // console.log('POST  ', `${backendURL}${url}`);
        const { data } = await axios.post(`${backendURL}${url}`, body, config);

        return data;
      }

      throw new Error('No backend URL defined.');
    },

    async apiPut({ url, body, config }, rootState): Promise<AxiosResponse> {
      const {
        configuration: {
          backendURL,
        },
      } = rootState;

      if (backendURL) {
        // console.log('PUT  ', `${backendURL}${url}`);
        const { data } = await axios.put(`${backendURL}${url}`, body, config);

        return data;
      }

      throw new Error('No backend URL defined.');
    },

    async apiDelete({ url }, rootState): Promise<AxiosResponse> {
      const {
        configuration: {
          backendURL,
        },
      } = rootState;

      if (backendURL) {
        // console.log('DELETE  ', `${backendURL}${url}`);
        const { data } = await axios.delete(`${backendURL}${url}`);

        return data;
      }

      throw new Error('No backend URL defined.');
    },

    async getCurrentApiVersion(): Promise<void> {
      const { data } = await dispatch.configuration.apiFetch({ url: '/api/v1/about' }) as AboutType;

      if (data.apiVersion && data.version) {
        dispatch.configuration.setVersions({
          apiVersion: data.apiVersion,
          serverVersion: data.version,
        });
      }
    },

    activateProfile({ backendURL, verifiedUserId, profileKey }: {
      backendURL: string; verifiedUserId: string; profileKey: string;
    }, rootState): void {
      const previous = profileScopeFor(rootState.configuration.backendURL, rootState.configuration.verifiedUserId);
      const next = profileScopeFor(backendURL, verifiedUserId);
      if (!next) throw new Error('Missing verified Firefly III user');
      if (previous !== next) {
        // Preserve settings on the first upgrade only for the existing credential.
        const upgrading = !previous && rootState.quickAccess.profileKey === profileKey;
        if (!upgrading) dispatch.household.resetHousehold();
        else {
          dispatch.household.setConfig({
            enabled: false, profileKey: '', householdUserId: '', householdEmail: '', snapshot: null, metrics: null, error: null,
          });
        }
        dispatch.configuration.resetAllStates();
      }
      dispatch.configuration.useProfile({ backendURL, verifiedUserId });
      dispatch.quickAccess.setProfile(profileKey);
    },

    async resetAllStates(): Promise<void> {
      sessionGeneration += 1;
      dispatch.configuration.clearResponseCache();
      dispatch.configuration.clearUnavailableRequests();
      await Promise.all([
        dispatch.accounts.resetState(),
        dispatch.bills.resetState(),
        dispatch.budgets.resetState(),
        dispatch.categories.resetState(),
        dispatch.currencies.resetState(),
        dispatch.firefly.resetState(),
        dispatch.transactions.resetState(),
        dispatch.piggyBanks.resetState(),
      ]);
    },
  }),
});
