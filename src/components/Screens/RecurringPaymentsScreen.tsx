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
  RefreshControl,
  ScrollView,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment/moment';

import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { maskDescriptionForPrivacy } from '../../lib/whisper-analytics';
import {
  DEFAULT_FIREFLY_CAPABILITIES,
  FireflyCapabilities,
  evaluateFireflyCapabilities,
  fetchFireflyServerInfo,
} from '../../lib/firefly-version';
import {
  SubscriptionItem,
  SubscriptionStatus,
  fetchSubscriptionsWithFallback,
} from '../../lib/subscriptions-adapter';
import {
  RecurrenceItem,
  UpcomingPaymentItem,
  buildUpcomingPaymentsTimeline,
  parseRecurrencesResponse,
  toggleRecurrenceRequest,
  triggerRecurrenceRequest,
} from '../../lib/recurrences';
import { RecurrencesStateType } from '../../models/recurrences';
import translate from '../../i18n/locale';
import { AGlassCard, AText } from '../UI/ALibrary';

type ExtendedRootState = RootState & {
  recurrences?: RecurrencesStateType;
};

type RecurrencesDispatchApi = {
  getRecurrences: () => Promise<RecurrenceItem[]>;
  toggleRecurrence: (payload: { recurrence: RecurrenceItem; active: boolean }) => Promise<void>;
  triggerRecurrence: (recurrenceId: string) => Promise<void>;
  checkServerCapabilities: () => Promise<FireflyCapabilities>;
};

type ExtendedRootDispatch = RootDispatch & {
  recurrences?: RecurrencesDispatchApi;
};

function formatDaysCountdown(daysUntil: number, status: SubscriptionStatus): string {
  if (status === 'paid') return 'Pagado';
  if (daysUntil < 0) {
    const overdueDays = Math.abs(daysUntil);
    return overdueDays === 1 ? 'Venció ayer' : `Vencido hace ${overdueDays} d`;
  }
  if (daysUntil === 0) return 'Hoy';
  if (daysUntil === 1) return 'Mañana';
  return `En ${daysUntil} días`;
}

function getStatusBadge(
  status: SubscriptionStatus,
  colors: ReturnType<typeof useThemeColors>['colors'],
): { label: string; textColor: string; backgroundColor: string } {
  switch (status) {
    case 'paid':
      return {
        label: 'Pagado',
        textColor: colors.brandSuccess,
        backgroundColor: colors.brandSuccessLight,
      };
    case 'overdue':
      return {
        label: 'Vencido',
        textColor: colors.brandDanger,
        backgroundColor: colors.brandDangerLight,
      };
    default:
      return {
        label: 'Próximo',
        textColor: colors.brandWarning,
        backgroundColor: colors.brandWarningLight,
      };
  }
}

export default function RecurringPaymentsScreen() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<ExtendedRootDispatch>();

  const serverVersion = useSelector((state: RootState) => state.configuration.serverVersion);
  const apiVersion = useSelector((state: RootState) => state.configuration.apiVersion);
  const hideTransactionDescriptions = useSelector(
    (state: RootState) => state.configuration.hideTransactionDescriptions ?? false,
  );
  const storeRecurrences = useSelector(
    (state: ExtendedRootState) => state.recurrences?.recurrences,
  );
  const storeCapabilities = useSelector(
    (state: ExtendedRootState) => state.recurrences?.serverCapabilities,
  );

  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    effectiveHidden,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const [localRecurrences, setLocalRecurrences] = useState<RecurrenceItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [localCapabilities, setLocalCapabilities] = useState<FireflyCapabilities>(() => (
    serverVersion
      ? evaluateFireflyCapabilities({ version: serverVersion, apiVersion })
      : { ...DEFAULT_FIREFLY_CAPABILITIES }
  ));
  const [loading, setLoading] = useState(true);
  const [triggeringId, setTriggeringId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const triggeringRef = useRef(false);

  const recurrences = storeRecurrences ?? localRecurrences;
  const capabilities = storeCapabilities?.isKnown ? storeCapabilities : localCapabilities;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const caps = dispatch.recurrences?.checkServerCapabilities
        ? await dispatch.recurrences.checkServerCapabilities()
        : await fetchFireflyServerInfo(dispatch.configuration.apiFetch);
      setLocalCapabilities(caps);

      const start = moment().startOf('month').format('YYYY-MM-DD');
      const end = moment().add(30, 'days').format('YYYY-MM-DD');
      const preferSubscriptions = caps.isKnown ? caps.supportsSubscriptionsEndpoint : true;

      const [subsResult, recsResult] = await Promise.allSettled([
        fetchSubscriptionsWithFallback(
          dispatch.configuration.apiFetch,
          `start=${start}&end=${end}`,
          preferSubscriptions,
        ),
        dispatch.recurrences?.getRecurrences
          ? dispatch.recurrences.getRecurrences()
          : dispatch.configuration
            .apiFetch({ url: '/api/v1/recurrences?limit=100' })
            .then((res) => parseRecurrencesResponse(res)),
      ]);

      if (subsResult.status === 'fulfilled') {
        setSubscriptions(subsResult.value.items);
      }

      if (recsResult.status === 'fulfilled') {
        setLocalRecurrences(recsResult.value);
      } else {
        Alert.alert('Error', translate('api_error_connection'));
      }
    } catch {
      Alert.alert('Error', translate('api_error_connection'));
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const timeline = useMemo(
    () => buildUpcomingPaymentsTimeline(subscriptions, recurrences),
    [subscriptions, recurrences],
  );

  const displayTitle = useCallback(
    (rawTitle: string) => {
      if (effectiveHidden && hideTransactionDescriptions) {
        return maskDescriptionForPrivacy(rawTitle);
      }
      return rawTitle;
    },
    [effectiveHidden, hideTransactionDescriptions],
  );

  const handleToggleRecurrence = async (recurrence: RecurrenceItem, nextActive: boolean) => {
    if (togglingId) return;
    Haptics.selectionAsync().catch(() => {});
    setTogglingId(recurrence.id);

    const prevLocal = localRecurrences;
    setLocalRecurrences((prev) => prev.map((item) => (
      item.id === recurrence.id ? { ...item, active: nextActive } : item
    )));

    try {
      if (dispatch.recurrences?.toggleRecurrence) {
        await dispatch.recurrences.toggleRecurrence({ recurrence, active: nextActive });
      } else {
        await toggleRecurrenceRequest(dispatch.configuration.apiPut, recurrence, nextActive);
      }
    } catch {
      setLocalRecurrences(prevLocal);
      Alert.alert('Error', translate('api_error_connection'));
    } finally {
      setTogglingId(null);
    }
  };

  const confirmAndTriggerRecurrence = (recurrence: RecurrenceItem) => {
    if (triggeringRef.current || triggeringId) return;

    if (capabilities.isKnown && !capabilities.supportsRecurrenceTrigger) {
      Alert.alert(
        'Versión no compatible',
        'La ejecución manual de pagos recurrentes requiere Firefly III 6.4.0 o superior.',
      );
      return;
    }

    const safeTitle = displayTitle(recurrence.title);
    const formattedAmt = formatAmount(recurrence.currencyCode, recurrence.amount);

    Alert.alert(
      'Ejecutar pago recurrente',
      `¿Deseas registrar "${safeTitle}" (${formattedAmt}) ahora mismo en Firefly III?`,
      [
        { text: translate('cancel'), style: 'cancel' },
        {
          text: 'Ejecutar ahora',
          onPress: async () => {
            if (triggeringRef.current) return;
            triggeringRef.current = true;
            setTriggeringId(recurrence.id);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
            try {
              if (dispatch.recurrences?.triggerRecurrence) {
                await dispatch.recurrences.triggerRecurrence(recurrence.id);
              } else {
                await triggerRecurrenceRequest(dispatch.configuration.apiPost, recurrence.id);
              }
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              Alert.alert('Ejecutado', `"${safeTitle}" se programó para ejecutarse en Firefly III.`);
              await loadData();
            } catch {
              Alert.alert('Error', translate('api_error_connection'));
            } finally {
              triggeringRef.current = false;
              setTriggeringId(null);
            }
          },
        },
      ],
    );
  };

  const showUpgradeBanner = capabilities.isKnown && !capabilities.supportsSubscriptionsEndpoint;
  const emeraldColor = colors.brandSuccess;
  const emeraldBg = colors.brandSuccessLight;
  const warningColor = colors.brandWarning;
  const warningBg = colors.brandWarningLight;
  const primaryContrast = colors.primaryContrast || '#FFFFFF';

  const renderTimelineItem = (item: UpcomingPaymentItem, index: number, total: number) => {
    const statusBadge = getStatusBadge(item.status, colors);
    const isSubscription = item.kind === 'subscription';
    const isLast = index === total - 1;
    const isDeposit = item.kind === 'recurrence' && item.recurrenceType === 'deposit';

    return (
      <View
        key={item.id}
        style={{
          paddingVertical: 12,
          borderBottomWidth: isLast ? 0 : 0.5,
          borderColor: colors.listBorderColor,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 10,
          }}
        >
          <View style={{ flex: 1 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
                marginBottom: 4,
              }}
            >
              <View
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: 6,
                  backgroundColor: isSubscription
                    ? emeraldBg
                    : (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)'),
                }}
              >
                <AText
                  fontSize={10}
                  bold
                  color={isSubscription ? emeraldColor : colors.textSecondary}
                >
                  {isSubscription ? 'Suscripción' : 'Recurrente'}
                </AText>
              </View>

              <View
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: 6,
                  backgroundColor: statusBadge.backgroundColor,
                }}
              >
                <AText fontSize={10} bold color={statusBadge.textColor}>
                  {statusBadge.label}
                </AText>
              </View>
            </View>

            <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
              {displayTitle(item.title)}
            </AText>

            <AText fontSize={11} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
              {`${moment(item.date).format('D MMM')} · ${formatDaysCountdown(item.daysUntil, item.status)}`}
            </AText>
          </View>

          <View style={{ alignItems: 'flex-end' }}>
            <AText
              fontSize={15}
              bold
              tabular
              color={
                item.status === 'paid'
                  ? emeraldColor
                  : isDeposit
                    ? emeraldColor
                    : colors.text
              }
            >
              {formatAmount(item.currencyCode, item.amount)}
            </AText>
            <AText fontSize={10} color={colors.textSecondary} style={{ marginTop: 2 }}>
              {item.currencyCode}
            </AText>
          </View>
        </View>
      </View>
    );
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: colors.backgroundColor }}
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      refreshControl={(
        <RefreshControl
          refreshing={loading}
          onRefresh={loadData}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      )}
    >
      {/* Compatibility Banner for Firefly III < 6.7.0 */}
      {showUpgradeBanner && (
        <AGlassCard
          borderRadius={18}
          intensity={35}
          style={{ marginBottom: 14 }}
          contentStyle={{
            padding: 14,
            backgroundColor: warningBg,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 9,
                backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.6)',
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: 1,
              }}
            >
              <Ionicons name="sparkles-outline" size={16} color={warningColor} />
            </View>
            <View style={{ flex: 1 }}>
              <AText fontSize={13} bold color={warningColor}>
                {`Firefly III ${capabilities.serverVersion} detectado`}
              </AText>
              <AText fontSize={12} color={colors.text} style={{ marginTop: 3 }}>
                Actualiza a Firefly III 6.7+ para obtener el endpoint moderno de suscripciones,
                fechas corregidas en tarjetas de crédito y vista previa mejorada de reglas.
              </AText>
            </View>
          </View>
        </AGlassCard>
      )}

      {/* Summary Card: Upcoming 30 days count & multi-currency totals */}
      <AGlassCard
        borderRadius={22}
        intensity={40}
        style={{ marginBottom: 16 }}
        contentStyle={{ padding: 16 }}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 10,
                backgroundColor: emeraldBg,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="calendar-outline" size={16} color={emeraldColor} />
            </View>
            <View>
              <AText fontSize={11} bold color={colors.textSecondary}>
                PRÓXIMOS 30 DÍAS
              </AText>
              <AText fontSize={13} bold tabular color={colors.text}>
                {`${timeline.upcomingCount} ${timeline.upcomingCount === 1 ? 'pago pendiente' : 'pagos pendientes'}`}
              </AText>
            </View>
          </View>

          {isGloballyHidden && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={
                isRevealed ? translate('privacy_hide_block') : translate('privacy_reveal_block')
              }
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                toggleReveal();
              }}
              hitSlop={{
                top: 10, bottom: 10, left: 10, right: 10,
              }}
              style={{
                padding: 6,
                borderRadius: 10,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)',
              }}
            >
              <Ionicons
                name={isRevealed ? 'eye-outline' : 'eye-off-outline'}
                size={16}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          )}
        </View>

        {timeline.totalsByCurrency.length === 0 ? (
          <View
            style={{
              backgroundColor: colors.surfaceElevated,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <AText fontSize={12} color={colors.textSecondary}>
              Sin pagos pendientes programados en los próximos 30 días.
            </AText>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {timeline.totalsByCurrency.map((entry) => (
              <View
                key={entry.currencyCode}
                style={{
                  flexGrow: 1,
                  minWidth: '45%',
                  backgroundColor: colors.surfaceElevated,
                  borderRadius: 14,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <AText fontSize={10} bold color={colors.textSecondary}>
                  {`${entry.currencyCode} · ${entry.count} ${entry.count === 1 ? 'pago' : 'pagos'}`}
                </AText>
                <AText fontSize={18} bold tabular color={colors.text} style={{ marginTop: 3 }}>
                  {formatAmount(entry.currencyCode, entry.total)}
                </AText>
              </View>
            ))}
          </View>
        )}
      </AGlassCard>

      {/* Unified 30-day Timeline */}
      <AGlassCard
        borderRadius={22}
        intensity={35}
        style={{ marginBottom: 16 }}
        contentStyle={{ padding: 16 }}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <AText fontSize={11} bold color={colors.textSecondary}>
            LÍNEA DE TIEMPO (30 DÍAS)
          </AText>
          <AText fontSize={11} tabular color={colors.textSecondary}>
            {`${timeline.items.length} ${timeline.items.length === 1 ? 'evento' : 'eventos'}`}
          </AText>
        </View>

        {loading && timeline.items.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : timeline.items.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center', gap: 8 }}>
            <Ionicons name="checkmark-done-circle-outline" size={32} color={emeraldColor} />
            <AText fontSize={14} bold color={colors.text}>
              Todo al día
            </AText>
            <AText
              fontSize={12}
              color={colors.textSecondary}
              style={{ textAlign: 'center', maxWidth: 260 }}
            >
              No hay suscripciones ni pagos recurrentes programados en los próximos 30 días.
            </AText>
          </View>
        ) : (
          timeline.items.map((item, idx) => renderTimelineItem(item, idx, timeline.items.length))
        )}
      </AGlassCard>

      {/* Recurring Transactions Management */}
      <AGlassCard
        borderRadius={22}
        intensity={35}
        contentStyle={{ padding: 16 }}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
          }}
        >
          <AText fontSize={11} bold color={colors.textSecondary}>
            TRANSACCIONES RECURRENTES
          </AText>
          <AText fontSize={11} tabular color={colors.textSecondary}>
            {`${recurrences.filter((r) => r.active).length}/${recurrences.length} activas`}
          </AText>
        </View>

        {loading && recurrences.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : recurrences.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center', gap: 8 }}>
            <Ionicons name="repeat-outline" size={30} color={colors.textSecondary} />
            <AText fontSize={14} bold color={colors.text}>
              Sin pagos recurrentes
            </AText>
            <AText
              fontSize={12}
              color={colors.textSecondary}
              style={{ textAlign: 'center', maxWidth: 260 }}
            >
              Crea transacciones recurrentes en Firefly III para controlarlas y ejecutarlas desde aquí.
            </AText>
          </View>
        ) : (
          recurrences.map((rec, index) => {
            const isLast = index === recurrences.length - 1;
            const isTriggerBusy = triggeringId === rec.id;
            const isToggleBusy = togglingId === rec.id;
            const nextDateLabel = rec.nextExpectedDate
              ? moment(rec.nextExpectedDate).format('D MMM YYYY')
              : 'Sin próxima fecha';

            return (
              <View
                key={rec.id}
                style={{
                  paddingTop: index === 0 ? 4 : 14,
                  paddingBottom: isLast ? 0 : 14,
                  borderBottomWidth: isLast ? 0 : 0.5,
                  borderColor: colors.listBorderColor,
                  opacity: rec.active ? 1 : 0.65,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    marginBottom: 8,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                      {displayTitle(rec.title)}
                    </AText>
                    <AText fontSize={11} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
                      {`${nextDateLabel} · ${formatAmount(rec.currencyCode, rec.amount)}`}
                    </AText>
                  </View>

                  <Switch
                    value={rec.active}
                    disabled={isToggleBusy}
                    onValueChange={(nextVal) => handleToggleRecurrence(rec, nextVal)}
                    trackColor={{ false: colors.listBorderColor, true: emeraldColor }}
                    accessibilityLabel={`Activar o pausar ${rec.title}`}
                  />
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 8,
                      backgroundColor: rec.active ? emeraldBg : colors.surfaceElevated,
                    }}
                  >
                    <AText
                      fontSize={10}
                      bold
                      color={rec.active ? emeraldColor : colors.textSecondary}
                    >
                      {rec.active ? 'Activa' : 'Pausada'}
                    </AText>
                  </View>

                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Ejecutar ahora ${rec.title}`}
                    activeOpacity={0.8}
                    disabled={isTriggerBusy || !rec.active}
                    onPress={() => confirmAndTriggerRecurrence(rec)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      minHeight: 34,
                      borderRadius: 10,
                      borderCurve: 'continuous',
                      backgroundColor: rec.active ? colors.primary : colors.surfaceElevated,
                      gap: 6,
                      marginLeft: 'auto',
                    }}
                  >
                    {isTriggerBusy ? (
                      <ActivityIndicator size="small" color={primaryContrast} />
                    ) : (
                      <Ionicons
                        name="play-outline"
                        size={14}
                        color={rec.active ? primaryContrast : colors.textSecondary}
                      />
                    )}
                    <AText
                      fontSize={12}
                      bold
                      color={rec.active ? primaryContrast : colors.textSecondary}
                    >
                      Ejecutar ahora
                    </AText>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </AGlassCard>
    </ScrollView>
  );
}
