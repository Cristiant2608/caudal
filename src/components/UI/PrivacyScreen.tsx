import React from 'react';
import {
  ActivityIndicator, Image, Modal, Platform, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store';
import translate from '../../i18n/locale';
import { useThemeColors } from '../../lib/common';
import useAppLock, { AppAccessContext } from '../../lib/use-app-lock';

const logo = require('../../images/icon-caudal-splash.png');

const styles = StyleSheet.create({
  full: { flex: 1 },
  cover: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
  },
  logo: {
    width: 88, height: 88, borderRadius: 20, marginBottom: 12,
  },
  name: { fontSize: 20, fontWeight: '600', marginBottom: 20 },
  message: { fontSize: 16, textAlign: 'center' },
  button: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: 28, borderRadius: 14,
  },
});

function Brand() {
  const { colors } = useThemeColors();
  return (
    <>
      <Image style={styles.logo} source={logo} />
      <Text style={[styles.name, { color: colors.text }]}>Caudal</Text>
    </>
  );
}

export function StorageUnavailable() {
  const { colors } = useThemeColors();
  return (
    <View style={[styles.cover, { backgroundColor: colors.backgroundColor }]}>
      <Brand />
      <Text accessibilityRole="alert" style={[styles.message, { color: colors.text }]}>
        {translate('app_lock_storage_error')}
      </Text>
    </View>
  );
}

export default function PrivacyScreen({ children }: { children: React.ReactNode }) {
  const { colors, colorScheme } = useThemeColors();
  const enabled = useSelector((state: RootState) => state.configuration.useBiometricAuth);
  const lock = useAppLock(Boolean(enabled));
  const cover = (
    <View
      testID="app-privacy-cover"
      accessibilityViewIsModal
      style={[styles.cover, { backgroundColor: colorScheme === 'dark' ? '#0B0C10' : '#FFFFFF' }]}
    >
      <Brand />
      {lock.active && (lock.busy ? <ActivityIndicator color={colors.text} /> : (
        <Pressable
          accessibilityRole="button"
          testID="app-unlock"
          onPress={lock.unlock}
          style={[styles.button, { backgroundColor: colorScheme === 'dark' ? '#DADFE8' : '#1D283A' }]}
        >
          <Text style={{ color: colorScheme === 'dark' ? '#0B0C10' : '#FFFFFF' }}>{translate('app_lock_unlock')}</Text>
        </Pressable>
      ))}
    </View>
  );

  // Never mount navigation or credential readers until the first unlock.
  // On resume retain mounted forms, but shield even native modal screens.
  if (!lock.started) return cover;
  return (
    <AppAccessContext.Provider value={lock.access}>
      <View
        style={styles.full}
        pointerEvents={lock.visible ? 'auto' : 'none'}
        accessibilityElementsHidden={!lock.visible}
        importantForAccessibility={lock.visible ? 'auto' : 'no-hide-descendants'}
      >
        {children}
      </View>
      {!lock.visible && (Platform.OS === 'ios' ? (
        <FullWindowOverlay unstable_accessibilityContainerViewIsModal>{cover}</FullWindowOverlay>
      ) : (
        <Modal visible animationType="none" statusBarTranslucent onRequestClose={() => {}}>
          {cover}
        </Modal>
      ))}
    </AppAccessContext.Provider>
  );
}
