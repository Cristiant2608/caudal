import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, TouchableOpacity, View } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { buildBillsTimeline } from '../../lib/merchant-cleaner';
import { formatGroupedCurrencyTotals } from '../../lib/movement-totals';
import translate from '../../i18n/locale';
import {
  AGlassCard,
  AProgressBar,
  AScrollView,
  AText,
} from './ALibrary';

const EXTRA_SCROLL_PADDING = 120;

export default function RecurringBillsHub() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();
  const tabBarHeight = useBottomTabBarHeight();
  const bills = useSelector((state: RootState) => state.bills.bills);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const loading = useSelector((state: RootState) => state.loading.effects.bills?.getBills?.loading);
  const dispatch = useDispatch<RootDispatch>();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    dispatch.bills.getBills();
  }, [dispatch]);

  const timeline = useMemo(() => buildBillsTimeline(bills), [bills]);

  const handleRefresh = async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    try {
      await Promise.all([
        dispatch.bills.getBills(),
        dispatch.firefly.getNetWorth(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const { totalsByCurrency } = timeline;
  const isMultiCurrency = totalsByCurrency.length > 1;
  const singleCurrencyTotal = totalsByCurrency.length === 1 ? totalsByCurrency[0] : null;
  const currency = singleCurrencyTotal?.currencyCode || currentCode;
  const singleExpected = singleCurrencyTotal?.totalExpected || '0';
  const singlePaid = singleCurrencyTotal?.totalPaid || '0';
  const singleRemaining = singleCurrencyTotal?.totalRemaining || '0';
  const paidPercent = singleCurrencyTotal?.paidPercent ?? 0;
  const multiCurrencyHero = isMultiCurrency
    ? formatGroupedCurrencyTotals(
      totalsByCurrency.map(({ currencyCode, totalExpected }) => ({ currencyCode, amount: totalExpected })),
      formatAmount,
    )
    : '';

  return (
    <AScrollView
      showsVerticalScrollIndicator={false}
      style={{ paddingBottom: tabBarHeight + EXTRA_SCROLL_PADDING }}
      refreshControl={(
        <RefreshControl
          refreshing={refreshing || Boolean(loading)}
          onRefresh={handleRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      )}
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 140 }}>
        {/* Summary Card estilo Revolut / Copilot */}
        <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 16 }} style={{ marginBottom: 14 }}>
          <View style={{
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8,
          }}
          >
            <AText fontSize={12} bold color={colors.textSecondary} style={{ flex: 1 }}>
              {translate('bills_hub_committed').toUpperCase()}
            </AText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {timeline.dueSoonCount > 0 && (
                <View
                  style={{
                    backgroundColor: colors.brandWarningLight,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                  }}
                >
                  <AText fontSize={10} bold color={colors.brandWarning}>
                    {translate('bills_hub_due_soon_badge', { count: timeline.dueSoonCount })}
                  </AText>
                </View>
              )}
              {isGloballyHidden && (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                    toggleReveal();
                  }}
                  hitSlop={{
                    top: 10, bottom: 10, left: 10, right: 10,
                  }}
                  accessibilityLabel={isRevealed ? translate('privacy_hide_block') : translate('privacy_reveal_block')}
                  style={{
                    padding: 5,
                    borderRadius: 10,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
                  }}
                >
                  <Ionicons
                    name={isRevealed ? 'eye-outline' : 'eye-off-outline'}
                    size={15}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {isMultiCurrency ? (
            <>
              <AText fontSize={20} bold tabular color={colors.text} style={{ marginTop: 6, marginBottom: 12 }}>
                {multiCurrencyHero}
              </AText>
              <View style={{ gap: 12 }}>
                {totalsByCurrency.map((entry) => (
                  <View
                    key={entry.currencyCode}
                    style={{
                      paddingTop: 10,
                      borderTopWidth: 0.5,
                      borderColor: colors.listBorderColor,
                    }}
                  >
                    <View style={{
                      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6,
                    }}
                    >
                      <AText fontSize={12} bold tabular color={colors.text}>
                        {`${entry.currencyCode} · ${formatAmount(entry.currencyCode, entry.totalExpected)}`}
                      </AText>
                      <AText fontSize={11} bold tabular color={colors.primary}>
                        {`${entry.paidPercent}%`}
                      </AText>
                    </View>
                    <AProgressBar color={colors.primary} value={entry.paidPercent} />
                    <View style={{
                      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6,
                    }}
                    >
                      <View>
                        <AText fontSize={10} color={colors.textSecondary}>{translate('bills_hub_paid')}</AText>
                        <AText fontSize={12} bold tabular color={colors.brandSuccess}>
                          {formatAmount(entry.currencyCode, entry.totalPaid)}
                        </AText>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <AText fontSize={10} color={colors.textSecondary}>{translate('bills_hub_remaining')}</AText>
                        <AText fontSize={12} bold tabular color={colors.text}>
                          {formatAmount(entry.currencyCode, entry.totalRemaining)}
                        </AText>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <>
              <AText fontSize={26} bold tabular color={colors.text} style={{ marginTop: 6, marginBottom: 10 }}>
                {formatAmount(currency, singleExpected)}
              </AText>

              <AProgressBar color={colors.primary} value={paidPercent} />

              <View style={{
                flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8,
              }}
              >
                <View>
                  <AText fontSize={10} color={colors.textSecondary}>{translate('bills_hub_paid')}</AText>
                  <AText fontSize={13} bold tabular color={colors.brandSuccess}>
                    {formatAmount(currency, singlePaid)}
                  </AText>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <AText fontSize={10} color={colors.textSecondary}>{translate('bills_hub_remaining')}</AText>
                  <AText fontSize={13} bold tabular color={colors.text}>
                    {formatAmount(currency, singleRemaining)}
                  </AText>
                </View>
              </View>
            </>
          )}
        </AGlassCard>

        {timeline.items.length === 0 ? (
          <AGlassCard borderRadius={20} intensity={35} contentStyle={{ padding: 24, alignItems: 'center' }}>
            <Ionicons name="calendar-outline" size={28} color={colors.textSecondary} style={{ marginBottom: 8 }} />
            <AText fontSize={13} color={colors.textSecondary} textAlign="center">
              {translate('bills_empty')}
            </AText>
          </AGlassCard>
        ) : (
          <View style={{ gap: 10 }}>
            {timeline.items.map((item) => {
              const pct = item.amountMin > 0
                ? Math.min(100, Math.round((item.amountPaid / item.amountMin) * 100))
                : 0;

              let badgeLabel = translate('bills_status_paid');
              let badgeColor = colors.brandSuccess;
              let badgeBg = colors.brandSuccessLight;

              if (item.status === 'overdue') {
                badgeLabel = translate('bills_status_overdue');
                badgeColor = colors.brandDanger;
                badgeBg = colors.brandDangerLight;
              } else if (item.status === 'due_soon') {
                badgeLabel = item.daysUntilDue === 0
                  ? translate('bills_status_today')
                  : translate('bills_status_in_days', { days: item.daysUntilDue ?? 0 });
                badgeColor = colors.brandWarning;
                badgeBg = colors.brandWarningLight;
              } else if (item.status === 'upcoming') {
                badgeLabel = item.daysUntilDue !== null
                  ? translate('bills_status_in_days', { days: item.daysUntilDue })
                  : (item.nextDate ? moment(item.nextDate).format('ll') : '—');
                badgeColor = colors.textSecondary;
                badgeBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)';
              }

              return (
                <AGlassCard key={item.id} borderRadius={18} intensity={35} contentStyle={{ padding: 14 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 11,
                        backgroundColor: badgeBg,
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginRight: 10,
                      }}
                    >
                      <MaterialCommunityIcons
                        name={item.status === 'paid' ? 'check-circle-outline' : 'calendar-clock-outline'}
                        size={18}
                        color={badgeColor}
                      />
                    </View>

                    <View style={{ flex: 1, marginRight: 8 }}>
                      <AText fontSize={14} bold numberOfLines={1} color={colors.text}>
                        {item.name}
                      </AText>
                      <AText fontSize={11} tabular color={colors.textSecondary} style={{ marginTop: 1 }}>
                        {`${formatAmount(item.currencyCode || currentCode, item.amountPaid)} / ${formatAmount(item.currencyCode || currentCode, item.amountMin)}`}
                      </AText>
                    </View>

                    <View
                      style={{
                        backgroundColor: badgeBg,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: 8,
                      }}
                    >
                      <AText fontSize={11} bold tabular color={badgeColor}>
                        {badgeLabel}
                      </AText>
                    </View>
                  </View>

                  <AProgressBar color={badgeColor} value={pct} />
                </AGlassCard>
              );
            })}
          </View>
        )}
      </View>
    </AScrollView>
  );
}
