import React, { useMemo } from 'react';
import { ScrollView, TouchableOpacity, View } from 'react-native';
import { useSelector } from 'react-redux';
import Svg, { Path, Rect } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { CommonActions, useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootState } from '../../store';
import { D_WIDTH, useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { buildSankeyOutflows, calculateWhisperCashflow } from '../../lib/whisper-analytics';
import translate from '../../i18n/locale';
import { AGlassCard, AText } from '../UI/ALibrary';

const FLOW_COLORS = [
  '#F97316',
  '#3B82F6',
  '#EC4899',
  '#8B5CF6',
  '#EAB308',
  '#06B6D4',
  '#EF4444',
];

export default function MoneyFlowSankey() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const earned = useSelector((state: RootState) => state.firefly.earned);
  const spent = useSelector((state: RootState) => state.firefly.spent);
  const rangeStart = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const rangeEnd = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const budgets = useSelector((state: RootState) => state.budgets.budgets);
  const categories = useSelector((state: RootState) => state.categories.insightCategories);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');

  const earnedVal = earned ? parseFloat(earned[0]?.monetaryValue) || 0 : 0;
  const spentVal = spent ? Math.abs(parseFloat(spent[0]?.monetaryValue) || 0) : 0;
  const isClosedPeriod = moment(rangeEnd, 'YYYY-MM-DD').isValid()
    && moment(rangeEnd, 'YYYY-MM-DD').isBefore(moment(), 'day');

  const cashflow = useMemo(
    () => calculateWhisperCashflow({
      earned: earnedVal,
      totalSpent: spentVal,
      budgets,
      isClosedPeriod,
    }),
    [earnedVal, spentVal, budgets, isClosedPeriod],
  );

  const outflows = useMemo(
    () => buildSankeyOutflows(categories, cashflow.reservedInBudgets, Math.max(0, cashflow.freeCashflow)),
    [categories, cashflow.reservedInBudgets, cashflow.freeCashflow],
  );

  const chartWidth = Math.max(260, D_WIDTH - 64);
  const rowHeight = 36;
  const chartHeight = Math.max(180, outflows.length * rowHeight + 16);
  const leftBarX = 8;
  const leftBarWidth = 14;
  const rightBarX = chartWidth - 22;
  const rightBarWidth = 14;
  const totalAmount = outflows.reduce((s, o) => s + o.amount, 0) || 1;

  let currentLeftY = 10;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 130, paddingTop: 8 }}
    >
      <AGlassCard borderRadius={22} intensity={55} contentStyle={{ padding: 16 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <View>
            <AText fontSize={18} bold color={colors.text}>
              {translate('money_flow_title')}
            </AText>
            <AText fontSize={11} color={colors.textSecondary} style={{ marginTop: 2 }}>
              {translate('money_flow_subtitle')}
            </AText>
          </View>

          {isGloballyHidden && (
            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                toggleReveal();
              }}
              style={{
                padding: 6,
                borderRadius: 12,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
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

        {/* Resumen rápido estilo Whisper Money */}
        <View
          style={{
            flexDirection: 'row',
            gap: 8,
            marginBottom: 14,
          }}
        >
          {[
            { label: translate('cashflow_fixed'), value: cashflow.fixedSpent, color: '#6366F1' },
            { label: translate('cashflow_variable'), value: cashflow.variableSpent, color: '#F97316' },
            { label: translate('cashflow_free_label').split(' ')[0], value: cashflow.freeCashflow, color: cashflow.freeCashflow >= 0 ? '#10B981' : '#EF4444' },
          ].map((tile) => (
            <View
              key={tile.label}
              style={{
                flex: 1,
                borderRadius: 12,
                padding: 10,
                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
              }}
            >
              <AText fontSize={10} color={colors.textSecondary}>{tile.label}</AText>
              <AText
                fontSize={12}
                bold
                color={tile.color}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ marginTop: 2 }}
              >
                {formatAmount(currentCode, tile.value)}
              </AText>
            </View>
          ))}
        </View>

        {outflows.length === 0 ? (
          <View style={{ paddingVertical: 30, alignItems: 'center' }}>
            <AText fontSize={13} color={colors.textSecondary}>
              Sin suficientes movimientos en este período para dibujar el flujo.
            </AText>
          </View>
        ) : (
          <>
            <Svg width={chartWidth} height={chartHeight}>
              {/* Barra izquierda consolidada (Ingresos / Flujo total) */}
              <Rect
                x={leftBarX}
                y={10}
                width={leftBarWidth}
                height={chartHeight - 20}
                rx={6}
                fill="#10B981"
              />

              {outflows.map((flow, idx) => {
                const bandH = Math.max(8, ((flow.amount / totalAmount) * (chartHeight - 28)));
                const yStart = currentLeftY;
                currentLeftY += bandH;

                const rightY = 10 + idx * rowHeight;
                const rightH = Math.max(12, rowHeight - 10);
                const midX = (leftBarX + leftBarWidth + rightBarX) / 2;

                const color = flow.kind === 'free'
                  ? '#10B981'
                  : flow.kind === 'reserved'
                    ? '#3B82F6'
                    : FLOW_COLORS[idx % FLOW_COLORS.length];

                const pathD = [
                  `M ${leftBarX + leftBarWidth} ${yStart.toFixed(1)}`,
                  `C ${midX.toFixed(1)} ${yStart.toFixed(1)}, ${midX.toFixed(1)} ${rightY.toFixed(1)}, ${rightBarX} ${rightY.toFixed(1)}`,
                  `L ${rightBarX} ${(rightY + rightH).toFixed(1)}`,
                  `C ${midX.toFixed(1)} ${(rightY + rightH).toFixed(1)}, ${midX.toFixed(1)} ${(yStart + bandH).toFixed(1)}, ${leftBarX + leftBarWidth} ${(yStart + bandH).toFixed(1)}`,
                  'Z',
                ].join(' ');

                return (
                  <React.Fragment key={`${flow.kind}-${flow.name}`}>
                    <Path d={pathD} fill={color} fillOpacity={0.28} />
                    <Rect
                      x={rightBarX}
                      y={rightY}
                      width={rightBarWidth}
                      height={rightH}
                      rx={5}
                      fill={color}
                    />
                  </React.Fragment>
                );
              })}
            </Svg>

            {/* Leyenda detallada interactiva (tap abre transacciones de esa categoría) */}
            <View style={{ marginTop: 12, gap: 6 }}>
              {outflows.map((flow, idx) => {
                const color = flow.kind === 'free'
                  ? '#10B981'
                  : flow.kind === 'reserved'
                    ? '#3B82F6'
                    : FLOW_COLORS[idx % FLOW_COLORS.length];
                const isNavigable = flow.kind === 'expense' && !flow.name.startsWith('Otros (');
                const handleOpenCategory = () => {
                  if (!isNavigable) return;
                  Haptics.selectionAsync().catch();
                  const query = flow.name === 'Sin categoría'
                    ? 'has_any_category:false'
                    : `category_is:"${flow.name}"`;
                  navigation.dispatch(
                    CommonActions.navigate(translate('navigation_transactions_tab'), {
                      screen: 'TransactionsScreen',
                      merge: true,
                      params: {
                        transactionSearch: query,
                        startDate: new Date(`${rangeStart}T12:00:00`),
                        forceRefresh: true,
                      },
                    }),
                  );
                };
                return (
                  <TouchableOpacity
                    key={`legend-${flow.kind}-${flow.name}`}
                    disabled={!isNavigable}
                    activeOpacity={0.7}
                    onPress={handleOpenCategory}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingVertical: 4,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        flex: 1,
                        marginRight: 8,
                      }}
                    >
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: color,
                          marginRight: 8,
                        }}
                      />
                      <AText fontSize={12} numberOfLines={1} color={colors.text} style={{ flex: 1 }}>
                        {flow.name}
                      </AText>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <AText fontSize={12} bold tabular color={colors.text}>
                        {`${formatAmount(currentCode, flow.amount)} · ${flow.sharePercent}%`}
                      </AText>
                      {isNavigable && (
                        <Ionicons name="chevron-forward" size={13} color={colors.textSecondary} />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}
      </AGlassCard>
    </ScrollView>
  );
}
