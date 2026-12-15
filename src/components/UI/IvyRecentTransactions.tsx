import React from 'react';
import {
  ActionSheetIOS,
  Platform,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import moment from 'moment';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { useThemeColors } from '../../lib/common';
import { useBlockPrivateNumberFormat } from '../../lib/use-private-number-format';
import { AGlassCard, AText } from './ALibrary';
import translate from '../../i18n/locale';
import { getCategoryVisuals } from '../../lib/category-visuals';

interface TransactionSplit {
  description: string;
  amount: string;
  currency_code?: string; // eslint-disable-line camelcase
  currencyCode?: string;
  date?: string;
  type?: 'withdrawal' | 'deposit' | 'transfer';
  source_name?: string; // eslint-disable-line camelcase
  sourceName?: string;
  destination_name?: string; // eslint-disable-line camelcase
  destinationName?: string;
  category_name?: string; // eslint-disable-line camelcase
  categoryName?: string;
}

interface TransactionGroup {
  id: string;
  attributes: {
    transactions: TransactionSplit[];
    groupTitle?: string;
  };
}

interface IvyRecentTransactionsProps {
  transactions: TransactionGroup[];
}

export default function IvyRecentTransactions({
  transactions,
}: IvyRecentTransactionsProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const {
    formatAmount,
    isGloballyHidden,
    isRevealed,
    toggleReveal,
  } = useBlockPrivateNumberFormat();

  if (!transactions || transactions.length === 0) {
    return null;
  }

  // Tomar los últimos 6 movimientos
  const recent = transactions.slice(0, 6);

  const goToDetail = (id: string) => {
    navigation.dispatch(CommonActions.navigate({
      name: translate('navigation_transactions_tab') || 'Transactions',
      params: {
        screen: 'TransactionDetailScreen',
        params: { id },
      },
    }));
  };

  const goToAll = () => {
    navigation.dispatch(CommonActions.navigate({
      name: translate('navigation_transactions_tab') || 'Transactions',
    }));
  };

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 20 }}>
      {/* Cabecera de Sección */}
      <View style={{
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10,
      }}
      >
        <AText fontSize={18} bold>
          {translate('overview_recent')}
        </AText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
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
          <TouchableOpacity
            onPress={goToAll}
            hitSlop={{
              top: 8, bottom: 8, left: 8, right: 8,
            }}
            style={{ minHeight: 40, justifyContent: 'center' }}
          >
            <AText fontSize={13} bold color={colors.blue || colors.brandInfo}>
              {translate('overview_see_all')}
            </AText>
          </TouchableOpacity>
        </View>
      </View>

      {/* Lista de Movimientos estilo Ivy Wallet con Liquid Glass iOS 27 */}
      <AGlassCard
        borderRadius={22}
        intensity={50}
        contentStyle={{ overflow: 'hidden' }}
      >
        {recent.map((group, index) => {
          const split = group.attributes.transactions?.[0];
          if (!split) return null;

          const type = split.type || 'withdrawal';
          const categoryName = split.category_name || split.categoryName || '';
          const description = split.description || translate('tx_default_description');
          const currency = split.currency_code || split.currencyCode || 'USD';
          const amountNum = parseFloat(split.amount) || 0;
          const formattedVal = formatAmount(currency, amountNum);

          const visual = getCategoryVisuals(categoryName || description, type);
          const iconBg = colorScheme === 'dark' ? visual.bgDark : visual.bgLight;

          let amountColor = colors.text;
          let amountPrefix = '';
          if (type === 'deposit') {
            amountColor = colors.brandSuccess;
            amountPrefix = '+';
          } else if (type === 'withdrawal') {
            amountColor = colors.brandDanger;
            amountPrefix = '-';
          } else if (type === 'transfer') {
            amountColor = colors.blue || colors.brandInfo;
          }

          const account = type === 'withdrawal'
            ? (split.source_name || split.sourceName)
            : (split.destination_name || split.destinationName);

          const timeText = split.date ? moment(split.date).format('D MMM · HH:mm') : '';
          const subtitle = [account, categoryName, timeText].filter(Boolean).join(' • ');

          const isLast = index === recent.length - 1;

          return (
            <TouchableOpacity
              key={group.id}
              onPress={() => goToDetail(group.id)}
              onLongPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch();
                if (Platform.OS === 'ios') {
                  ActionSheetIOS.showActionSheetWithOptions(
                    {
                      title: description,
                      message: `${amountPrefix}${formattedVal} • ${subtitle}`,
                      options: [
                        translate('cancel'),
                        translate('accounts_edit'),
                        translate('tx_copy_detail'),
                      ],
                      cancelButtonIndex: 0,
                    },
                    async (buttonIndex) => {
                      if (buttonIndex === 1) {
                        goToDetail(group.id);
                      } else if (buttonIndex === 2) {
                        await Clipboard.setStringAsync(`${description}: ${amountPrefix}${formattedVal} (${subtitle})`);
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
                      }
                    },
                  );
                }
              }}
              activeOpacity={0.7}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 14,
                paddingVertical: 11,
                borderBottomWidth: isLast ? 0 : 0.5,
                borderColor: colors.listBorderColor,
              }}
            >
              {/* Icono de Categoría estilo Ivy Wallet */}
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  backgroundColor: iconBg,
                  justifyContent: 'center',
                  alignItems: 'center',
                  marginRight: 12,
                }}
              >
                <MaterialCommunityIcons
                  name={visual.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name']}
                  size={19}
                  color={visual.color}
                />
              </View>

              {/* Información Central */}
              <View style={{ flex: 1, marginRight: 10 }}>
                <AText fontSize={14} bold numberOfLines={1}>
                  {description}
                </AText>
                <AText fontSize={11} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
                  {subtitle}
                </AText>
              </View>

              {/* Importe a la derecha */}
              <View style={{ alignItems: 'flex-end' }}>
                <AText fontSize={15} bold tabular color={amountColor}>
                  {`${amountPrefix}${formattedVal}`}
                </AText>
              </View>
            </TouchableOpacity>
          );
        })}
      </AGlassCard>
    </View>
  );
}
