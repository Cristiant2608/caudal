import React, { useEffect, useState } from 'react';
import {
  Pressable,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootDispatch, RootState } from '../../store';
import { D_WIDTH, useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { DatedSparklinePoint } from '../../lib/whisper-analytics';
import { AGlassCard, ASkeleton, AText } from './ALibrary';
import MiniSparkline from './MiniSparkline';
import translate from '../../i18n/locale';

export default function SureNetWorthCard() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<RootDispatch>();
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const netWorth = useSelector((state: RootState) => state.firefly.netWorth);
  const netWorthEvolution = useSelector((state: RootState) => state.firefly.netWorthEvolution);
  const loading = useSelector((state: RootState) => state.loading.effects.firefly?.getNetWorth?.loading);
  const accounts = useSelector((state: RootState) => state.accounts.accounts);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode);
  const hideBalance = useSelector((state: RootState) => state.configuration.hideBalance);
  const includeLiabilities = useSelector((state: RootState) => state.configuration.includeLiabilitiesInNetWorth ?? true);
  const earned = useSelector((state: RootState) => state.firefly.earned);
  const spent = useSelector((state: RootState) => state.firefly.spent);

  const [period, setPeriod] = useState<'12m' | '30d'>(netWorthEvolution?.period || '12m');
  const [showTrendPercent, setShowTrendPercent] = useState(true);
  const [scrubPoint, setScrubPoint] = useState<DatedSparklinePoint | null>(null);

  useEffect(() => {
    if (currentCode && (!netWorthEvolution?.points || netWorthEvolution.points.length === 0)) {
      dispatch.firefly.getNetWorthEvolution(period);
    }
  }, [currentCode]);

  const handleSelectPeriod = (nextPeriod: '12m' | '30d') => {
    if (nextPeriod === period) return;
    Haptics.selectionAsync().catch();
    setPeriod(nextPeriod);
    dispatch.firefly.getNetWorthEvolution(nextPeriod);
  };

  let totalAssets = 0;
  let assetCount = 0;
  let totalLiabilities = 0;
  let liabilityCount = 0;

  accounts.forEach((acc) => {
    const {
      accountRole: role,
      type,
      currentBalance,
      virtualBalance,
    } = acc.attributes;
    const balanceNum = parseFloat(currentBalance) || 0;
    const virtualNum = parseFloat(virtualBalance) || 0;

    if (role === 'ccAsset') {
      const usedDebt = virtualNum > 0
        ? Math.max(0, virtualNum - balanceNum)
        : Math.abs(Math.min(0, balanceNum));
      if (usedDebt > 0) {
        liabilityCount += 1;
        totalLiabilities += usedDebt;
      }
    } else if (type === 'liability' || type === 'liabilities' || role === 'creditCard') {
      liabilityCount += 1;
      totalLiabilities += Math.abs(balanceNum);
    } else if (type === 'asset') {
      assetCount += 1;
      totalAssets += balanceNum;
    }
  });

  const netWorthVal = includeLiabilities ? totalAssets - totalLiabilities : totalAssets;
  const currencyCode = netWorth?.[0]?.currencyCode || currentCode || 'USD';
  const debtRatio = totalAssets > 0 ? Math.round((totalLiabilities / totalAssets) * 100) : 0;

  const earnedVal = earned ? parseFloat(earned[0]?.monetaryValue) || 0 : 0;
  const spentVal = spent ? parseFloat(spent[0]?.monetaryValue) || 0 : 0;
  const monthlySurplus = earnedVal - Math.abs(spentVal);
  const hasSurplus = monthlySurplus >= 0;

  const evoPoints = netWorthEvolution?.points || [];
  const evoPositive = (netWorthEvolution?.deltaAmount ?? 0) >= 0;
  const evoColor = evoPositive ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444');

  const toggleHideBalance = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    if (isGloballyHidden) {
      toggleReveal();
    } else {
      dispatch.configuration.setHideBalance(!hideBalance);
    }
  };

  const toggleIncludeLiabilities = () => {
    Haptics.selectionAsync().catch();
    dispatch.configuration.setIncludeLiabilitiesInNetWorth(!includeLiabilities);
  };

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 10 }}>
      <AGlassCard
        borderRadius={24}
        intensity={60}
        contentStyle={{ padding: 15 }}
      >
        {/* Cabecera: Título, selector 12M/30D, pasivos y privacidad */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.06)',
                alignItems: 'center',
                justifyContent: 'center',
                marginRight: 8,
              }}
            >
              <Ionicons
                name="shield-checkmark"
                size={16}
                color={colors.brandSuccess || '#10B981'}
              />
            </View>
            <AText fontSize={12} bold color={colors.textSecondary} numberOfLines={1}>
              {(translate('sure_net_worth_title') || 'Patrimonio Neto').toUpperCase()}
            </AText>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {/* Selector 12M / 30D estilo Whisper Money */}
            <View
              style={{
                flexDirection: 'row',
                borderRadius: 12,
                padding: 2,
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
              }}
            >
              {(['12m', '30d'] as const).map((p) => {
                const active = period === p;
                return (
                  <TouchableOpacity
                    key={p}
                    onPress={() => handleSelectPeriod(p)}
                    style={{
                      paddingHorizontal: 7,
                      paddingVertical: 3,
                      borderRadius: 10,
                      backgroundColor: active
                        ? (isDark ? 'rgba(255, 255, 255, 0.22)' : '#ffffff')
                        : 'transparent',
                    }}
                  >
                    <AText fontSize={10} bold={active} color={colors.text}>
                      {p.toUpperCase()}
                    </AText>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              onPress={toggleIncludeLiabilities}
              hitSlop={{
                top: 8, bottom: 8, left: 6, right: 6,
              }}
              accessibilityLabel={includeLiabilities ? 'Excluir pasivos del patrimonio' : 'Incluir pasivos en patrimonio'}
              style={{
                padding: 6,
                borderRadius: 14,
                backgroundColor: includeLiabilities
                  ? (isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)')
                  : 'rgba(99, 102, 241, 0.22)',
              }}
            >
              <Ionicons
                name="options-outline"
                size={16}
                color={includeLiabilities ? colors.textSecondary : '#6366F1'}
              />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={toggleHideBalance}
              hitSlop={{
                top: 8, bottom: 8, left: 6, right: 8,
              }}
              accessibilityLabel={hideBalance ? 'Mostrar u ocultar saldos' : 'Ocultar saldos'}
              style={{
                padding: 6,
                borderRadius: 14,
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
              }}
            >
              <Ionicons
                name={hideBalance && !isRevealed ? 'eye-off-outline' : 'eye-outline'}
                size={17}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          </View>
        </View>

        {/* Monto Principal + Deltas (actualiza en vivo al arrastrar la gráfica) */}
        <Pressable onPress={() => setShowTrendPercent((prev) => !prev)} style={{ marginTop: 10, marginBottom: 10 }}>
          <ASkeleton loading={loading}>
            <AText
              fontSize={31}
              bold
              tabular
              numberOfLines={1}
              adjustsFontSizeToFit
              color={colors.text}
            >
              {formatAmount(currencyCode, scrubPoint ? scrubPoint.value : netWorthVal)}
            </AText>
          </ASkeleton>

          <View style={{
            flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4,
          }}
          >
            {scrubPoint ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)',
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 8,
                }}
              >
                <Ionicons name="calendar-outline" size={12} color={colors.text} style={{ marginRight: 4 }} />
                <AText fontSize={11} bold tabular color={colors.text}>
                  {scrubPoint.date ? moment(scrubPoint.date).format('ll') : period.toUpperCase()}
                </AText>
              </View>
            ) : (
              <>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: hasSurplus ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                  }}
                >
                  <Ionicons
                    name={hasSurplus ? 'trending-up' : 'trending-down'}
                    size={12}
                    color={hasSurplus ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
                    style={{ marginRight: 4 }}
                  />
                  <AText
                    fontSize={11}
                    bold
                    tabular
                    color={hasSurplus ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
                  >
                    {`${hasSurplus ? '+' : ''}${formatAmount(currencyCode, monthlySurplus)} ${translate('sure_this_month') || 'este mes'}`}
                  </AText>
                </View>

                {evoPoints.length >= 2 && (
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 8,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
                    }}
                  >
                    <AText fontSize={10} bold tabular color={evoColor}>
                      {showTrendPercent
                        ? `${evoPositive ? '+' : ''}${netWorthEvolution.deltaPercent}% (${period.toUpperCase()})`
                        : `${evoPositive ? '+' : ''}${formatAmount(currencyCode, netWorthEvolution.deltaAmount)} (${period.toUpperCase()})`}
                    </AText>
                  </View>
                )}

                {!includeLiabilities && (
                  <AText fontSize={10} color="#6366F1" bold>
                    {translate('networth_no_liabilities')}
                  </AText>
                )}

                {includeLiabilities && debtRatio > 0 && (
                  <AText fontSize={10} tabular color={colors.textSecondary}>
                    {translate('networth_debt_ratio', { pct: debtRatio })}
                  </AText>
                )}
              </>
            )}
          </View>
        </Pressable>

        {/* Minigráfica interactiva con scrubbing táctil y haptics */}
        {evoPoints.length >= 2 && (
          <View style={{ marginBottom: 10, alignItems: 'center' }}>
            <MiniSparkline
              points={evoPoints}
              datedPoints={netWorthEvolution?.datedPoints}
              width={Math.max(220, D_WIDTH - 72)}
              height={42}
              color={evoColor}
              strokeWidth={2.2}
              idSuffix={`nw_${period}`}
              interactive
              onScrubChange={setScrubPoint}
            />
          </View>
        )}

        {/* Desglose Activos vs Pasivos */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View
            style={{
              flex: 1,
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.03)',
              borderRadius: 16,
              padding: 12,
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: colors.brandSuccess || '#10B981',
                  marginRight: 6,
                }}
              />
              <AText fontSize={11} color={colors.textSecondary}>
                {`${translate('sure_assets') || 'Activos'} (${assetCount})`}
              </AText>
            </View>
            <ASkeleton loading={loading}>
              <AText fontSize={16} bold color={colors.brandSuccess || '#10B981'} numberOfLines={1} adjustsFontSizeToFit>
                {formatAmount(currencyCode, totalAssets)}
              </AText>
            </ASkeleton>
          </View>

          <View
            style={{
              flex: 1,
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.03)',
              borderRadius: 16,
              padding: 12,
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
              opacity: includeLiabilities ? 1 : 0.5,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: colors.brandDanger || '#EF4444',
                  marginRight: 6,
                }}
              />
              <AText fontSize={11} color={colors.textSecondary}>
                {`${translate('sure_liabilities') || 'Pasivos'} (${liabilityCount})`}
              </AText>
            </View>
            <ASkeleton loading={loading}>
              <AText fontSize={16} bold color={colors.brandDanger || '#EF4444'} numberOfLines={1} adjustsFontSizeToFit>
                {formatAmount(currencyCode, totalLiabilities)}
              </AText>
            </ASkeleton>
          </View>
        </View>
      </AGlassCard>
    </View>
  );
}
