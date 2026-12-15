import React, { useEffect, useMemo, useState } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { useSelector } from 'react-redux';
import axios from 'axios';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import {
  AI_WIDGETS_TAG_NAME,
  AiWidgetConfig,
  parseWidgetRegistryFromDescription,
} from '../../lib/ai-widgets';
import { calculateWhisperCashflow } from '../../lib/whisper-analytics';
import translate from '../../i18n/locale';
import { AGlassCard, AProgressBar, AText } from './ALibrary';
import ErrorBoundary from './ErrorBoundary';

function SingleAiWidgetCard({ widget }: { widget: AiWidgetConfig }) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const netWorth = useSelector((state: RootState) => state.firefly.netWorth);
  const earned = useSelector((state: RootState) => state.firefly.earned);
  const spent = useSelector((state: RootState) => state.firefly.spent);
  const rangeEnd = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const budgets = useSelector((state: RootState) => state.budgets.budgets);
  const categories = useSelector((state: RootState) => state.categories.insightCategories);

  const earnedVal = earned ? parseFloat(earned[0]?.monetaryValue) || 0 : 0;
  const spentVal = spent ? Math.abs(parseFloat(spent[0]?.monetaryValue) || 0) : 0;
  const netWorthVal = netWorth ? parseFloat(netWorth[0]?.monetaryValue) || 0 : 0;
  const isClosed = moment(rangeEnd, 'YYYY-MM-DD').isValid()
    && moment(rangeEnd, 'YYYY-MM-DD').isBefore(moment(), 'day');

  const flow = useMemo(
    () => calculateWhisperCashflow({
      earned: earnedVal,
      totalSpent: spentVal,
      budgets,
      isClosedPeriod: isClosed,
    }),
    [earnedVal, spentVal, budgets, isClosed],
  );

  const accent = widget.accentColor || colors.primary;

  const renderBody = () => {
    if (widget.kind === 'kpi') {
      let displayVal = formatAmount(currentCode, flow.freeCashflow);
      if (widget.metric === 'net_worth') displayVal = formatAmount(currentCode, netWorthVal);
      else if (widget.metric === 'total_spent') displayVal = formatAmount(currentCode, spentVal);
      else if (widget.metric === 'total_earned') displayVal = formatAmount(currentCode, earnedVal);
      else if (widget.metric === 'savings_rate') displayVal = `${flow.savingsRate}%`;

      return (
        <AText fontSize={26} bold tabular color={accent} style={{ marginTop: 6 }}>
          {displayVal}
        </AText>
      );
    }

    if (widget.kind === 'category_bars') {
      const allowed = (widget.categoryFilter || []).map((c) => c.toLowerCase());
      const rows = (categories || [])
        .filter((c) => c && c.name !== 'total' && c.name !== 'perday' && c.expense < 0)
        .filter((c) => allowed.length === 0 || allowed.some((f) => c.name.toLowerCase().includes(f)))
        .sort((a, b) => Math.abs(b.expense) - Math.abs(a.expense))
        .slice(0, widget.limit || 5);
      const maxVal = Math.abs(rows[0]?.expense || 1);

      return (
        <View style={{ gap: 8, marginTop: 8 }}>
          {rows.map((r) => {
            const val = Math.abs(r.expense);
            const pct = Math.max(5, Math.round((val / maxVal) * 100));
            return (
              <View key={r.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <AText fontSize={12} color={colors.text} numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>
                    {r.name}
                  </AText>
                  <AText fontSize={12} bold tabular color={colors.text}>
                    {formatAmount(r.currencyCode || currentCode, val)}
                  </AText>
                </View>
                <AProgressBar color={accent} value={pct} />
              </View>
            );
          })}
        </View>
      );
    }

    if (widget.kind === 'budget_watch') {
      const allowed = (widget.budgetFilter || []).map((b) => b.toLowerCase());
      const rows = (budgets || [])
        .filter((b) => b.attributes?.active)
        .filter((b) => allowed.length === 0 || allowed.some((f) => b.attributes.name.toLowerCase().includes(f)))
        .slice(0, widget.limit || 4);

      return (
        <View style={{ gap: 8, marginTop: 8 }}>
          {rows.map((b) => {
            const spentAmt = b.differenceFloat < 0 ? Math.abs(b.differenceFloat) : 0;
            const limitAmt = parseFloat(String(b.limit || 0)) || 0;
            const pct = limitAmt > 0 ? Math.min(100, Math.round((spentAmt / limitAmt) * 100)) : 0;
            return (
              <View key={b.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <AText fontSize={12} color={colors.text} numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>
                    {b.attributes.name}
                  </AText>
                  <AText fontSize={12} bold tabular color={pct > 90 ? colors.brandDanger : colors.text}>
                    {`${pct}% · ${formatAmount(b.currencyCode || currentCode, spentAmt)}`}
                  </AText>
                </View>
                <AProgressBar color={pct > 90 ? colors.brandDanger : accent} value={pct} />
              </View>
            );
          })}
        </View>
      );
    }

    return (
      <AText fontSize={13} color={colors.textSecondary} style={{ marginTop: 6 }}>
        {widget.noteText || ''}
      </AText>
    );
  };

  return (
    <AGlassCard borderRadius={20} intensity={40} contentStyle={{ padding: 15 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <AText fontSize={15} bold color={colors.text} numberOfLines={1}>
              {widget.title}
            </AText>
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 6,
                backgroundColor: isDark ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.12)',
              }}
            >
              <AText fontSize={9} bold color="#6366F1">
                {`${translate('ai_widget_badge')} v${widget.version}`}
              </AText>
            </View>
          </View>
          {!!widget.subtitle && (
            <AText fontSize={11} color={colors.textSecondary} style={{ marginTop: 2 }}>
              {widget.subtitle}
            </AText>
          )}
        </View>

        {isGloballyHidden && (
          <TouchableOpacity
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
              toggleReveal();
            }}
            style={{
              padding: 5,
              borderRadius: 10,
              backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)',
            }}
          >
            <Ionicons
              name={isRevealed ? 'eye-outline' : 'eye-off-outline'}
              size={14}
              color={colors.textSecondary}
            />
          </TouchableOpacity>
        )}
      </View>

      {renderBody()}
    </AGlassCard>
  );
}

export default function AiWidgetsSection() {
  const backendURL = useSelector((state: RootState) => state.configuration.backendURL);
  const [widgets, setWidgets] = useState<AiWidgetConfig[]>([]);

  useEffect(() => {
    let active = true;
    if (!backendURL || !axios.defaults.headers.Authorization) {
      return () => {
        active = false;
      };
    }
    (async () => {
      try {
        const res = await axios.get(
          `${backendURL.replace(/\/+$/, '')}/api/v1/tags/${encodeURIComponent(AI_WIDGETS_TAG_NAME)}`,
          { timeout: 10000 },
        );
        if (active) {
          const registry = parseWidgetRegistryFromDescription(res?.data?.data?.attributes?.description);
          setWidgets(registry.widgets);
        }
      } catch {
        // 404 is expected until user creates their first AI widget via MCP; never trigger OfflineNotice
      }
    })();
    return () => {
      active = false;
    };
  }, [backendURL]);

  if (widgets.length === 0) {
    return null;
  }

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 14, gap: 10 }}>
      {widgets.map((widget) => (
        <ErrorBoundary key={widget.id}>
          <SingleAiWidgetCard widget={widget} />
        </ErrorBoundary>
      ))}
    </View>
  );
}
