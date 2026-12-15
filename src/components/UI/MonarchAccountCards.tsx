import React, { useState } from 'react';
import {
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { CommonActions, useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { AGlassCard, ASkeleton, AText } from './ALibrary';
import MiniSparkline from './MiniSparkline';
import translate from '../../i18n/locale';
import { AccountType } from '../../models/accounts';
import { getAccountDisplayBalance } from '../../lib/account-balance';

interface MonarchAccountCardsProps {
  accounts: AccountType[];
  useCreditCardRunningBalance?: boolean;
  loading?: boolean;
  onSelectAccount?: (account: AccountType) => void;
}

export default function MonarchAccountCards({
  accounts,
  useCreditCardRunningBalance = false,
  loading,
  onSelectAccount,
}: MonarchAccountCardsProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const dispatch = useDispatch<RootDispatch>();
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const accountSparklines = useSelector((state: RootState) => state.firefly.accountSparklines || {});
  const hiddenIds = useSelector((state: RootState) => state.configuration.hiddenDashboardAccountIds || []);
  const [editMode, setEditMode] = useState(false);

  const isDebtOrLiabilityAccount = (a: AccountType) => {
    const role = a.attributes?.accountRole;
    const type = a.attributes?.type?.toLowerCase();
    const name = a.attributes?.name?.toLowerCase() || '';
    return (
      role === 'ccAsset'
      || type === 'liabilities'
      || type === 'liability'
      || name.includes('tarjeta de crédito')
      || name.includes('tarjeta de credito')
      || name.includes('mastercard')
    );
  };

  const visibleAccounts = editMode
    ? accounts
    : accounts.filter((a) => !hiddenIds.includes(a.id));

  const cashAccounts = visibleAccounts.filter(
    (a) => !isDebtOrLiabilityAccount(a) && (
      a.attributes.accountRole === 'defaultAsset'
      || a.attributes.accountRole === 'sharedAsset'
      || a.attributes.accountRole === 'cashWalletAsset'
    ),
  );
  const creditCardsAndLiabilities = visibleAccounts.filter(isDebtOrLiabilityAccount);
  const savingsAccounts = visibleAccounts.filter(
    (a) => !isDebtOrLiabilityAccount(a) && a.attributes.accountRole === 'savingAsset',
  );
  const otherAccounts = visibleAccounts.filter(
    (a) => !isDebtOrLiabilityAccount(a)
      && !cashAccounts.includes(a)
      && !savingsAccounts.includes(a),
  );

  const groups = [
    {
      key: 'cash', title: 'Cuentas y Efectivo', icon: 'bank-outline', list: cashAccounts,
    },
    {
      key: 'credit', title: 'Tarjetas de Crédito y Deudas', icon: 'credit-card-outline', list: creditCardsAndLiabilities,
    },
    {
      key: 'savings', title: 'Ahorros', icon: 'piggy-bank-outline', list: savingsAccounts,
    },
    {
      key: 'other', title: 'Otras Cuentas', icon: 'wallet-outline', list: otherAccounts,
    },
  ].filter((g) => g.list.length > 0);

  if (groups.length === 0 && !loading && !editMode) {
    return null;
  }

  const handlePressAccount = (account: AccountType) => {
    if (editMode) {
      Haptics.selectionAsync().catch();
      dispatch.configuration.toggleHiddenDashboardAccountId(account.id);
      return;
    }

    if (onSelectAccount) {
      onSelectAccount(account);
      return;
    }

    navigation.dispatch(
      CommonActions.navigate(translate('navigation_transactions_tab'), {
        screen: 'TransactionsScreen',
        merge: true,
        params: {
          id: account.id,
          transactionSearch: `account_contains:"${account.attributes.name}"`,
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <AText fontSize={18} bold>
            {translate('home_accounts') || 'Cuentas'}
          </AText>
          {hiddenIds.length > 0 && !editMode && (
            <AText fontSize={11} color={colors.textSecondary}>
              {translate('accounts_hidden_count', { count: hiddenIds.length })}
            </AText>
          )}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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
                size={15}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync().catch();
              setEditMode((prev) => !prev);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 9,
              paddingVertical: 5,
              borderRadius: 12,
              backgroundColor: editMode
                ? 'rgba(99, 102, 241, 0.22)'
                : (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)'),
              gap: 4,
            }}
          >
            <Ionicons
              name={editMode ? 'checkmark' : 'pencil-outline'}
              size={13}
              color={editMode ? '#6366F1' : colors.textSecondary}
            />
            <AText fontSize={11} bold={editMode} color={editMode ? '#6366F1' : colors.textSecondary}>
              {editMode ? translate('accounts_done') : translate('accounts_edit')}
            </AText>
          </TouchableOpacity>
        </View>
      </View>

      <View style={{ gap: 14 }}>
        {groups.map((group) => (
          <AGlassCard
            key={group.key}
            borderRadius={22}
            intensity={50}
            contentStyle={{ padding: 14 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 8,
                  backgroundColor: colors.brandNeutralLight,
                  justifyContent: 'center',
                  alignItems: 'center',
                  marginRight: 8,
                }}
              >
                <MaterialCommunityIcons
                  name={group.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']}
                  size={16}
                  color={colors.textSecondary}
                />
              </View>
              <AText fontSize={13} bold color={colors.textSecondary}>
                {group.title.toUpperCase()}
              </AText>
            </View>

            <View style={{ gap: 8 }}>
              {group.list.map((account, index) => {
                const balance = getAccountDisplayBalance(account, useCreditCardRunningBalance);
                const currency = account.attributes.currencyCode || 'COP';
                const isDebtOrLiability = isDebtOrLiabilityAccount(account);
                const isHidden = hiddenIds.includes(account.id);

                // Lee cupo real desde Firefly III (virtual_balance / opening_balance) sin hardcodes
                const virtualLimit = parseFloat(account.attributes.virtualBalance || account.attributes.openingBalance || '0');

                const rawBalance = parseFloat(account.attributes.currentBalance || '0');
                const debt = isDebtOrLiability
                  ? (account.attributes.accountRole === 'ccAsset' && useCreditCardRunningBalance
                    ? Math.abs(balance)
                    : virtualLimit > 0 && account.attributes.accountRole === 'ccAsset'
                      ? Math.max(0, virtualLimit - rawBalance)
                      : Math.abs(parseFloat(account.attributes.currentDebt || String(rawBalance) || '0')))
                  : balance;

                const creditUtilization = isDebtOrLiability && virtualLimit > 0
                  ? Math.min(100, Math.round((debt / virtualLimit) * 100))
                  : 0;

                const isModerateRisk = isDebtOrLiability && virtualLimit > 0 && creditUtilization > 30 && creditUtilization <= 60;
                const isHighRisk = isDebtOrLiability && (virtualLimit > 0 ? creditUtilization > 60 : debt > 0);

                const healthColor = isHighRisk
                  ? colors.brandDanger
                  : isModerateRisk
                    ? colors.brandWarning
                    : colors.brandSuccess;

                const healthBgColor = isHighRisk
                  ? (colors.brandDangerLight || 'rgba(239, 68, 68, 0.15)')
                  : isModerateRisk
                    ? (colors.brandWarningLight || 'rgba(234, 179, 8, 0.15)')
                    : (colors.brandSuccessLight || 'rgba(34, 197, 94, 0.15)');

                const healthText = virtualLimit > 0
                  ? (creditUtilization <= 30
                    ? '• Cupo saludable'
                    : creditUtilization <= 60
                      ? '• Uso moderado'
                      : '• Alto uso')
                  : (debt === 0 ? '• Al día' : '• Deuda activa');

                const sparkKey = String(account.attributes.name || '').trim().toLowerCase();
                const spark = accountSparklines[sparkKey];
                const balanceDiff = parseFloat(account.attributes.balanceDifference || '0') || spark?.deltaAmount || 0;
                const sparkPositive = balanceDiff >= 0;

                const hasBottomBorder = index < group.list.length - 1;

                return (
                  <TouchableOpacity
                    key={account.id}
                    onPress={() => handlePressAccount(account)}
                    activeOpacity={0.7}
                    style={{
                      paddingVertical: 8,
                      borderBottomWidth: hasBottomBorder ? 0.5 : 0,
                      borderColor: colors.listBorderColor,
                      opacity: isHidden ? 0.45 : 1,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      {editMode && (
                        <Ionicons
                          name={isHidden ? 'eye-off-outline' : 'eye-outline'}
                          size={18}
                          color={isHidden ? colors.textSecondary : '#6366F1'}
                          style={{ marginRight: 10 }}
                        />
                      )}

                      <View style={{ flex: 1, marginRight: 8 }}>
                        <AText fontSize={14} bold numberOfLines={1}>
                          {account.attributes.name}
                        </AText>
                        {isDebtOrLiability && virtualLimit > 0 ? (
                          <AText fontSize={11} color={colors.textSecondary}>
                            {`Cupo: ${formatAmount(currency, virtualLimit)}`}
                          </AText>
                        ) : !isDebtOrLiability && balanceDiff !== 0 ? (
                          <AText
                            fontSize={10}
                            color={sparkPositive ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
                          >
                            {`${sparkPositive ? '+' : ''}${formatAmount(currency, balanceDiff)}`}
                          </AText>
                        ) : null}
                      </View>

                      {!editMode && !isDebtOrLiability && spark && spark.points.length >= 2 && (
                        <View style={{ marginRight: 10 }}>
                          <MiniSparkline
                            points={spark.points}
                            width={54}
                            height={22}
                            color={sparkPositive ? (colors.brandSuccess || '#10B981') : (colors.brandDanger || '#EF4444')}
                            strokeWidth={1.6}
                            idSuffix={`acc_${account.id}`}
                          />
                        </View>
                      )}

                      <View style={{ alignItems: 'flex-end' }}>
                        <ASkeleton loading={loading}>
                          <AText
                            fontSize={15}
                            bold
                            color={isDebtOrLiability && debt > 0
                              ? (creditUtilization > 60 ? colors.brandDanger : (creditUtilization > 30 ? colors.brandWarning : colors.text))
                              : colors.text}
                          >
                            {formatAmount(currency, isDebtOrLiability ? debt : balance)}
                          </AText>
                        </ASkeleton>
                        {isDebtOrLiability && (
                          <AText fontSize={10} color={colors.textSecondary}>
                            {debt > 0 ? 'Saldo pendiente' : 'Al día'}
                          </AText>
                        )}
                      </View>
                    </View>

                    {isDebtOrLiability && (
                      <View style={{ marginTop: 8 }}>
                        {virtualLimit > 0 ? (
                          <>
                            <View
                              style={{
                                height: 5,
                                borderRadius: 2.5,
                                backgroundColor: colors.brandNeutralLight,
                                overflow: 'hidden',
                              }}
                            >
                              <View
                                style={{
                                  width: `${Math.max(3, creditUtilization)}%`,
                                  height: 5,
                                  backgroundColor: healthColor,
                                  borderRadius: 2.5,
                                }}
                              />
                            </View>
                            <View style={{
                              flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4,
                            }}
                            >
                              <AText fontSize={10} color={colors.textSecondary}>
                                {`${creditUtilization}% utilizado`}
                              </AText>
                              <View
                                style={{
                                  backgroundColor: healthBgColor,
                                  paddingHorizontal: 6,
                                  paddingVertical: 2,
                                  borderRadius: 4,
                                }}
                              >
                                <AText fontSize={9} bold color={healthColor}>
                                  {healthText}
                                </AText>
                              </View>
                            </View>
                          </>
                        ) : (
                          <View style={{
                            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2,
                          }}
                          >
                            <AText fontSize={10} color={colors.textSecondary}>
                              {debt > 0 ? `Deuda: ${formatAmount(currency, debt)}` : 'Sin saldo pendiente'}
                            </AText>
                            <View
                              style={{
                                backgroundColor: healthBgColor,
                                paddingHorizontal: 6,
                                paddingVertical: 2,
                                borderRadius: 4,
                              }}
                            >
                              <AText fontSize={9} bold color={healthColor}>
                                {healthText}
                              </AText>
                            </View>
                          </View>
                        )}
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </AGlassCard>
        ))}
      </View>
    </View>
  );
}
