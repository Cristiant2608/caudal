import { createModel } from '@rematch/core';
import moment from 'moment';
import axios from 'axios';
import { profileScopeFor } from '../lib/profile-scope';
import { findExistingExternalIds } from '../lib/firefly-external-ids';
import { RootModel } from './index';
import {
  calculateHouseholdMonthlyMetrics,
  ExpenseSplitMode,
  HouseholdMonthlyMetrics,
  HouseholdSplitMode,
  PartnerConfig,
  PartnerId,
} from '../lib/household-split';
import {
  createHouseholdContribution,
  createHouseholdFundExpense,
  createHouseholdOutOfPocketExpense,
  createHouseholdSettlement,
  deleteHouseholdToken,
  ensureHouseholdLedger,
  fetchHouseholdSnapshot,
  getHouseholdToken,
  HouseholdSnapshot,
  saveHouseholdToken,
  verifyHouseholdConnection,
} from '../lib/household-client';

export interface HouseholdConfigState {
  enabled: boolean;
  householdEmail: string;
  profileKey: string;
  householdUserId: string;
  householdAccountName: string;
  myPartnerId: PartnerId;
  splitMode: HouseholdSplitMode;
  monthlyTarget: number;
  partnerA: PartnerConfig;
  partnerB: PartnerConfig;
  snapshot: HouseholdSnapshot | null;
  metrics: HouseholdMonthlyMetrics | null;
  error: string | null;
}

const INITIAL_STATE: HouseholdConfigState = {
  enabled: false,
  householdEmail: '',
  profileKey: '',
  householdUserId: '',
  householdAccountName: 'Cuenta del Hogar',
  myPartnerId: 'partnerA',
  splitMode: 'proportional',
  monthlyTarget: 0,
  partnerA: {
    id: 'partnerA',
    name: 'Partner A',
    monthlyIncome: 0,
  },
  partnerB: {
    id: 'partnerB',
    name: 'Partner B',
    monthlyIncome: 0,
  },
  snapshot: null,
  metrics: null,
  error: null,
};

type HouseholdSession = {
  configuration: { backendURL: string; verifiedUserId: string };
  household: HouseholdConfigState;
};

function captureSession({ configuration }: HouseholdSession) {
  const { backendURL, verifiedUserId } = configuration;
  const profileKey = profileScopeFor(backendURL, verifiedUserId);
  const authorization = axios.defaults.headers.Authorization;
  if (!profileKey || !authorization) throw new Error('Verifica primero tu sesión personal de Firefly III.');
  const assertActive = () => {
    if (authorization !== axios.defaults.headers.Authorization) {
      throw new Error('Cambiaste de perfil. Vuelve a abrir el Fondo Común.');
    }
  };
  return {
    backendURL, profileKey, verifiedUserId, assertActive,
  };
}

async function verifiedHouseholdToken(state: HouseholdSession): Promise<string> {
  const { enabled, profileKey, householdUserId } = state.household;
  const session = captureSession(state);
  if (!enabled || !householdUserId || profileKey !== session.profileKey) {
    throw new Error('Vuelve a conectar el Fondo Común en Ajustes para verificar su identidad.');
  }
  const token = await getHouseholdToken(profileKey, householdUserId);
  session.assertActive();
  await verifyHouseholdConnection(session.backendURL, token, session.verifiedUserId, householdUserId);
  session.assertActive();
  return token;
}

function originalDate(date?: string): string {
  const value = date ?? moment().format('YYYY-MM-DDTHH:mm:ssZ');
  if (!moment(value, moment.ISO_8601, true).isValid()) throw new Error('Fecha de transacción inválida.');
  return value;
}

function householdReference(externalId?: string): string | undefined {
  return externalId && `${externalId}-home`;
}

async function needsPersonalPost(state: HouseholdSession, date: string, externalId?: string) {
  if (!externalId) return true;
  const { backendURL, assertActive } = captureSession(state);
  const found = await findExistingExternalIds(async (url) => {
    assertActive();
    const response = await axios.get(`${backendURL.trim().replace(/\/+$/, '')}${url}`, { timeout: 15000 });
    return response.data;
  }, date, [externalId]);
  assertActive();
  return !found.has(externalId);
}

export default createModel<RootModel>()({
  state: INITIAL_STATE,

  reducers: {
    setConfig(state, payload: Partial<HouseholdConfigState>): HouseholdConfigState {
      const next: HouseholdConfigState = {
        ...state,
        ...payload,
        partnerA: payload.partnerA ? { ...state.partnerA, ...payload.partnerA } : state.partnerA,
        partnerB: payload.partnerB ? { ...state.partnerB, ...payload.partnerB } : state.partnerB,
      };
      if (next.snapshot) {
        next.metrics = calculateHouseholdMonthlyMetrics({
          partnerA: next.partnerA,
          partnerB: next.partnerB,
          splitMode: next.splitMode,
          monthlyTarget: next.monthlyTarget,
          entries: next.snapshot.entries,
        });
      }
      return next;
    },

    setSnapshot(state, payload: {
      snapshot: HouseholdSnapshot;
      profileKey: string;
      householdUserId: string;
    } | null): HouseholdConfigState {
      if (!payload) return { ...state, snapshot: null, metrics: null };
      const { snapshot, profileKey, householdUserId } = payload;
      if (!state.enabled || state.profileKey !== profileKey || state.householdUserId !== householdUserId) return state;
      const metrics = calculateHouseholdMonthlyMetrics({
        partnerA: state.partnerA,
        partnerB: state.partnerB,
        splitMode: state.splitMode,
        monthlyTarget: state.monthlyTarget,
        entries: snapshot.entries,
      });
      return {
        ...state,
        snapshot,
        metrics,
        error: null,
        householdEmail: snapshot.householdEmail || state.householdEmail,
      };
    },

    setError(state, { profileKey, householdUserId, error }: {
      profileKey: string;
      householdUserId: string;
      error: string;
    }): HouseholdConfigState {
      if (!state.enabled || state.profileKey !== profileKey || state.householdUserId !== householdUserId) return state;
      return { ...state, error };
    },

    resetHousehold(): HouseholdConfigState {
      return INITIAL_STATE;
    },
  },

  effects: (dispatch) => ({
    async connectHousehold(
      {
        token,
        initializeLedger = true,
      }: {
        token: string;
        initializeLedger?: boolean;
      },
      rootState,
    ) {
      const {
        backendURL, profileKey, verifiedUserId, assertActive,
      } = captureSession(rootState);
      const verified = await verifyHouseholdConnection(backendURL, token, verifiedUserId);
      assertActive();

      const {
        householdAccountName,
        partnerA,
        partnerB,
      } = rootState.household;
      const currencyCode = rootState.currencies.currentCode || 'COP';

      if (initializeLedger) {
        await ensureHouseholdLedger(backendURL, token, {
          accountName: householdAccountName || 'Cuenta del Hogar',
          partnerAName: partnerA.name || 'Partner A',
          partnerBName: partnerB.name || 'Partner B',
          currencyCode,
        });
      }

      assertActive();
      await saveHouseholdToken({ token: token.trim(), profileKey, householdUserId: verified.userId });
      assertActive();
      dispatch.household.setConfig({
        enabled: true,
        profileKey,
        householdUserId: verified.userId,
        snapshot: null,
        metrics: null,
        householdEmail: verified.email,
        error: null,
      });

      await dispatch.household.fetchSnapshot();
      return verified;
    },

    async disconnectHousehold() {
      await deleteHouseholdToken();
      dispatch.household.setConfig({
        enabled: false,
        profileKey: '',
        householdUserId: '',
        householdEmail: '',
        snapshot: null,
        metrics: null,
        error: null,
      });
    },

    async fetchSnapshot(_: void, rootState) {
      const { backendURL } = rootState.configuration;
      const {
        enabled,
        householdAccountName,
        partnerA,
        partnerB,
      } = rootState.household;
      if (!enabled || !backendURL) return;

      const { profileKey, householdUserId } = rootState.household;

      const start = rootState.firefly.rangeDetails.start || moment().startOf('month').format('YYYY-MM-DD');
      const end = rootState.firefly.rangeDetails.end || moment().endOf('month').format('YYYY-MM-DD');

      try {
        const token = await verifiedHouseholdToken(rootState);
        const snapshot = await fetchHouseholdSnapshot(backendURL, token, {
          start,
          end,
          accountName: householdAccountName,
          partnerAName: partnerA.name,
          partnerBName: partnerB.name,
        });
        dispatch.household.setSnapshot({ snapshot, profileKey, householdUserId });
      } catch (e) {
        dispatch.household.setError({
          profileKey,
          householdUserId,
          error: (e as Error)?.message || 'Error consultando el Fondo Común',
        });
      }
    },

    /**
     * Dual contribution:
     * 1) Records a Withdrawal from any of the user's real personal Firefly asset accounts.
     * 2) Records the matching Deposit into Cuenta del Hogar in the shared Firefly space.
     */
    async recordContribution(
      {
        amount,
        date,
        externalId,
        personalSourceAccountId,
        personalSourceAccountName,
        description,
      }: {
        amount: number;
        date?: string;
        externalId?: string;
        personalSourceAccountId: string;
        personalSourceAccountName?: string;
        description?: string;
      },
      rootState,
    ) {
      const { backendURL } = rootState.configuration;
      const token = await verifiedHouseholdToken(rootState);

      const {
        myPartnerId,
        partnerA,
        partnerB,
        householdAccountName,
        snapshot,
      } = rootState.household;
      const myPartner = myPartnerId === 'partnerA' ? partnerA : partnerB;
      const isoDate = originalDate(date);
      const desc = description?.trim() || `Aporte Fondo Común (${myPartner.name})`;

      // 1. Record real withdrawal in personal Firefly account (any selected asset account)
      if (await needsPersonalPost(rootState, isoDate, externalId)) {
        await dispatch.configuration.apiPost({
          url: '/api/v1/transactions',
          body: {
            error_if_duplicate_hash: !!externalId,
            apply_rules: true,
            transactions: [
              {
                type: 'withdrawal',
                ...(externalId && { external_id: externalId }),
                date: isoDate,
                amount: amount.toFixed(2),
                description: desc,
                source_id: personalSourceAccountId,
                destination_name: householdAccountName || 'Cuenta del Hogar',
                category_name: 'FONDO COMÚN HOGAR',
                tags: ['caudal:hogar', `aporte:${myPartnerId}`],
              },
            ],
          },
        });
      }

      // 2. Record matching deposit in shared Household Firefly account
      await createHouseholdContribution(backendURL, token, {
        amount,
        description: personalSourceAccountName ? `${desc} · ${personalSourceAccountName}` : desc,
        date: isoDate,
        externalId: householdReference(externalId),
        partnerId: myPartnerId,
        partnerName: myPartner.name,
        fundAccountId: snapshot?.fundAccount?.id,
        fundAccountName: householdAccountName,
      });

      await Promise.allSettled([
        dispatch.household.fetchSnapshot(),
        dispatch.accounts.getAccounts(),
        dispatch.firefly.getNetWorth(),
      ]);
    },

    /**
     * Records a shared household expense paid either:
     * - Directly from Cuenta del Hogar (fund), OR
     * - Out-of-pocket from any of the partner's personal bank accounts (dual sync).
     */
    async recordSharedExpense(
      {
        amount,
        date,
        externalId,
        description,
        categoryName,
        destinationName,
        paidFrom,
        personalSourceAccountId,
        splitMode = 'proportional',
        partnerAPercent,
        skipPersonalWrite = false,
      }: {
        amount: number;
        date?: string;
        externalId?: string;
        description: string;
        categoryName?: string;
        destinationName?: string;
        paidFrom: 'fund' | 'personal';
        personalSourceAccountId?: string;
        splitMode?: ExpenseSplitMode;
        partnerAPercent?: number;
        skipPersonalWrite?: boolean;
      },
      rootState,
    ) {
      const { backendURL } = rootState.configuration;
      const token = await verifiedHouseholdToken(rootState);

      const {
        myPartnerId,
        partnerA,
        partnerB,
        householdAccountName,
        snapshot,
      } = rootState.household;
      const myPartner = myPartnerId === 'partnerA' ? partnerA : partnerB;
      const isoDate = originalDate(date);
      const merchant = destinationName?.trim() || description.trim();

      if (paidFrom === 'fund') {
        await createHouseholdFundExpense(backendURL, token, {
          amount,
          description: description.trim(),
          date: isoDate,
          externalId: skipPersonalWrite ? externalId : householdReference(externalId),
          destinationName: merchant,
          categoryName,
          paidBy: myPartnerId,
          fundAccountId: snapshot?.fundAccount?.id,
          fundAccountName: householdAccountName,
        });
      } else {
        // Out-of-pocket from personal bank account
        if (!skipPersonalWrite && personalSourceAccountId && await needsPersonalPost(rootState, isoDate, externalId)) {
          await dispatch.configuration.apiPost({
            url: '/api/v1/transactions',
            body: {
              error_if_duplicate_hash: !!externalId,
              apply_rules: true,
              transactions: [
                {
                  type: 'withdrawal',
                  ...(externalId && { external_id: externalId }),
                  date: isoDate,
                  amount: amount.toFixed(2),
                  description: description.trim(),
                  source_id: personalSourceAccountId,
                  destination_name: merchant,
                  category_name: 'FONDO COMÚN HOGAR',
                  tags: ['caudal:hogar', 'adelanto-hogar', `split:${splitMode}`],
                },
              ],
            },
          });
        }

        await createHouseholdOutOfPocketExpense(backendURL, token, {
          amount,
          description: description.trim(),
          date: isoDate,
          externalId: skipPersonalWrite ? externalId : householdReference(externalId),
          destinationName: merchant,
          categoryName,
          paidBy: myPartnerId,
          partnerName: myPartner.name,
          splitMode,
          partnerAPercent,
          fundAccountId: snapshot?.fundAccount?.id,
          fundAccountName: householdAccountName,
        });
      }

      await Promise.allSettled([
        dispatch.household.fetchSnapshot(),
        dispatch.accounts.getAccounts(),
        dispatch.firefly.getNetWorth(),
      ]);
    },

    async recordSettlement(
      {
        amount,
        date,
        externalId,
        fromPartner,
        personalAccountId,
        recordInPersonal = true,
      }: {
        amount: number;
        date?: string;
        externalId?: string;
        fromPartner: PartnerId;
        personalAccountId?: string;
        recordInPersonal?: boolean;
      },
      rootState,
    ) {
      const { backendURL } = rootState.configuration;
      const token = await verifiedHouseholdToken(rootState);

      const {
        myPartnerId,
        partnerA,
        partnerB,
        householdAccountName,
        snapshot,
      } = rootState.household;
      const fromName = fromPartner === 'partnerA' ? partnerA.name : partnerB.name;
      const toName = fromPartner === 'partnerA' ? partnerB.name : partnerA.name;
      const isoDate = originalDate(date);

      if (recordInPersonal && personalAccountId && await needsPersonalPost(rootState, isoDate, externalId)) {
        const isSender = myPartnerId === fromPartner;
        await dispatch.configuration.apiPost({
          url: '/api/v1/transactions',
          body: {
            error_if_duplicate_hash: !!externalId,
            apply_rules: true,
            transactions: [
              {
                type: isSender ? 'withdrawal' : 'deposit',
                ...(externalId && { external_id: externalId }),
                date: isoDate,
                amount: amount.toFixed(2),
                description: `Compensación Hogar: ${fromName} → ${toName}`,
                ...(isSender
                  ? { source_id: personalAccountId, destination_name: toName }
                  : { source_name: fromName, destination_id: personalAccountId }),
                category_name: 'FONDO COMÚN HOGAR',
                tags: ['caudal:hogar', `settlement:${fromPartner}`],
              },
            ],
          },
        });
      }

      await createHouseholdSettlement(backendURL, token, {
        amount,
        date: isoDate,
        externalId: householdReference(externalId),
        fromPartner,
        fromPartnerName: fromName,
        toPartnerName: toName,
        fundAccountId: snapshot?.fundAccount?.id,
        fundAccountName: householdAccountName,
      });

      await Promise.allSettled([
        dispatch.household.fetchSnapshot(),
        dispatch.accounts.getAccounts(),
        dispatch.firefly.getNetWorth(),
      ]);
    },
  }),
});
