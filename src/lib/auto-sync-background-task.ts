import * as BackgroundFetch from 'expo-background-fetch';
import * as TaskManager from 'expo-task-manager';
import axios from 'axios';
import moment from 'moment';
import { store } from '../store';
import { getCredentials } from './oauth';
import { selectProfileScope } from './profile-scope';
import {
  buildAutoTransactionNotifications,
  dispatchAutoSyncNotifications,
  findNewAutoTransactions,
  loadAutoSyncWatermark,
  loadLocalManualTransactionIds,
  normalizeAutoSyncTransactions,
  saveAutoSyncWatermark,
} from './auto-sync-alerts';

export const CAUDAL_AUTO_SYNC_BG_TASK = 'caudal-auto-sync-bg-fetch';
const MIN_BG_FETCH_INTERVAL_SECONDS = 15 * 60;

async function resolveActiveAccessToken(backendURL: string): Promise<string> {
  const authHeader = axios.defaults.headers.Authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }

  try {
    const credentials = await getCredentials();
    const cleanTarget = backendURL.replace(/\/+$/, '').toLowerCase();
    const matched = credentials.find(
      (c) => c.backendURL.replace(/\/+$/, '').toLowerCase() === cleanTarget && c.accessToken,
    ) || credentials[0];
    return matched?.accessToken?.trim() || '';
  } catch {
    return '';
  }
}

export async function runAutoSyncNotificationCheck(): Promise<number> {
  const state = store.getState();
  const enabled = state.configuration.autoSyncNotificationsEnabled ?? true;
  if (!enabled) {
    return 0;
  }

  const backendURL = (state.configuration.backendURL || '').trim().replace(/\/+$/, '');
  if (!backendURL || !backendURL.startsWith('https://')) {
    return 0;
  }

  const token = await resolveActiveAccessToken(backendURL);
  if (!token) {
    return 0;
  }

  const profileScope = selectProfileScope(state) || backendURL;
  const start = moment().subtract(2, 'days').format('YYYY-MM-DD');
  const end = moment().add(1, 'days').format('YYYY-MM-DD');

  const response = await axios.get(
    `${backendURL}/api/v1/transactions?start=${start}&end=${end}&limit=20&page=1`,
    {
      timeout: 10000,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    },
  );

  const transactions = normalizeAutoSyncTransactions(response.data);
  const [watermark, manualIds] = await Promise.all([
    loadAutoSyncWatermark(profileScope),
    loadLocalManualTransactionIds(),
  ]);

  const detection = findNewAutoTransactions(transactions, watermark, manualIds);
  await saveAutoSyncWatermark(profileScope, detection.nextWatermark);

  if (detection.newTransactions.length === 0) {
    return 0;
  }

  const notifications = buildAutoTransactionNotifications(detection.newTransactions, {
    hideBalance: Boolean(state.configuration.hideBalance),
    hideMerchants: Boolean(state.configuration.hideTransactionDescriptions),
  });

  return dispatchAutoSyncNotifications(notifications);
}

// Register top-level task definition required by expo-task-manager
try {
  if (typeof TaskManager.defineTask === 'function') {
    TaskManager.defineTask(CAUDAL_AUTO_SYNC_BG_TASK, async () => {
      try {
        const sent = await runAutoSyncNotificationCheck();
        return sent > 0
          ? BackgroundFetch.BackgroundFetchResult.NewData
          : BackgroundFetch.BackgroundFetchResult.NoData;
      } catch {
        return BackgroundFetch.BackgroundFetchResult.Failed;
      }
    });
  }
} catch {
  // Ignore in non-native/test environments
}

export async function registerAutoSyncBackgroundTask(): Promise<boolean> {
  try {
    const status = await BackgroundFetch.getStatusAsync();
    if (
      status === BackgroundFetch.BackgroundFetchStatus.Restricted
      || status === BackgroundFetch.BackgroundFetchStatus.Denied
    ) {
      return false;
    }
    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(CAUDAL_AUTO_SYNC_BG_TASK);
    if (!alreadyRegistered) {
      await BackgroundFetch.registerTaskAsync(CAUDAL_AUTO_SYNC_BG_TASK, {
        minimumInterval: MIN_BG_FETCH_INTERVAL_SECONDS,
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
    return true;
  } catch {
    return false;
  }
}

export async function unregisterAutoSyncBackgroundTask(): Promise<void> {
  try {
    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(CAUDAL_AUTO_SYNC_BG_TASK);
    if (alreadyRegistered) {
      await BackgroundFetch.unregisterTaskAsync(CAUDAL_AUTO_SYNC_BG_TASK);
    }
  } catch {
    // Non-fatal
  }
}
