import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { useThemeColors } from '../../lib/common';
import {
  CashFlowRiskLevel,
  MonthEndCashFlowProjection,
  RealRunwayResult,
  RunwayStatus,
  SpendingAnomaly,
} from '../../lib/financial-intelligence';
import { AGlassCard, AText } from './ALibrary';

export interface FinancialIntelligenceCardProps {
  projection: MonthEndCashFlowProjection;
  anomalies: SpendingAnomaly[];
  runway: RealRunwayResult;
  currencySymbol: string;
  hideBalance: boolean;
  onPressDetails?: () => void;
}

const MASKED_AMOUNT = '••••';

function formatAmount(
  amount: number,
  currencySymbol: string,
  hideBalance: boolean,
  showPlusSign = false,
): string {
  if (hideBalance) {
    return MASKED_AMOUNT;
  }

  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const absFormatted = Math.abs(safeAmount).toLocaleString('es-ES', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const symbol = currencySymbol || '$';

  if (safeAmount < 0) {
    return `-${symbol}${absFormatted}`;
  }
  if (showPlusSign && safeAmount > 0) {
    return `+${symbol}${absFormatted}`;
  }
  return `${symbol}${absFormatted}`;
}

function getRiskPalette(
  riskLevel: CashFlowRiskLevel,
  colors: ReturnType<typeof useThemeColors>['colors'],
): { textColor: string; backgroundColor: string; label: string } {
  switch (riskLevel) {
    case 'deficit':
      return {
        textColor: colors.brandDanger,
        backgroundColor: colors.brandDangerLight,
        label: 'Déficit',
      };
    case 'tight':
      return {
        textColor: colors.brandWarning,
        backgroundColor: colors.brandWarningLight,
        label: 'Ajustado',
      };
    case 'healthy':
    default:
      return {
        textColor: colors.brandSuccess,
        backgroundColor: colors.brandSuccessLight,
        label: 'Saludable',
      };
  }
}

function getRunwayPalette(
  status: RunwayStatus,
  colors: ReturnType<typeof useThemeColors>['colors'],
): { textColor: string; backgroundColor: string } {
  switch (status) {
    case 'low':
      return {
        textColor: colors.brandDanger,
        backgroundColor: colors.brandDangerLight,
      };
    case 'moderate':
      return {
        textColor: colors.brandWarning,
        backgroundColor: colors.brandWarningLight,
      };
    case 'strong':
    default:
      return {
        textColor: colors.brandSuccess,
        backgroundColor: colors.brandSuccessLight,
      };
  }
}

function formatRunwayPill(runway: RealRunwayResult): string {
  if (runway.months === null || !Number.isFinite(runway.months)) {
    return 'Pista real: —';
  }
  return `Pista real: ${runway.months.toFixed(1)} meses`;
}

export default function FinancialIntelligenceCard({
  projection,
  anomalies,
  runway,
  currencySymbol,
  hideBalance,
  onPressDetails,
}: FinancialIntelligenceCardProps) {
  const { colors } = useThemeColors();
  const riskPalette = getRiskPalette(projection.riskLevel, colors);
  const runwayPalette = getRunwayPalette(runway.status, colors);
  const topAnomalies = (anomalies || []).slice(0, 3);

  const savingsBadgeText = hideBalance
    ? MASKED_AMOUNT
    : projection.projectedNet < 0
      ? `${riskPalette.label} ${projection.projectedSavingsRate}%`
      : `Ahorro ${projection.projectedSavingsRate}%`;

  const handlePressDetails = () => {
    if (!onPressDetails) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onPressDetails();
  };

  return (
    <AGlassCard
      borderRadius={22}
      intensity={40}
      contentStyle={{ padding: 16 }}
      style={{ marginBottom: 14 }}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 14,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 9,
              backgroundColor: colors.brandSuccessLight,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons
              name="analytics-outline"
              size={15}
              color={colors.brandSuccess}
            />
          </View>
          <AText fontSize={11} bold color={colors.textSecondary}>
            INTELIGENCIA FINANCIERA
          </AText>
        </View>

        {onPressDetails && (
          <TouchableOpacity
            onPress={handlePressDetails}
            hitSlop={{
              top: 10, bottom: 10, left: 10, right: 10,
            }}
            accessibilityRole="button"
            accessibilityLabel="Ver detalles de inteligencia financiera"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
          >
            <AText fontSize={11} bold color={colors.primary}>
              Detalle
            </AText>
            <Ionicons
              name="chevron-forward"
              size={14}
              color={colors.primary}
            />
          </TouchableOpacity>
        )}
      </View>

      {/* Projected Month-End Balance + Savings Rate Badge */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 10,
          marginBottom: 12,
        }}
      >
        <View style={{ flex: 1 }}>
          <AText fontSize={11} color={colors.textSecondary} style={{ marginBottom: 4 }}>
            Balance proyectado fin de mes
          </AText>
          <AText
            fontSize={24}
            bold
            tabular
            color={riskPalette.textColor}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatAmount(projection.projectedNet, currencySymbol, hideBalance, true)}
          </AText>
        </View>

        <View
          style={{
            backgroundColor: riskPalette.backgroundColor,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 10,
            alignSelf: 'flex-start',
          }}
        >
          <AText fontSize={11} bold tabular color={riskPalette.textColor}>
            {savingsBadgeText}
          </AText>
        </View>
      </View>

      {/* Projected Income / Expense Summary + Real Runway Pill */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
          paddingBottom: 12,
          marginBottom: 12,
          borderBottomWidth: 0.5,
          borderColor: colors.listBorderColor,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View>
            <AText fontSize={10} color={colors.textSecondary}>
              Ingresos est.
            </AText>
            <AText fontSize={12} bold tabular color={colors.text}>
              {formatAmount(projection.projectedIncome, currencySymbol, hideBalance)}
            </AText>
          </View>
          <View>
            <AText fontSize={10} color={colors.textSecondary}>
              Gastos est.
            </AText>
            <AText fontSize={12} bold tabular color={colors.text}>
              {formatAmount(projection.projectedExpense, currencySymbol, hideBalance)}
            </AText>
          </View>
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            backgroundColor: runwayPalette.backgroundColor,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 999,
          }}
        >
          <Ionicons
            name="shield-checkmark-outline"
            size={13}
            color={runwayPalette.textColor}
          />
          <AText fontSize={11} bold tabular color={runwayPalette.textColor}>
            {formatRunwayPill(runway)}
          </AText>
        </View>
      </View>

      {/* Unusual Spending Anomalies or Calm Message */}
      {topAnomalies.length === 0 ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: colors.brandSuccessLight,
            paddingHorizontal: 12,
            paddingVertical: 9,
            borderRadius: 12,
          }}
        >
          <Ionicons
            name="checkmark-circle-outline"
            size={16}
            color={colors.brandSuccess}
          />
          <AText fontSize={12} bold color={colors.brandSuccess}>
            Sin gastos inusuales este mes
          </AText>
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          <AText fontSize={10} bold color={colors.textSecondary}>
            GASTOS INUSUALES
          </AText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {topAnomalies.map((anomaly) => {
              const isAlert = anomaly.severity === 'alert';
              const chipBg = isAlert ? colors.brandDangerLight : colors.brandWarningLight;
              const chipText = isAlert ? colors.brandDanger : colors.brandWarning;
              const roundedPercent = Math.round(anomaly.deltaPercent);

              return (
                <View
                  key={anomaly.categoryName}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: chipBg,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 10,
                  }}
                >
                  <Ionicons
                    name={isAlert ? 'alert-circle-outline' : 'trending-up-outline'}
                    size={13}
                    color={chipText}
                  />
                  <AText fontSize={11} bold tabular color={chipText}>
                    {`${anomaly.categoryName} +${roundedPercent}% vs. prom. 3M`}
                  </AText>
                </View>
              );
            })}
          </View>
        </View>
      )}
    </AGlassCard>
  );
}
