import React, {
  useEffect,
  useMemo,
  useRef,
  useCallback,
  useState,
} from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  CommonActions,
  useFocusEffect,
  useScrollToTop,
  useNavigation,
} from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  RefreshControl,
  Animated,
  View,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import axios from 'axios';
import type { PagerViewOnPageScrollEventData } from 'react-native-pager-view';
import PagerView from 'react-native-pager-view';

import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootDispatch, RootState } from '../../store';
import translate from '../../i18n/locale';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { getCategoryVisuals } from '../../lib/category-visuals';
import { parseBudgetExpenseType } from '../../lib/whisper-analytics';

import {
  AGlassCard,
  AScrollView,
  AText,
  AView,
  AProgressBar,
  ASkeleton,
} from '../UI/ALibrary';
import { getAccountDisplayBalance } from '../../lib/account-balance';
import ErrorBoundary from '../UI/ErrorBoundary';
import FinancialOverview from '../UI/FinancialOverview';
import SureNetWorthCard from '../UI/SureNetWorthCard';
import RecurringBillsHub from '../UI/RecurringBillsHub';
import SavingsGoalsHub from '../UI/SavingsGoalsHub';
import CreditCardsHub from '../UI/CreditCardsHub';
import MiniSparkline from '../UI/MiniSparkline';
import DashboardCustomizerModal from '../UI/DashboardCustomizerModal';
import {
  DashboardWidgetConfig,
  DEFAULT_DASHBOARD_LAYOUT,
  loadDashboardLayout,
  saveDashboardLayout,
} from '../../lib/dashboard-layout';

const EXTRA_SCROLL_PADDING = 130;

const AnimatedPagerView = Animated.createAnimatedComponent(PagerView);

function AssetsAccounts() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const formatAmount = usePrivateNumberFormat();
  const tabBarHeight = useBottomTabBarHeight();
  const navigation = useNavigation();
  const accounts = useSelector((state: RootState) => state.accounts.accounts);
  const accountSparklines = useSelector((state: RootState) => state.firefly.accountSparklines || {});
  const displayAllAccounts = useSelector((state: RootState) => state.configuration.displayAllAccounts);
  const loading = useSelector((state: RootState) => state.loading.effects.accounts.getAccounts?.loading);
  const useCreditCardRunningBalance = useSelector((state: RootState) => state.configuration.useCreditCardRunningBalance);
  const dispatch = useDispatch<RootDispatch>();

  const [sortBy, setSortBy] = useState<'balance' | 'name'>('balance');
  const [sortAsc, setSortAsc] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    try {
      await Promise.all([
        dispatch.accounts.getAccounts(),
        dispatch.firefly.getNetWorth(),
        dispatch.firefly.getNetWorthEvolution('12m'),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const toggleSort = (key: 'balance' | 'name') => {
    Haptics.selectionAsync().catch();
    if (sortBy === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortBy(key);
      setSortAsc(key === 'name');
    }
  };

  const sortedAccounts = useMemo(() => (
    accounts
      .filter((a) => {
        if (displayAllAccounts) return true;
        const currentBal = getAccountDisplayBalance(a, useCreditCardRunningBalance);
        return (a.display ?? true) && currentBal !== 0;
      })
      .sort((a, b) => {
        if (sortBy === 'name') {
          return sortAsc
            ? a.attributes.name.localeCompare(b.attributes.name)
            : b.attributes.name.localeCompare(a.attributes.name);
        }
        const balA = getAccountDisplayBalance(a, useCreditCardRunningBalance);
        const balB = getAccountDisplayBalance(b, useCreditCardRunningBalance);
        return sortAsc ? balA - balB : balB - balA;
      })
  ), [accounts, displayAllAccounts, useCreditCardRunningBalance, sortBy, sortAsc]);

  const openAccountTransactions = (accId: string, accName: string) => {
    navigation.dispatch(
      CommonActions.navigate(translate('navigation_transactions_tab'), {
        screen: 'TransactionsScreen',
        merge: true,
        params: {
          id: accId,
          transactionSearch: `account_contains:"${accName}"`,
          startDate: moment().startOf('month').toDate(),
          forceRefresh: true,
        },
      }),
    );
  };

  return (
    <AScrollView
      showsVerticalScrollIndicator={false}
      style={{ paddingBottom: tabBarHeight + EXTRA_SCROLL_PADDING }}
      refreshControl={(
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      )}
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 140 }}>
        <CreditCardsHub accounts={accounts} />

        {/* Barra limpia de orden y filtro */}
        <View style={{
          flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12,
        }}
        >
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([
              { key: 'balance', label: translate('accounts_sort_balance') },
              { key: 'name', label: translate('accounts_sort_name') },
            ] as const).map((opt) => {
              const active = sortBy === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  onPress={() => toggleSort(opt.key)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: 40,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 14,
                    backgroundColor: active ? colors.primary : colors.tileBackgroundColor,
                    borderWidth: 0.5,
                    borderColor: active ? colors.primary : colors.listBorderColor,
                    gap: 4,
                  }}
                >
                  <AText fontSize={11} bold={active} color={active ? (colors.primaryContrast || '#FFFFFF') : colors.textSecondary}>
                    {opt.label}
                  </AText>
                  {active && (
                    <Ionicons
                      name={sortAsc ? 'arrow-up' : 'arrow-down'}
                      size={11}
                      color={colors.primaryContrast || '#FFFFFF'}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync().catch();
              dispatch.configuration.setDisplayAllAccounts(!displayAllAccounts);
            }}
            style={{
              minHeight: 40,
              justifyContent: 'center',
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: 14,
              backgroundColor: displayAllAccounts
                ? (isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)')
                : colors.tileBackgroundColor,
              borderWidth: 0.5,
              borderColor: colors.listBorderColor,
            }}
          >
            <AText fontSize={11} bold={displayAllAccounts} color={displayAllAccounts ? colors.text : colors.textSecondary}>
              {translate('accounts_show_all')}
            </AText>
          </TouchableOpacity>
        </View>

        {sortedAccounts.length === 0 && !loading ? (
          <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 24, alignItems: 'center' }}>
            <MaterialCommunityIcons name="bank-outline" size={28} color={colors.textSecondary} style={{ marginBottom: 8 }} />
            <AText fontSize={13} color={colors.textSecondary} textAlign="center">
              {translate('accounts_empty')}
            </AText>
          </AGlassCard>
        ) : (
          <AGlassCard borderRadius={22} intensity={40} contentStyle={{ paddingHorizontal: 14, paddingVertical: 6 }}>
            {sortedAccounts.map((account, index) => {
              const balance = getAccountDisplayBalance(account, useCreditCardRunningBalance);
              const balanceDifference = parseFloat(account.attributes.balanceDifference);
              const role = account.attributes.accountRole;
              const type = account.attributes.type?.toLowerCase();
              const name = account.attributes.name?.toLowerCase() || '';
              const isCreditCard = role === 'ccAsset'
              || type === 'liabilities'
              || type === 'liability'
              || name.includes('tarjeta de crédito')
              || name.includes('tarjeta de credito')
              || name.includes('mastercard');
              const iconName = isCreditCard
                ? 'credit-card-outline'
                : role === 'savingAsset'
                  ? 'piggy-bank-outline'
                  : 'bank-outline';
              const virtualLimit = parseFloat(account.attributes.virtualBalance || account.attributes.openingBalance || '0');
              const rawBalance = parseFloat(account.attributes.currentBalance || '0');
              const debt = isCreditCard
                ? (role === 'ccAsset' && useCreditCardRunningBalance
                  ? Math.abs(balance)
                  : virtualLimit > 0 && role === 'ccAsset'
                    ? Math.max(0, virtualLimit - rawBalance)
                    : Math.abs(parseFloat(account.attributes.currentDebt || String(rawBalance) || '0')))
                : balance;
              const creditUtilization = isCreditCard && virtualLimit > 0
                ? Math.min(100, Math.round((debt / virtualLimit) * 100))
                : 0;

              const spark = accountSparklines[name.trim()];
              const diffPositive = (balanceDifference || spark?.deltaAmount || 0) >= 0;

              return (
                <TouchableOpacity
                  key={account.id}
                  activeOpacity={0.75}
                  onPress={() => openAccountTransactions(account.id, account.attributes.name)}
                  style={{
                    paddingVertical: 11,
                    borderBottomWidth: index + 1 === sortedAccounts.length ? 0 : 0.5,
                    borderColor: colors.listBorderColor,
                  }}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{
                      flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8,
                    }}
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 11,
                          backgroundColor: colors.brandNeutralLight,
                          justifyContent: 'center',
                          alignItems: 'center',
                          marginRight: 10,
                        }}
                      >
                        <MaterialCommunityIcons
                          name={iconName as React.ComponentProps<typeof MaterialCommunityIcons>['name']}
                          size={17}
                          color={colors.textSecondary}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <AText fontSize={14} bold numberOfLines={1}>
                          {account.attributes.name}
                          <AText fontSize={10} color={colors.textSecondary}>
                            {account.attributes.includeNetWorth ? '' : ' *'}
                          </AText>
                        </AText>
                        {isCreditCard && virtualLimit > 0 ? (
                          <AText fontSize={11} tabular color={colors.textSecondary}>
                            {translate('accounts_limit', { amount: formatAmount(account.attributes.currencyCode, virtualLimit) })}
                          </AText>
                        ) : balanceDifference !== 0 && !Number.isNaN(balanceDifference) ? (
                          <AText
                            fontSize={10}
                            tabular
                            color={balanceDifference < 0 && type !== 'liabilities' ? colors.brandDanger : colors.brandSuccess}
                          >
                            {`${balanceDifference > 0 ? '+' : ''}${formatAmount(account.attributes.currencyCode, balanceDifference)}`}
                          </AText>
                        ) : null}
                      </View>
                    </View>

                    {!isCreditCard && spark && spark.points.length >= 2 && (
                    <View style={{ marginRight: 10 }}>
                      <MiniSparkline
                        points={spark.points}
                        width={50}
                        height={20}
                        color={diffPositive ? colors.brandSuccess : colors.brandDanger}
                        strokeWidth={1.6}
                        idSuffix={`tab_acc_${account.id}`}
                      />
                    </View>
                    )}

                    <ASkeleton loading={loading}>
                      <AText
                        fontSize={14}
                        bold
                        tabular
                        color={isCreditCard && debt > 0 && creditUtilization > 50 ? colors.brandDanger : colors.text}
                      >
                        {formatAmount(account.attributes.currencyCode, balance)}
                      </AText>
                    </ASkeleton>
                  </View>

                  {isCreditCard && virtualLimit > 0 && (
                  <View style={{ marginTop: 7, marginLeft: 44 }}>
                    <AProgressBar
                      color={creditUtilization > 50 ? colors.brandDanger : creditUtilization > 30 ? colors.brandWarning : colors.brandSuccess}
                      value={creditUtilization}
                    />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 3 }}>
                      <AText fontSize={10} tabular color={colors.textSecondary}>
                        {translate('accounts_used_pct', { pct: creditUtilization })}
                      </AText>
                      <AText fontSize={10} color={creditUtilization > 30 ? colors.brandWarning : colors.brandSuccess}>
                        {creditUtilization > 50
                          ? translate('accounts_health_high')
                          : creditUtilization > 30
                            ? translate('accounts_health_moderate')
                            : translate('accounts_health_good')}
                      </AText>
                    </View>
                  </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </AGlassCard>
        )}

        <AText fontSize={10} color={colors.textSecondary} style={{ marginTop: 10, marginLeft: 4 }}>
          {translate('account_not_included_in_net_worth')}
        </AText>
      </View>
    </AScrollView>
  );
}

function InsightCategories() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const formatAmount = usePrivateNumberFormat();
  const tabBarHeight = useBottomTabBarHeight();
  const insightCategories = useSelector((state: RootState) => state.categories.insightCategories);
  const insightCategoriesTotal = useSelector((state: RootState) => state.categories.total);
  const insightCategoriesPerDay = useSelector((state: RootState) => state.categories.perDay);
  const loading = useSelector((state: RootState) => state.loading.effects.categories.getInsightCategories?.loading);
  const startDate = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const dispatch = useDispatch<RootDispatch>();
  const navigation = useNavigation();
  const expensesOnly = useSelector((state: RootState) => state.configuration.displayOnlyExpenseCategories);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    try {
      await Promise.all([
        dispatch.categories.getInsightCategories(),
        dispatch.firefly.getNetWorth(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const goToTransactions = (id: string, transactionSearch: string) => {
    navigation.dispatch(
      CommonActions.navigate(translate('navigation_transactions_tab'), {
        screen: 'TransactionsScreen',
        merge: true,
        params: {
          id,
          transactionSearch,
          startDate: new Date(`${startDate}T12:00:00`),
          forceRefresh: true,
        },
      }),
    );
  };

  const visibleCategories = useMemo(() => (
    (insightCategories || []).filter((c) => c && (!expensesOnly || c.expense < 0))
  ), [insightCategories, expensesOnly]);

  const maxAmount = useMemo(() => (
    visibleCategories.reduce((max, c) => {
      const val = expensesOnly ? Math.abs(c.expense) : Math.abs(c.difference);
      return Math.max(max, val);
    }, 1)
  ), [visibleCategories, expensesOnly]);

  const summaryVal = insightCategoriesTotal
    ? (expensesOnly ? Math.abs(insightCategoriesTotal.expense) : insightCategoriesTotal.difference)
    : 0;
  const perDayVal = insightCategoriesPerDay
    ? (expensesOnly ? Math.abs(insightCategoriesPerDay.expense) : insightCategoriesPerDay.difference)
    : 0;
  const currency = insightCategoriesTotal?.currencyCode || currentCode;

  return (
    <AScrollView
      showsVerticalScrollIndicator={false}
      style={{ paddingBottom: tabBarHeight + EXTRA_SCROLL_PADDING }}
      refreshControl={(
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      )}
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 140 }}>
        {/* Summary Card + Segmented Filter */}
        <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 16 }} style={{ marginBottom: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AText fontSize={11} bold color={colors.textSecondary}>
              {(expensesOnly ? translate('category_total_spent') : translate('category_total_balance')).toUpperCase()}
            </AText>
            <View
              style={{
                flexDirection: 'row',
                borderRadius: 10,
                padding: 2,
                backgroundColor: colors.brandNeutralLight,
              }}
            >
              {[
                { key: true, label: translate('categories_expenses_only') },
                { key: false, label: translate('categories_all') },
              ].map((opt) => {
                const active = expensesOnly === opt.key;
                return (
                  <TouchableOpacity
                    key={String(opt.key)}
                    onPress={() => {
                      Haptics.selectionAsync().catch();
                      dispatch.configuration.setDisplayOnlyExpenseCategories(opt.key);
                    }}
                    hitSlop={{
                      top: 6, bottom: 6, left: 4, right: 4,
                    }}
                    style={{
                      minHeight: 36,
                      justifyContent: 'center',
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 8,
                      backgroundColor: active ? colors.tileBackgroundColor : 'transparent',
                    }}
                  >
                    <AText fontSize={11} bold={active} color={active ? colors.text : colors.textSecondary}>
                      {opt.label}
                    </AText>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <ASkeleton loading={loading}>
            <AText
              fontSize={26}
              bold
              tabular
              color={!expensesOnly && summaryVal > 0 ? colors.brandSuccess : colors.text}
              style={{ marginTop: 6 }}
            >
              {formatAmount(currency, summaryVal)}
            </AText>
          </ASkeleton>
          <AText fontSize={11} tabular color={colors.textSecondary} style={{ marginTop: 2 }}>
            {translate('cashflow_daily_avg', { amount: formatAmount(currency, perDayVal) })}
          </AText>
        </AGlassCard>

        {visibleCategories.length === 0 && !loading ? (
          <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 24, alignItems: 'center' }}>
            <Ionicons name="pricetags-outline" size={28} color={colors.textSecondary} style={{ marginBottom: 8 }} />
            <AText fontSize={13} color={colors.textSecondary} textAlign="center">
              {translate('categories_empty')}
            </AText>
          </AGlassCard>
        ) : (
          <AGlassCard borderRadius={22} intensity={40} contentStyle={{ paddingHorizontal: 14, paddingVertical: 6 }}>
            {visibleCategories.map((category, index) => {
              const label = category.name === 'no-category' ? translate('no_category') : category.name;
              const amount = expensesOnly ? Math.abs(category.expense) : category.difference;
              const visual = getCategoryVisuals(label, amount >= 0 && !expensesOnly ? 'deposit' : 'withdrawal');
              const iconBg = isDark ? visual.bgDark : visual.bgLight;
              const barPct = Math.max(5, Math.round((Math.abs(amount) / maxAmount) * 100));

              return (
                <TouchableOpacity
                  key={category.id}
                  activeOpacity={0.75}
                  onPress={() => {
                    if (category.name === 'no-category') {
                      goToTransactions(category.id, 'has_any_category:false');
                    } else {
                      goToTransactions(category.id, `category_is:"${category.name}"`);
                    }
                  }}
                  style={{
                    paddingVertical: 10,
                    borderBottomWidth: index + 1 === visibleCategories.length ? 0 : 0.5,
                    borderColor: colors.listBorderColor,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                    <View
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
                        backgroundColor: iconBg,
                        justifyContent: 'center',
                        alignItems: 'center',
                        marginRight: 10,
                      }}
                    >
                      <MaterialCommunityIcons
                        name={visual.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']}
                        size={16}
                        color={visual.color}
                      />
                    </View>

                    <AText fontSize={14} bold numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>
                      {label}
                    </AText>

                    <AText
                      fontSize={14}
                      bold
                      tabular
                      color={!expensesOnly ? (category.difference > 0 ? colors.brandSuccess : colors.brandDanger) : colors.text}
                    >
                      {formatAmount(category.currencyCode, amount)}
                    </AText>
                  </View>

                  <View style={{ marginLeft: 42 }}>
                    <AProgressBar color={visual.color} value={barPct} />
                  </View>
                </TouchableOpacity>
              );
            })}
          </AGlassCard>
        )}
      </View>
    </AScrollView>
  );
}

function InsightBudgets() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const formatAmount = usePrivateNumberFormat();
  const tabBarHeight = useBottomTabBarHeight();
  const insightBudgets = useSelector((state: RootState) => state.budgets.budgets);
  const loading = useSelector((state: RootState) => state.loading.effects.budgets.getInsightBudgets?.loading);
  const startDate = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const dispatch = useDispatch<RootDispatch>();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    try {
      await Promise.all([
        dispatch.budgets.getInsightBudgets(),
        dispatch.firefly.getNetWorth(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const goToTransactions = (id: string, transactionSearch: string) => {
    navigation.dispatch(
      CommonActions.navigate(translate('navigation_transactions_tab'), {
        screen: 'TransactionsScreen',
        merge: true,
        params: {
          id,
          transactionSearch,
          startDate: new Date(`${startDate}T12:00:00`),
          forceRefresh: true,
        },
      }),
    );
  };

  const activeBudgets = useMemo(
    () => (insightBudgets || []).filter((b) => b.attributes?.active),
    [insightBudgets],
  );

  const daysLeftInMonth = Math.max(1, moment().endOf('month').diff(moment(), 'days') + 1);
  const totals = useMemo(() => {
    const limit = activeBudgets.reduce((sum, b) => sum + (parseFloat(b.limit as unknown as string) || 0), 0);
    const spent = activeBudgets.reduce((sum, b) => sum + (b.differenceFloat < 0 ? Math.abs(b.differenceFloat) : 0), 0);
    const remaining = Math.max(0, limit - spent);
    const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
    return {
      limit, spent, remaining, pct, daily: remaining / daysLeftInMonth,
    };
  }, [activeBudgets, daysLeftInMonth]);

  const currency = activeBudgets[0]?.currencyCode || currentCode;

  return (
    <AScrollView
      showsVerticalScrollIndicator={false}
      style={{ paddingBottom: tabBarHeight + EXTRA_SCROLL_PADDING }}
      refreshControl={(
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      )}
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 140 }}>
        {/* Summary Card */}
        <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 16 }} style={{ marginBottom: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
            <View>
              <AText fontSize={10} color={colors.textSecondary}>{translate('budgets_total_assigned').toUpperCase()}</AText>
              <AText fontSize={18} bold tabular color={colors.text}>
                {formatAmount(currency, totals.limit)}
              </AText>
            </View>
            <View style={{ alignItems: 'center' }}>
              <AText fontSize={10} color={colors.textSecondary}>{translate('budgets_total_spent').toUpperCase()}</AText>
              <AText fontSize={18} bold tabular color={totals.spent > totals.limit && totals.limit > 0 ? colors.brandDanger : colors.text}>
                {formatAmount(currency, totals.spent)}
              </AText>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <AText fontSize={10} color={colors.textSecondary}>{translate('budgets_daily_available').toUpperCase()}</AText>
              <AText fontSize={18} bold tabular color={colors.brandSuccess}>
                {formatAmount(currency, totals.daily)}
              </AText>
            </View>
          </View>
          <AProgressBar
            color={totals.pct > 90 ? colors.brandDanger : totals.pct > 75 ? colors.brandWarning : colors.primary}
            value={totals.pct}
          />
        </AGlassCard>

        {activeBudgets.length === 0 && !loading ? (
          <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 24, alignItems: 'center' }}>
            <Ionicons name="pie-chart-outline" size={28} color={colors.textSecondary} style={{ marginBottom: 8 }} />
            <AText fontSize={13} color={colors.textSecondary} textAlign="center">
              {translate('budgets_empty')}
            </AText>
          </AGlassCard>
        ) : (
          <View style={{ gap: 10 }}>
            {activeBudgets.map((budget) => {
              const { name, notes } = budget.attributes;
              const spent = budget.differenceFloat < 0 ? (budget.differenceFloat * -1) : 0;
              const limit = parseFloat(budget.limit as unknown as string) || 0;
              const bCurrency = budget.currencyCode || currency;
              const remaining = Math.max(0, limit - spent);
              const percent = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
              const isOver = spent > limit && limit > 0;
              const dailyRemaining = remaining > 0 ? (remaining / daysLeftInMonth) : 0;
              const visual = getCategoryVisuals(name, 'withdrawal');
              const iconBg = isDark ? visual.bgDark : visual.bgLight;
              const expenseType = parseBudgetExpenseType(notes, name);

              return (
                <AGlassCard
                  key={budget.id}
                  borderRadius={20}
                  intensity={35}
                  onPress={() => goToTransactions(budget.id, `budget_is:"${name}"`)}
                  contentStyle={{ padding: 14 }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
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
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <AText fontSize={14} bold numberOfLines={1} maxWidth="70%">
                          {name}
                        </AText>
                        <View
                          style={{
                            paddingHorizontal: 5,
                            paddingVertical: 1,
                            borderRadius: 5,
                            backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.05)',
                          }}
                        >
                          <AText fontSize={9} color={colors.textSecondary}>
                            {expenseType === 'fixed' ? translate('cashflow_fixed') : translate('cashflow_variable')}
                          </AText>
                        </View>
                      </View>
                      <AText fontSize={11} tabular color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 1 }}>
                        {`${formatAmount(bCurrency, spent)} / ${formatAmount(bCurrency, limit)}`}
                      </AText>
                    </View>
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
                          tabular
                          color={isOver ? colors.brandDanger : percent > 85 ? colors.brandWarning : colors.brandSuccess}
                        >
                          {isOver ? `+${formatAmount(bCurrency, spent - limit)}` : `${percent}%`}
                        </AText>
                      </ASkeleton>
                    </View>
                  </View>

                  <AProgressBar
                    color={isOver ? colors.brandDanger : percent > 85 ? colors.brandWarning : colors.brandSuccess}
                    value={percent}
                  />

                  <View style={{
                    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6,
                  }}
                  >
                    <AText fontSize={11} tabular color={colors.textSecondary}>
                      {isOver ? translate('bills_status_overdue') : `${formatAmount(bCurrency, remaining)}`}
                    </AText>
                    {!isOver && remaining > 0 && (
                    <AText fontSize={11} bold tabular color={colors.text}>
                      {translate('budgets_daily_rate', { amount: formatAmount(bCurrency, dailyRemaining) })}
                    </AText>
                    )}
                  </View>
                </AGlassCard>
              );
            })}
          </View>
        )}
      </View>
    </AScrollView>
  );
}

function PageSelector({
  activePage,
  onSelectPage,
  onOpenCustomizer,
}: {
  activePage: number;
  onSelectPage: (index: number) => void;
  onOpenCustomizer: () => void;
}) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';

  const pages = [
    { key: 'overview', title: translate('overview_title') },
    { key: 'accounts', title: translate('home_accounts') || 'Accounts' },
    { key: 'categories', title: translate('home_categories') || 'Categories' },
    { key: 'budgets', title: translate('home_budgets') || 'Budgets' },
    { key: 'bills', title: translate('home_bills') || 'Bills' },
    { key: 'piggy_banks', title: translate('home_piggy_banks') || 'Piggy Banks' },
  ];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, width: '100%' }}
      contentContainerStyle={{
        paddingHorizontal: 16,
        paddingVertical: 4,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      {pages.map((p, index) => {
        const isActive = activePage === index;
        const pillBg = isActive
          ? (isDark ? '#F8FAFC' : '#0F172A')
          : (isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.06)');
        const pillTextColor = isActive
          ? (isDark ? '#0B0C10' : '#FFFFFF')
          : colors.textSecondary;
        return (
          <TouchableOpacity
            key={p.key}
            onPress={() => onSelectPage(index)}
            style={{
              minHeight: 40,
              paddingHorizontal: 14,
              paddingVertical: 6,
              marginRight: 8,
              borderRadius: 20,
              borderCurve: 'continuous',
              backgroundColor: pillBg,
              borderWidth: isActive ? 0 : 0.5,
              borderColor: colors.listBorderColor,
              justifyContent: 'center',
              alignItems: 'center',
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
          >
            <AText
              fontSize={12}
              bold={isActive}
              color={pillTextColor}
            >
              {p.title}
            </AText>
          </TouchableOpacity>
        );
      })}
      <TouchableOpacity
        onPress={() => {
          Haptics.selectionAsync().catch();
          onOpenCustomizer();
        }}
        accessibilityRole="button"
        accessibilityLabel="Personalizar tablero"
        style={{
          minHeight: 40,
          paddingHorizontal: 12,
          paddingVertical: 6,
          borderRadius: 20,
          borderCurve: 'continuous',
          backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.10)',
          borderWidth: 0.5,
          borderColor: 'rgba(16, 185, 129, 0.35)',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
        }}
      >
        <Ionicons name="options-outline" size={14} color={colors.brandSuccess || '#10B981'} />
        <AText fontSize={12} bold color={colors.brandSuccess || '#10B981'}>
          Personalizar
        </AText>
      </TouchableOpacity>
    </ScrollView>
  );
}

export default function HomeScreen() {
  const { colors } = useThemeColors();
  const safeAreaInsets = useSafeAreaInsets();
  const start = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const end = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode);
  const dispatch = useDispatch<RootDispatch>();

  const [activePage, setActivePage] = useState(0);
  const [dashboardLayout, setDashboardLayout] = useState<DashboardWidgetConfig[]>(() => [...DEFAULT_DASHBOARD_LAYOUT]);
  const [customizerVisible, setCustomizerVisible] = useState(false);

  useEffect(() => {
    loadDashboardLayout()
      .then((loaded) => setDashboardLayout(loaded))
      .catch(() => {});
  }, []);

  const handleLayoutChange = useCallback((nextLayout: DashboardWidgetConfig[]) => {
    setDashboardLayout(nextLayout);
    saveDashboardLayout(nextLayout).catch(() => {});
  }, []);

  const showNetWorth = useMemo(
    () => dashboardLayout.find((w) => w.id === 'netWorth')?.visible ?? true,
    [dashboardLayout],
  );
  const showIntelligence = useMemo(
    () => dashboardLayout.find((w) => w.id === 'intelligence')?.visible ?? true,
    [dashboardLayout],
  );

  useEffect(() => {
    (async () => {
      await Promise.all([
        dispatch.currencies.getCurrencies(),
        dispatch.configuration.getCurrentApiVersion(),
      ]);
    })();
  }, []);

  const prevFiltersRef = useRef<string>(null);
  const viewPagerRef = useRef<PagerView>(null);
  const scrollRef = useRef(null);

  useScrollToTop(scrollRef);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const fetchData = () => {
        if (isActive && axios.defaults.headers.Authorization) {
          dispatch.firefly.getNetWorth();
          dispatch.firefly.getNetWorthEvolution('12m');
          dispatch.accounts.getAccounts();
          dispatch.categories.getInsightCategories();
          dispatch.budgets.getInsightBudgets();
          dispatch.bills.getBills();
          dispatch.piggyBanks.getPiggyBanks();
        }
      };

      if (prevFiltersRef.current !== `${start}-${end}-${currentCode}`) {
        fetchData();
        prevFiltersRef.current = `${start}-${end}-${currentCode}`;
      }

      return () => {
        isActive = false;
      };
    }, [start, end, currentCode]),
  );

  const scrollOffsetAnimatedValue = React.useRef(new Animated.Value(0)).current;
  const positionAnimatedValue = React.useRef(new Animated.Value(0)).current;

  return (useMemo(() => (
    <AView style={{ flex: 1, backgroundColor: colors.backgroundColor }}>
      <ErrorBoundary>
        <View
          style={{
            paddingTop: safeAreaInsets.top + 66,
            paddingBottom: 6,
            backgroundColor: colors.backgroundColor,
          }}
        >
          {showNetWorth && <SureNetWorthCard />}
          <PageSelector
            activePage={activePage}
            onSelectPage={(index) => {
              setActivePage(index);
              viewPagerRef?.current?.setPage(index);
            }}
            onOpenCustomizer={() => setCustomizerVisible(true)}
          />
        </View>

        <View
          style={{
            flex: 1,
            backgroundColor: colors.backgroundColor,
            overflow: 'hidden',
          }}
        >
          <AnimatedPagerView
            ref={viewPagerRef}
            initialPage={0}
            style={{ flex: 1 }}
            onPageSelected={(e) => setActivePage(e.nativeEvent.position)}
            onPageScroll={Animated.event<PagerViewOnPageScrollEventData>(
              [
                {
                  nativeEvent: {
                    offset: scrollOffsetAnimatedValue,
                    position: positionAnimatedValue,
                  },
                },
              ],
              {
                useNativeDriver: true,
              },
            )}
          >
            <FinancialOverview key="overview" showIntelligence={showIntelligence} />
            <AssetsAccounts key="1" />
            <InsightCategories key="2" />
            <InsightBudgets key="3" />
            <RecurringBillsHub key="4" />
            <SavingsGoalsHub key="5" />
          </AnimatedPagerView>
        </View>
        <DashboardCustomizerModal
          visible={customizerVisible}
          layout={dashboardLayout}
          onChangeLayout={handleLayoutChange}
          onClose={() => setCustomizerVisible(false)}
        />
      </ErrorBoundary>
    </AView>
  ), [colors, activePage, safeAreaInsets.top, showNetWorth, showIntelligence, customizerVisible, dashboardLayout, handleLayoutChange]));
}

export { getAccountDisplayBalance };
