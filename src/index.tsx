import React, { useEffect } from 'react';
import { Provider, useSelector } from 'react-redux';
import { PersistGate } from 'redux-persist/es/integration/react';
import { Alert, AppState, LogBox } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import * as Device from 'expo-device';
import * as Updates from 'expo-updates';
import { FontSource, loadAsync } from 'expo-font';

import {
  AntDesign,
  Ionicons,
  MaterialCommunityIcons,
  MaterialIcons,
} from '@expo/vector-icons';

import { RootState, store, persistor } from './store';
import Routes from './routes';
import PrivacyScreen, { StorageUnavailable } from './components/UI/PrivacyScreen';
import { useStorageFailure } from './lib/secure-storage';
import Loading from './components/UI/Loading';
import translate, { applyLocalePreference } from './i18n/locale';
import { useThemeColors } from './lib/common';
import {
  registerAutoSyncBackgroundTask,
  runAutoSyncNotificationCheck,
} from './lib/auto-sync-background-task';

function AppShell() {
  const { colorScheme } = useThemeColors();
  const storageFailed = useStorageFailure();
  const languagePreference = useSelector(
    (state: RootState) => state.configuration.languagePreference || 'system',
  );

  // Clear any stale persisted offline flags from prior sessions on app boot
  useEffect(() => {
    store.dispatch.configuration.clearUnavailableRequests();
  }, []);

  // Register iOS Background Fetch & run auto-sync notification check on foreground
  const autoSyncNotificationsEnabled = useSelector(
    (state: RootState) => state.configuration.autoSyncNotificationsEnabled ?? true,
  );
  useEffect(() => {
    if (!autoSyncNotificationsEnabled) return undefined;
    registerAutoSyncBackgroundTask().catch(() => {});
    runAutoSyncNotificationCheck().catch(() => {});

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        runAutoSyncNotificationCheck().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [autoSyncNotificationsEnabled]);

  // Sync locale synchronously before rendering navigation tree so tab labels update immediately
  applyLocalePreference(languagePreference);

  return (
    <>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      {storageFailed ? <StorageUnavailable /> : (
        <PrivacyScreen>
          <Routes key={`routes-${languagePreference}`} />
        </PrivacyScreen>
      )}
    </>
  );
}

export default function App() {
  LogBox.ignoreAllLogs(true);

  const cache = async () => {
    const cacheFonts = (fonts: Record<string, FontSource>[]) => fonts.map((font) => loadAsync(font));
    const fontAssets = cacheFonts([
      AntDesign.font,
      Ionicons.font,
      MaterialCommunityIcons.font,
      MaterialIcons.font,
    ]);

    await Promise.all(fontAssets);
  };

  const onOTAUpdate = async () => {
    try {
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch {
      // ignore OTA update failure
    }
  };

  const showOTAAlert = () => Alert.alert(
    translate('layout_new_update_header'),
    translate('layout_new_update_body_text'),
    [
      {
        text: translate('layout_new_update_update_button'),
        onPress: () => onOTAUpdate(),
      },
      {
        text: translate('cancel'),
      },
    ],
  );

  const onCheckOTA = async () => {
    try {
      if (Device.isDevice && !__DEV__) {
        const update = await Updates.checkForUpdateAsync();

        if (update.isAvailable) {
          showOTAAlert();
        }
      }
    } catch {
      // ignore OTA check failure
    }
  };

  useEffect(() => {
    (async () => {
      await Promise.all([cache(), onCheckOTA()]);
    })();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Provider store={store}>
        <PersistGate
          loading={<Loading />}
          persistor={persistor}
        >
          <AppShell />
        </PersistGate>
      </Provider>
    </GestureHandlerRootView>
  );
}
