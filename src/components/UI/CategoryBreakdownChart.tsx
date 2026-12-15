import React, { useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { getCategoryVisuals } from '../../lib/category-visuals';
import { AGlassCard, AProgressBar, AText } from './ALibrary';

export default function CategoryBreakdownChart() {
  const { colors, colorScheme } = useThemeColors();
  const formatAmount = usePrivateNumberFormat();
  const dispatch = useDispatch<RootDispatch>();

  const start = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const end = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode);
  const insightCategories = useSelector((state: RootState) => state.categories.insightCategories);
  const total = useSelector((state: RootState) => state.categories.total);
  const loading = useSelector(
    (state: RootState) => state.loading.effects.categories?.getInsightCategories?.loading,
  );

  useEffect(() => {
    dispatch.categories.getInsightCategories();
  }, [start, end, currentCode]);

  // Filtrar solo las categorías que tienen gastos (expense < 0)
  const expenseCategories = useMemo(() => (
    (insightCategories || [])
      .filter((cat) => cat.expense < 0)
      .map((cat) => ({
        ...cat,
        absExpense: Math.abs(cat.expense),
      }))
      .sort((a, b) => b.absExpense - a.absExpense)
  ), [insightCategories]);

  const totalExpense = useMemo(() => {
    if (total?.expense && total.expense < 0) {
      return Math.abs(total.expense);
    }
    return expenseCategories.reduce((sum, c) => sum + c.absExpense, 0);
  }, [total, expenseCategories]);

  if (loading && expenseCategories.length === 0) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={colors.brandPrimary} />
      </View>
    );
  }

  if (expenseCategories.length === 0) {
    return (
      <View style={{
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
      }}
      >
        <MaterialCommunityIcons name="chart-pie" size={48} color={colors.textSecondary} />
        <AText fontSize={16} color={colors.textSecondary} style={{ marginTop: 12 }}>
          No hay gastos registrados en este período
        </AText>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.backgroundColor }}
      contentContainerStyle={{ padding: 16, paddingBottom: 130 }}
      showsVerticalScrollIndicator={false}
    >
      {/* Header Resumen */}
      <AGlassCard
        borderRadius={22}
        intensity={40}
        contentStyle={{ padding: 18 }}
        style={{ marginBottom: 14 }}
      >
        <AText fontSize={12} color={colors.textSecondary} bold>
          TOTAL GASTOS DEL PERÍODO
        </AText>
        <AText fontSize={28} bold tabular color={colors.brandDanger} style={{ marginTop: 4 }}>
          {formatAmount(currentCode || 'COP', totalExpense)}
        </AText>
        <AText fontSize={12} color={colors.textSecondary} style={{ marginTop: 4 }}>
          {`${expenseCategories.length} categorías con movimiento`}
        </AText>

        {/* Barra segmentada de distribución proporcional */}
        <View
          style={{
            flexDirection: 'row',
            height: 10,
            borderRadius: 5,
            overflow: 'hidden',
            marginTop: 14,
            backgroundColor: colors.brandNeutralLight,
          }}
        >
          {expenseCategories.slice(0, 7).map((cat) => {
            const pct = totalExpense > 0 ? (cat.absExpense / totalExpense) * 100 : 0;
            const visual = getCategoryVisuals(cat.name, 'withdrawal');
            return (
              <View
                key={cat.id}
                style={{
                  width: `${Math.max(2, pct)}%`,
                  backgroundColor: visual.color,
                }}
              />
            );
          })}
        </View>
      </AGlassCard>

      {/* Lista detallada de categorías */}
      <AText fontSize={16} bold style={{ marginBottom: 12, marginLeft: 4 }}>
        Desglose por Categoría
      </AText>

      <View style={{ gap: 10 }}>
        {expenseCategories.map((cat) => {
          const pct = totalExpense > 0 ? Math.round((cat.absExpense / totalExpense) * 100) : 0;
          const visual = getCategoryVisuals(cat.name, 'withdrawal');
          const iconBg = colorScheme === 'dark' ? visual.bgDark : visual.bgLight;

          return (
            <View
              key={cat.id}
              style={{
                backgroundColor: colors.tileBackgroundColor,
                borderRadius: 16,
                padding: 14,
                borderWidth: 1,
                borderColor: colors.listBorderColor,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 1 },
                shadowOpacity: 0.03,
                shadowRadius: 4,
                elevation: 1,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    backgroundColor: iconBg,
                    justifyContent: 'center',
                    alignItems: 'center',
                    marginRight: 12,
                  }}
                >
                  <MaterialCommunityIcons
                    name={visual.icon as unknown as keyof typeof MaterialCommunityIcons.glyphMap}
                    size={20}
                    color={visual.color}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <View style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                  >
                    <AText fontSize={15} bold numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>
                      {cat.name === 'no-category' ? 'Sin Categoría' : cat.name}
                    </AText>
                    <AText fontSize={15} bold color={colors.text}>
                      {formatAmount(cat.currencyCode || currentCode || 'COP', cat.absExpense)}
                    </AText>
                  </View>

                  <View style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: 6,
                  }}
                  >
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <AProgressBar
                        value={pct}
                        color={visual.color}
                      />
                    </View>
                    <AText fontSize={12} color={colors.textSecondary} bold>
                      {`${pct}%`}
                    </AText>
                  </View>
                </View>
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}
