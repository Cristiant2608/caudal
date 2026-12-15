import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RootDispatch, RootState, store } from '../../store';
import { useThemeColors } from '../../lib/common';
import translate from '../../i18n/locale';
import { AButton, AText } from './ALibrary';
import { selectProfileScope } from '../../lib/profile-scope';
import { queuedMovementSender, QueuedMovement } from '../../lib/queued-movement';
import { useOfflineQueue } from '../../lib/offline-queue';

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 9995,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: 1,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 4,
  },
  pillIcon: {
    marginRight: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  iconContainer: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    marginBottom: 10,
    textAlign: 'center',
  },
  modalDescription: {
    marginBottom: 16,
    textAlign: 'center',
  },
  pendingCard: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
  },
  pendingCardIcon: {
    marginRight: 10,
  },
  pendingCardContent: {
    flex: 1,
  },
  pendingCardTitle: {
    marginBottom: 2,
  },
  modalButton: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
  },
  syncButton: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    marginBottom: 10,
  },
});

export default function OfflineNotice() {
  const [modalVisible, setModalVisible] = useState(false);
  const syncingRef = useRef(false);
  const insets = useSafeAreaInsets();
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<RootDispatch>();

  const unavailableRequests = useSelector(
    (state: RootState) => state.configuration.unavailableRequests,
  );
  const isOffline = Object.values(unavailableRequests || {}).some(Boolean);

  const scope = useSelector(selectProfileScope);
  const {
    queue,
    exhaustedCount,
    storageError,
    pendingCount,
    isSyncing,
    syncQueue,
  } = useOfflineQueue(scope);

  const handleForceSync = async (manual?: boolean, retryId?: string) => {
    if (isSyncing || syncingRef.current) return;
    syncingRef.current = true;
    try {
      const result = await syncQueue(queuedMovementSender(store.getState, dispatch), Boolean(manual), retryId);
      if (scope !== selectProfileScope(store.getState())) return;

      if (result.succeeded > 0) {
        // Refresh balance and transactions on successful sync
        dispatch.firefly.getNetWorth();
        dispatch.accounts.getAccounts();
        dispatch.categories.getInsightCategories();
      }

      if (result.remaining === 0) {
        setModalVisible(false);
      }
    } catch {
      // Errors handled gracefully within syncQueue
    } finally {
      syncingRef.current = false;
    }
  };

  // Automatically trigger sync when connectivity is restored and items are queued
  const prevOfflineRef = useRef(isOffline);
  useEffect(() => {
    if (prevOfflineRef.current && !isOffline && pendingCount > 0 && !isSyncing) {
      handleForceSync();
    }
    prevOfflineRef.current = isOffline;
  }, [isOffline, pendingCount, isSyncing]);

  const shouldShow = storageError || isOffline || pendingCount > 0;
  if (!shouldShow) {
    return null;
  }

  // Visual tones
  const amberColor = '#F59E0B';
  const accentColor = isOffline ? colors.red : amberColor;
  const pillIconName = isOffline ? 'cloud-offline' : 'cloud-upload-outline';

  let pillText: string;
  if (storageError) {
    pillText = translate('movement_storage_title');
  } else if (isOffline) {
    const baseText = translate('offline_notice_pill') || 'Modo sin conexión';
    if (pendingCount > 0) {
      const shortPending = translate('offline_notice_pending_short') || 'pend.';
      pillText = `${baseText} · ${pendingCount} ${shortPending}`;
    } else {
      pillText = baseText;
    }
  } else {
    const pendingLabel = pendingCount === 1
      ? (translate('offline_notice_pending_singular') || 'transacción pendiente')
      : (translate('offline_notice_pending_plural') || 'transacciones pendientes de sincronización');
    pillText = `${pendingCount} ${pendingLabel}`;
  }

  const modalTitle = isOffline
    ? (translate('offline_notice_title') || 'Modo sin conexión')
    : (translate('offline_notice_pending_title') || 'Sincronización pendiente');

  const modalDescription = isOffline
    ? (translate('offline_notice_description')
      || 'No se puede conectar con Firefly III. Estás viendo datos guardados en caché.')
    : (translate('offline_notice_pending_desc', { count: pendingCount })
      || `Tienes ${pendingCount} transacción(es) guardada(s) localmente pendiente(s) de sincronizar con Firefly III.`);

  const dismissText = translate('offline_notice_dismiss') || 'Entendido';
  const syncButtonText = translate('offline_notice_sync_button') || 'Sincronizar ahora';
  const syncingText = translate('offline_notice_syncing') || 'Sincronizando...';

  const pendingInfoText = pendingCount === 1
    ? (translate('offline_notice_pending_singular') || '1 transacción pendiente de sincronización')
    : (translate('offline_notice_pending_plural') || `${pendingCount} transacciones pendientes de sincronización`);

  const pendingSubtext = isOffline
    ? (translate('offline_notice_sync_hint_offline')
      || 'Guardadas localmente. Se sincronizarán automáticamente al volver la conexión.')
    : (translate('offline_notice_sync_hint_online')
      || 'Conexión restablecida. Puedes sincronizar tus transacciones pendientes ahora.');

  return (
    <>
      <Pressable
        testID="offline-notice-pill"
        accessibilityRole="button"
        accessibilityLabel={pillText}
        hitSlop={{
          top: 8,
          bottom: 8,
          left: 12,
          right: 12,
        }}
        onPress={() => setModalVisible(true)}
        style={({ pressed }) => [
          styles.pill,
          {
            top: Math.max(insets.top, 12) + 4,
            backgroundColor: colors.tileBackgroundColor,
            borderColor: accentColor,
            shadowColor: '#000',
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <Ionicons
          name={pillIconName}
          size={14}
          color={accentColor}
          style={styles.pillIcon}
        />
        <AText color={colors.text} fontSize={12} bold>
          {pillText}
        </AText>
      </Pressable>

      <Modal
        testID="offline-notice-modal"
        visible={modalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.tileBackgroundColor,
                borderColor: colors.listBorderColor,
                shadowColor: '#000',
              },
            ]}
          >
            <View
              style={[
                styles.iconContainer,
                { backgroundColor: `${accentColor}20` },
              ]}
            >
              <Ionicons name={pillIconName} size={32} color={accentColor} />
            </View>

            <AText fontSize={18} bold style={styles.modalTitle}>
              {modalTitle}
            </AText>

            <AText fontSize={14} style={styles.modalDescription}>
              {storageError ? translate('movement_storage_error') : modalDescription}
            </AText>

            {pendingCount > 0 && (
              <View
                testID="offline-notice-pending-badge"
                style={[
                  styles.pendingCard,
                  {
                    backgroundColor: `${accentColor}12`,
                    borderColor: `${accentColor}40`,
                  },
                ]}
              >
                <Ionicons
                  name="time-outline"
                  size={22}
                  color={accentColor}
                  style={styles.pendingCardIcon}
                />
                <View style={styles.pendingCardContent}>
                  <AText fontSize={13} bold style={styles.pendingCardTitle}>
                    {pendingInfoText}
                  </AText>
                  <View style={{ opacity: 0.75 }}>
                    <AText fontSize={11} lineHeight={16}>
                      {exhaustedCount ? translate('movement_exhausted', { count: exhaustedCount }) : pendingSubtext}
                    </AText>
                  </View>
                </View>
              </View>
            )}

            {pendingCount > 0 && (
              <ScrollView
                style={{ maxHeight: 170, width: '100%', marginBottom: 12 }}
                contentContainerStyle={{ gap: 8 }}
              >
                {queue.map((item) => {
                  const movement = item.payload as QueuedMovement;
                  const label = movement.personalSaved ? 'movement_home_only'
                    : (movement.sharedDraft || 'householdOperation' in movement) ? 'movement_shared' : 'movement_personal';
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      disabled={isSyncing}
                      onPress={() => handleForceSync(true, item.id)}
                      style={({ pressed }) => ({
                        minHeight: 50,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        borderRadius: 12,
                        borderCurve: 'continuous',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)',
                        borderWidth: 0.5,
                        borderColor: colors.listBorderColor,
                        opacity: isSyncing || pressed ? 0.65 : 1,
                      })}
                    >
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <AText fontSize={13} bold tabular color={colors.text} numberOfLines={1}>
                          {`${translate(label)} · ${new Date(item.createdAt).toLocaleString()}`}
                        </AText>
                        <AText fontSize={12} tabular color={colors.textSecondary} style={{ marginTop: 2 }}>
                          {translate('movement_retry', { count: item.retryCount })}
                        </AText>
                      </View>
                      <Ionicons
                        name="refresh-outline"
                        size={18}
                        color={accentColor}
                      />
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {pendingCount > 0 && (
              <AButton
                type="primary"
                testID="offline-notice-sync"
                onPress={() => handleForceSync(true)}
                style={{ ...styles.syncButton, backgroundColor: colors.primary }}
                disabled={isSyncing}
              >
                {isSyncing ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <ActivityIndicator size="small" color={colors.primaryContrast || '#FFFFFF'} style={{ marginRight: 8 }} />
                    <AText color={colors.primaryContrast || '#FFFFFF'} fontSize={15} bold>
                      {syncingText}
                    </AText>
                  </View>
                ) : (
                  <AText color={colors.primaryContrast || '#FFFFFF'} fontSize={15} bold>
                    {syncButtonText}
                  </AText>
                )}
              </AButton>
            )}

            <AButton
              type={pendingCount > 0 ? 'secondary' : 'primary'}
              testID="offline-notice-dismiss"
              onPress={() => setModalVisible(false)}
              style={{
                ...styles.modalButton,
                ...(pendingCount === 0 ? { backgroundColor: colors.primary } : {}),
              }}
            >
              <AText
                color={pendingCount > 0 ? colors.text : (colors.primaryContrast || '#FFFFFF')}
                fontSize={15}
                bold
              >
                {dismissText}
              </AText>
            </AButton>
          </View>
        </View>
      </Modal>
    </>
  );
}
