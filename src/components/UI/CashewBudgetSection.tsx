import React from 'react';
import {
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import moment from 'moment';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import {
  AGlassCard,
  AProgressBar,
  ASkeleton,
  AText,
} from './ALibrary';
import translate from '../../i18n/locale';
import { getCategoryVisuals } from '../../lib/category-visuals';

export interface CashewBudgetEntry {
  id?: string;
  attributes?: {
    name: string;
    active?: boolean;
  };
  name?: string;
  currencyCode?: string;
  differenceFloat?: number;
  limit?: number | string;
}

interface CashewBudgetSectionProps {
  budgets: CashewBudgetEntry[];
  loading?: boolean;
  onSelectBudget?: (budget: CashewBudgetEntry) => void;
}

export default function CashewBudgetSection({ budgets, loading, onSelectBudget }: CashewBudgetSectionProps) {
  const { colors, colorScheme } = useThemeColors();
  const navigation = useNavigation();
  const formatAmount = usePrivateNumberFormat();

  const activeBudgets = budgets.filter((b) => b.attributes?.active ?? true);

  if (activeBudgets.length === 0 && !loading) {
    return null;
  }

  // Días restantes en el mes para el cálculo de presupuesto diario estilo Cashew
  const today = moment();
  const endOfMonth = moment().endOf('month');
  const daysRemaining = Math.max(1, endOfMonth.diff(today, 'days') + 1);

  const handlePressBudget = (budget: CashewBudgetEntry) => {
    if (onSelectBudget) {
      onSelectBudget(budget);
      return;
    }

    const name = budget.attributes?.name || budget.name || '';
    // Navegar a lista de transacciones con filtro de este presupuesto
    navigation.dispatch(
      CommonActions.navigate(translate('navigation_transactions_tab'), {
        screen: 'TransactionsScreen',
        merge: true,
        params: {
          id: budget.id,
          transactionSearch: `budget_is:"${name}"`,
          startDate: moment().startOf('month').toDate(),
          forceRefresh: true,
        },
      }),
    );
  };

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 16 }}>
      <View style={{
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10,
      }}
      >
        <AText fontSize={18} bold>
          {translate('home_budgets') || 'Presupuestos del Mes'}
        </AText>
        <AText fontSize={12} color={colors.textSecondary}>
          {`${daysRemaining} días restantes`}
        </AText>
      </View>

      <View style={{ gap: 10 }}>
        {activeBudgets.map((budget) => {
          const name = budget.attributes?.name || budget.name || '';
          const spent = budget.differenceFloat < 0 ? budget.differenceFloat * -1 : 0;
          const limit = parseFloat(budget.limit as unknown as string) || 0;
          const currency = budget.currencyCode || 'USD';
          const remaining = Math.max(0, limit - spent);
          const percent = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
          const isOver = spent > limit && limit > 0;

          // Cálculo Cashew: dinero disponible por día restante
          const dailyRemaining = remaining > 0 ? (remaining / daysRemaining) : 0;

          const visual = getCategoryVisuals(name, 'withdrawal');
          const iconBg = colorScheme === 'dark' ? visual.bgDark : visual.bgLight;

          const progressColor = isOver
            ? colors.brandDanger
            : percent > 85
              ? colors.brandWarning
              : colors.brandSuccess;

          return (
            <AGlassCard
              key={name}
              borderRadius={20}
              intensity={45}
              onPress={() => handlePressBudget(budget)}
              contentStyle={{ padding: 14 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
                {/* Icono de categoría */}
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 12,
                    backgroundColor: iconBg,
                    justifyContent: 'center',
                    alignItems: 'center',
                    marginRight: 10,
                  }}
                >
                  <MaterialCommunityIcons
                    name={visual.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']}
                    size={18}
                    color={visual.color}
                  />
                </View>

                {/* Nombre y datos de gasto */}
                <View style={{ flex: 1, marginRight: 8 }}>
                  <AText fontSize={14} bold numberOfLines={1}>
                    {name}
                  </AText>
                  <AText fontSize={12} color={colors.textSecondary} numberOfLines={1}>
                    {`${formatAmount(currency, spent)} de ${formatAmount(currency, limit)}`}
                  </AText>
                </View>

                {/* Porcentaje / Badge y Chevron */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      backgroundColor: isOver ? colors.brandDangerLight : percent > 85 ? colors.brandWarningLight : colors.brandSuccessLight,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 8,
                    }}
                  >
                    <ASkeleton loading={loading}>
                      <AText
                        fontSize={11}
                        bold
                        color={isOver ? colors.brandDanger : percent > 85 ? colors.brandWarning : colors.brandSuccess}
                      >
                        {isOver ? `Excedido +${formatAmount(currency, spent - limit)}` : `${percent}%`}
                      </AText>
                    </ASkeleton>
                  </View>
                  <MaterialCommunityIcons name="chevron-right" size={16} color={colors.textSecondary} />
                </View>
              </View>

              {/* Barra de progreso redondeada */}
              <View style={{ marginBottom: 6 }}>
                <AProgressBar
                  color={progressColor}
                  value={percent}
                />
              </View>

              {/* Cashew Insight: Restante y diario */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <AText fontSize={11} color={colors.textSecondary}>
                  {isOver
                    ? 'Presupuesto agotado'
                    : `Restante: ${formatAmount(currency, remaining)}`}
                </AText>
                {!isOver && remaining > 0 ? (
                  <AText fontSize={11} bold color={colors.text}>
                    {`${formatAmount(currency, dailyRemaining)} / día`}
                  </AText>
                ) : (
                  <AText fontSize={11} color={colors.brandInfo}>
                    Ver transacciones →
                  </AText>
                )}
              </View>
            </AGlassCard>
          );
        })}
      </View>
    </View>
  );
}
