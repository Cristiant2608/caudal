import React, { useMemo } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { AccountType } from '../../models/accounts';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import {
  buildCreditCardPaymentSplit,
  CreditCardStatus,
  CreditCardSummary,
  extractCreditCards,
  findDefaultFundingAccount,
} from '../../lib/credit-cards';
import translate from '../../i18n/locale';
import { AGlassCard, AProgressBar, AText } from './ALibrary';

interface CreditCardsHubProps {
  accounts: AccountType[];
}

function getStatusBadge(
  status: CreditCardStatus,
  colors: ReturnType<typeof useThemeColors>['colors'],
): { label: string; textColor: string; backgroundColor: string } {
  switch (status) {
    case 'paid':
      return {
        label: 'Al día',
        textColor: colors.brandSuccess,
        backgroundColor: colors.brandSuccessLight,
      };
    case 'healthy':
      return {
        label: 'Saludable',
        textColor: colors.brandSuccess,
        backgroundColor: colors.brandSuccessLight,
      };
    case 'high':
      return {
        label: 'Uso moderado',
        textColor: colors.brandWarning,
        backgroundColor: colors.brandWarningLight,
      };
    case 'critical':
      return {
        label: 'Alto uso',
        textColor: colors.brandDanger,
        backgroundColor: colors.brandDangerLight,
      };
    default:
      return {
        label: 'Saludable',
        textColor: colors.brandSuccess,
        backgroundColor: colors.brandSuccessLight,
      };
  }
}

function getUtilizationBarColor(
  utilizationPercent: number,
  colors: ReturnType<typeof useThemeColors>['colors'],
): string {
  if (utilizationPercent > 70) {
    return colors.brandDanger;
  }
  if (utilizationPercent >= 30) {
    return colors.brandWarning;
  }
  return colors.brandSuccess;
}

function formatDueCountdown(daysUntilDue: number): string {
  if (daysUntilDue <= 0) {
    return 'Vence hoy';
  }
  if (daysUntilDue === 1) {
    return 'Vence mañana';
  }
  return `Vence en ${daysUntilDue} días`;
}

export default function CreditCardsHub({ accounts }: CreditCardsHubProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const cards = useMemo(() => extractCreditCards(accounts), [accounts]);

  if (cards.length === 0) {
    return null;
  }

  const handlePayCard = (card: CreditCardSummary) => {
    if (card.usedDebt <= 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const fundingAccount = findDefaultFundingAccount(accounts, card.currencyCode);
    const split = buildCreditCardPaymentSplit(card, fundingAccount);

    navigation.dispatch(
      CommonActions.navigate({
        name: 'TransactionCreateScreen',
        params: {
          payload: {
            groupTitle: split.description,
            splits: [split],
          },
        },
      }),
    );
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
          marginBottom: 12,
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
            <MaterialCommunityIcons
              name="credit-card-outline"
              size={15}
              color={colors.brandSuccess}
            />
          </View>
          <AText fontSize={11} bold color={colors.textSecondary}>
            TARJETAS DE CRÉDITO
          </AText>
        </View>

        {isGloballyHidden && (
          <TouchableOpacity
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              toggleReveal();
            }}
            hitSlop={{
              top: 10, bottom: 10, left: 10, right: 10,
            }}
            accessibilityRole="button"
            accessibilityLabel={isRevealed ? translate('privacy_hide_block') : translate('privacy_reveal_block')}
            style={{
              padding: 5,
              borderRadius: 10,
              backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)',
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

      {/* Credit Cards List */}
      {cards.map((card, index) => {
        const badge = getStatusBadge(card.status, colors);
        const barColor = getUtilizationBarColor(card.utilizationPercent, colors);
        const hasDebt = card.usedDebt > 0;
        const isDueSoon = card.daysUntilDue !== null && card.daysUntilDue <= 5 && hasDebt;
        const isLast = index === cards.length - 1;

        return (
          <View
            key={card.id}
            style={{
              paddingTop: index === 0 ? 0 : 14,
              paddingBottom: isLast ? 0 : 14,
              borderBottomWidth: isLast ? 0 : 0.5,
              borderColor: colors.listBorderColor,
            }}
          >
            {/* Card Name + Status Badge */}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                marginBottom: 8,
              }}
            >
              <AText fontSize={15} bold numberOfLines={1} style={{ flex: 1 }}>
                {card.name}
              </AText>
              <View
                style={{
                  backgroundColor: badge.backgroundColor,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 8,
                }}
              >
                <AText fontSize={10} bold color={badge.textColor}>
                  {badge.label}
                </AText>
              </View>
            </View>

            {/* Debt vs Available + Limit */}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                marginBottom: 10,
              }}
            >
              <View>
                <AText fontSize={10} color={colors.textSecondary}>
                  Deuda actual
                </AText>
                <AText
                  fontSize={18}
                  bold
                  tabular
                  color={
                    card.status === 'critical'
                      ? colors.brandDanger
                      : card.status === 'paid'
                        ? colors.brandSuccess
                        : colors.text
                  }
                >
                  {formatAmount(card.currencyCode, card.usedDebt)}
                </AText>
              </View>

              {card.creditLimit > 0 && (
                <View style={{ alignItems: 'flex-end' }}>
                  <AText fontSize={10} color={colors.textSecondary}>
                    Disponible
                  </AText>
                  <AText fontSize={14} bold tabular color={colors.text}>
                    {formatAmount(card.currencyCode, card.availableCredit)}
                  </AText>
                  <AText fontSize={10} tabular color={colors.textSecondary}>
                    {`Cupo ${formatAmount(card.currencyCode, card.creditLimit)}`}
                  </AText>
                </View>
              )}
            </View>

            {/* Utilization Bar */}
            {card.creditLimit > 0 && (
              <View style={{ marginBottom: hasDebt ? 10 : 0 }}>
                <AProgressBar
                  value={card.utilizationPercent}
                  color={barColor}
                />
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: 5,
                  }}
                >
                  <AText fontSize={11} tabular color={colors.textSecondary}>
                    {`${Math.round(card.utilizationPercent)}% utilizado`}
                  </AText>
                  {card.daysUntilDue !== null && (
                    <AText
                      fontSize={11}
                      bold={isDueSoon}
                      tabular
                      color={isDueSoon ? colors.brandWarning : colors.textSecondary}
                    >
                      {formatDueCountdown(card.daysUntilDue)}
                    </AText>
                  )}
                </View>
              </View>
            )}

            {/* Payment Countdown when no credit limit is set */}
            {card.creditLimit <= 0 && card.daysUntilDue !== null && (
              <View style={{ marginBottom: hasDebt ? 10 : 0 }}>
                <AText
                  fontSize={11}
                  bold={isDueSoon}
                  tabular
                  color={isDueSoon ? colors.brandWarning : colors.textSecondary}
                >
                  {formatDueCountdown(card.daysUntilDue)}
                </AText>
              </View>
            )}

            {/* 1-Tap Pay Button */}
            {hasDebt && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Pagar tarjeta ${card.name}`}
                activeOpacity={0.8}
                onPress={() => handlePayCard(card)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: 40,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 12,
                  borderCurve: 'continuous',
                  backgroundColor: colors.primary,
                  gap: 6,
                }}
              >
                <Ionicons
                  name="swap-horizontal-outline"
                  size={15}
                  color={colors.primaryContrast || '#FFFFFF'}
                />
                <AText fontSize={13} bold color={colors.primaryContrast || '#FFFFFF'}>
                  Pagar tarjeta
                </AText>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
    </AGlassCard>
  );
}
