import { createModel } from '@rematch/core';
import { RootModel } from './index';
import {
  DEFAULT_FIREFLY_CAPABILITIES,
  FireflyCapabilities,
  fetchFireflyServerInfo,
} from '../lib/firefly-version';
import {
  CreateRecurrenceInput,
  RecurrenceItem,
  createRecurrenceRequest,
  parseRecurrencesResponse,
  toggleRecurrenceRequest,
  triggerRecurrenceRequest,
} from '../lib/recurrences';

export type RecurrencesStateType = {
  recurrences: RecurrenceItem[];
  serverCapabilities: FireflyCapabilities;
  loading: boolean;
  error: string | null;
};

type RecurrencesSelfDispatch = {
  setRecurrences: (recurrences: RecurrenceItem[]) => void;
  setServerCapabilities: (capabilities: FireflyCapabilities) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  getRecurrences: () => Promise<RecurrenceItem[]>;
};

const INITIAL_STATE: RecurrencesStateType = {
  recurrences: [],
  serverCapabilities: { ...DEFAULT_FIREFLY_CAPABILITIES },
  loading: false,
  error: null,
};

function getSelfDispatch(dispatch: unknown): RecurrencesSelfDispatch | undefined {
  return (dispatch as { recurrences?: RecurrencesSelfDispatch })?.recurrences;
}

export default createModel<RootModel>()({
  state: INITIAL_STATE,

  reducers: {
    setRecurrences(state, recurrences: RecurrenceItem[]): RecurrencesStateType {
      return {
        ...state,
        recurrences,
      };
    },

    setServerCapabilities(
      state,
      serverCapabilities: FireflyCapabilities,
    ): RecurrencesStateType {
      return {
        ...state,
        serverCapabilities,
      };
    },

    setLoading(state, loading: boolean): RecurrencesStateType {
      return {
        ...state,
        loading,
      };
    },

    setError(state, error: string | null): RecurrencesStateType {
      return {
        ...state,
        error,
      };
    },

    resetState(): RecurrencesStateType {
      return INITIAL_STATE;
    },
  },

  effects: (dispatch) => ({
    async checkServerCapabilities(): Promise<FireflyCapabilities> {
      const self = getSelfDispatch(dispatch);
      const capabilities = await fetchFireflyServerInfo(dispatch.configuration.apiFetch);
      self?.setServerCapabilities(capabilities);
      if (capabilities.serverVersion && capabilities.apiVersion) {
        dispatch.configuration.setVersions({
          serverVersion: capabilities.serverVersion,
          apiVersion: capabilities.apiVersion,
        });
      }
      return capabilities;
    },

    async getRecurrences(): Promise<RecurrenceItem[]> {
      const self = getSelfDispatch(dispatch);
      self?.setLoading(true);
      self?.setError(null);
      try {
        const response = await dispatch.configuration.apiFetch({
          url: '/api/v1/recurrences?limit=100',
        });
        const parsed = parseRecurrencesResponse(response);
        self?.setRecurrences(parsed);
        return parsed;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to load recurrences';
        self?.setError(message);
        throw err;
      } finally {
        self?.setLoading(false);
      }
    },

    async toggleRecurrence(
      payload: { recurrence: RecurrenceItem; active: boolean },
      rootState,
    ): Promise<void> {
      const self = getSelfDispatch(dispatch);
      const currentState = (rootState as unknown as { recurrences?: RecurrencesStateType }).recurrences;
      const previousList = currentState?.recurrences || [];

      const optimisticList = previousList.map((item) => (
        item.id === payload.recurrence.id
          ? { ...item, active: payload.active }
          : item
      ));
      self?.setRecurrences(optimisticList);
      self?.setError(null);

      try {
        await toggleRecurrenceRequest(
          dispatch.configuration.apiPut,
          payload.recurrence,
          payload.active,
        );
      } catch (err) {
        self?.setRecurrences(previousList);
        const message = err instanceof Error ? err.message : 'Unable to update recurrence';
        self?.setError(message);
        throw err;
      }
    },

    async triggerRecurrence(recurrenceId: string): Promise<void> {
      const self = getSelfDispatch(dispatch);
      self?.setError(null);
      try {
        await triggerRecurrenceRequest(dispatch.configuration.apiPost, recurrenceId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to trigger recurrence';
        self?.setError(message);
        throw err;
      }
    },

    async createRecurrence(input: CreateRecurrenceInput): Promise<void> {
      const self = getSelfDispatch(dispatch);
      self?.setLoading(true);
      self?.setError(null);
      try {
        await createRecurrenceRequest(dispatch.configuration.apiPost, input);
        await self?.getRecurrences();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to create recurrence';
        self?.setError(message);
        throw err;
      } finally {
        self?.setLoading(false);
      }
    },
  }),
});
