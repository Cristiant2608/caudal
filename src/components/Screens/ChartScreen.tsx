import React, {
  useCallback, useMemo, useRef, useState,
} from 'react';
import { TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useDispatch, useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PagerView from 'react-native-pager-view';
import * as Haptics from 'expo-haptics';

import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import translate from '../../i18n/locale';
import AssetsHistoryChart from '../Charts/AssetsHistoryChart';
import BalanceHistoryChart from '../Charts/BalanceHistoryChart';
import MoneyFlowSankey from '../Charts/MoneyFlowSankey';
import CategoryBreakdownChart from '../UI/CategoryBreakdownChart';
import { AText } from '../UI/ALibrary';

export default function ChartScreen() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const safeAreaInsets = useSafeAreaInsets();
  const start = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const end = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode);
  const prevFiltersRef = useRef<string>(undefined);
  const viewPagerRef = useRef<PagerView>(null);
  const dispatch = useDispatch<RootDispatch>();

  const [activeTab, setActiveTab] = useState(0);

  const tabs = useMemo(() => [
    { key: 'flow', label: translate('chart_tab_flow') },
    { key: 'balance', label: translate('chart_tab_balance') },
    { key: 'categories', label: translate('chart_tab_categories') },
    { key: 'history', label: translate('chart_tab_history') },
  ], []);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const fetchData = () => {
        if (isActive) {
          dispatch.firefly.getAccountChart();
          dispatch.firefly.getBalanceChart();
          dispatch.categories.getInsightCategories();
          dispatch.budgets.getInsightBudgets();
        }
      };

      if (prevFiltersRef.current !== `${start}-${end}-${currentCode}`) {
        fetchData();
        prevFiltersRef.current = `${start}-${end}-${currentCode}`;
      }

      return () => {
        isActive = false;
      };
    }, [start, end, currentCode, dispatch]),
  );

  const handleSelectTab = (index: number) => {
    if (index === activeTab) return;
    Haptics.selectionAsync().catch();
    setActiveTab(index);
    viewPagerRef.current?.setPage(index);
  };

  return (
    <View
      style={{
        flex: 1,
        paddingTop: safeAreaInsets.top + 68,
        backgroundColor: colors.backgroundColor,
      }}
    >
      {/* Clean iOS Segmented Control */}
      <View
        style={{
          marginHorizontal: 16,
          marginTop: 4,
          marginBottom: 8,
          padding: 3,
          borderRadius: 14,
          borderCurve: 'continuous',
          flexDirection: 'row',
          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.06)',
          borderWidth: 0.5,
          borderColor: colors.listBorderColor,
        }}
      >
        {tabs.map((tab, index) => {
          const active = activeTab === index;
          return (
            <TouchableOpacity
              key={tab.key}
              activeOpacity={0.8}
              onPress={() => handleSelectTab(index)}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 11,
                borderCurve: 'continuous',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? colors.tileBackgroundColor : 'transparent',
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <AText
                fontSize={12}
                bold={active}
                color={active ? colors.text : colors.textSecondary}
                numberOfLines={1}
              >
                {tab.label}
              </AText>
            </TouchableOpacity>
          );
        })}
      </View>

      <PagerView
        ref={viewPagerRef}
        initialPage={0}
        style={{ flex: 1 }}
        scrollEnabled={false}
        onPageSelected={(e) => setActiveTab(e.nativeEvent.position)}
      >
        <MoneyFlowSankey key="flow" />
        <BalanceHistoryChart key="balance" />
        <CategoryBreakdownChart key="categories" />
        <AssetsHistoryChart key="history" />
      </PagerView>
    </View>
  );
}
