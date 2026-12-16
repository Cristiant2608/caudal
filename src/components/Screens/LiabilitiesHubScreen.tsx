import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment/moment';

import { RootDispatch, RootState } from '../../store';
import { AccountType } from '../../models/accounts';
import { TransactionType } from '../../models/transactions';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { maskDescriptionForPrivacy } from '../../lib/whisper-analytics';
import {
  buildCreditCardPaymentSplit,
  CreditCardSummary,
  extractCreditCards,
  findDefaultFundingAccount,
} from '../../lib/credit-cards';
import {
  buildLiabilityPaymentPrefill,
  classifyUtilization,
  computePaymentCountdown,
  extractInstallmentItems,
  formatInterestPeriodLabel,
  InstallmentItem,
  LiabilityAccountSummary,
  NormalizedLiabilityType,
  parseLiabilityAccounts,
  PaymentCountdownUrgency,
  summarizeInstallmentsByCurrency,
  summarizeLiabilitiesByCurrency,
  UtilizationTier,
} from '../../lib/liabilities-installments';
import translate from '../../i18n/locale';
import { AGlassCard, AProgressBar, AText } from '../UI/ALibrary';

type HubTab = 'cards' | 'liabilities';

const INSTALLMENT_LOOKBACK_DAYS = 60;

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 64,
  },
  segmentedContainer: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    marginBottom: 16,
    gap: 4,
  },
  segmentedTab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  rowStart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  currencyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  currencyCard: {
    flexGrow: 1,
    minWidth: '45%',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    gap: 6,
  },
  emptyState: {
    paddingVertical: 26,
    alignItems: 'center',
    gap: 8,
  },
});

function formatCountdownLabel(daysUntilPayment: number): string {
  if (daysUntilPayment <= 0) {
    return 'Corte/pago hoy';
  }
  if (daysUntilPayment === 1) {
    return 'Corte/pago mañana';
  }
  return `Corte/pago en ${daysUntilPayment} días`;
}

function getCountdownBadgeColors(
  urgency: PaymentCountdownUrgency,
  colors: ReturnType<typeof useThemeColors>['colors'],
  isDark: boolean,
): { textColor: string; backgroundColor: string } {
  if (urgency === 'due_soon') {
    return {
      textColor: colors.brandDanger,
      backgroundColor: colors.brandDangerLight,
    };
  }
  if (urgency === 'upcoming') {
    return {
      textColor: colors.brandWarning,
      backgroundColor: colors.brandWarningLight,
    };
  }
  return {
    textColor: colors.textSecondary,
    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
  };
}

function getUtilizationColors(
  tier: UtilizationTier,
  colors: ReturnType<typeof useThemeColors>['colors'],
): { textColor: string; backgroundColor: string; barColor: string } {
  if (tier === 'high') {
    return {
      textColor: colors.brandDanger,
      backgroundColor: colors.brandDangerLight,
      barColor: colors.brandDanger,
    };
  }
  if (tier === 'elevated') {
    return {
      textColor: colors.brandWarning,
      backgroundColor: colors.brandWarningLight,
      barColor: colors.brandWarning,
    };
  }
  return {
    textColor: colors.brandSuccess,
    backgroundColor: colors.brandSuccessLight,
    barColor: colors.brandSuccess,
  };
}

function getLiabilityTypeLabel(liabilityType: NormalizedLiabilityType): string {
  switch (liabilityType) {
    case 'mortgage':
      return 'Hipoteca';
    case 'loan':
      return 'Préstamo';
    default:
      return 'Deuda';
  }
}

export default function LiabilitiesHubScreen() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const dispatch = useDispatch<RootDispatch>();

  const storeAccounts = useSelector((state: RootState) => state.accounts.accounts);
  const hideTransactionDescriptions = useSelector(
    (state: RootState) => state.configuration.hideTransactionDescriptions ?? false,
  );

  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    effectiveHidden,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const [activeTab, setActiveTab] = useState<HubTab>('cards');
  const [assetAccounts, setAssetAccounts] = useState<AccountType[]>([]);
  const [liabilityAccounts, setLiabilityAccounts] = useState<LiabilityAccountSummary[]>([]);
  const [installments, setInstallments] = useState<InstallmentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const displayLabel = useCallback(
    (rawText: string) => {
      if (effectiveHidden && hideTransactionDescriptions) {
        return maskDescriptionForPrivacy(rawText);
      }
      return rawText;
    },
    [effectiveHidden, hideTransactionDescriptions],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const start = moment().subtract(INSTALLMENT_LOOKBACK_DAYS, 'days').format('YYYY-MM-DD');
      const end = moment().format('YYYY-MM-DD');

      const [assetsResult, liabilitiesResult, transactionsResult] = await Promise.allSettled([
        dispatch.configuration.apiFetch({
          url: '/api/v1/accounts?type=asset&limit=100',
        }) as Promise<{ data?: AccountType[] }>,
        dispatch.configuration.apiFetch({
          url: '/api/v1/accounts?type=liabilities&limit=100',
        }) as Promise<{ data?: AccountType[] }>,
        dispatch.configuration.apiFetch({
          url: `/api/v1/transactions?start=${start}&end=${end}&limit=100&type=withdrawal`,
        }) as Promise<{ data?: TransactionType[] }>,
      ]);

      if (assetsResult.status === 'fulfilled' && Array.isArray(assetsResult.value?.data)) {
        setAssetAccounts(assetsResult.value.data);
      }

      if (liabilitiesResult.status === 'fulfilled' && Array.isArray(liabilitiesResult.value?.data)) {
        setLiabilityAccounts(parseLiabilityAccounts(liabilitiesResult.value.data));
      }

      if (transactionsResult.status === 'fulfilled' && Array.isArray(transactionsResult.value?.data)) {
        setInstallments(extractInstallmentItems(transactionsResult.value.data));
      }

      if (
        assetsResult.status === 'rejected'
        && liabilitiesResult.status === 'rejected'
        && transactionsResult.status === 'rejected'
      ) {
        Alert.alert('Error', translate('api_error_connection'));
      }
    } catch {
      Alert.alert('Error', translate('api_error_connection'));
    } finally {
      setLoading(false);
    }
  }, [dispatch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const effectiveAssetAccounts = useMemo(
    () => (assetAccounts.length > 0 ? assetAccounts : storeAccounts),
    [assetAccounts, storeAccounts],
  );

  const creditCards = useMemo(
    () => extractCreditCards(effectiveAssetAccounts),
    [effectiveAssetAccounts],
  );

  const activeInstallments = useMemo(
    () => installments.filter((item) => item.remainingInstallments > 0),
    [installments],
  );

  const installmentsByCurrency = useMemo(
    () => summarizeInstallmentsByCurrency(activeInstallments),
    [activeInstallments],
  );

  const activeLiabilities = useMemo(
    () => liabilityAccounts.filter((item) => item.active),
    [liabilityAccounts],
  );

  const liabilitiesByCurrency = useMemo(
    () => summarizeLiabilitiesByCurrency(activeLiabilities),
    [activeLiabilities],
  );

  const handleSelectTab = (tab: HubTab) => {
    if (tab === activeTab) return;
    Haptics.selectionAsync().catch(() => {});
    setActiveTab(tab);
  };

  const handlePayCard = (card: CreditCardSummary) => {
    if (card.usedDebt <= 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const fundingAccount = findDefaultFundingAccount(effectiveAssetAccounts, card.currencyCode);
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

  const handlePayLiability = (liability: LiabilityAccountSummary) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const sourceAccount = findDefaultFundingAccount(effectiveAssetAccounts, liability.currencyCode);
    const params = buildLiabilityPaymentPrefill({
      liabilityAccount: liability,
      sourceAccount,
    });

    navigation.dispatch(
      CommonActions.navigate({
        name: 'TransactionCreateScreen',
        params,
      }),
    );
  };

  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const segmentedBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)';
  const segmentedBorder = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)';
  const activeTabBg = isDark ? 'rgba(16, 185, 129, 0.20)' : colors.tileBackgroundColor;

  const renderPrivacyToggle = () => {
    if (!isGloballyHidden) return null;
    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={
          isRevealed ? translate('privacy_hide_block') : translate('privacy_reveal_block')
        }
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          toggleReveal();
        }}
        hitSlop={{
          top: 10, bottom: 10, left: 10, right: 10,
        }}
        style={{
          padding: 6,
          borderRadius: 10,
          backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)',
        }}
      >
        <Ionicons
          name={isRevealed ? 'eye-outline' : 'eye-off-outline'}
          size={16}
          color={colors.textSecondary}
        />
      </TouchableOpacity>
    );
  };

  const renderCardsAndInstallmentsTab = () => (
    <>
      {/* Credit Cards Section */}
      <AGlassCard
        borderRadius={22}
        intensity={40}
        style={{ marginBottom: 16 }}
        contentStyle={{ padding: 16 }}
      >
        <View style={[styles.rowBetween, { marginBottom: 12 }]}>
          <View style={styles.rowStart}>
            <View style={[styles.iconBadge, { backgroundColor: colors.brandSuccessLight }]}>
              <MaterialCommunityIcons
                name="credit-card-outline"
                size={16}
                color={colors.brandSuccess}
              />
            </View>
            <View>
              <AText fontSize={11} bold color={colors.textSecondary}>
                TARJETAS DE CRÉDITO
              </AText>
              <AText fontSize={13} bold tabular color={colors.text}>
                {`${creditCards.length} ${creditCards.length === 1 ? 'tarjeta activa' : 'tarjetas activas'}`}
              </AText>
            </View>
          </View>
          {renderPrivacyToggle()}
        </View>

        {loading && creditCards.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : creditCards.length === 0 ? (
          <View style={styles.emptyState}>
            <MaterialCommunityIcons
              name="credit-card-off-outline"
              size={30}
              color={colors.textSecondary}
            />
            <AText fontSize={14} bold color={colors.text}>
              Sin tarjetas de crédito
            </AText>
            <AText
              fontSize={12}
              color={colors.textSecondary}
              style={{ textAlign: 'center', maxWidth: 260 }}
            >
              Configura tus cuentas con rol de tarjeta de crédito en Firefly III para ver cupo,
              fecha de corte/pago y uso aquí.
            </AText>
          </View>
        ) : (
          creditCards.map((card, index) => {
            const isLast = index === creditCards.length - 1;
            const hasDebt = card.usedDebt > 0;
            const util = classifyUtilization(card.utilizationPercent);
            const utilColors = getUtilizationColors(util.tier, colors);
            const countdown = computePaymentCountdown(card.monthlyPaymentDate);
            const countdownColors = getCountdownBadgeColors(countdown.urgency, colors, isDark);

            return (
              <View
                key={card.id}
                style={{
                  paddingTop: index === 0 ? 4 : 14,
                  paddingBottom: isLast ? 0 : 14,
                  borderBottomWidth: isLast ? 0 : 0.5,
                  borderColor: colors.listBorderColor,
                }}
              >
                <View style={[styles.rowBetween, { marginBottom: 8 }]}>
                  <AText fontSize={15} bold numberOfLines={1} style={{ flex: 1 }}>
                    {displayLabel(card.name)}
                  </AText>
                  <View style={[styles.pill, { backgroundColor: utilColors.backgroundColor }]}>
                    <AText fontSize={10} bold color={utilColors.textColor}>
                      {hasDebt ? util.label : 'Al día'}
                    </AText>
                  </View>
                </View>

                {countdown.daysUntilPayment !== null && (
                  <View style={{ flexDirection: 'row', marginBottom: 10 }}>
                    <View
                      style={[
                        styles.pill,
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                          backgroundColor: countdownColors.backgroundColor,
                        },
                      ]}
                    >
                      <Ionicons
                        name="calendar-outline"
                        size={12}
                        color={countdownColors.textColor}
                      />
                      <AText fontSize={11} bold tabular color={countdownColors.textColor}>
                        {formatCountdownLabel(countdown.daysUntilPayment)}
                      </AText>
                    </View>
                  </View>
                )}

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
                        util.tier === 'high' && hasDebt
                          ? colors.brandDanger
                          : !hasDebt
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

                {card.creditLimit > 0 && (
                  <View style={{ marginBottom: hasDebt ? 12 : 0 }}>
                    <AProgressBar value={card.utilizationPercent} color={utilColors.barColor} />
                    <View style={[styles.rowBetween, { marginTop: 5 }]}>
                      <AText fontSize={11} tabular color={colors.textSecondary}>
                        {`${Math.round(card.utilizationPercent)}% utilizado`}
                      </AText>
                      <AText fontSize={11} color={colors.textSecondary}>
                        {card.currencyCode}
                      </AText>
                    </View>
                  </View>
                )}

                {hasDebt && (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Pagar tarjeta ${card.name}`}
                    activeOpacity={0.8}
                    onPress={() => handlePayCard(card)}
                    style={[styles.actionButton, { backgroundColor: colors.primary }]}
                  >
                    <Ionicons name="swap-horizontal-outline" size={15} color={primaryContrast} />
                    <AText fontSize={13} bold color={primaryContrast}>
                      Pagar tarjeta
                    </AText>
                  </TouchableOpacity>
                )}
              </View>
            );
          })
        )}
      </AGlassCard>

      {/* Active Installments Section */}
      <AGlassCard
        borderRadius={22}
        intensity={35}
        contentStyle={{ padding: 16 }}
      >
        <View style={[styles.rowBetween, { marginBottom: 12 }]}>
          <View style={styles.rowStart}>
            <View style={[styles.iconBadge, { backgroundColor: colors.brandSuccessLight }]}>
              <Ionicons name="layers-outline" size={16} color={colors.brandSuccess} />
            </View>
            <View>
              <AText fontSize={11} bold color={colors.textSecondary}>
                CUOTAS ACTIVAS
              </AText>
              <AText fontSize={13} bold tabular color={colors.text}>
                {`${activeInstallments.length} ${activeInstallments.length === 1 ? 'compra diferida' : 'compras diferidas'}`}
              </AText>
            </View>
          </View>
        </View>

        {installmentsByCurrency.length > 0 && (
          <View style={[styles.currencyGrid, { marginBottom: 14 }]}>
            {installmentsByCurrency.map((entry) => (
              <View
                key={entry.currencyCode}
                style={[styles.currencyCard, { backgroundColor: colors.surfaceElevated }]}
              >
                <AText fontSize={10} bold color={colors.textSecondary}>
                  {`${entry.currencyCode} · COMPROMISO MENSUAL`}
                </AText>
                <AText fontSize={17} bold tabular color={colors.text} style={{ marginTop: 3 }}>
                  {formatAmount(entry.currencyCode, entry.monthlyTotal)}
                </AText>
                <AText fontSize={10} tabular color={colors.textSecondary} style={{ marginTop: 2 }}>
                  {`Saldo pendiente: ${formatAmount(entry.currencyCode, entry.remainingTotal)}`}
                </AText>
              </View>
            ))}
          </View>
        )}

        {loading && activeInstallments.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : activeInstallments.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="checkmark-done-circle-outline" size={30} color={colors.brandSuccess} />
            <AText fontSize={14} bold color={colors.text}>
              Sin cuotas activas
            </AText>
            <AText
              fontSize={12}
              color={colors.textSecondary}
              style={{ textAlign: 'center', maxWidth: 270 }}
            >
              Etiqueta o anota tus compras diferidas como &quot;cuota 3/12&quot; o &quot;cuotas:3/12&quot;
              para seguir tu avance mensual aquí.
            </AText>
          </View>
        ) : (
          activeInstallments.map((item, index) => {
            const isLast = index === activeInstallments.length - 1;
            const progressPercent = item.totalInstallments > 0
              ? Math.min(100, (item.currentInstallment / item.totalInstallments) * 100)
              : 0;

            return (
              <View
                key={item.id}
                style={{
                  paddingTop: index === 0 ? 4 : 14,
                  paddingBottom: isLast ? 0 : 14,
                  borderBottomWidth: isLast ? 0 : 0.5,
                  borderColor: colors.listBorderColor,
                }}
              >
                <View style={[styles.rowBetween, { marginBottom: 6 }]}>
                  <View style={{ flex: 1 }}>
                    <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                      {displayLabel(item.description)}
                    </AText>
                    {Boolean(item.accountName) && (
                      <AText fontSize={11} color={colors.textSecondary} numberOfLines={1}>
                        {displayLabel(item.accountName)}
                      </AText>
                    )}
                  </View>

                  <View
                    style={[
                      styles.pill,
                      { backgroundColor: colors.brandSuccessLight },
                    ]}
                  >
                    <AText fontSize={11} bold tabular color={colors.brandSuccess}>
                      {`${item.currentInstallment}/${item.totalInstallments}`}
                    </AText>
                  </View>
                </View>

                <AProgressBar value={progressPercent} color={colors.brandSuccess} />

                <View style={[styles.rowBetween, { marginTop: 6 }]}>
                  <AText fontSize={12} bold tabular color={colors.text}>
                    {`${formatAmount(item.currencyCode, item.monthlyAmount)}/mes`}
                  </AText>
                  <AText fontSize={11} tabular color={colors.textSecondary}>
                    {`Faltan ${item.remainingInstallments} · ${formatAmount(item.currencyCode, item.remainingTotal)}`}
                  </AText>
                </View>
              </View>
            );
          })
        )}
      </AGlassCard>
    </>
  );

  const renderLiabilitiesTab = () => (
    <>
      {/* Multi-currency Total Debt Summary */}
      <AGlassCard
        borderRadius={22}
        intensity={40}
        style={{ marginBottom: 16 }}
        contentStyle={{ padding: 16 }}
      >
        <View style={[styles.rowBetween, { marginBottom: 12 }]}>
          <View style={styles.rowStart}>
            <View style={[styles.iconBadge, { backgroundColor: colors.brandDangerLight }]}>
              <Ionicons name="trending-down-outline" size={16} color={colors.brandDanger} />
            </View>
            <View>
              <AText fontSize={11} bold color={colors.textSecondary}>
                DEUDA TOTAL ACTIVA
              </AText>
              <AText fontSize={13} bold tabular color={colors.text}>
                {`${activeLiabilities.length} ${activeLiabilities.length === 1 ? 'pasivo activo' : 'pasivos activos'}`}
              </AText>
            </View>
          </View>
          {renderPrivacyToggle()}
        </View>

        {liabilitiesByCurrency.length === 0 ? (
          <View
            style={{
              backgroundColor: colors.surfaceElevated,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <AText fontSize={12} color={colors.textSecondary}>
              Sin deudas ni préstamos activos registrados.
            </AText>
          </View>
        ) : (
          <View style={styles.currencyGrid}>
            {liabilitiesByCurrency.map((entry) => (
              <View
                key={entry.currencyCode}
                style={[styles.currencyCard, { backgroundColor: colors.surfaceElevated }]}
              >
                <AText fontSize={10} bold color={colors.textSecondary}>
                  {`${entry.currencyCode} · ${entry.count} ${entry.count === 1 ? 'cuenta' : 'cuentas'}`}
                </AText>
                <AText fontSize={18} bold tabular color={colors.text} style={{ marginTop: 3 }}>
                  {formatAmount(entry.currencyCode, entry.totalDebt)}
                </AText>
              </View>
            ))}
          </View>
        )}
      </AGlassCard>

      {/* Active Liabilities List */}
      <AGlassCard
        borderRadius={22}
        intensity={35}
        contentStyle={{ padding: 16 }}
      >
        <View style={[styles.rowBetween, { marginBottom: 10 }]}>
          <AText fontSize={11} bold color={colors.textSecondary}>
            PRÉSTAMOS, DEUDAS E HIPOTECAS
          </AText>
          <AText fontSize={11} tabular color={colors.textSecondary}>
            {`${activeLiabilities.length} ${activeLiabilities.length === 1 ? 'activo' : 'activos'}`}
          </AText>
        </View>

        {loading && activeLiabilities.length === 0 ? (
          <View style={{ paddingVertical: 24, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.primary} />
          </View>
        ) : activeLiabilities.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="shield-checkmark-outline" size={32} color={colors.brandSuccess} />
            <AText fontSize={14} bold color={colors.text}>
              Libre de préstamos
            </AText>
            <AText
              fontSize={12}
              color={colors.textSecondary}
              style={{ textAlign: 'center', maxWidth: 260 }}
            >
              Cuando registres préstamos, deudas o hipotecas en Firefly III aparecerán aquí con su
              tasa de interés y acceso rápido para abonar.
            </AText>
          </View>
        ) : (
          activeLiabilities.map((liability, index) => {
            const isLast = index === activeLiabilities.length - 1;
            const periodLabel = formatInterestPeriodLabel(liability.interestPeriod);

            return (
              <View
                key={liability.id}
                style={{
                  paddingTop: index === 0 ? 4 : 14,
                  paddingBottom: isLast ? 0 : 14,
                  borderBottomWidth: isLast ? 0 : 0.5,
                  borderColor: colors.listBorderColor,
                }}
              >
                <View style={[styles.rowBetween, { marginBottom: 6 }]}>
                  <AText fontSize={15} bold color={colors.text} numberOfLines={1} style={{ flex: 1 }}>
                    {displayLabel(liability.name)}
                  </AText>

                  <View
                    style={[
                      styles.pill,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255,255,255,0.08)'
                          : 'rgba(15,23,42,0.06)',
                      },
                    ]}
                  >
                    <AText fontSize={10} bold color={colors.textSecondary}>
                      {getLiabilityTypeLabel(liability.liabilityType)}
                    </AText>
                  </View>
                </View>

                <View style={[styles.rowBetween, { marginBottom: 12 }]}>
                  <View>
                    <AText fontSize={10} color={colors.textSecondary}>
                      Saldo pendiente
                    </AText>
                    <AText fontSize={18} bold tabular color={colors.text}>
                      {formatAmount(liability.currencyCode, liability.currentDebt)}
                    </AText>
                  </View>

                  {liability.interest > 0 && (
                    <View
                      style={[
                        styles.pill,
                        { backgroundColor: colors.brandWarningLight },
                      ]}
                    >
                      <AText fontSize={11} bold tabular color={colors.brandWarning}>
                        {`${liability.interest}% ${periodLabel}`}
                      </AText>
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Registrar abono para ${liability.name}`}
                  activeOpacity={0.8}
                  onPress={() => handlePayLiability(liability)}
                  style={[styles.actionButton, { backgroundColor: colors.primary }]}
                >
                  <Ionicons name="cash-outline" size={15} color={primaryContrast} />
                  <AText fontSize={13} bold color={primaryContrast}>
                    Registrar abono
                  </AText>
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </AGlassCard>
    </>
  );

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={[styles.screen, { backgroundColor: colors.backgroundColor }]}
      contentContainerStyle={styles.content}
      refreshControl={(
        <RefreshControl
          refreshing={loading}
          onRefresh={loadData}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      )}
    >
      {/* Segmented Control */}
      <View
        style={[
          styles.segmentedContainer,
          {
            backgroundColor: segmentedBg,
            borderColor: segmentedBorder,
          },
        ]}
      >
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'cards' }}
          onPress={() => handleSelectTab('cards')}
          style={[
            styles.segmentedTab,
            activeTab === 'cards' && { backgroundColor: activeTabBg },
          ]}
        >
          <AText
            fontSize={13}
            bold={activeTab === 'cards'}
            color={activeTab === 'cards' ? colors.brandSuccess : colors.textSecondary}
            numberOfLines={1}
          >
            Tarjetas y Cuotas
          </AText>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'liabilities' }}
          onPress={() => handleSelectTab('liabilities')}
          style={[
            styles.segmentedTab,
            activeTab === 'liabilities' && { backgroundColor: activeTabBg },
          ]}
        >
          <AText
            fontSize={13}
            bold={activeTab === 'liabilities'}
            color={activeTab === 'liabilities' ? colors.brandSuccess : colors.textSecondary}
            numberOfLines={1}
          >
            Deudas y Préstamos
          </AText>
        </Pressable>
      </View>

      {activeTab === 'cards' ? renderCardsAndInstallmentsTab() : renderLiabilitiesTab()}
    </ScrollView>
  );
}
