import React from 'react';
import {
  Pressable,
  View,
} from 'react-native';
import { useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import { RootState } from '../../store';
import { AccountType } from '../../models/accounts';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { AGlassCard, ASkeleton, AText } from './ALibrary';
import translate from '../../i18n/locale';

export default function SureLiabilityTracker() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const formatAmount = usePrivateNumberFormat();

  const accounts = useSelector((state: RootState) => state.accounts.accounts);
  const loading = useSelector((state: RootState) => state.loading.effects.accounts?.getAccounts?.loading);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode);

  // Filtrar cuentas de pasivo (Tarjetas de crédito, préstamos, deudas, hipotecas)
  const isDebtOrCard = (acc: AccountType) => {
    const { accountRole: role, type } = acc.attributes;
    return role === 'ccAsset' || role === 'creditCard' || type === 'liability' || type === 'liabilities';
  };

  const getAccountDebt = (acc: AccountType) => {
    if (acc.attributes.accountRole === 'ccAsset') {
      const virtual = parseFloat(acc.attributes.virtualBalance) || 0;
      const current = parseFloat(acc.attributes.currentBalance) || 0;
      return Math.max(0, virtual - current);
    }
    return Math.abs(parseFloat(acc.attributes.currentBalance) || 0);
  };

  const liabilities = accounts.filter(isDebtOrCard);

  if (liabilities.length === 0) {
    return null;
  }

  const totalDebt = liabilities.reduce(
    (sum, acc) => sum + getAccountDebt(acc),
    0,
  );

  const isAllPaid = totalDebt === 0;

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 14 }}>
      <AGlassCard
        borderRadius={24}
        intensity={55}
        contentStyle={{ padding: 18 }}
      >
        {/* Cabecera de Pasivos Sure */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 14,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                backgroundColor: isAllPaid ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                alignItems: 'center',
                justifyContent: 'center',
                marginRight: 8,
              }}
            >
              <Ionicons
                name={isAllPaid ? 'shield-checkmark-outline' : 'card-outline'}
                size={16}
                color={isAllPaid ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
              />
            </View>
            <AText fontSize={14} bold color={colors.text}>
              {translate('sure_liabilities_manager') || 'Gestor de Deudas y Pasivos'}
            </AText>
          </View>

          <ASkeleton loading={loading}>
            <AText
              fontSize={14}
              bold
              color={isAllPaid ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
            >
              {isAllPaid ? 'Al día ($0 COP)' : formatAmount(currentCode || 'USD', totalDebt)}
            </AText>
          </ASkeleton>
        </View>

        {/* Lista de cuentas de pasivo con desglose de utilización y tipo */}
        <View style={{ gap: 10 }}>
          {liabilities.map((acc) => {
            const debtNum = getAccountDebt(acc);
            const isCreditCard = acc.attributes.accountRole === 'creditCard' || acc.attributes.accountRole === 'ccAsset';
            const liabilityType = acc.attributes.liabilityType || (isCreditCard ? 'credit_card' : 'loan');
            const interest = acc.attributes.interest ? `${acc.attributes.interest}%` : null;
            const virtualLimit = parseFloat(acc.attributes.virtualBalance) || 0;
            const isZeroDebt = debtNum === 0;

            return (
              <Pressable
                key={acc.id}
                style={{
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.02)',
                  borderRadius: 14,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.04)',
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <AText fontSize={13} bold color={colors.text} numberOfLines={1}>
                      {acc.attributes.name}
                    </AText>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 3 }}>
                      <View
                        style={{
                          backgroundColor: isZeroDebt
                            ? (isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.12)')
                            : (isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)'),
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                          borderRadius: 6,
                          marginRight: 6,
                        }}
                      >
                        <AText
                          fontSize={10}
                          bold={isZeroDebt}
                          color={isZeroDebt ? (colors.brandSuccess || '#10B981') : colors.textSecondary}
                        >
                          {isZeroDebt ? '0% USO · LIBRE' : liabilityType.replace('_', ' ').toUpperCase()}
                        </AText>
                      </View>
                      {virtualLimit > 0 && (
                        <AText fontSize={10} color={colors.textSecondary}>
                          {`Cupo: ${formatAmount(acc.attributes.currencyCode || currentCode || 'USD', virtualLimit)}`}
                        </AText>
                      )}
                      {interest && (
                        <AText fontSize={10} color={colors.textSecondary}>
                          {` · Tasa: ${interest}`}
                        </AText>
                      )}
                    </View>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    <AText
                      fontSize={14}
                      bold
                      color={isZeroDebt ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
                    >
                      {formatAmount(acc.attributes.currencyCode || currentCode || 'USD', debtNum)}
                    </AText>
                    {acc.attributes.monthlyPaymentDate && (
                      <AText fontSize={10} color={colors.textSecondary} style={{ marginTop: 2 }}>
                        {`Corte: día ${new Date(acc.attributes.monthlyPaymentDate).getDate()}`}
                      </AText>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      </AGlassCard>
    </View>
  );
}
