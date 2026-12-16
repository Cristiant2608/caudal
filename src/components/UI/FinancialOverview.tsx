import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootDispatch, RootState } from '../../store';
import {
  DashboardBlockId,
  DEFAULT_DASHBOARD_BLOCK_ORDER,
} from '../../models/configuration';
import { AGlassCard, AText } from './ALibrary';
import { useThemeColors } from '../../lib/common';
import useFinancialOverview from '../../lib/use-financial-overview';
import { selectSummaryScope } from '../../lib/profile-scope';
import { getPreviousClosedMonthKey } from '../../lib/monthly-summary';
import translate from '../../i18n/locale';
import CopilotCashFlowCard from './CopilotCashFlowCard';
import CashewBudgetSection from './CashewBudgetSection';
import MonarchAccountCards from './MonarchAccountCards';
import IvyRecentTransactions from './IvyRecentTransactions';
import SureLiabilityTracker from './SureLiabilityTracker';
import HouseholdSummaryCard from './HouseholdSummaryCard';
import WhisperTopSpendingCard from './WhisperTopSpendingCard';
import AiWidgetsSection from './AiWidgetsSection';
import FinancialIntelligenceCard from './FinancialIntelligenceCard';
import {
  computeRealRunway,
  projectMonthEndCashFlow,
} from '../../lib/financial-intelligence';

const BLOCK_LABEL_KEYS: Record<DashboardBlockId, string> = {
  cashflow: 'block_cashflow',
  household: 'block_household',
  ai_widgets: 'block_ai_widgets',
  top_spending: 'block_top_spending',
  budgets: 'block_budgets',
  liabilities: 'block_liabilities',
  accounts: 'block_accounts',
  recent: 'block_recent',
};

export default function FinancialOverview({
  showIntelligence = true,
}: {
  showIntelligence?: boolean;
} = {}) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const dispatch = useDispatch<RootDispatch>();
  const {
    data, loading, error, refresh,
  } = useFinancialOverview();

  const accounts = useSelector((state: RootState) => state.accounts.accounts);
  const budgets = useSelector((state: RootState) => state.budgets.budgets);
  const earned = useSelector((state: RootState) => state.firefly.earned);
  const spent = useSelector((state: RootState) => state.firefly.spent);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const hideBalance = useSelector((state: RootState) => state.configuration.hideBalance);
  const useCreditCardRunningBalance = useSelector((state: RootState) => state.configuration.useCreditCardRunningBalance);
  const scope = useSelector(selectSummaryScope);
  const dismissedSummaryMonth = useSelector((state: RootState) => state.configuration.dismissedByScope?.[scope] || '');
  const savedOrder = useSelector((state: RootState) => state.configuration.dashboardBlockOrder);
  const hiddenBlocks = useSelector((state: RootState) => state.configuration.hiddenDashboardBlocks || []);
  const loadingAccounts = useSelector((state: RootState) => state.loading.effects.accounts?.getAccounts?.loading);
  const loadingBudgets = useSelector((state: RootState) => state.loading.effects.budgets?.getInsightBudgets?.loading);

  const [customizeVisible, setCustomizeVisible] = useState(false);

  const prevMonthKey = useMemo(() => getPreviousClosedMonthKey(), []);
  const prevMonthLabel = useMemo(
    () => moment(`${prevMonthKey}-01`, 'YYYY-MM-DD').format('MMMM YYYY'),
    [prevMonthKey],
  );
  const showSummaryBanner = !!scope && dismissedSummaryMonth !== prevMonthKey;

  const intelligenceData = useMemo(() => {
    const activeEarned = earned?.find((e) => e.currencyCode === currentCode) || earned?.[0];
    const activeSpent = spent?.find((s) => s.currencyCode === currentCode) || spent?.[0];
    const currentIncome = Math.abs(parseFloat(activeEarned?.monetaryValue || '0') || 0);
    const currentExpense = Math.abs(parseFloat(activeSpent?.monetaryValue || '0') || 0);
    const currencySymbol = accounts.find((a) => a.attributes.currencyCode === currentCode)?.attributes.currencySymbol || '$';
    const now = moment();
    const liquidAssets = accounts
      .filter((a) => a.attributes.currencyCode === currentCode
        && a.attributes.accountRole !== 'ccAsset'
        && a.attributes.type?.toLowerCase() !== 'liabilities'
        && a.attributes.type?.toLowerCase() !== 'liability')
      .reduce((sum, a) => sum + Math.max(0, parseFloat(a.attributes.currentBalance || '0') || 0), 0);

    const projection = projectMonthEndCashFlow({
      currentIncome,
      currentExpense,
      remainingRecurringIncome: 0,
      remainingRecurringExpense: 0,
      dayOfMonth: now.date(),
      daysInMonth: now.daysInMonth(),
      currencyCode: currentCode,
    });
    const runway = computeRealRunway({
      liquidAssets,
      monthlyBurnRate: projection.projectedExpense > 0 ? projection.projectedExpense : currentExpense,
      excludedHouseholdBalance: 0,
      currencyCode: currentCode,
    });
    return { projection, runway, currencySymbol };
  }, [earned, spent, accounts, currentCode]);

  const blockOrder = useMemo<DashboardBlockId[]>(() => {
    const base = Array.isArray(savedOrder) && savedOrder.length > 0
      ? savedOrder
      : DEFAULT_DASHBOARD_BLOCK_ORDER;
    const missing = DEFAULT_DASHBOARD_BLOCK_ORDER.filter((id) => !base.includes(id));
    return [...base, ...missing];
  }, [savedOrder]);

  const handleRefresh = async () => {
    await Promise.all([
      refresh(),
      dispatch.accounts.getAccounts(),
      dispatch.budgets.getInsightBudgets(),
      dispatch.firefly.getNetWorth(),
      dispatch.firefly.getNetWorthEvolution('12m'),
      dispatch.categories.getInsightCategories(),
      dispatch.household.fetchSnapshot(),
    ]);
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= blockOrder.length) return;
    Haptics.selectionAsync().catch();
    const next = [...blockOrder];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    dispatch.configuration.setDashboardBlockOrder(next);
  };

  const renderBlock = (blockId: DashboardBlockId) => {
    if (hiddenBlocks.includes(blockId)) return null;
    switch (blockId) {
      case 'cashflow':
        return <CopilotCashFlowCard key={blockId} />;
      case 'household':
        return <HouseholdSummaryCard key={blockId} />;
      case 'ai_widgets':
        return <AiWidgetsSection key={blockId} />;
      case 'top_spending':
        return <WhisperTopSpendingCard key={blockId} />;
      case 'budgets':
        return (
          <CashewBudgetSection
            key={blockId}
            budgets={budgets}
            loading={loadingBudgets}
          />
        );
      case 'liabilities':
        return <SureLiabilityTracker key={blockId} />;
      case 'accounts':
        return (
          <MonarchAccountCards
            key={blockId}
            accounts={accounts}
            useCreditCardRunningBalance={useCreditCardRunningBalance}
            loading={loadingAccounts}
          />
        );
      case 'recent':
        return data?.recent && data.recent.length > 0 ? (
          <IvyRecentTransactions key={blockId} transactions={data.recent} />
        ) : null;
      default:
        return null;
    }
  };

  const cardStyle = {
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 14,
    borderRadius: 20,
    backgroundColor: colors.tileBackgroundColor,
    borderWidth: 1,
    borderColor: colors.listBorderColor,
  };

  return (
    <>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={{ flex: 1, backgroundColor: colors.backgroundColor }}
        contentContainerStyle={{ paddingVertical: 10, paddingBottom: 130 }}
        refreshControl={(
          <RefreshControl
            refreshing={loading || !!loadingAccounts}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )}
      >
        {showIntelligence && (
          <View style={{ marginHorizontal: 16, marginBottom: 14 }}>
            <FinancialIntelligenceCard
              projection={intelligenceData.projection}
              anomalies={[]}
              runway={intelligenceData.runway}
              currencySymbol={intelligenceData.currencySymbol}
              hideBalance={hideBalance}
              onPressDetails={() => {
                navigation.dispatch(CommonActions.navigate({ name: 'MonthlySummaryScreen' }));
              }}
            />
          </View>
        )}

        {/* Banner descartable de Resumen Mensual estilo Whisper Money */}
        {showSummaryBanner && (
          <View style={{ marginHorizontal: 16, marginBottom: 12 }}>
            <AGlassCard borderRadius={18} intensity={40} contentStyle={{ padding: 13 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <TouchableOpacity
                  activeOpacity={0.78}
                  onPress={() => {
                    Haptics.selectionAsync().catch();
                    navigation.dispatch(CommonActions.navigate({ name: 'MonthlySummaryScreen' }));
                  }}
                  style={{
                    flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8,
                  }}
                >
                  <View
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 10,
                      backgroundColor: colors.brandSuccessLight,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: 10,
                    }}
                  >
                    <Ionicons name="sparkles-outline" size={16} color={colors.brandSuccess} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AText fontSize={13} bold color={colors.text} numberOfLines={1}>
                      {translate('monthly_summary_banner_title', { month: prevMonthLabel })}
                    </AText>
                    <AText fontSize={11} bold color={colors.brandSuccess} style={{ marginTop: 1 }}>
                      {`${translate('monthly_summary_banner_cta')} →`}
                    </AText>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync().catch();
                    dispatch.configuration.setDismissedSummaryMonth({ scope, monthKey: prevMonthKey });
                  }}
                  accessibilityLabel={translate('offline_notice_dismiss')}
                  hitSlop={{
                    top: 10, bottom: 10, left: 10, right: 10,
                  }}
                  style={{
                    minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <Ionicons name="close" size={17} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
            </AGlassCard>
          </View>
        )}

        {loading && !data && (
          <View style={{ paddingVertical: 20, alignItems: 'center' }}>
            <ActivityIndicator size="small" color={colors.text} />
          </View>
        )}

        {!!error && (
          <View style={cardStyle} accessibilityLiveRegion="polite">
            <AText bold color={colors.brandDanger}>{translate(error)}</AText>
            {data && <AText fontSize={12} color={colors.textSecondary} style={{ marginTop: 4 }}>{translate('overview_cached')}</AText>}
            <Pressable accessibilityRole="button" onPress={() => handleRefresh()} style={{ minHeight: 40, justifyContent: 'center', marginTop: 8 }}>
              <AText bold underline color={colors.blue || colors.brandInfo}>{translate('overview_retry')}</AText>
            </Pressable>
          </View>
        )}

        {/* Bloques modulares en el orden configurado por el usuario */}
        {blockOrder.map((blockId) => renderBlock(blockId))}

        {/* Aviso de gastos sin categorizar */}
        {data && data.uncategorizedCount > 0 && (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => navigation.dispatch(
              CommonActions.navigate(translate('navigation_transactions_tab'), {
                screen: 'TransactionsScreen',
                merge: true,
                params: { transactionSearch: 'has_any_category:false', forceRefresh: true },
              }),
            )}
            style={cardStyle}
          >
            <AText fontSize={15} bold>
              {translate('overview_uncategorized', { count: data.uncategorizedCount })}
            </AText>
            <AText fontSize={12} color={colors.textSecondary} style={{ marginTop: 4 }}>
              {translate('overview_uncategorized_help')}
            </AText>
          </TouchableOpacity>
        )}

        {/* Botón Personalizar Inicio + Timestamp */}
        <View style={{ alignItems: 'center', paddingVertical: 8, gap: 8 }}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => {
              Haptics.selectionAsync().catch();
              setCustomizeVisible(true);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 40,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 14,
              backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)',
              gap: 6,
            }}
          >
            <Ionicons name="grid-outline" size={14} color={colors.textSecondary} />
            <AText fontSize={12} bold color={colors.textSecondary}>
              {translate('customize_home_button')}
            </AText>
          </TouchableOpacity>

          {data?.updatedAt && (
            <AText fontSize={11} color={colors.textSecondary}>
              {`${translate('overview_updated')}: ${new Date(data.updatedAt).toLocaleTimeString()}`}
            </AText>
          )}
        </View>
      </ScrollView>

      {/* Modal Personalizar Bloques del Inicio */}
      <Modal
        visible={customizeVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCustomizeVisible(false)}
      >
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end', padding: 16 },
          ]}
          onPress={() => setCustomizeVisible(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{
              backgroundColor: colors.tileBackgroundColor,
              borderRadius: 24,
              borderCurve: 'continuous',
              padding: 18,
              borderWidth: 1,
              borderColor: colors.listBorderColor,
              marginBottom: 16,
            }}
          >
            <View style={{
              flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12,
            }}
            >
              <AText fontSize={16} bold color={colors.text}>
                {translate('customize_home_title')}
              </AText>
              <TouchableOpacity
                onPress={() => setCustomizeVisible(false)}
                accessibilityLabel={translate('cancel')}
                hitSlop={{
                  top: 8, bottom: 8, left: 8, right: 8,
                }}
                style={{
                  minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center',
                }}
              >
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={{ gap: 8 }}>
              {blockOrder.map((blockId, index) => {
                const isHidden = hiddenBlocks.includes(blockId);
                return (
                  <View
                    key={blockId}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 9,
                      paddingHorizontal: 10,
                      borderRadius: 12,
                      backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                      opacity: isHidden ? 0.5 : 1,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => {
                        Haptics.selectionAsync().catch();
                        dispatch.configuration.toggleHiddenDashboardBlock(blockId);
                      }}
                      hitSlop={{
                        top: 6, bottom: 6, left: 6, right: 6,
                      }}
                      style={{
                        minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center', marginRight: 4,
                      }}
                    >
                      <Ionicons
                        name={isHidden ? 'eye-off-outline' : 'eye-outline'}
                        size={18}
                        color={isHidden ? colors.textSecondary : colors.primary}
                      />
                    </TouchableOpacity>

                    <AText fontSize={13} bold={!isHidden} color={colors.text} style={{ flex: 1 }}>
                      {translate(BLOCK_LABEL_KEYS[blockId])}
                    </AText>

                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      <TouchableOpacity
                        disabled={index === 0}
                        onPress={() => moveBlock(index, -1)}
                        style={{
                          opacity: index === 0 ? 0.25 : 1,
                          minWidth: 40,
                          minHeight: 40,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Ionicons name="chevron-up" size={18} color={colors.text} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={index === blockOrder.length - 1}
                        onPress={() => moveBlock(index, 1)}
                        style={{
                          opacity: index === blockOrder.length - 1 ? 0.25 : 1,
                          minWidth: 40,
                          minHeight: 40,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Ionicons name="chevron-down" size={18} color={colors.text} />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}
