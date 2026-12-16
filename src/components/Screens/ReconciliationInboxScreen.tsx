import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment/moment';

import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { cleanMerchantName } from '../../lib/merchant-cleaner';
import { maskDescriptionForPrivacy } from '../../lib/whisper-analytics';
import { formatCurrencyAmount } from '../../lib/movement-totals';
import {
  buildReconcileTransactionPayload,
  detectDuplicateCandidates,
  DuplicateCandidate,
  filterUnreconciledTransactions,
  loadDismissedDuplicatePairs,
  ReconciliationTransactionInput,
  ReconciliationTransactionSummary,
  saveDismissedDuplicatePair,
} from '../../lib/reconciliation';
import { AGlassCard, AText } from '../UI/ALibrary';

type InboxTab = 'duplicates' | 'unreconciled';

const LOOKBACK_DAYS = 60;
const TRANSACTION_FETCH_LIMIT = 150;

function formatTransactionTypeLabel(type: ReconciliationTransactionSummary['type']): string {
  if (type === 'deposit') return 'Ingreso';
  if (type === 'transfer') return 'Transferencia';
  return 'Gasto';
}

function getPrimaryAccountLabel(tx: ReconciliationTransactionSummary): string {
  if (tx.type === 'deposit') {
    return tx.destinationName || tx.sourceName || 'Sin cuenta';
  }
  if (tx.type === 'transfer') {
    if (tx.sourceName && tx.destinationName) {
      return `${tx.sourceName} → ${tx.destinationName}`;
    }
    return tx.sourceName || tx.destinationName || 'Sin cuenta';
  }
  return tx.sourceName || tx.destinationName || 'Sin cuenta';
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 64,
  },
  segmentedContainer: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    marginBottom: 16,
    gap: 4,
  },
  segmentedTab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  compareRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
    marginBottom: 12,
  },
  compareColumn: {
    flex: 1,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    gap: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 24,
    gap: 10,
  },
  emptyIconBox: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  txCard: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    marginBottom: 10,
    gap: 8,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.64)',
  },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 14,
    paddingBottom: Platform.OS === 'ios' ? 34 : 22,
    maxHeight: '90%',
    borderTopWidth: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 14,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
});

export default function ReconciliationInboxScreen() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<RootDispatch>();
  const formatPrivateAmount = usePrivateNumberFormat();

  const hideBalance = useSelector(
    (state: RootState) => Boolean(state.configuration.hideBalance),
  );
  const hideTransactionDescriptions = useSelector(
    (state: RootState) => state.configuration.hideTransactionDescriptions ?? false,
  );
  const maskMerchants = hideBalance && hideTransactionDescriptions;

  const [activeTab, setActiveTab] = useState<InboxTab>('duplicates');
  const [onlyUncategorized, setOnlyUncategorized] = useState(false);
  const [transactions, setTransactions] = useState<ReconciliationTransactionInput[]>([]);
  const [dismissedPairKeys, setDismissedPairKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyPairKey, setBusyPairKey] = useState<string | null>(null);
  const [reviewTx, setReviewTx] = useState<ReconciliationTransactionSummary | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const reconcilingRef = useRef(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const endDate = moment().format('YYYY-MM-DD');
      const startDate = moment().subtract(LOOKBACK_DAYS, 'days').format('YYYY-MM-DD');

      const [txResult, dismissedResult] = await Promise.allSettled([
        dispatch.configuration.apiFetch({
          url: `/api/v1/transactions?start=${startDate}&end=${endDate}&limit=${TRANSACTION_FETCH_LIMIT}`,
        }) as Promise<{ data?: ReconciliationTransactionInput[] }>,
        loadDismissedDuplicatePairs(),
      ]);

      if (txResult.status === 'fulfilled') {
        setTransactions(Array.isArray(txResult.value?.data) ? txResult.value.data : []);
      } else {
        Alert.alert('Error de conexión', 'No se pudieron cargar los movimientos desde Firefly III.');
      }

      if (dismissedResult.status === 'fulfilled') {
        setDismissedPairKeys(dismissedResult.value);
      }
    } catch {
      Alert.alert('Error de conexión', 'No se pudieron cargar los movimientos desde Firefly III.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dispatch]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  const duplicateCandidates = useMemo(
    () => detectDuplicateCandidates(transactions, { dismissedPairKeys }),
    [transactions, dismissedPairKeys],
  );

  const unreconciledAll = useMemo(
    () => filterUnreconciledTransactions(transactions),
    [transactions],
  );

  const unreconciledUncategorizedCount = useMemo(
    () => unreconciledAll.filter((tx) => !tx.categoryName).length,
    [unreconciledAll],
  );

  const unreconciledFiltered = useMemo(
    () => (onlyUncategorized
      ? unreconciledAll.filter((tx) => !tx.categoryName)
      : unreconciledAll),
    [unreconciledAll, onlyUncategorized],
  );

  const formatDisplayDescription = useCallback((description: string) => {
    if (maskMerchants) {
      return maskDescriptionForPrivacy(description);
    }
    return cleanMerchantName(description) || description || 'Sin descripción';
  }, [maskMerchants]);

  const formatDisplayAmount = useCallback((tx: ReconciliationTransactionSummary) => {
    if (hideBalance) {
      return '••••';
    }
    const prefix = tx.type === 'deposit' ? '+' : (tx.type === 'withdrawal' ? '-' : '');
    return formatCurrencyAmount(tx.amountRaw, tx.currencyCode, formatPrivateAmount, {
      prefix,
    });
  }, [hideBalance, formatPrivateAmount]);

  const getAmountColor = useCallback((tx: ReconciliationTransactionSummary) => {
    if (hideBalance) return colors.textSecondary;
    if (tx.type === 'deposit') return colors.brandSuccess;
    if (tx.type === 'withdrawal') return colors.brandDanger;
    return colors.brandInfo;
  }, [hideBalance, colors]);

  const handleDismissDuplicate = useCallback(async (candidate: DuplicateCandidate) => {
    if (busyPairKey) return;
    Haptics.selectionAsync().catch();
    setDismissedPairKeys((prev) => (
      prev.includes(candidate.pairKey) ? prev : [...prev, candidate.pairKey]
    ));
    try {
      const updated = await saveDismissedDuplicatePair(candidate.pairKey);
      setDismissedPairKeys(updated);
    } catch {
      // Keep local dismissal even if storage write fails silently.
    }
  }, [busyPairKey]);

  const handleDeleteDuplicate = useCallback((candidate: DuplicateCandidate) => {
    if (busyPairKey) return;
    const dupDesc = formatDisplayDescription(candidate.duplicate.description);
    const dupAmount = formatDisplayAmount(candidate.duplicate);

    Alert.alert(
      'Eliminar duplicado',
      `¿Deseas eliminar el movimiento duplicado «${dupDesc}» (${dupAmount})? Esta acción lo borrará permanentemente en Firefly III.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar duplicado',
          style: 'destructive',
          onPress: async () => {
            setBusyPairKey(candidate.pairKey);
            try {
              await dispatch.configuration.apiDelete({
                url: `/api/v1/transactions/${candidate.duplicate.id}`,
              });
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
              setTransactions((prev) => prev.filter((item) => String(item.id) !== candidate.duplicate.id));
            } catch {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch();
              Alert.alert('Error', 'No se pudo eliminar el movimiento duplicado en Firefly III.');
            } finally {
              setBusyPairKey(null);
            }
          },
        },
      ],
    );
  }, [busyPairKey, dispatch, formatDisplayDescription, formatDisplayAmount]);

  const handleOpenReviewModal = useCallback((tx: ReconciliationTransactionSummary) => {
    Haptics.selectionAsync().catch();
    setReviewTx(tx);
  }, []);

  const handleCloseReviewModal = useCallback(() => {
    if (reconcilingRef.current) return;
    setReviewTx(null);
  }, []);

  const handleConfirmReconcile = useCallback(async () => {
    if (!reviewTx || reconcilingRef.current) return;
    reconcilingRef.current = true;
    setReconciling(true);

    try {
      const payload = buildReconcileTransactionPayload(reviewTx);
      await dispatch.configuration.apiPut({
        url: `/api/v1/transactions/${reviewTx.id}`,
        body: payload,
      });

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      const reconciledId = reviewTx.id;
      setTransactions((prev) => prev.map((tx) => {
        if (String(tx.id) !== reconciledId || !tx.attributes?.transactions) {
          return tx;
        }
        return {
          ...tx,
          attributes: {
            ...tx.attributes,
            transactions: tx.attributes.transactions.map((split) => ({
              ...split,
              reconciled: true,
            })),
          },
        };
      }));
      setReviewTx(null);
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch();
      Alert.alert(
        'Error al conciliar',
        'No se pudo marcar el movimiento como conciliado en Firefly III. Intenta de nuevo.',
      );
    } finally {
      reconcilingRef.current = false;
      setReconciling(false);
    }
  }, [reviewTx, dispatch]);

  const primaryContrast = colors.primaryContrast || '#FFFFFF';

  const renderDuplicateColumn = (
    tx: ReconciliationTransactionSummary,
    label: string,
    accentColor: string,
    accentBg: string,
  ) => (
    <View
      style={[
        styles.compareColumn,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.listBorderColor,
        },
      ]}
    >
      <View
        style={[
          styles.pill,
          {
            alignSelf: 'flex-start',
            backgroundColor: accentBg,
          },
        ]}
      >
        <AText fontSize={10} bold color={accentColor}>
          {label}
        </AText>
      </View>

      <AText fontSize={13} bold color={colors.text} numberOfLines={2}>
        {formatDisplayDescription(tx.description)}
      </AText>

      <AText fontSize={15} bold tabular color={getAmountColor(tx)}>
        {formatDisplayAmount(tx)}
      </AText>

      <AText fontSize={11} tabular color={colors.textSecondary} numberOfLines={1}>
        {moment(tx.date).format('ll · HH:mm')}
      </AText>

      <AText fontSize={11} color={colors.textSecondary} numberOfLines={1}>
        {getPrimaryAccountLabel(tx)}
      </AText>

      <AText fontSize={11} color={tx.categoryName ? colors.text : colors.brandWarning} numberOfLines={1}>
        {tx.categoryName || 'Sin categoría'}
      </AText>

      {tx.tags.length > 0 ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 4,
            marginTop: 2,
          }}
        >
          {tx.tags.slice(0, 2).map((tag) => (
            <View
              key={`${tx.id}-${tag}`}
              style={[
                styles.pill,
                { backgroundColor: colors.brandNeutralLight },
              ]}
            >
              <AText fontSize={10} color={colors.textSecondary} numberOfLines={1}>
                {`#${tag}`}
              </AText>
            </View>
          ))}
          {tx.tags.length > 2 ? (
            <AText fontSize={10} color={colors.textSecondary}>
              {`+${tx.tags.length - 2}`}
            </AText>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={[styles.screen, { backgroundColor: colors.backgroundColor }]}
        contentContainerStyle={styles.content}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { loadData(true); }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )}
      >
        {/* Segmented Control */}
        <View
          style={[
            styles.segmentedContainer,
            {
              backgroundColor: colors.tileBackgroundColor,
              borderColor: colors.listBorderColor,
            },
          ]}
        >
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'duplicates' }}
            onPress={() => {
              Haptics.selectionAsync().catch();
              setActiveTab('duplicates');
            }}
            style={[
              styles.segmentedTab,
              activeTab === 'duplicates' && { backgroundColor: colors.primary },
            ]}
          >
            <AText
              fontSize={12}
              bold
              tabular
              numberOfLines={1}
              color={activeTab === 'duplicates' ? primaryContrast : colors.textSecondary}
            >
              {`Posibles duplicados (${duplicateCandidates.length})`}
            </AText>
          </Pressable>

          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'unreconciled' }}
            onPress={() => {
              Haptics.selectionAsync().catch();
              setActiveTab('unreconciled');
            }}
            style={[
              styles.segmentedTab,
              activeTab === 'unreconciled' && { backgroundColor: colors.primary },
            ]}
          >
            <AText
              fontSize={12}
              bold
              tabular
              numberOfLines={1}
              color={activeTab === 'unreconciled' ? primaryContrast : colors.textSecondary}
            >
              {`Pendientes de conciliar (${unreconciledAll.length})`}
            </AText>
          </Pressable>
        </View>

        {loading ? (
          <View style={{ paddingVertical: 56, alignItems: 'center', gap: 12 }}>
            <ActivityIndicator size="large" color={colors.primary} />
            <AText fontSize={13} color={colors.textSecondary}>
              Analizando movimientos recientes…
            </AText>
          </View>
        ) : null}

        {/* Tab 1: Possible Duplicates */}
        {!loading && activeTab === 'duplicates' ? (
          duplicateCandidates.length === 0 ? (
            <AGlassCard borderRadius={20} intensity={30} contentStyle={styles.emptyCard}>
              <View style={[styles.emptyIconBox, { backgroundColor: colors.brandSuccessLight }]}>
                <Ionicons name="checkmark-done-outline" size={26} color={colors.brandSuccess} />
              </View>
              <AText fontSize={16} bold color={colors.text} style={{ textAlign: 'center' }}>
                Sin duplicados pendientes
              </AText>
              <AText fontSize={13} color={colors.textSecondary} style={{ textAlign: 'center' }}>
                No se detectaron cargos duplicados en los últimos 60 días.
              </AText>
            </AGlassCard>
          ) : (
            duplicateCandidates.map((candidate) => {
              const isHigh = candidate.confidence === 'high';
              const isBusy = busyPairKey === candidate.pairKey;
              const badgeColor = isHigh ? colors.brandDanger : colors.brandWarning;
              const badgeBg = isHigh ? colors.brandDangerLight : colors.brandWarningLight;

              return (
                <AGlassCard
                  key={candidate.pairKey}
                  borderRadius={20}
                  intensity={30}
                  style={{ marginBottom: 14 }}
                  contentStyle={{ padding: 14 }}
                >
                  {/* Candidate Header */}
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <View
                      style={[
                        styles.pill,
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          backgroundColor: badgeBg,
                        },
                      ]}
                    >
                      <Ionicons
                        name={isHigh ? 'alert-circle-outline' : 'warning-outline'}
                        size={13}
                        color={badgeColor}
                      />
                      <AText fontSize={11} bold color={badgeColor}>
                        {isHigh ? 'Alta probabilidad' : 'Probabilidad media'}
                      </AText>
                    </View>

                    <AText fontSize={11} tabular color={colors.textSecondary}>
                      {formatTransactionTypeLabel(candidate.primary.type)}
                    </AText>
                  </View>

                  {/* Reasons */}
                  <View style={styles.badgeRow}>
                    {candidate.reasons.map((reason) => (
                      <View
                        key={`${candidate.pairKey}-${reason}`}
                        style={[styles.pill, { backgroundColor: colors.surfaceElevated }]}
                      >
                        <AText fontSize={10} color={colors.textSecondary}>
                          {reason}
                        </AText>
                      </View>
                    ))}
                  </View>

                  {/* Side-by-side comparison */}
                  <View style={styles.compareRow}>
                    {renderDuplicateColumn(
                      candidate.primary,
                      'Original',
                      colors.brandSuccess,
                      colors.brandSuccessLight,
                    )}
                    {renderDuplicateColumn(
                      candidate.duplicate,
                      'Posible duplicado',
                      colors.brandWarning,
                      colors.brandWarningLight,
                    )}
                  </View>

                  {/* Actions */}
                  <View style={styles.actionRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="No es duplicado"
                      disabled={isBusy}
                      onPress={() => { handleDismissDuplicate(candidate); }}
                      style={({ pressed }) => [
                        styles.actionButton,
                        {
                          backgroundColor: pressed ? colors.listPressed : colors.surfaceElevated,
                          borderWidth: 1,
                          borderColor: colors.listBorderColor,
                          opacity: isBusy ? 0.5 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="close-circle-outline" size={16} color={colors.textSecondary} />
                      <AText fontSize={12} bold color={colors.text}>
                        No es duplicado
                      </AText>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Eliminar duplicado"
                      disabled={isBusy}
                      onPress={() => { handleDeleteDuplicate(candidate); }}
                      style={({ pressed }) => [
                        styles.actionButton,
                        {
                          backgroundColor: colors.brandDangerLight,
                          borderWidth: 1,
                          borderColor: colors.brandDanger,
                          opacity: isBusy ? 0.6 : (pressed ? 0.8 : 1),
                        },
                      ]}
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color={colors.brandDanger} />
                      ) : (
                        <Ionicons name="trash-outline" size={16} color={colors.brandDanger} />
                      )}
                      <AText fontSize={12} bold color={colors.brandDanger}>
                        Eliminar duplicado
                      </AText>
                    </Pressable>
                  </View>
                </AGlassCard>
              );
            })
          )
        ) : null}

        {/* Tab 2: Pending Reconciliation */}
        {!loading && activeTab === 'unreconciled' ? (
          <>
            <View style={styles.filterRow}>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: onlyUncategorized }}
                onPress={() => {
                  Haptics.selectionAsync().catch();
                  setOnlyUncategorized((prev) => !prev);
                }}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: onlyUncategorized
                      ? colors.primary
                      : colors.tileBackgroundColor,
                    borderColor: onlyUncategorized
                      ? colors.primary
                      : colors.listBorderColor,
                  },
                ]}
              >
                <Ionicons
                  name={onlyUncategorized ? 'funnel' : 'funnel-outline'}
                  size={14}
                  color={onlyUncategorized ? primaryContrast : colors.textSecondary}
                />
                <AText
                  fontSize={12}
                  bold
                  tabular
                  color={onlyUncategorized ? primaryContrast : colors.text}
                >
                  {`Solo sin categoría (${unreconciledUncategorizedCount})`}
                </AText>
              </Pressable>

              <AText fontSize={12} tabular color={colors.textSecondary}>
                {`${unreconciledFiltered.length} mov.`}
              </AText>
            </View>

            {unreconciledFiltered.length === 0 ? (
              <AGlassCard borderRadius={20} intensity={30} contentStyle={styles.emptyCard}>
                <View style={[styles.emptyIconBox, { backgroundColor: colors.brandSuccessLight }]}>
                  <Ionicons name="shield-checkmark-outline" size={26} color={colors.brandSuccess} />
                </View>
                <AText fontSize={16} bold color={colors.text} style={{ textAlign: 'center' }}>
                  {onlyUncategorized ? 'Sin pendientes sin categoría' : 'Todo conciliado'}
                </AText>
                <AText fontSize={13} color={colors.textSecondary} style={{ textAlign: 'center' }}>
                  {onlyUncategorized
                    ? 'Todos los movimientos pendientes ya tienen categoría asignada.'
                    : 'No tienes movimientos pendientes de conciliar en los últimos 60 días.'}
                </AText>
              </AGlassCard>
            ) : (
              unreconciledFiltered.map((tx) => (
                <Pressable
                  key={tx.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Revisar movimiento ${formatDisplayDescription(tx.description)}`}
                  onPress={() => { handleOpenReviewModal(tx); }}
                  style={({ pressed }) => [
                    styles.txCard,
                    {
                      backgroundColor: pressed ? colors.listPressed : colors.tileBackgroundColor,
                      borderColor: colors.listBorderColor,
                    },
                  ]}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                        {formatDisplayDescription(tx.description)}
                      </AText>
                      <AText fontSize={12} color={colors.textSecondary} numberOfLines={1}>
                        {`${getPrimaryAccountLabel(tx)} · ${moment(tx.date).format('ll')}`}
                      </AText>
                    </View>

                    <View style={{ alignItems: 'flex-end', gap: 3 }}>
                      <AText fontSize={15} bold tabular color={getAmountColor(tx)}>
                        {formatDisplayAmount(tx)}
                      </AText>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                        <AText fontSize={11} bold color={colors.primary}>
                          Revisar
                        </AText>
                        <Ionicons name="chevron-forward" size={13} color={colors.primary} />
                      </View>
                    </View>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    <View
                      style={[
                        styles.pill,
                        {
                          backgroundColor: tx.categoryName
                            ? colors.surfaceElevated
                            : colors.brandWarningLight,
                        },
                      ]}
                    >
                      <AText
                        fontSize={10}
                        bold={!tx.categoryName}
                        color={tx.categoryName ? colors.textSecondary : colors.brandWarning}
                      >
                        {tx.categoryName || 'Sin categoría'}
                      </AText>
                    </View>

                    {tx.tags.slice(0, 3).map((tag) => (
                      <View
                        key={`${tx.id}-list-${tag}`}
                        style={[styles.pill, { backgroundColor: colors.brandNeutralLight }]}
                      >
                        <AText fontSize={10} color={colors.textSecondary}>
                          {`#${tag}`}
                        </AText>
                      </View>
                    ))}
                  </View>
                </Pressable>
              ))
            )}
          </>
        ) : null}
      </ScrollView>

      {/* Review & Confirm Reconciliation Modal */}
      <Modal
        visible={Boolean(reviewTx)}
        animationType="slide"
        transparent
        onRequestClose={handleCloseReviewModal}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={{ flex: 1 }}
            disabled={reconciling}
            onPress={handleCloseReviewModal}
            accessibilityLabel="Cerrar revisión de conciliación"
          />

          {reviewTx ? (
            <View
              style={[
                styles.modalSheet,
                {
                  backgroundColor: colors.tileBackgroundColor,
                  borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
                },
              ]}
            >
              {/* Modal Header */}
              <View style={styles.modalHeader}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    flex: 1,
                  }}
                >
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      backgroundColor: colors.brandSuccessLight,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons name="checkmark-circle-outline" size={18} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AText fontSize={16} bold color={colors.text}>
                      Revisar y conciliar
                    </AText>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Verifica todos los datos antes de confirmar
                    </AText>
                  </View>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cerrar"
                  disabled={reconciling}
                  hitSlop={{
                    top: 10,
                    bottom: 10,
                    left: 10,
                    right: 10,
                  }}
                  onPress={handleCloseReviewModal}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.surfaceElevated,
                  }}
                >
                  <Ionicons name="close" size={18} color={colors.text} />
                </Pressable>
              </View>

              <ScrollView
                contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 14 }}
                showsVerticalScrollIndicator={false}
              >
                {/* Transaction Details Card */}
                <View
                  style={{
                    backgroundColor: colors.surfaceElevated,
                    borderRadius: 18,
                    padding: 16,
                    borderWidth: 1,
                    borderColor: colors.listBorderColor,
                  }}
                >
                  <View style={[styles.detailRow, { borderBottomColor: colors.dividerColor }]}>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Descripción
                    </AText>
                    <AText
                      fontSize={13}
                      bold
                      color={colors.text}
                      style={{ flex: 1, textAlign: 'right' }}
                    >
                      {formatDisplayDescription(reviewTx.description)}
                    </AText>
                  </View>

                  <View style={[styles.detailRow, { borderBottomColor: colors.dividerColor }]}>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Importe
                    </AText>
                    <AText fontSize={16} bold tabular color={getAmountColor(reviewTx)}>
                      {formatDisplayAmount(reviewTx)}
                    </AText>
                  </View>

                  <View style={[styles.detailRow, { borderBottomColor: colors.dividerColor }]}>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Fecha
                    </AText>
                    <AText fontSize={13} tabular color={colors.text}>
                      {moment(reviewTx.date).format('lll')}
                    </AText>
                  </View>

                  <View style={[styles.detailRow, { borderBottomColor: colors.dividerColor }]}>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Cuenta origen
                    </AText>
                    <AText
                      fontSize={13}
                      color={colors.text}
                      style={{ flex: 1, textAlign: 'right' }}
                    >
                      {reviewTx.sourceName || '—'}
                    </AText>
                  </View>

                  <View style={[styles.detailRow, { borderBottomColor: colors.dividerColor }]}>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Cuenta destino
                    </AText>
                    <AText
                      fontSize={13}
                      color={colors.text}
                      style={{ flex: 1, textAlign: 'right' }}
                    >
                      {reviewTx.destinationName || '—'}
                    </AText>
                  </View>

                  <View style={[styles.detailRow, { borderBottomColor: colors.dividerColor }]}>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Categoría
                    </AText>
                    <AText
                      fontSize={13}
                      bold={!reviewTx.categoryName}
                      color={reviewTx.categoryName ? colors.text : colors.brandWarning}
                    >
                      {reviewTx.categoryName || 'Sin categoría'}
                    </AText>
                  </View>

                  <View style={[styles.detailRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                    <AText fontSize={12} color={colors.textSecondary}>
                      Etiquetas
                    </AText>
                    <View
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        justifyContent: 'flex-end',
                        gap: 6,
                      }}
                    >
                      {reviewTx.tags.length > 0 ? (
                        reviewTx.tags.map((tag) => (
                          <View
                            key={`modal-tag-${tag}`}
                            style={[styles.pill, { backgroundColor: colors.brandNeutralLight }]}
                          >
                            <AText fontSize={11} color={colors.text}>
                              {`#${tag}`}
                            </AText>
                          </View>
                        ))
                      ) : (
                        <AText fontSize={13} color={colors.textSecondary}>
                          Sin etiquetas
                        </AText>
                      )}
                    </View>
                  </View>
                </View>

                {/* Explicit Amber Firefly III Warning Box */}
                <View
                  style={[
                    styles.warningBox,
                    {
                      backgroundColor: colors.brandWarningLight,
                      borderColor: colors.brandWarning,
                    },
                  ]}
                >
                  <Ionicons
                    name="lock-closed-outline"
                    size={18}
                    color={colors.brandWarning}
                    style={{ marginTop: 1 }}
                  />
                  <AText fontSize={12} bold color={colors.brandWarning} style={{ flex: 1 }}>
                    Al marcar como conciliada, Firefly III bloqueará la edición del importe de este movimiento.
                  </AText>
                </View>
              </ScrollView>

              {/* Modal Footer Buttons */}
              <View style={styles.modalFooter}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancelar"
                  disabled={reconciling}
                  onPress={handleCloseReviewModal}
                  style={({ pressed }) => [
                    styles.actionButton,
                    {
                      backgroundColor: pressed ? colors.listPressed : colors.surfaceElevated,
                      borderWidth: 1,
                      borderColor: colors.listBorderColor,
                      opacity: reconciling ? 0.5 : 1,
                    },
                  ]}
                >
                  <AText fontSize={14} bold color={colors.text}>
                    Cancelar
                  </AText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Confirmar conciliación"
                  disabled={reconciling}
                  onPress={handleConfirmReconcile}
                  style={({ pressed }) => [
                    styles.actionButton,
                    {
                      backgroundColor: colors.primary,
                      opacity: reconciling ? 0.7 : (pressed ? 0.85 : 1),
                    },
                  ]}
                >
                  {reconciling ? (
                    <ActivityIndicator size="small" color={primaryContrast} />
                  ) : (
                    <Ionicons name="checkmark-done" size={16} color={primaryContrast} />
                  )}
                  <AText fontSize={14} bold color={primaryContrast}>
                    Confirmar conciliación
                  </AText>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  );
}
