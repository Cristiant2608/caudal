import React, {
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Platform,
  RefreshControl,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import moment from 'moment';
import { SwipeListView } from 'react-native-swipe-list-view';
import {
  Ionicons,
  MaterialCommunityIcons,
  MaterialIcons,
} from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useDispatch, useSelector } from 'react-redux';
import {
  CommonActions,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GetTransactionsPayload, TransactionSplitType, TransactionType } from '../../models/transactions';
import { RootDispatch, RootState } from '../../store';
import translate from '../../i18n/locale';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { getCategoryVisuals } from '../../lib/category-visuals';
import { maskDescriptionForPrivacy } from '../../lib/whisper-analytics';
import { cleanMerchantName } from '../../lib/merchant-cleaner';
import { extractUncategorizedTransactions } from '../../lib/uncategorized-triage';
import {
  compareMoneyToZero,
  formatCurrencyAmount,
  getAccountClosingBalancesByDay,
  getMovementNetTotals,
  getMovementRowTotals,
  normalizeCurrencyCode,
} from '../../lib/movement-totals';
import { ScreenType } from '../../types/screen';
import {
  APressable, AStackFlex, AText, AView,
} from '../UI/ALibrary';
import AFilterButton from '../UI/ALibrary/AFilterButton';
import AButton from '../UI/ALibrary/AButton';
import ADateFilterButton from '../UI/ALibrary/ADateFilterButton';
import UncategorizedTriageModal from '../UI/UncategorizedTriageModal';

const ITEM_HEIGHT = 60;

const movementPrefix = (type: string) => {
  if (type === 'deposit') return '+';
  if (type === 'withdrawal') return '-';
  return '';
};

const resetTransactionsDates = (transactions: TransactionSplitType[]) => transactions.map((t) => ({
  ...t,
  date: new Date().toISOString(),
}));

function ListFooterComponent({ onLoadMore, initLoading }) {
  const { colors } = useThemeColors();
  const loading = useSelector((state: RootState) => state.loading.effects.transactions.getMoreTransactions?.loading);
  const { page, totalPages } = useSelector((state: RootState) => state.transactions);

  return useMemo(() => (loading || initLoading || (page < totalPages)) && (
    <AStackFlex
      style={{
        height: ITEM_HEIGHT,
      }}
    >
      {(loading || initLoading) && (
      <AStackFlex py={10} px={10}>
        <ActivityIndicator color={colors.text} />
      </AStackFlex>
      )}
      {(!initLoading && !loading && (page < totalPages)) && (
        <AButton style={{ height: 44, borderRadius: 12 }} mx={30} onPress={onLoadMore}>
          <AStackFlex row>
            <Ionicons name="cloud-download" size={16} color={colors.text} style={{ margin: 5 }} />
            <AText fontSize={15} color={colors.text}>{translate('load_more')}</AText>
          </AStackFlex>
        </AButton>
      )}
    </AStackFlex>
  ), [
    colors,
    page,
    totalPages,
    loading,
    initLoading,
    onLoadMore,
  ]);
}

async function deleteAlert(transaction: TransactionType, rowMap, closeRow, deleteRow) {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch();
  Alert.alert(
    translate('transaction_list_alert_title'),
    `${translate('transaction_list_alert_text')}\n`
    + `${transaction?.attributes?.transactions[0]?.description}\n`
    + `${moment(transaction?.attributes?.transactions[0]?.date).format('ll')} • ${transaction?.attributes?.transactions[0]?.categoryName || ''}\n`,
    [
      {
        text: translate('transaction_list_delete_button'),
        onPress: () => deleteRow(transaction?.id),
        style: 'destructive',
      },
      {
        text: translate('transaction_list_cancel_button'),
        onPress: () => closeRow(transaction?.id, rowMap),
        style: 'cancel',
      },
    ],
  );
}

function RenderItemBase({
  item,
  onDelete,
}: {
  item: TransactionType;
  onDelete: (id: string) => void;
}) {
  const { colors, colorScheme } = useThemeColors();
  const formatAmount = usePrivateNumberFormat();
  const hideBalance = useSelector((state: RootState) => state.configuration.hideBalance);
  const hideDescriptions = useSelector((state: RootState) => state.configuration.hideTransactionDescriptions ?? false);
  const navigation = useNavigation();
  const dispatch = useDispatch<RootDispatch>();

  const goToEdit = (id: string, payload: { splits: TransactionSplitType[]; groupTitle: string; }) => navigation.dispatch(
    CommonActions.navigate({
      name: 'TransactionDetailScreen',
      params: {
        id,
        payload,
      },
    }),
  );

  const goToDuplicate = (payload: { splits: TransactionSplitType[]; groupTitle: string; }) => navigation.dispatch(
    CommonActions.navigate({
      name: 'TransactionCreateScreen',
      params: {
        payload,
      },
    }),
  );

  const split = item.attributes?.transactions?.[0];
  const type = split?.type || 'transfer';

  const amountTotals = getMovementRowTotals(item.attributes.transactions);
  const formattedVal = hideBalance
    ? '••••'
    : amountTotals.map(({ amount, currencyCode, type: totalType }) => (
      formatCurrencyAmount(amount, currencyCode, formatAmount, {
        showCurrencyCode: amountTotals.length > 1,
        prefix: movementPrefix(totalType),
      })
    )).filter(Boolean).join(' · ');

  let amountColor = colors.brandInfo;

  if (type === 'deposit') {
    amountColor = colors.brandSuccess;
  } else if (type === 'withdrawal') {
    amountColor = colors.brandDanger;
  } else if (type === 'transfer') {
    amountColor = colors.blue || colors.brandInfo;
  } else if (type === 'opening balance') {
    amountColor = colors.brandNeutral;
  }

  const visual = getCategoryVisuals(split?.categoryName || split?.description, type as 'withdrawal' | 'deposit' | 'transfer');
  const iconName = visual.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  const iconBg = colorScheme === 'dark' ? visual.bgDark : visual.bgLight;
  const iconColor = visual.color;

  const rawDescriptionText = `${item.attributes.groupTitle ? `${item.attributes.groupTitle}: ` : ''}${split?.description || ''}`;
  const cleanedDescriptionText = item.attributes.groupTitle
    ? item.attributes.groupTitle
    : cleanMerchantName(split?.description || '');
  const descriptionText = hideBalance && hideDescriptions
    ? maskDescriptionForPrivacy(rawDescriptionText)
    : (cleanedDescriptionText || rawDescriptionText);
  const splitsCount = item.attributes.transactions.length;

  let accountName = '';
  if (type === 'withdrawal') {
    accountName = split?.sourceName || '';
  } else if (type === 'deposit') {
    accountName = split?.destinationName || '';
  } else if (split?.sourceName && split?.destinationName) {
    accountName = `${split.sourceName} → ${split.destinationName}`;
  } else {
    accountName = split?.sourceName || split?.destinationName || '';
  }

  const categoryName = split?.categoryName;
  const timeFormatted = split?.date ? moment(split.date).format('LT') : '';
  const tagsFormatted = split?.tags && split.tags.length > 0
    ? split.tags.map((t) => `#${t}`).join(' ')
    : '';

  const secondLineParts = [
    splitsCount > 1 ? translate('tx_parts_count', { count: splitsCount }) : '',
    accountName,
    categoryName,
    timeFormatted,
    tagsFormatted,
  ].filter(Boolean);
  const secondLineText = secondLineParts.join(' · ');

  const createQuickRuleFromTransaction = async () => {
    const triggerText = (split?.description || '').trim();
    const targetCategory = (split?.categoryName || '').trim();
    const targetBudget = (split?.budgetName || '').trim();
    if (!triggerText || (!targetCategory && !targetBudget)) {
      Alert.alert(
        translate('rule_automate_action'),
        translate('rule_missing_target'),
      );
      return;
    }

    try {
      const groupsRes = await dispatch.configuration.apiFetch({ url: '/api/v1/rule-groups?limit=10' }) as {
        data?: Array<{ id: string }>;
      };
      const ruleGroupId = groupsRes?.data?.[0]?.id || '1';
      const actions: Array<{ type: string; value: string; active: boolean }> = [];
      if (targetCategory) {
        actions.push({ type: 'set_category', value: targetCategory, active: true });
      }
      if (targetBudget) {
        actions.push({ type: 'set_budget', value: targetBudget, active: true });
      }

      await dispatch.configuration.apiPost({
        url: '/api/v1/rules',
        body: {
          title: `Auto: ${triggerText.slice(0, 40)} -> ${targetCategory || targetBudget}`,
          rule_group_id: String(ruleGroupId),
          trigger: 'store-journal',
          active: true,
          strict: false,
          stop_processing: false,
          triggers: [
            {
              type: 'description_contains',
              value: triggerText,
              active: true,
            },
          ],
          actions,
        },
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      Alert.alert(
        translate('rule_created_title'),
        translate('rule_created_body', { trigger: triggerText, target: targetCategory || targetBudget }),
      );
    } catch {
      Alert.alert('Error', translate('api_error_connection'));
    }
  };

  const showContextMenu = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch();
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: descriptionText,
          message: `${formattedVal} • ${secondLineText}`,
          options: [
            translate('cancel'),
            translate('edit') || 'Editar',
            translate('duplicate') || 'Duplicar para hoy',
            translate('rule_automate_action'),
            translate('tx_copy_detail'),
            translate('delete') || 'Eliminar',
          ],
          destructiveButtonIndex: 5,
          cancelButtonIndex: 0,
        },
        async (buttonIndex) => {
          if (buttonIndex === 1) {
            goToEdit(item.id, {
              splits: item.attributes.transactions,
              groupTitle: item.attributes.groupTitle,
            });
          } else if (buttonIndex === 2) {
            goToDuplicate({
              splits: resetTransactionsDates(item.attributes.transactions),
              groupTitle: item.attributes.groupTitle || '',
            });
          } else if (buttonIndex === 3) {
            await createQuickRuleFromTransaction();
          } else if (buttonIndex === 4) {
            await Clipboard.setStringAsync(`${descriptionText}: ${formattedVal} (${secondLineText})`);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
          } else if (buttonIndex === 5) {
            deleteAlert(item, null, () => {}, onDelete);
          }
        },
      );
    } else {
      goToDuplicate({
        splits: resetTransactionsDates(item.attributes.transactions),
        groupTitle: item.attributes.groupTitle || '',
      });
    }
  };

  return (
    <APressable
      style={{
        minHeight: ITEM_HEIGHT,
        backgroundColor: colors.tileBackgroundColor,
        borderTopWidth: 0.5,
        borderColor: colors.listBorderColor,
        paddingHorizontal: 12,
        paddingVertical: splitsCount > 1 ? 10 : 8,
        justifyContent: 'center',
      }}
      onPress={() => {
        goToEdit(item.id, {
          splits: item.attributes.transactions,
          groupTitle: item.attributes.groupTitle,
        });
      }}
      onLongPress={showContextMenu}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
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
            name={iconName}
            size={19}
            color={iconColor}
          />
        </View>

        <View style={{ flex: 1, justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AText
              fontSize={14}
              bold
              numberOfLines={1}
              style={{ flex: 1, marginRight: 8 }}
            >
              {descriptionText}
            </AText>
            <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
              {hideBalance ? (
                <AText fontSize={14} bold tabular color={colors.textSecondary}>
                  ••••
                </AText>
              ) : amountTotals.map(({ amount, currencyCode, type: totalType }) => (
                <AText
                  key={`${currencyCode}:${totalType}`}
                  fontSize={14}
                  bold
                  tabular
                  color={amountTotals.length === 1 ? amountColor : colors.text}
                >
                  {formatCurrencyAmount(amount, currencyCode, formatAmount, {
                    showCurrencyCode: amountTotals.length > 1,
                    prefix: movementPrefix(totalType),
                  })}
                </AText>
              ))}
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
            <AText
              fontSize={12}
              numberOfLines={1}
              color={colors.textSecondary}
              style={{ flex: 1 }}
            >
              {secondLineText}
            </AText>
          </View>
        </View>
      </View>

      {/* Desglose inline de Splits estilo Whisper Money */}
      {splitsCount > 1 && (
        <View
          style={{
            marginTop: 8,
            marginLeft: 50,
            paddingLeft: 10,
            borderLeftWidth: 1.5,
            borderLeftColor: colors.listBorderColor,
            gap: 4,
          }}
        >
          {item.attributes.transactions.slice(0, 4).map((part) => {
            const partLabel = part.categoryName
              || (hideBalance && hideDescriptions
                ? maskDescriptionForPrivacy(part.description || '')
                : cleanMerchantName(part.description));
            return (
              <View
                key={`${part.categoryName || ''}-${part.description || ''}-${part.amount}`}
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <AText fontSize={11} color={colors.textSecondary} numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>
                  {partLabel}
                </AText>
                {normalizeCurrencyCode(part.currencyCode) ? (
                  <AText fontSize={11} bold tabular color={colors.textSecondary}>
                    {hideBalance ? '••••' : formatCurrencyAmount(part.amount, part.currencyCode, formatAmount, {
                      showCurrencyCode: amountTotals.length > 1,
                      prefix: movementPrefix(part.type),
                    })}
                  </AText>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </APressable>
  );
}

const RenderItem = React.memo(RenderItemBase);

function RenderHiddenItemBase({ handleOnPressCopy, handleOnPressDelete }: {
  handleOnPressCopy: () => void;
  handleOnPressDelete: () => void;
}) {
  const { colors } = useThemeColors();

  return (
    <AStackFlex row>
      <APressable
        style={{
          height: ITEM_HEIGHT,
          width: '50%',
          backgroundColor: colors.brandWarning,
          paddingHorizontal: 10,
          borderTopWidth: 0.5,
          borderColor: colors.listBorderColor,
        }}
        onPress={handleOnPressCopy}
      >
        <AStackFlex alignItems="flex-start">
          <AStackFlex style={{ width: 70 }}>
            <MaterialIcons name="content-copy" color="white" size={17} />
            <AText color="white" fontSize={12} bold>
              {translate('transaction_clone')}
            </AText>
          </AStackFlex>
        </AStackFlex>
      </APressable>
      <APressable
        style={{
          height: ITEM_HEIGHT,
          width: '50%',
          backgroundColor: colors.red,
          paddingHorizontal: 10,
          borderTopWidth: 0.5,
          borderColor: colors.listBorderColor,
        }}
        onPress={handleOnPressDelete}
      >
        <AStackFlex alignItems="flex-end">
          <AStackFlex style={{ width: 70 }}>
            <MaterialIcons name="delete" color="white" size={17} />
            <AText color="white" fontSize={12} bold>
              {translate('transaction_delete')}
            </AText>
          </AStackFlex>
        </AStackFlex>
      </APressable>
    </AStackFlex>
  );
}

const RenderHiddenItem = React.memo(RenderHiddenItemBase);

const getFriendlyDate = (dateStr: string) => {
  if (!moment(dateStr, 'YYYY-MM-DD', true).isValid()) {
    return dateStr;
  }
  const dateMoment = moment(dateStr, 'YYYY-MM-DD');
  const today = moment().startOf('day');
  const yesterday = moment().subtract(1, 'days').startOf('day');

  if (dateMoment.isSame(today, 'day')) {
    return translate('today') || 'Hoy';
  }
  if (dateMoment.isSame(yesterday, 'day')) {
    return translate('yesterday') || 'Ayer';
  }
  return dateMoment.format('LL');
};

export default function TransactionsScreen({ navigation, route }: ScreenType) {
  const { params } = route;
  const { colors, colorScheme } = useThemeColors();
  const formatAmount = usePrivateNumberFormat();
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState<boolean>(false);
  const [transactions, setTransactions] = useState<TransactionType[]>([]);
  const [search, setSearch] = useState('');
  const defaultStart = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const [start, setStartDate] = useState<Date>(new Date(`${defaultStart}T12:00:00`));
  const defaultEnd = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const [end] = useState<Date>(new Date(`${defaultEnd}T12:00:00`));
  const [account, setAccount] = useState<string>('');
  const [type, setType] = useState<'' | 'withdrawal' | 'deposit' | 'transfer'>('');
  const [currentCode, setCurrentCode] = useState('');
  const [hasLocalMutations, setHasLocalMutations] = useState(false);
  const [triageVisible, setTriageVisible] = useState(false);
  const deletingIdsRef = useRef<Set<string>>(new Set());

  const accounts = useSelector((state: RootState) => state.accounts.accounts);
  const hideBalance = useSelector((state: RootState) => Boolean(state.configuration.hideBalance));
  const hasMoreTransactions = useSelector((state: RootState) => state.transactions.page < state.transactions.totalPages);

  const {
    accounts: {
      getAccounts,
    },
    transactions: {
      getMoreTransactions,
      getTransactions,
      deleteTransaction,
    },
  } = useDispatch<RootDispatch>();

  const onLoadMore = useCallback(async () => {
    const payload: GetTransactionsPayload = {
      start,
      end,
      type,
      currentCode,
      account,
      search,
    };
    const effectTransactions = await getMoreTransactions(payload);
    setTransactions((prev) => [...prev, ...effectTransactions]);
  }, [start, end, type, currentCode, account, search, getMoreTransactions]);

  const onLoad = useCallback(async (overrideSearch?: string, overrideStart?: Date) => {
    const effectiveSearch = typeof overrideSearch === 'string' ? overrideSearch : search;
    const effectiveStart = overrideStart instanceof Date ? overrideStart : start;
    const payload: GetTransactionsPayload = {
      start: effectiveStart,
      end,
      type,
      currentCode,
      account,
      search: effectiveSearch,
    };
    setLoading(true);
    const effectTransactions = await getTransactions(payload);
    if (hasLocalMutations) {
      await getAccounts().catch(() => {});
      setHasLocalMutations(false);
    }
    setTransactions(effectTransactions);
    setLoading(false);
  }, [start, end, type, currentCode, account, search, hasLocalMutations, getAccounts, getTransactions]);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const incomingSearch = params?.transactionSearch;
      const incomingStartDate = params?.startDate;
      const shouldRefresh = params?.forceRefresh === true || incomingSearch !== undefined;

      if (incomingSearch !== undefined) {
        setSearch(incomingSearch);
        params.transactionSearch = undefined;
      }

      if (incomingStartDate !== undefined) {
        setStartDate(incomingStartDate);
        params.startDate = undefined;
      }

      if (shouldRefresh) {
        if (isActive) {
          navigation.setParams({ forceRefresh: false });
          onLoad(incomingSearch, incomingStartDate).catch();
        }
      }

      return () => {
        isActive = false;
      };
    }, [params, onLoad, navigation]),
  );

  useEffect(() => {
    onLoad().catch();
  }, [type, currentCode, start, account]);

  const closeRow = useCallback((rowKey: string | number, rowMap: { [x: string]: { closeRow: () => void; }; }) => {
    if (rowMap[rowKey]) {
      rowMap[rowKey].closeRow();
    }
  }, []);

  const deleteRow = useCallback((id: string) => {
    if (!id || deletingIdsRef.current.has(id)) return;
    deletingIdsRef.current.add(id);
    Promise.resolve(deleteTransaction(id)).finally(() => {
      deletingIdsRef.current.delete(id);
    });
    setHasLocalMutations(true);
    setTransactions((prevState) => prevState.filter((item) => item.id !== id));
  }, [deleteTransaction]);

  const goToDuplicate = useCallback((payload: { splits: TransactionSplitType[]; groupTitle: string; }) => navigation.dispatch(
    CommonActions.navigate({
      name: 'TransactionCreateScreen',
      params: {
        payload,
      },
    }),
  ), [navigation]);

  const resetFilters = () => {
    setType('');
    setCurrentCode('');
    setSearch('');
    setAccount('');
    setStartDate(new Date(`${defaultStart}T12:00:00`));
  };

  const selectedAccount = useMemo(() => {
    const matches = account ? accounts.filter(({ attributes }) => attributes.name === account) : [];
    if (matches.length !== 1) return null;
    const [{ id, attributes }] = matches;
    return {
      id,
      name: attributes.name,
      currencyCode: attributes.currencyCode,
      currentBalance: attributes.currentBalance,
      currentBalanceDate: attributes.currentBalanceDate,
    };
  }, [account, accounts]);

  const closingBalancesByDay = useMemo(() => getAccountClosingBalancesByDay({
    transactions,
    account: selectedAccount,
    hasSearch: search.trim().length > 0,
    hasTypeFilter: type !== '',
    hasCurrencyFilter: currentCode !== '',
    hasMoreTransactions,
    hasLocalMutations,
    startDate: start,
  }), [
    transactions,
    selectedAccount,
    search,
    type,
    currentCode,
    hasMoreTransactions,
    hasLocalMutations,
    start,
  ]);

  const filteredTotals = useMemo(() => (
    account && !selectedAccount ? [] : getMovementNetTotals(transactions, selectedAccount)
  ), [account, selectedAccount, transactions]);

  const uncategorizedItems = useMemo(
    () => extractUncategorizedTransactions(transactions),
    [transactions],
  );

  const keyExtractor = useCallback((item: TransactionType) => item.id, []);

  const renderTransactionItem = useCallback(
    (info: { item: TransactionType }) => <RenderItem item={info.item} onDelete={deleteRow} />,
    [deleteRow],
  );

  const renderHiddenTransactionItem = useCallback((data, rowMap) => (
    <RenderHiddenItem
      handleOnPressCopy={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch();
        goToDuplicate({
          splits: resetTransactionsDates(data.item.attributes.transactions),
          groupTitle: data.item.attributes.groupTitle || '',
        });
      }}
      handleOnPressDelete={() => deleteAlert(data.item, rowMap, closeRow, deleteRow)}
    />
  ), [goToDuplicate, closeRow, deleteRow]);

  const renderDaySectionHeader = useCallback(({ section }) => {
    const dayLabel = getFriendlyDate(section.title);
    const dayTotals = section.netTotals || [];
    const closingBal = closingBalancesByDay.get(section.title);

    return (
      <AView
        style={{
          backgroundColor: colors.backgroundColor,
          paddingHorizontal: 16,
          paddingTop: 14,
          paddingBottom: 6,
        }}
      >
        <View style={{
          flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8,
        }}
        >
          <AText fontSize={12} bold color={colors.textSecondary}>
            {dayLabel.toUpperCase()}
          </AText>

          <View style={{
            flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 1,
          }}
          >
            {dayTotals.length > 0 && (
              hideBalance ? (
                <AText
                  fontSize={12}
                  bold
                  tabular
                  color={colors.textSecondary}
                  style={{ marginRight: closingBal !== undefined ? 8 : 0 }}
                >
                  ••••
                </AText>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    marginRight: closingBal !== undefined ? 8 : 0,
                    gap: 4,
                  }}
                >
                  {dayTotals.map(({ currencyCode, amount }, idx) => {
                    const sign = compareMoneyToZero(amount);
                    const color = sign > 0 ? colors.brandSuccess : sign < 0 ? colors.brandDanger : colors.textSecondary;
                    return (
                      <React.Fragment key={currencyCode}>
                        {idx > 0 && (
                          <AText fontSize={12} color={colors.textSecondary}>·</AText>
                        )}
                        <AText fontSize={12} bold tabular color={color}>
                          {formatCurrencyAmount(amount, currencyCode, formatAmount, {
                            showCurrencyCode: dayTotals.length > 1,
                          })}
                        </AText>
                      </React.Fragment>
                    );
                  })}
                </View>
              )
            )}

            {closingBal !== undefined && selectedAccount && (
              <View
                style={{
                  backgroundColor: colors.brandNeutralLight,
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: 6,
                }}
              >
                <AText fontSize={11} bold tabular color={colors.brandNeutral}>
                  {`${translate('tx_running_balance')}: ${formatAmount(selectedAccount.currencyCode, closingBal)}`}
                </AText>
              </View>
            )}
          </View>
        </View>
      </AView>
    );
  }, [closingBalancesByDay, colors, hideBalance, formatAmount, selectedAccount]);

  const transactionSections = useMemo(
    () => {
      const byDay = new Map<string, TransactionType[]>();

      transactions.forEach((t) => {
        const date = t?.attributes?.transactions?.[0]?.date;
        const dayKey = date ? moment(date).format('YYYY-MM-DD') : 'Invalid date';

        const dayTransactions = byDay.get(dayKey);
        if (dayTransactions) {
          dayTransactions.push(t);
        } else {
          byDay.set(dayKey, [t]);
        }
      });

      return Array.from(byDay, ([title, data]) => ({
        title,
        data,
        netTotals: account && !selectedAccount ? [] : getMovementNetTotals(data, selectedAccount),
      }));
    },
    [account, selectedAccount, transactions],
  );

  return (
    <AView style={{ flex: 1, backgroundColor: colors.backgroundColor }}>
      {/* Fixed Clean Calm Header */}
      <View
        style={{
          paddingTop: insets.top,
          backgroundColor: colors.backgroundColor,
          borderBottomWidth: 0.5,
          borderColor: colors.listBorderColor,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingTop: 10,
            paddingBottom: 8,
          }}
        >
          <View style={{ flexShrink: 1, marginRight: 8 }}>
            <AText fontSize={24} bold color={colors.text} numberOfLines={1}>
              {translate('navigation_transactions_tab')}
            </AText>
          </View>
          {!loading && transactions.length > 0 && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                flexShrink: 1,
              }}
            >
              {uncategorizedItems.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                    setTriageVisible(true);
                  }}
                  hitSlop={{
                    top: 6,
                    bottom: 6,
                    left: 4,
                    right: 4,
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: 12,
                    borderCurve: 'continuous',
                    backgroundColor: colors.primary,
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Categorizar ${uncategorizedItems.length} movimientos sin categoría`}
                >
                  <Ionicons name="pricetags-outline" size={13} color={colors.primaryContrast || '#FFFFFF'} />
                  <AText fontSize={11} bold tabular color={colors.primaryContrast || '#FFFFFF'}>
                    {`Categorizar (${uncategorizedItems.length})`}
                  </AText>
                </TouchableOpacity>
              )}
              <View
                style={{
                  alignItems: 'flex-end',
                  flexShrink: 1,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 12,
                  backgroundColor: colors.tileBackgroundColor,
                  borderWidth: 0.5,
                  borderColor: colors.listBorderColor,
                  gap: 2,
                }}
              >
                <AText fontSize={11} tabular color={colors.textSecondary}>
                  {translate(hasMoreTransactions ? 'tx_summary_loaded' : 'tx_summary_count', { count: transactions.length })}
                </AText>
                {hideBalance && filteredTotals.length > 0 ? (
                  <AText fontSize={11} bold tabular color={colors.textSecondary}>
                    ••••
                  </AText>
                ) : filteredTotals.map(({ currencyCode, amount }) => {
                  const sign = compareMoneyToZero(amount);
                  return (
                    <AText
                      key={currencyCode}
                      fontSize={11}
                      bold
                      tabular
                      color={sign < 0 ? colors.brandDanger : sign > 0 ? colors.brandSuccess : colors.textSecondary}
                    >
                      {formatCurrencyAmount(amount, currencyCode, formatAmount, {
                        showCurrencyCode: filteredTotals.length > 1,
                      })}
                    </AText>
                  );
                })}
              </View>
            </View>
          )}
        </View>

        <View style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.tileBackgroundColor,
              borderRadius: 14,
              borderCurve: 'continuous',
              paddingHorizontal: 12,
              height: 40,
              borderWidth: 0.5,
              borderColor: colors.listBorderColor,
            }}
          >
            <Ionicons name="search" size={18} color={colors.textSecondary} style={{ marginRight: 6 }} />
            <TextInput
              style={{
                flex: 1,
                height: 38,
                color: colors.text,
                fontSize: 14,
                paddingVertical: 0,
              }}
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={() => { onLoad(); }}
              placeholder={translate('transaction_search_placeholder')}
              placeholderTextColor={colors.textSecondary}
              returnKeyType="search"
              keyboardAppearance={colorScheme === 'dark' ? 'dark' : 'light'}
              clearButtonMode="while-editing"
              autoCapitalize="none"
            />
            {search.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setSearch('');
                  // Trigger reload after search is cleared
                  setTimeout(() => onLoad(), 0);
                }}
                hitSlop={{
                  top: 8,
                  bottom: 8,
                  left: 8,
                  right: 8,
                }}
                style={{ padding: 4 }}
                accessibilityLabel="Limpiar búsqueda"
              >
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        <View style={{ paddingBottom: 8 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, width: '100%' }}
            contentContainerStyle={{
              paddingHorizontal: 16,
              alignItems: 'center',
            }}
          >
            {(type !== '' || currentCode !== '' || account !== '' || search !== '') && (
              <TouchableOpacity
                onPress={resetFilters}
                hitSlop={{
                  top: 8,
                  bottom: 8,
                  left: 8,
                  right: 8,
                }}
                style={{
                  marginRight: 8,
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: colors.brandDangerLight,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
                accessibilityLabel="Restablecer filtros"
              >
                <Ionicons name="close" size={18} color={colors.brandDanger} />
              </TouchableOpacity>
            )}
            <ADateFilterButton currentDate={start} selectDate={(date: Date) => setStartDate(date)} />
            <AFilterButton
              filterType={translate('transaction_type_label')}
              selected={type}
              selectFilter={(selected: 'withdrawal' | 'deposit' | 'transfer') => setType(selected)}
              navigation={navigation}
              capitalize
            />
            <AFilterButton
              filterType={translate('currency')}
              selected={currentCode}
              selectFilter={(selected) => setCurrentCode(selected)}
              navigation={navigation}
            />
            <AFilterButton
              filterType={translate('home_accounts')}
              selected={account}
              selectFilter={(selected) => setAccount(selected)}
              navigation={navigation}
            />
            {[
              { key: 'uncat', label: translate('tx_filter_uncategorized'), query: 'has_any_category:false' },
              { key: 'autosync', label: translate('tx_filter_auto_sync'), query: 'tag_is:"auto-sync"' },
            ].map((chip) => {
              const active = search === chip.query;
              return (
                <TouchableOpacity
                  key={chip.key}
                  onPress={() => {
                    Haptics.selectionAsync().catch();
                    const next = active ? '' : chip.query;
                    setSearch(next);
                    onLoad(next);
                  }}
                  hitSlop={{
                    top: 6,
                    bottom: 6,
                    left: 2,
                    right: 2,
                  }}
                  style={{
                    marginLeft: 6,
                    paddingHorizontal: 12,
                    minHeight: 34,
                    borderRadius: 17,
                    justifyContent: 'center',
                    alignItems: 'center',
                    backgroundColor: active ? colors.primary : colors.backgroundColor,
                    borderWidth: 0.5,
                    borderColor: active ? colors.primary : colors.listBorderColor,
                  }}
                >
                  <AText fontSize={11} bold={active} color={active ? (colors.primaryContrast || '#FFFFFF') : colors.textSecondary}>
                    {chip.label}
                  </AText>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>

      <SwipeListView
        useSectionList
        nestedScrollEnabled={false}
        contentInsetAdjustmentBehavior="never"
        stickySectionHeadersEnabled
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        refreshControl={(
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
              onLoad();
            }}
            tintColor={colors.brandStyle}
            colors={[colors.brandStyle]}
          />
        )}
        removeClippedSubviews
        maxToRenderPerBatch={12}
        windowSize={9}
        initialNumToRender={12}
        keyExtractor={keyExtractor}
        sections={!loading ? transactionSections : []}
        showsVerticalScrollIndicator
        renderSectionHeader={renderDaySectionHeader}
        renderItem={renderTransactionItem}
        renderHiddenItem={renderHiddenTransactionItem}
        rightOpenValue={-90}
        stopRightSwipe={-190}
        rightActivationValue={-170}
        onRightActionStatusChange={({
          key,
          isActivated,
        }) => (isActivated ? deleteAlert(transactions.find((t) => t.id === key), [], closeRow, deleteRow) : null)}
        leftOpenValue={90}
        stopLeftSwipe={190}
        leftActivationValue={170}
        onLeftActionStatusChange={({
          key,
          isActivated,
        }) => (isActivated ? goToDuplicate({
          splits: resetTransactionsDates(transactions.find((t) => t.id === key).attributes.transactions),
          groupTitle: transactions.find((t) => t.id === key).attributes.groupTitle || '',
        }) : null)}
        contentContainerStyle={{ paddingBottom: 100 }}
        ListFooterComponent={<ListFooterComponent onLoadMore={onLoadMore} initLoading={loading} />}
      />

      <UncategorizedTriageModal
        visible={triageVisible}
        items={uncategorizedItems}
        onClose={() => setTriageVisible(false)}
        onComplete={() => {
          setTriageVisible(false);
          onLoad().catch();
        }}
      />
    </AView>
  );
}
