import React, { useMemo } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { useSelector } from 'react-redux';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { CommonActions, useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { buildTopSpendingCategories } from '../../lib/whisper-analytics';
import { getCategoryVisuals } from '../../lib/category-visuals';
import translate from '../../i18n/locale';
import { AGlassCard, AText } from './ALibrary';

export default function WhisperTopSpendingCard() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  const insightCategories = useSelector((state: RootState) => state.categories.insightCategories);
  const startDate = useSelector((state: RootState) => state.firefly.rangeDetails.start);

  const { totalSpent, items } = useMemo(
    () => buildTopSpendingCategories(insightCategories, 6),
    [insightCategories],
  );

  if (items.length === 0) {
    return null;
  }

  const maxSpent = items[0]?.spent || 1;

  const openCategoryTransactions = (id: string, name: string) => {
    const query = name === 'Sin categoría'
      ? 'has_any_category:false'
      : `category_is:"${name}"`;
    navigation.dispatch(
      CommonActions.navigate(translate('navigation_transactions_tab'), {
        screen: 'TransactionsScreen',
        merge: true,
        params: {
          id,
          transactionSearch: query,
          startDate: new Date(`${startDate}T12:00:00`),
          forceRefresh: true,
        },
      }),
    );
  };

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 16 }}>
      <AGlassCard borderRadius={22} intensity={50} contentStyle={{ padding: 16 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <View>
            <AText fontSize={16} bold color={colors.text}>
              {translate('top_spending_title')}
            </AText>
            <AText fontSize={11} tabular color={colors.textSecondary} style={{ marginTop: 1 }}>
              {translate('top_spending_period_total', { amount: formatAmount(items[0].currencyCode, totalSpent) })}
            </AText>
          </View>

          {isGloballyHidden && (
            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                toggleReveal();
              }}
              hitSlop={{
                top: 8, bottom: 8, left: 8, right: 8,
              }}
              accessibilityLabel={isRevealed ? 'Ocultar bloque' : 'Revelar bloque'}
              style={{
                padding: 6,
                borderRadius: 12,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
              }}
            >
              <Ionicons
                name={isRevealed ? 'eye-outline' : 'eye-off-outline'}
                size={16}
                color={colors.textSecondary}
              />
            </TouchableOpacity>
          )}
        </View>

        <View style={{ gap: 10 }}>
          {items.map((item) => {
            const visual = getCategoryVisuals(item.name, 'withdrawal');
            const iconBg = isDark ? visual.bgDark : visual.bgLight;
            const barWidthPercent = Math.max(6, Math.round((item.spent / maxSpent) * 100));

            return (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.75}
                onPress={() => openCategoryTransactions(item.id, item.name)}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 5 }}>
                  <View
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 10,
                      backgroundColor: iconBg,
                      justifyContent: 'center',
                      alignItems: 'center',
                      marginRight: 10,
                    }}
                  >
                    <MaterialCommunityIcons
                      name={visual.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']}
                      size={15}
                      color={visual.color}
                    />
                  </View>

                  <View style={{ flex: 1, marginRight: 8 }}>
                    <AText fontSize={13} bold numberOfLines={1} color={colors.text}>
                      {item.name}
                    </AText>
                  </View>

                  <View style={{ alignItems: 'flex-end' }}>
                    <AText fontSize={13} bold tabular color={colors.text}>
                      {formatAmount(item.currencyCode, item.spent)}
                    </AText>
                    <AText fontSize={10} tabular color={colors.textSecondary}>
                      {`${item.sharePercent}%`}
                    </AText>
                  </View>
                </View>

                <View
                  style={{
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
                    overflow: 'hidden',
                    marginLeft: 40,
                  }}
                >
                  <View
                    style={{
                      width: `${barWidthPercent}%`,
                      height: '100%',
                      borderRadius: 3,
                      backgroundColor: visual.color,
                    }}
                  />
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </AGlassCard>
    </View>
  );
}
