import React, { useMemo } from 'react';
import {
  TouchableOpacity,
  View,
} from 'react-native';
import { useSelector } from 'react-redux';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import moment from 'moment';
import * as Haptics from 'expo-haptics';
import { RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { AGlassCard, ASkeleton, AText } from './ALibrary';
import translate from '../../i18n/locale';
import { calculateMonthlyForecast } from '../../lib/sure-metrics';
import { calculateWhisperCashflow } from '../../lib/whisper-analytics';

export default function CopilotCashFlowCard() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const loading = useSelector((state: RootState) => state.loading.effects.firefly?.getNetWorth?.loading);
  const earned = useSelector((state: RootState) => state.firefly.earned);
  const spent = useSelector((state: RootState) => state.firefly.spent);
  const balance = useSelector((state: RootState) => state.firefly.balance);
  const rangeStart = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const rangeEnd = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode);
  const budgets = useSelector((state: RootState) => state.budgets.budgets);

  const earnedVal = earned ? parseFloat(earned[0]?.monetaryValue) || 0 : 0;
  const spentVal = spent ? parseFloat(spent[0]?.monetaryValue) || 0 : 0;
  const balanceVal = balance ? parseFloat(balance[0]?.monetaryValue) || 0 : 0;

  const totalSpent = Math.abs(spentVal);
  const isSurplus = balanceVal >= 0;

  // Tasa de ahorro (Savings Rate)
  const savingsRate = earnedVal > 0 && balanceVal > 0
    ? Math.round((balanceVal / earnedVal) * 100)
    : 0;

  // Detecta si el período seleccionado ya cerró (ej. mes anterior) o es el mes actual
  const today = moment();
  const rangeStartMoment = moment(rangeStart, 'YYYY-MM-DD');
  const rangeEndMoment = moment(rangeEnd, 'YYYY-MM-DD');
  const isPastClosedPeriod = rangeEndMoment.isValid() && rangeEndMoment.isBefore(today, 'day');
  const daysInMonth = rangeStartMoment.isValid() && rangeEndMoment.isValid()
    ? Math.max(1, rangeEndMoment.diff(rangeStartMoment, 'days') + 1)
    : today.daysInMonth();
  const dayOfMonth = isPastClosedPeriod
    ? daysInMonth
    : Math.max(1, Math.min(daysInMonth, today.diff(rangeStartMoment, 'days') + 1));
  const monthProgress = isPastClosedPeriod ? 100 : Math.round((dayOfMonth / daysInMonth) * 100);

  // Presupuesto total y gasto real sobre presupuestos activos
  const totalBudgetLimit = budgets.reduce((acc, b) => acc + (parseFloat(b.limit as unknown as string) || 0), 0);
  const spentOnBudgets = budgets.reduce((acc, b) => acc + (b.differenceFloat < 0 ? Math.abs(b.differenceFloat) : 0), 0);
  const budgetSpentPercent = totalBudgetLimit > 0
    ? Math.round((spentOnBudgets / totalBudgetLimit) * 100)
    : 0;

  // Proyección inteligente de fin de mes (evita multiplicar gastos fijos/únicos de inicio de mes)
  const {
    daysRemaining,
    avgDailySpend,
    projectedTotalSpend,
    projectedSavings,
    isProjectedSurplus,
  } = calculateMonthlyForecast({
    earned: earnedVal,
    totalSpent,
    spentOnBudgets,
    totalBudgetLimit,
    dayOfMonth,
    daysInMonth,
  });
  const currencyCode = balance?.[0]?.currencyCode || currentCode || 'USD';

  const isOnTrack = totalBudgetLimit > 0 ? budgetSpentPercent <= monthProgress : isSurplus;

  const accounts = useSelector((state: RootState) => state.accounts.accounts);
  const liquidCash = accounts
    .filter((acc) => acc.attributes.type === 'asset' && acc.attributes.accountRole !== 'creditCard' && acc.attributes.accountRole !== 'ccAsset')
    .reduce((sum, acc) => sum + Math.max(0, parseFloat(acc.attributes.currentBalance) || 0), 0);

  const whisperFlow = useMemo(
    () => calculateWhisperCashflow({
      earned: earnedVal,
      totalSpent,
      budgets,
      isClosedPeriod: isPastClosedPeriod,
    }),
    [earnedVal, totalSpent, budgets, isPastClosedPeriod],
  );

  const avgMonthlySpend = projectedTotalSpend > 0 ? projectedTotalSpend : 0;
  const runwayMonths = avgMonthlySpend > 0 ? (liquidCash / avgMonthlySpend).toFixed(1) : '∞';

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 12 }}>
      {/* Tarjeta Principal Copilot / Monarch con Liquid Glass iOS 27 */}
      <AGlassCard
        borderRadius={24}
        intensity={55}
        contentStyle={{ padding: 18 }}
      >
        {/* Cabecera: Flujo de caja y Pista Financiera estilo Sure */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: isSurplus ? colors.brandSuccess : colors.brandDanger,
                marginRight: 6,
              }}
            />
            <AText fontSize={12} bold color={colors.textSecondary}>
              {`${translate('sure_cash_flow_title') || 'FLUJO DE CAJA & PISTA'} • ${currencyCode}`}
            </AText>
          </View>

          {/* Insignia de Pista de Efectivo Sure + Ojito privacidad por bloque */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View
              style={{
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
              }}
            >
              <AText fontSize={11} bold tabular color={colors.textSecondary}>
                {`${translate('cashflow_runway_prefix')}: ${runwayMonths} ${translate('cashflow_months')}`}
              </AText>
            </View>
            {isGloballyHidden && (
              <TouchableOpacity
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                  toggleReveal();
                }}
                style={{
                  padding: 5,
                  borderRadius: 10,
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
                }}
              >
                <Ionicons
                  name={isRevealed ? 'eye-outline' : 'eye-off-outline'}
                  size={14}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Cifra Principal: Superávit / Ahorro Neto del Mes y Tasa de Ahorro */}
        <View
          style={{
            marginTop: 8,
            marginBottom: 14,
            flexDirection: 'row',
            alignItems: 'baseline',
            justifyContent: 'space-between',
          }}
        >
          <ASkeleton loading={loading}>
            <View>
              <AText
                fontSize={28}
                bold
                tabular
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                color={isSurplus ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
              >
                {`${isSurplus ? '+' : ''}${formatAmount(currencyCode, balanceVal)}`}
              </AText>
              <AText fontSize={11} color={colors.textSecondary} style={{ marginTop: 2 }}>
                {isSurplus ? translate('cashflow_surplus_subtitle') : translate('cashflow_deficit_subtitle')}
              </AText>
            </View>
          </ASkeleton>

          {savingsRate > 0 && (
            <View
              style={{
                backgroundColor: isDark ? 'rgba(16, 185, 129, 0.20)' : 'rgba(16, 185, 129, 0.12)',
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: 'rgba(16, 185, 129, 0.30)',
              }}
            >
              <AText fontSize={13} bold tabular color={colors.brandSuccess || '#10B981'}>
                {`${savingsRate}${translate('cashflow_savings_pill')}`}
              </AText>
            </View>
          )}
        </View>

        {/* Bloque Cash Flow (Ingresos, Gastos, Ahorro Neto) */}
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: colors.backgroundColor,
            borderRadius: 16,
            padding: 12,
            justifyContent: 'space-between',
            borderWidth: 0.5,
            borderColor: colors.listBorderColor,
          }}
        >
          {/* Ingresos */}
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
              <MaterialCommunityIcons name="arrow-bottom-left" size={14} color={colors.brandSuccess} />
              <AText fontSize={11} color={colors.textSecondary} style={{ marginLeft: 2 }}>
                {translate('income') || 'Ingresos'}
              </AText>
            </View>
            <ASkeleton loading={loading}>
              <AText
                fontSize={13}
                bold
                color={colors.brandSuccess}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {formatAmount(currentCode || 'USD', earnedVal)}
              </AText>
            </ASkeleton>
          </View>

          {/* Separador vertical */}
          <View style={{ width: 1, backgroundColor: colors.listBorderColor, marginHorizontal: 6 }} />

          {/* Gastos */}
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
              <MaterialCommunityIcons name="arrow-top-right" size={14} color={colors.brandDanger} />
              <AText fontSize={11} color={colors.textSecondary} style={{ marginLeft: 2 }}>
                {translate('expenses') || 'Gastos'}
              </AText>
            </View>
            <ASkeleton loading={loading}>
              <AText
                fontSize={13}
                bold
                color={colors.brandDanger}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {formatAmount(currentCode || 'USD', totalSpent)}
              </AText>
            </ASkeleton>
          </View>

          {/* Separador vertical */}
          <View style={{ width: 1, backgroundColor: colors.listBorderColor, marginHorizontal: 6 }} />

          {/* Ahorro Neto */}
          <View style={{ flex: 1, alignItems: 'flex-end' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
              <MaterialCommunityIcons name="piggy-bank-outline" size={14} color={isSurplus ? colors.brandSuccess : colors.brandDanger} />
              <AText fontSize={11} color={colors.textSecondary} style={{ marginLeft: 2 }}>
                {isSurplus ? (translate('surplus') || 'Ahorro') : (translate('deficit') || 'Déficit')}
              </AText>
            </View>
            <ASkeleton loading={loading}>
              <AText
                fontSize={13}
                bold
                color={isSurplus ? colors.brandSuccess : colors.brandDanger}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
              >
                {`${isSurplus ? '+' : ''}${formatAmount(balance?.[0]?.currencyCode || currentCode || 'USD', balanceVal)}`}
              </AText>
            </ASkeleton>
          </View>
        </View>

        {/* Ritmo del Mes (Pacing Bar estilo Copilot) */}
        <View style={{ marginTop: 12 }}>
          <View style={{
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4,
          }}
          >
            <AText fontSize={11} color={colors.textSecondary}>
              {isPastClosedPeriod
                ? translate('cashflow_closed_period', { days: daysInMonth })
                : translate('cashflow_day_progress', { day: dayOfMonth, total: daysInMonth, pct: monthProgress })}
            </AText>
            <AText fontSize={10} bold color={isOnTrack ? colors.brandSuccess : colors.brandWarning}>
              {isPastClosedPeriod
                ? (isSurplus ? translate('cashflow_closed_surplus') : translate('cashflow_closed_deficit'))
                : (isOnTrack ? translate('cashflow_on_track') : translate('cashflow_fast_pace'))}
            </AText>
          </View>

          {/* Barra de progreso de tiempo vs gasto */}
          <View
            style={{
              height: 6,
              borderRadius: 3,
              backgroundColor: colors.brandNeutralLight,
              overflow: 'hidden',
              flexDirection: 'row',
            }}
          >
            <View
              style={{
                width: `${Math.min(100, totalBudgetLimit > 0 ? budgetSpentPercent : monthProgress)}%`,
                backgroundColor: isOnTrack ? colors.brandSuccess : colors.brandWarning,
                borderRadius: 3,
              }}
            />
          </View>

          <View style={{
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4,
          }}
          >
            <AText fontSize={10} color={colors.textSecondary}>
              {totalBudgetLimit > 0
                ? translate('cashflow_budget_used', { pct: budgetSpentPercent })
                : (isSurplus ? translate('cashflow_positive') : translate('cashflow_negative'))}
            </AText>
            {isPastClosedPeriod && (
              <AText fontSize={10} tabular color={colors.textSecondary}>
                {translate('cashflow_daily_avg', { amount: formatAmount(currencyCode, totalSpent / daysInMonth) })}
              </AText>
            )}
          </View>

          {/* Proyección de Cierre de Mes (solo para mes en curso) */}
          {!isPastClosedPeriod && (
            <View
              style={{
                marginTop: 10,
                paddingTop: 10,
                borderTopWidth: 0.5,
                borderColor: colors.listBorderColor,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <View style={{
                flexDirection: 'row',
                alignItems: 'center',
                flex: 1,
                marginRight: 8,
              }}
              >
                <View
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    backgroundColor: earnedVal > 0
                      ? (isProjectedSurplus ? (colors.brandSuccessLight || 'rgba(34, 197, 94, 0.15)') : (colors.brandWarningLight || 'rgba(234, 179, 8, 0.15)'))
                      : colors.brandNeutralLight,
                    justifyContent: 'center',
                    alignItems: 'center',
                    marginRight: 8,
                  }}
                >
                  <MaterialCommunityIcons
                    name={earnedVal > 0 ? (isProjectedSurplus ? 'trending-up' : 'trending-down') : 'chart-timeline-variant'}
                    size={15}
                    color={earnedVal > 0 ? (isProjectedSurplus ? colors.brandSuccess : colors.brandWarning) : colors.textSecondary}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AText fontSize={11} bold color={colors.text}>
                    {earnedVal > 0
                      ? (isProjectedSurplus ? translate('cashflow_projected_savings') : translate('cashflow_projected_deficit'))
                      : translate('cashflow_projected_spend')}
                  </AText>
                  <AText fontSize={10} tabular color={colors.textSecondary} numberOfLines={1}>
                    {translate('cashflow_pace_detail', { amount: formatAmount(currencyCode, avgDailySpend), days: daysRemaining })}
                  </AText>
                </View>
              </View>

              <View style={{ alignItems: 'flex-end' }}>
                <ASkeleton loading={loading}>
                  <AText
                    fontSize={13}
                    bold
                    tabular
                    color={earnedVal > 0 ? (isProjectedSurplus ? colors.brandSuccess : colors.brandDanger) : colors.text}
                    numberOfLines={1}
                  >
                    {earnedVal > 0
                      ? `${isProjectedSurplus ? '+' : ''}${formatAmount(currencyCode, projectedSavings)}`
                      : formatAmount(currencyCode, projectedTotalSpend)}
                  </AText>
                </ASkeleton>
                {earnedVal > 0 && (
                  <AText fontSize={9} tabular color={colors.textSecondary}>
                    {translate('cashflow_est_spend', { amount: formatAmount(currencyCode, projectedTotalSpend) })}
                  </AText>
                )}
              </View>
            </View>
          )}

          {/* Desglose Whisper Money: Reservado en presupuestos vs Libre + Fijo/Variable/General */}
          <View
            style={{
              marginTop: 10,
              paddingTop: 10,
              borderTopWidth: 0.5,
              borderColor: colors.listBorderColor,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <AText fontSize={10} color={colors.textSecondary}>
                  {translate('cashflow_reserved_label')}
                </AText>
                <AText fontSize={12} bold tabular color={colors.text}>
                  {formatAmount(currencyCode, whisperFlow.reservedInBudgets)}
                </AText>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AText fontSize={10} color={colors.textSecondary}>
                  {translate('cashflow_free_label')}
                </AText>
                <AText
                  fontSize={12}
                  bold
                  tabular
                  color={whisperFlow.freeCashflow >= 0 ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
                >
                  {`${whisperFlow.freeCashflow >= 0 ? '+' : ''}${formatAmount(currencyCode, whisperFlow.freeCashflow)}`}
                </AText>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 6 }}>
              {[
                { label: translate('cashflow_fixed'), amount: whisperFlow.fixedSpent, color: '#6366F1' },
                { label: translate('cashflow_variable'), amount: whisperFlow.variableSpent, color: '#F97316' },
                { label: translate('cashflow_general'), amount: whisperFlow.generalSpent, color: '#64748B' },
              ].map((seg) => (
                <View
                  key={seg.label}
                  style={{
                    flex: 1,
                    paddingVertical: 5,
                    paddingHorizontal: 7,
                    borderRadius: 10,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
                    <View style={{
                      width: 6, height: 6, borderRadius: 3, backgroundColor: seg.color, marginRight: 4,
                    }}
                    />
                    <AText fontSize={9} color={colors.textSecondary}>{seg.label}</AText>
                  </View>
                  <AText fontSize={11} bold tabular color={colors.text} numberOfLines={1} adjustsFontSizeToFit>
                    {formatAmount(currencyCode, seg.amount)}
                  </AText>
                </View>
              ))}
            </View>
          </View>
        </View>
      </AGlassCard>
    </View>
  );
}
