import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { RootDispatch, RootState } from '../../store';
import { PiggyBank } from '../../models/piggyBanks';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { computeGoalPacing } from '../../lib/merchant-cleaner';
import { formatGroupedCurrencyTotals, getSavingsGoalsTotalsByCurrency } from '../../lib/movement-totals';
import translate from '../../i18n/locale';
import {
  AGlassCard,
  AProgressBar,
  AScrollView,
  AText,
} from './ALibrary';

const EXTRA_SCROLL_PADDING = 120;

export default function SavingsGoalsHub() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();
  const tabBarHeight = useBottomTabBarHeight();
  const piggyBanks = useSelector((state: RootState) => state.piggyBanks.piggyBanks);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const loading = useSelector((state: RootState) => state.loading.effects.piggyBanks?.getPiggyBanks?.loading);
  const dispatch = useDispatch<RootDispatch>();

  const [refreshing, setRefreshing] = useState(false);
  const [selectedGoal, setSelectedGoal] = useState<PiggyBank | null>(null);
  const [addAmountText, setAddAmountText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeGoals = useMemo(
    () => (piggyBanks || []).filter((pb) => pb.attributes?.active !== false && (pb.attributes?.targetAmount || 0) > 0),
    [piggyBanks],
  );

  const totalsByCurrency = useMemo(
    () => getSavingsGoalsTotalsByCurrency(activeGoals),
    [activeGoals],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    try {
      await Promise.all([
        dispatch.piggyBanks.getPiggyBanks(),
        dispatch.firefly.getNetWorth(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveContribution = async () => {
    if (!selectedGoal) return;
    const delta = parseFloat(addAmountText.replace(/[^\d.,]/g, '').replace(',', '.'));
    if (Number.isNaN(delta) || delta <= 0) {
      return;
    }

    setSubmitting(true);
    try {
      const current = Number(selectedGoal.attributes.currentAmount) || 0;
      await dispatch.piggyBanks.contributeToPiggyBank({
        id: selectedGoal.id,
        newCurrentAmount: current + delta,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      setSelectedGoal(null);
      setAddAmountText('');
    } catch {
      Alert.alert(translate('transaction_form_error_title'), translate('api_error_connection'));
    } finally {
      setSubmitting(false);
    }
  };

  const isMultiCurrency = totalsByCurrency.length > 1;
  const singleCurrencyTotal = totalsByCurrency.length === 1 ? totalsByCurrency[0] : null;
  const currency = singleCurrencyTotal?.currencyCode || currentCode;
  const singleSaved = singleCurrencyTotal?.saved || '0';
  const singleTarget = singleCurrencyTotal?.target || '0';
  const singlePct = singleCurrencyTotal?.percent ?? 0;
  const multiCurrencyHero = isMultiCurrency
    ? formatGroupedCurrencyTotals(
      totalsByCurrency.map(({ currencyCode, saved }) => ({ currencyCode, amount: saved })),
      formatAmount,
    )
    : '';

  return (
    <>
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
          {/* Global Goals Summary */}
          <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 16 }} style={{ marginBottom: 14 }}>
            <View style={{
              flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8,
            }}
            >
              <AText fontSize={12} bold color={colors.textSecondary} style={{ flex: 1 }}>
                {translate('goals_total_saved').toUpperCase()}
              </AText>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {!isMultiCurrency && (
                  <AText fontSize={12} bold tabular color={colors.brandSuccess}>
                    {`${singlePct}%`}
                  </AText>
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
                          {`${entry.currencyCode} · ${formatAmount(entry.currencyCode, entry.saved)} / ${formatAmount(entry.currencyCode, entry.target)}`}
                        </AText>
                        <AText fontSize={11} bold tabular color={colors.brandSuccess}>
                          {`${entry.percent}%`}
                        </AText>
                      </View>
                      <AProgressBar color={colors.brandSuccess} value={entry.percent} />
                    </View>
                  ))}
                </View>
              </>
            ) : (
              <>
                <AText fontSize={26} bold tabular color={colors.text} style={{ marginTop: 6, marginBottom: 4 }}>
                  {formatAmount(currency, singleSaved)}
                </AText>
                <AText fontSize={11} tabular color={colors.textSecondary} style={{ marginBottom: 10 }}>
                  {`${formatAmount(currency, singleSaved)} / ${formatAmount(currency, singleTarget)}`}
                </AText>

                <AProgressBar color={colors.brandSuccess} value={singlePct} />
              </>
            )}
          </AGlassCard>

          {activeGoals.length === 0 ? (
            <AGlassCard borderRadius={20} intensity={35} contentStyle={{ padding: 24, alignItems: 'center' }}>
              <MaterialCommunityIcons name="piggy-bank-outline" size={28} color={colors.textSecondary} style={{ marginBottom: 8 }} />
              <AText fontSize={13} color={colors.textSecondary} textAlign="center">
                {translate('goals_empty')}
              </AText>
            </AGlassCard>
          ) : (
            <View style={{ gap: 12 }}>
              {activeGoals.map((pb) => {
                const pacing = computeGoalPacing({
                  currentAmount: pb.attributes.currentAmount,
                  targetAmount: pb.attributes.targetAmount,
                  startDate: pb.attributes.startDate,
                  targetDate: pb.attributes.targetDate,
                  savePerMonth: pb.attributes.savePerMonth,
                });

                let statusLabel = translate('goals_status_on_track');
                let statusColor = colors.brandInfo;
                let statusBg = colors.brandInfoLight;

                if (pacing.status === 'reached') {
                  statusLabel = translate('goals_status_reached');
                  statusColor = colors.brandSuccess;
                  statusBg = colors.brandSuccessLight;
                } else if (pacing.status === 'ahead') {
                  statusLabel = translate('goals_status_ahead');
                  statusColor = colors.brandSuccess;
                  statusBg = colors.brandSuccessLight;
                } else if (pacing.status === 'behind') {
                  statusLabel = translate('goals_status_behind');
                  statusColor = colors.brandWarning;
                  statusBg = colors.brandWarningLight;
                }

                return (
                  <AGlassCard key={pb.id} borderRadius={20} intensity={35} contentStyle={{ padding: 15 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                      <View
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 12,
                          backgroundColor: statusBg,
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginRight: 10,
                        }}
                      >
                        <MaterialCommunityIcons
                          name={pacing.status === 'reached' ? 'trophy-outline' : 'piggy-bank-outline'}
                          size={18}
                          color={statusColor}
                        />
                      </View>

                      <View style={{ flex: 1, marginRight: 8 }}>
                        <AText fontSize={15} bold numberOfLines={1} color={colors.text}>
                          {pb.attributes.name}
                        </AText>
                        <AText fontSize={11} tabular color={colors.textSecondary}>
                          {`${formatAmount(pb.attributes.currencyCode, pb.attributes.currentAmount)} / ${formatAmount(pb.attributes.currencyCode, pb.attributes.targetAmount)}`}
                        </AText>
                      </View>

                      <View
                        style={{
                          backgroundColor: statusBg,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 8,
                        }}
                      >
                        <AText fontSize={10} bold tabular color={statusColor}>
                          {`${statusLabel} · ${pacing.percent}%`}
                        </AText>
                      </View>
                    </View>

                    <AProgressBar color={statusColor} value={pacing.percent} />

                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: 10,
                      }}
                    >
                      <View>
                        <AText fontSize={11} tabular color={colors.textSecondary}>
                          {translate('goals_to_go', { amount: formatAmount(pb.attributes.currencyCode, pacing.leftToSave) })}
                        </AText>
                        {pacing.suggestedMonthly && pacing.suggestedMonthly > 0 ? (
                          <AText fontSize={10} tabular color={colors.textSecondary} style={{ marginTop: 1 }}>
                            {translate('goals_monthly_pace', { amount: formatAmount(pb.attributes.currencyCode, pacing.suggestedMonthly) })}
                          </AText>
                        ) : null}
                      </View>

                      {pacing.status !== 'reached' && (
                        <TouchableOpacity
                          activeOpacity={0.78}
                          onPress={() => {
                            Haptics.selectionAsync().catch();
                            setSelectedGoal(pb);
                            setAddAmountText('');
                          }}
                          style={{
                            minHeight: 40,
                            justifyContent: 'center',
                            paddingHorizontal: 12,
                            paddingVertical: 6,
                            borderRadius: 10,
                            backgroundColor: isDark ? 'rgba(16, 185, 129, 0.18)' : 'rgba(5, 150, 105, 0.12)',
                          }}
                        >
                          <AText fontSize={11} bold color={colors.brandSuccess}>
                            {translate('goals_contribute')}
                          </AText>
                        </TouchableOpacity>
                      )}
                    </View>
                  </AGlassCard>
                );
              })}
            </View>
          )}
        </View>
      </AScrollView>

      {/* Quick Contribution Modal */}
      <Modal
        visible={selectedGoal !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedGoal(null)}
      >
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
          ]}
          onPress={() => setSelectedGoal(null)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{
              backgroundColor: colors.tileBackgroundColor,
              borderRadius: 22,
              borderCurve: 'continuous',
              padding: 18,
              borderWidth: 1,
              borderColor: colors.listBorderColor,
            }}
          >
            <View style={{
              flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12,
            }}
            >
              <AText fontSize={16} bold color={colors.text} style={{ flex: 1, marginRight: 8 }}>
                {translate('goals_contribute_title', { name: selectedGoal?.attributes?.name || '' })}
              </AText>
              <TouchableOpacity
                onPress={() => setSelectedGoal(null)}
                accessibilityLabel={translate('cancel')}
                hitSlop={{
                  top: 8, bottom: 8, left: 8, right: 8,
                }}
                style={{
                  minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center',
                }}
              >
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TextInput
              value={addAmountText}
              onChangeText={setAddAmountText}
              placeholder={translate('goals_contribute_placeholder')}
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              autoFocus
              style={{
                backgroundColor: colors.backgroundColor,
                color: colors.text,
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 12,
                fontSize: 18,
                fontWeight: '700',
                borderWidth: 1,
                borderColor: colors.listBorderColor,
                marginBottom: 14,
              }}
            />

            <TouchableOpacity
              disabled={submitting}
              onPress={handleSaveContribution}
              style={{
                backgroundColor: colors.primary,
                borderRadius: 12,
                minHeight: 44,
                paddingVertical: 12,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {submitting ? (
                <ActivityIndicator color={colors.primaryContrast || '#FFFFFF'} />
              ) : (
                <AText fontSize={14} bold color={colors.primaryContrast || '#FFFFFF'}>
                  {translate('goals_contribute_confirm')}
                </AText>
              )}
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
