import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Share,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootDispatch, RootState } from '../../store';
import type { TransactionType } from '../../models/transactions';
import { useThemeColors } from '../../lib/common';
import { selectSummaryScope } from '../../lib/profile-scope';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import {
  fetchPaginatedWithCap,
  formatGroupedCurrencyTotals,
  PaginatedResponse,
  summarizeUncategorizedWithdrawals,
} from '../../lib/movement-totals';
import {
  buildMonthlySummarySnapshot,
  FrozenMonthlySummary,
  getPreviousClosedMonthKey,
  WorthFiveMinutesItem,
} from '../../lib/monthly-summary';
import { formatMonthlySummaryShareText } from '../../lib/summary-export';
import translate from '../../i18n/locale';
import { AGlassCard, AText } from '../UI/ALibrary';

const MAX_SUMMARY_PAGES = 20;
const SUMMARY_PAGE_SIZE = 100;

type BudgetApiItem = {
  id: string;
  attributes: {
    name: string;
    active: boolean;
    notes?: string;
    spent?: Array<{ currencyCode: string; sum: string }>;
  };
};

type BudgetLimitApiItem = {
  attributes: {
    budgetId: string;
    currencyCode: string;
    amount: string;
  };
};

export default function MonthlySummaryScreen() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const dispatch = useDispatch<RootDispatch>();
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    effectiveHidden,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const normalizedCurrency = currentCode.trim().toUpperCase();
  const scope = useSelector(selectSummaryScope);
  const rawFrozenMap = useSelector((state: RootState) => (
    scope ? state.configuration.summariesByScope?.[scope] : undefined
  ));
  const householdSettlement = useSelector((state: RootState) => state.household.metrics?.netBalanceFromBToA || 0);

  const [generating, setGenerating] = useState(false);

  const frozenMap = useMemo<Record<string, FrozenMonthlySummary>>(() => {
    if (!scope || !rawFrozenMap) return {};
    const valid: Record<string, FrozenMonthlySummary> = {};
    Object.entries(rawFrozenMap).forEach(([key, summary]) => {
      if (
        /^\d{4}-\d{2}$/.test(key)
        && summary
        && summary.monthKey === key
        && String(summary.currencyCode || '').trim().toUpperCase() === normalizedCurrency
      ) {
        valid[key] = summary;
      }
    });
    return valid;
  }, [scope, rawFrozenMap, normalizedCurrency]);

  const prevMonthKey = useMemo(() => getPreviousClosedMonthKey(), []);
  const sortedSummaries = useMemo<FrozenMonthlySummary[]>(
    () => Object.values(frozenMap).sort((a, b) => b.monthKey.localeCompare(a.monthKey)),
    [frozenMap],
  );
  const [selectedKey, setSelectedKey] = useState<string>(sortedSummaries[0]?.monthKey || prevMonthKey);
  const activeSummary = frozenMap[selectedKey] || sortedSummaries[0] || null;

  const generateClosedMonthReport = async (monthKey: string) => {
    const requestScope = scope;
    const requestCurrency = normalizedCurrency;
    if (!requestScope || !requestCurrency) {
      Alert.alert(translate('transaction_form_error_title'), translate('api_error_connection'));
      return;
    }
    setGenerating(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    try {
      const start = `${monthKey}-01`;
      const end = moment(start, 'YYYY-MM-DD').endOf('month').format('YYYY-MM-DD');
      const uncatQuery = encodeURIComponent(`has_any_category:false type:withdrawal date_after:${start} date_before:${end}`);

      const [summaryRes, budgetsRes, limitsRes, catRes, uncategorizedRes] = await Promise.all([
        dispatch.configuration.apiFetch({ url: `/api/v1/summary/basic?start=${start}&end=${end}&currency_code=${requestCurrency}` }) as Promise<{ data: Record<string, { monetaryValue?: string }> }>,
        fetchPaginatedWithCap<BudgetApiItem>((page) => (
          dispatch.configuration.apiFetch({
            url: `/api/v1/budgets?start=${start}&end=${end}&limit=${SUMMARY_PAGE_SIZE}&page=${page}`,
          }) as Promise<PaginatedResponse<BudgetApiItem>>
        ), { maxPages: MAX_SUMMARY_PAGES, pageSize: SUMMARY_PAGE_SIZE }),
        fetchPaginatedWithCap<BudgetLimitApiItem>((page) => (
          dispatch.configuration.apiFetch({
            url: `/api/v1/budget-limits?start=${start}&end=${end}&limit=${SUMMARY_PAGE_SIZE}&page=${page}`,
          }) as Promise<PaginatedResponse<BudgetLimitApiItem>>
        ), { maxPages: MAX_SUMMARY_PAGES, pageSize: SUMMARY_PAGE_SIZE }),
        dispatch.configuration.apiFetch({ url: `/api/v1/insight/expense/category?start=${start}&end=${end}` }) as Promise<{ data: Array<{ name: string; currencyCode: string; differenceFloat: number }> }>,
        fetchPaginatedWithCap<TransactionType>((page) => (
          dispatch.configuration.apiFetch({
            url: `/api/v1/search/transactions?query=${uncatQuery}&limit=${SUMMARY_PAGE_SIZE}&page=${page}`,
          }) as Promise<PaginatedResponse<TransactionType>>
        ), { maxPages: MAX_SUMMARY_PAGES, pageSize: SUMMARY_PAGE_SIZE }),
      ]);

      const budgets = budgetsRes.items;
      const limits = limitsRes.items;
      const uncatSummary = summarizeUncategorizedWithdrawals(
        uncategorizedRes.items,
        uncategorizedRes.capped,
      );

      const basicData = summaryRes?.data || {};
      let earned = 0;
      let spent = 0;
      const expectedEarnedKey = `EARNED-IN-${requestCurrency}`;
      const expectedSpentKey = `SPENT-IN-${requestCurrency}`;
      Object.keys(basicData).forEach((k) => {
        const upperKey = k.toUpperCase();
        if (upperKey === expectedEarnedKey) {
          const val = parseFloat(basicData[k]?.monetaryValue || '0');
          earned = Number.isFinite(val) ? val : 0;
        }
        if (upperKey === expectedSpentKey) {
          const val = parseFloat(basicData[k]?.monetaryValue || '0');
          spent = Number.isFinite(val) ? Math.abs(val) : 0;
        }
      });

      const limitMap: Record<string, number> = {};
      limits
        .filter((l) => String(l.attributes?.currencyCode || '').trim().toUpperCase() === requestCurrency)
        .forEach((l) => {
          const bId = String(l.attributes.budgetId);
          const amt = parseFloat(l.attributes.amount);
          if (Number.isFinite(amt) && amt > 0) {
            limitMap[bId] = (limitMap[bId] || 0) + amt;
          }
        });

      const budgetSnapshots = budgets.map((b) => {
        const spentTotal = (b.attributes.spent || [])
          .filter((s) => String(s.currencyCode || '').trim().toUpperCase() === requestCurrency)
          .reduce((acc, s) => {
            const val = parseFloat(s.sum);
            return acc + (Number.isFinite(val) ? val : 0);
          }, 0);
        return {
          attributes: b.attributes,
          currencyCode: requestCurrency,
          limit: limitMap[String(b.id)] || 0,
          differenceFloat: spentTotal,
        };
      });

      const categories = (catRes?.data || [])
        .filter((c) => {
          const code = String(c.currencyCode || '').trim().toUpperCase();
          return !code || code === requestCurrency;
        })
        .map((c) => ({
          name: c.name,
          currencyCode: String(c.currencyCode || requestCurrency).trim().toUpperCase(),
          expense: Number.isFinite(c.differenceFloat) && c.differenceFloat < 0 ? c.differenceFloat : 0,
        }));

      const snapshot = buildMonthlySummarySnapshot({
        monthKey,
        currencyCode: requestCurrency,
        earned,
        spent,
        budgets: budgetSnapshots,
        categories,
        uncategorizedCount: uncatSummary.count,
        uncategorizedCapped: uncatSummary.capped,
        uncategorizedTotalsByCurrency: uncatSummary.totalsByCurrency,
        pendingHouseholdSettlement: householdSettlement,
      });

      dispatch.configuration.saveFrozenMonthlySummary({ scope: requestScope, summary: snapshot });
      setSelectedKey(monthKey);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
    } catch {
      Alert.alert(translate('transaction_form_error_title'), translate('api_error_connection'));
    } finally {
      setGenerating(false);
    }
  };

  const handleShare = async () => {
    if (!activeSummary) return;
    Haptics.selectionAsync().catch();
    const monthTitle = moment(`${activeSummary.monthKey}-01`, 'YYYY-MM-DD').format('MMMM YYYY');
    const message = formatMonthlySummaryShareText(activeSummary, {
      hideAmounts: effectiveHidden,
    });
    await Share.share({
      title: `Resumen Caudal · ${monthTitle}`,
      message,
    });
  };

  const openTodoQuery = (query?: string) => {
    if (!query || !activeSummary) return;
    Haptics.selectionAsync().catch();
    navigation.dispatch(
      CommonActions.navigate(translate('navigation_transactions_tab'), {
        screen: 'TransactionsScreen',
        merge: true,
        params: {
          transactionSearch: query,
          startDate: new Date(`${activeSummary.monthKey}-01T12:00:00`),
          forceRefresh: true,
        },
      }),
    );
  };

  const formatTodoCopy = (todo: WorthFiveMinutesItem): { title: string; subtitle: string } => {
    if (!activeSummary) return { title: todo.title, subtitle: todo.subtitle };

    if (todo.kind === 'uncategorized') {
      const formattedTotal = activeSummary.uncategorizedTotalsByCurrency?.length
        ? formatGroupedCurrencyTotals(activeSummary.uncategorizedTotalsByCurrency, formatAmount)
        : '';
      let subtitle = translate('monthly_summary_todo_uncategorized_subtitle');
      if (formattedTotal) {
        subtitle = translate(
          activeSummary.uncategorizedCapped
            ? 'monthly_summary_todo_uncategorized_total_capped'
            : 'monthly_summary_todo_uncategorized_total',
          { total: formattedTotal },
        );
      }
      return {
        title: translate(
          activeSummary.uncategorizedCapped
            ? 'monthly_summary_todo_uncategorized_title_capped'
            : 'monthly_summary_todo_uncategorized_title',
          { count: activeSummary.uncategorizedCount },
        ),
        subtitle,
      };
    }

    if (todo.kind === 'over_budget') {
      const budgetName = todo.id.startsWith('over-') ? todo.id.slice(5) : todo.title;
      return {
        title: translate('monthly_summary_todo_over_budget_title', { name: budgetName }),
        subtitle: translate('monthly_summary_todo_over_budget_subtitle'),
      };
    }

    if (todo.kind === 'household_settle') {
      return {
        title: translate('monthly_summary_todo_household_title'),
        subtitle: translate('monthly_summary_todo_household_subtitle'),
      };
    }

    return { title: todo.title, subtitle: todo.subtitle };
  };

  const prevMonthLabel = moment(`${prevMonthKey}-01`, 'YYYY-MM-DD').format('MMM YYYY');

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: colors.backgroundColor }}
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
    >
      {/* Selector de meses congelados + Botón generar mes anterior */}
      <View style={{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 8,
      }}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0, flexShrink: 1 }}
          contentContainerStyle={{ gap: 8 }}
        >
          {sortedSummaries.map((s) => {
            const active = activeSummary?.monthKey === s.monthKey;
            return (
              <TouchableOpacity
                key={s.monthKey}
                onPress={() => setSelectedKey(s.monthKey)}
                style={{
                  minHeight: 40,
                  justifyContent: 'center',
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 14,
                  backgroundColor: active ? colors.primary : colors.tileBackgroundColor,
                  borderWidth: 0.5,
                  borderColor: active ? colors.primary : colors.listBorderColor,
                }}
              >
                <AText fontSize={12} bold={active} color={active ? (colors.primaryContrast || '#FFFFFF') : colors.text}>
                  {moment(`${s.monthKey}-01`, 'YYYY-MM-DD').format('MMM YYYY')}
                </AText>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <TouchableOpacity
          disabled={generating}
          onPress={() => generateClosedMonthReport(prevMonthKey)}
          style={{
            minHeight: 40,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: isDark ? 'rgba(16,185,129,0.18)' : 'rgba(5,150,105,0.12)',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {generating ? (
            <ActivityIndicator size="small" color={colors.brandSuccess} />
          ) : (
            <Ionicons name="sparkles-outline" size={14} color={colors.brandSuccess} />
          )}
          <AText fontSize={11} bold color={colors.brandSuccess}>
            {translate('monthly_summary_generate_btn', { month: prevMonthLabel })}
          </AText>
        </TouchableOpacity>
      </View>

      {!activeSummary ? (
        <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 24, alignItems: 'center' }}>
          <Ionicons name="document-text-outline" size={34} color={colors.textSecondary} style={{ marginBottom: 10 }} />
          <AText fontSize={14} color={colors.textSecondary} textAlign="center">
            {translate('monthly_summary_empty')}
          </AText>
        </AGlassCard>
      ) : (
        <View style={{ gap: 14 }}>
          {/* Hero KPI Card */}
          <AGlassCard borderRadius={22} intensity={45} contentStyle={{ padding: 18 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <AText fontSize={12} bold color={colors.textSecondary}>
                {moment(`${activeSummary.monthKey}-01`, 'YYYY-MM-DD').format('MMMM YYYY').toUpperCase()}
              </AText>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                    backgroundColor: activeSummary.savingsRate >= 0 ? colors.brandSuccessLight : colors.brandDangerLight,
                  }}
                >
                  <AText
                    fontSize={11}
                    bold
                    tabular
                    color={activeSummary.savingsRate >= 0 ? colors.brandSuccess : colors.brandDanger}
                  >
                    {`${activeSummary.savingsRate}${translate('cashflow_savings_pill')}`}
                  </AText>
                </View>
                {isGloballyHidden && (
                  <TouchableOpacity
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                      toggleReveal();
                    }}
                    hitSlop={{
                      top: 10, bottom: 10, left: 10, right: 10,
                    }}
                    accessibilityLabel={isRevealed ? translate('privacy_hide_block') : translate('privacy_reveal_block')}
                    style={{
                      padding: 5,
                      borderRadius: 10,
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
              </View>
            </View>

            <AText
              fontSize={28}
              bold
              tabular
              color={activeSummary.netSavings >= 0 ? colors.brandSuccess : colors.brandDanger}
              style={{ marginTop: 8 }}
            >
              {`${activeSummary.netSavings >= 0 ? '+' : ''}${formatAmount(activeSummary.currencyCode, activeSummary.netSavings)}`}
            </AText>

            <AText fontSize={11} color={colors.textSecondary} style={{ marginTop: 4 }}>
              {translate('monthly_summary_frozen_note', { date: moment(activeSummary.createdAt).format('ll') })}
            </AText>

            <View
              style={{
                flexDirection: 'row',
                marginTop: 14,
                paddingTop: 12,
                borderTopWidth: 0.5,
                borderColor: colors.listBorderColor,
                justifyContent: 'space-between',
              }}
            >
              <View>
                <AText fontSize={10} color={colors.textSecondary}>{translate('income')}</AText>
                <AText fontSize={13} bold tabular color={colors.brandSuccess}>
                  {formatAmount(activeSummary.currencyCode, activeSummary.earned)}
                </AText>
              </View>
              <View>
                <AText fontSize={10} color={colors.textSecondary}>{translate('expenses')}</AText>
                <AText fontSize={13} bold tabular color={colors.brandDanger}>
                  {formatAmount(activeSummary.currencyCode, activeSummary.spent)}
                </AText>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <AText fontSize={10} color={colors.textSecondary}>{translate('monthly_summary_budgets_met')}</AText>
                <AText fontSize={13} bold tabular color={colors.text}>
                  {`${activeSummary.budgetsMet} / ${activeSummary.budgetsTotal}`}
                </AText>
              </View>
            </View>
          </AGlassCard>

          {/* Top 3 Categories */}
          {activeSummary.topCategories.length > 0 && (
            <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 16 }}>
              <AText fontSize={15} bold color={colors.text} style={{ marginBottom: 10 }}>
                {translate('top_spending_title')}
              </AText>
              <View style={{ gap: 10 }}>
                {activeSummary.topCategories.map((cat) => (
                  <View key={cat.name} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <AText fontSize={13} color={colors.text} style={{ flex: 1, marginRight: 8 }} numberOfLines={1}>
                      {cat.name}
                    </AText>
                    <AText fontSize={13} bold tabular color={colors.text}>
                      {`${formatAmount(activeSummary.currencyCode, cat.spent)} · ${cat.sharePercent}%`}
                    </AText>
                  </View>
                ))}
              </View>
            </AGlassCard>
          )}

          {/* Worth 5 Minutes */}
          <AGlassCard borderRadius={22} intensity={40} contentStyle={{ padding: 16 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                marginBottom: 10,
                gap: 6,
              }}
            >
              <MaterialCommunityIcons name="timer-sand" size={17} color={colors.brandWarning} />
              <AText fontSize={15} bold color={colors.text}>
                {translate('monthly_summary_worth_5_min')}
              </AText>
            </View>

            {activeSummary.worthFiveMinutes.length === 0 ? (
              <AText fontSize={13} color={colors.brandSuccess}>
                {translate('monthly_summary_all_clean')}
              </AText>
            ) : (
              <View style={{ gap: 10 }}>
                {activeSummary.worthFiveMinutes.map((todo) => {
                  const copy = formatTodoCopy(todo);
                  return (
                    <TouchableOpacity
                      key={todo.id}
                      disabled={!todo.searchQuery}
                      activeOpacity={0.75}
                      onPress={() => openTodoQuery(todo.searchQuery)}
                      style={{
                        padding: 12,
                        borderRadius: 14,
                        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                        borderWidth: 0.5,
                        borderColor: colors.listBorderColor,
                        flexDirection: 'row',
                        alignItems: 'center',
                      }}
                    >
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <AText fontSize={13} bold tabular color={colors.text}>{copy.title}</AText>
                        <AText fontSize={11} tabular color={colors.textSecondary} style={{ marginTop: 2 }}>{copy.subtitle}</AText>
                      </View>
                      {!!todo.searchQuery && (
                        <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </AGlassCard>

          {/* Share Summary Button */}
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleShare}
            hitSlop={{
              top: 10, bottom: 10, left: 10, right: 10,
            }}
            accessibilityRole="button"
            accessibilityLabel="Compartir resumen mensual"
            style={{
              minHeight: 44,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              paddingVertical: 12,
              paddingHorizontal: 16,
              borderRadius: 16,
              backgroundColor: colors.primary,
              gap: 8,
            }}
          >
            <Ionicons name="share-outline" size={18} color={colors.primaryContrast || '#FFFFFF'} />
            <AText fontSize={14} bold color={colors.primaryContrast || '#FFFFFF'}>
              Compartir
            </AText>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}
