import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment/moment';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { AGlassCard, AText } from '../UI/ALibrary';
import {
  buildBudgetLimitPayload,
  buildPiggyBankAdjustPayload,
  buildPiggyBankCreatePayload,
  computeBudgetProgress,
  computeGoalProgress,
} from '../../lib/budgets-goals';

type ActiveTab = 'budgets' | 'goals';
type AdjustMode = 'deposit' | 'withdraw';

interface FireflyBudgetSpent {
  sum?: string | number;
  currencyCode?: string;
  currencySymbol?: string;
}

interface FireflyBudget {
  id: string;
  attributes: {
    name: string;
    active: boolean;
    order?: number;
    notes?: string | null;
    spent?: FireflyBudgetSpent[];
  };
}

interface FireflyBudgetLimit {
  id: string;
  attributes: {
    budgetId: string | number;
    currencyCode?: string;
    amount: string | number;
    start?: string;
    end?: string;
  };
}

interface FireflyPiggyBank {
  id: string;
  attributes: {
    accountId: string | number;
    accountName?: string;
    name: string;
    currencyCode?: string;
    currencySymbol?: string;
    targetAmount: number | string;
    currentAmount: number | string;
    percentage?: number;
    leftToSave?: number | string;
    targetDate?: string | null;
    notes?: string | null;
    active?: boolean;
  };
}

interface FireflyAssetAccount {
  id: string;
  attributes: {
    name: string;
    active?: boolean;
    currencyCode?: string;
    currentBalance?: string | number;
  };
}

interface BudgetDisplayItem {
  id: string;
  name: string;
  currencyCode: string;
  limitId: string | null;
  limitAmount: number;
  spentAmount: number;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 60,
  },
  segmentContainer: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    marginBottom: 14,
    borderWidth: 1,
  },
  segmentButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  currencyPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  titleGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 8,
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  actionButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 12,
  },
  compactButton: {
    minHeight: 34,
    borderRadius: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 5,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 20,
    gap: 10,
  },
  loadingContainer: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 30,
    borderTopWidth: 1,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    borderWidth: 1,
    marginBottom: 12,
  },
  accountOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    marginBottom: 8,
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  primaryCta: {
    flex: 1,
    minHeight: 46,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  secondaryCta: {
    minHeight: 46,
    borderRadius: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});

function sanitizeNumericInput(raw: string): string {
  return raw.replace(/,/g, '.').replace(/\s+/g, '').trim();
}

export default function BudgetsAndGoalsScreen() {
  const { colors } = useThemeColors();
  const dispatch = useDispatch<RootDispatch>();
  const formatPrivateAmount = usePrivateNumberFormat();

  const hideBalance = useSelector(
    (state: RootState) => Boolean(state.configuration.hideBalance),
  );
  const currentCurrencyCode = useSelector(
    (state: RootState) => state.currencies.currentCode || '',
  );
  const enabledCurrencies = useSelector(
    (state: RootState) => state.currencies.currencies || [],
  );
  const rangeDetails = useSelector(
    (state: RootState) => state.firefly.rangeDetails,
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('budgets');
  const [selectedCurrency, setSelectedCurrency] = useState<string>(
    currentCurrencyCode ? currentCurrencyCode.toUpperCase() : '',
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [budgets, setBudgets] = useState<FireflyBudget[]>([]);
  const [budgetLimits, setBudgetLimits] = useState<FireflyBudgetLimit[]>([]);
  const [piggyBanks, setPiggyBanks] = useState<FireflyPiggyBank[]>([]);
  const [assetAccounts, setAssetAccounts] = useState<FireflyAssetAccount[]>([]);

  // Edit budget limit modal state
  const [editingBudget, setEditingBudget] = useState<BudgetDisplayItem | null>(null);
  const [limitInput, setLimitInput] = useState('');
  const [savingLimit, setSavingLimit] = useState(false);

  // Piggy bank adjust modal state (+ Abonar / - Retirar)
  const [adjustTarget, setAdjustTarget] = useState<FireflyPiggyBank | null>(null);
  const [adjustMode, setAdjustMode] = useState<AdjustMode>('deposit');
  const [adjustAmountInput, setAdjustAmountInput] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  // New piggy bank modal state
  const [createGoalVisible, setCreateGoalVisible] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalAccountId, setGoalAccountId] = useState('');
  const [goalTargetInput, setGoalTargetInput] = useState('');
  const [goalCurrentInput, setGoalCurrentInput] = useState('');
  const [goalDateInput, setGoalDateInput] = useState('');
  const [goalNotesInput, setGoalNotesInput] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);

  const savingRef = useRef(false);

  const periodStart = useMemo(
    () => rangeDetails?.start || moment().startOf('month').format('YYYY-MM-DD'),
    [rangeDetails?.start],
  );
  const periodEnd = useMemo(
    () => rangeDetails?.end || moment().endOf('month').format('YYYY-MM-DD'),
    [rangeDetails?.end],
  );

  const activeCurrencyCode = useMemo(() => {
    if (selectedCurrency) return selectedCurrency.toUpperCase();
    if (currentCurrencyCode) return currentCurrencyCode.toUpperCase();
    const fallback = enabledCurrencies[0]?.attributes?.code;
    return fallback ? fallback.toUpperCase() : 'USD';
  }, [selectedCurrency, currentCurrencyCode, enabledCurrencies]);

  useEffect(() => {
    if (!selectedCurrency && currentCurrencyCode) {
      setSelectedCurrency(currentCurrencyCode.toUpperCase());
    }
  }, [currentCurrencyCode, selectedCurrency]);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const [
        budgetsRes,
        limitsRes,
        piggyRes,
        accountsRes,
      ] = await Promise.allSettled([
        dispatch.configuration.apiFetch({
          url: `/api/v1/budgets?start=${periodStart}&end=${periodEnd}`,
        }) as Promise<{ data?: FireflyBudget[] }>,
        dispatch.configuration.apiFetch({
          url: `/api/v1/budget-limits?start=${periodStart}&end=${periodEnd}`,
        }) as Promise<{ data?: FireflyBudgetLimit[] }>,
        dispatch.configuration.apiFetch({
          url: '/api/v1/piggy-banks?limit=100',
        }) as Promise<{ data?: FireflyPiggyBank[] }>,
        dispatch.configuration.apiFetch({
          url: '/api/v1/accounts?type=asset&limit=100',
        }) as Promise<{ data?: FireflyAssetAccount[] }>,
      ]);

      if (budgetsRes.status === 'fulfilled') {
        const list = Array.isArray(budgetsRes.value?.data) ? budgetsRes.value.data : [];
        const activeList = list
          .filter((item) => item?.attributes?.active !== false)
          .sort((a, b) => (a.attributes.order ?? 0) - (b.attributes.order ?? 0));
        setBudgets(activeList);
      }

      if (limitsRes.status === 'fulfilled') {
        setBudgetLimits(Array.isArray(limitsRes.value?.data) ? limitsRes.value.data : []);
      }

      if (piggyRes.status === 'fulfilled') {
        const goals = Array.isArray(piggyRes.value?.data) ? piggyRes.value.data : [];
        setPiggyBanks(goals.filter((item) => item?.attributes?.active !== false));
      }

      if (accountsRes.status === 'fulfilled') {
        const accounts = Array.isArray(accountsRes.value?.data) ? accountsRes.value.data : [];
        setAssetAccounts(accounts.filter((acc) => acc?.attributes?.active !== false));
      }

      const allFailed = budgetsRes.status === 'rejected'
        && limitsRes.status === 'rejected'
        && piggyRes.status === 'rejected';
      if (allFailed) {
        Alert.alert('Error', 'No se pudo cargar presupuestos ni metas. Revisa tu conexión.');
      }
    } catch {
      Alert.alert('Error', 'No se pudo conectar con Firefly III.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dispatch, periodEnd, periodStart]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  const availableCurrencies = useMemo(() => {
    const codes = new Set<string>();
    if (activeCurrencyCode) codes.add(activeCurrencyCode);
    enabledCurrencies.forEach((c) => {
      if (c?.attributes?.code) codes.add(c.attributes.code.toUpperCase());
    });
    budgetLimits.forEach((l) => {
      if (l?.attributes?.currencyCode) codes.add(l.attributes.currencyCode.toUpperCase());
    });
    budgets.forEach((b) => {
      (b.attributes.spent || []).forEach((s) => {
        if (s?.currencyCode) codes.add(s.currencyCode.toUpperCase());
      });
    });
    return Array.from(codes);
  }, [activeCurrencyCode, budgetLimits, budgets, enabledCurrencies]);

  const budgetItems = useMemo<BudgetDisplayItem[]>(() => budgets.map((budget) => {
    const matchingLimit = budgetLimits.find(
      (l) => String(l?.attributes?.budgetId) === String(budget.id)
        && (l?.attributes?.currencyCode || '').toUpperCase() === activeCurrencyCode,
    );
    const matchingSpent = (budget.attributes.spent || []).find(
      (s) => (s?.currencyCode || '').toUpperCase() === activeCurrencyCode,
    );

    const parsedLimit = matchingLimit ? parseFloat(String(matchingLimit.attributes.amount)) || 0 : 0;
    const parsedSpent = matchingSpent ? Math.abs(parseFloat(String(matchingSpent.sum ?? 0)) || 0) : 0;

    return {
      id: budget.id,
      name: budget.attributes.name,
      currencyCode: activeCurrencyCode,
      limitId: matchingLimit?.id || null,
      limitAmount: parsedLimit,
      spentAmount: parsedSpent,
    };
  }), [activeCurrencyCode, budgetLimits, budgets]);

  const openEditLimitModal = (item: BudgetDisplayItem) => {
    Haptics.selectionAsync().catch(() => {});
    setEditingBudget(item);
    setLimitInput(item.limitAmount > 0 ? String(item.limitAmount) : '');
  };

  const closeEditLimitModal = () => {
    if (savingRef.current) return;
    setEditingBudget(null);
    setLimitInput('');
  };

  const handleSaveBudgetLimit = async () => {
    if (!editingBudget || savingRef.current) return;

    let payload;
    try {
      payload = buildBudgetLimitPayload({
        amount: sanitizeNumericInput(limitInput),
        currencyCode: editingBudget.currencyCode,
        start: periodStart,
        end: periodEnd,
      });
    } catch {
      Alert.alert('Monto inválido', 'Ingresa un límite mensual mayor a cero.');
      return;
    }

    savingRef.current = true;
    setSavingLimit(true);
    try {
      if (editingBudget.limitId) {
        await dispatch.configuration.apiPut({
          url: `/api/v1/budgets/${editingBudget.id}/limits/${editingBudget.limitId}`,
          body: payload,
        });
      } else {
        await dispatch.configuration.apiPost({
          url: `/api/v1/budgets/${editingBudget.id}/limits`,
          body: payload,
        });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setEditingBudget(null);
      setLimitInput('');
      await loadData(true);
      dispatch.budgets.getInsightBudgets().catch(() => {});
    } catch {
      Alert.alert('Error', 'No se pudo guardar el límite del presupuesto.');
    } finally {
      savingRef.current = false;
      setSavingLimit(false);
    }
  };

  const openAdjustModal = (goal: FireflyPiggyBank, mode: AdjustMode) => {
    Haptics.selectionAsync().catch(() => {});
    setAdjustTarget(goal);
    setAdjustMode(mode);
    setAdjustAmountInput('');
  };

  const closeAdjustModal = () => {
    if (savingRef.current) return;
    setAdjustTarget(null);
    setAdjustAmountInput('');
  };

  const handleSaveAdjust = async () => {
    if (!adjustTarget || savingRef.current) return;

    const parsedInput = Number(sanitizeNumericInput(adjustAmountInput));
    if (!Number.isFinite(parsedInput) || parsedInput <= 0) {
      Alert.alert('Monto inválido', 'Ingresa un monto positivo para ajustar la meta.');
      return;
    }

    const delta = adjustMode === 'deposit' ? parsedInput : -parsedInput;
    let payload;
    try {
      payload = buildPiggyBankAdjustPayload({
        currentAmount: adjustTarget.attributes.currentAmount ?? 0,
        delta,
      });
    } catch {
      Alert.alert('Monto inválido', 'No se pudo calcular el nuevo saldo de la meta.');
      return;
    }

    savingRef.current = true;
    setSavingAdjust(true);
    try {
      await dispatch.configuration.apiPut({
        url: `/api/v1/piggy-banks/${adjustTarget.id}`,
        body: payload,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setAdjustTarget(null);
      setAdjustAmountInput('');
      await loadData(true);
      dispatch.piggyBanks.getPiggyBanks().catch(() => {});
    } catch {
      Alert.alert('Error', 'No se pudo actualizar el ahorro de la meta.');
    } finally {
      savingRef.current = false;
      setSavingAdjust(false);
    }
  };

  const openCreateGoalModal = () => {
    Haptics.selectionAsync().catch(() => {});
    setGoalName('');
    setGoalAccountId(assetAccounts[0]?.id || '');
    setGoalTargetInput('');
    setGoalCurrentInput('');
    setGoalDateInput('');
    setGoalNotesInput('');
    setCreateGoalVisible(true);
  };

  const closeCreateGoalModal = () => {
    if (savingRef.current) return;
    setCreateGoalVisible(false);
  };

  const handleCreateGoal = async () => {
    if (savingRef.current) return;

    let payload;
    try {
      payload = buildPiggyBankCreatePayload({
        name: goalName,
        accountId: goalAccountId,
        targetAmount: sanitizeNumericInput(goalTargetInput),
        currentAmount: goalCurrentInput.trim() ? sanitizeNumericInput(goalCurrentInput) : undefined,
        targetDate: goalDateInput.trim() || undefined,
        notes: goalNotesInput.trim() || undefined,
      });
    } catch {
      Alert.alert(
        'Datos incompletos',
        'Verifica el nombre, la cuenta de activo, el monto objetivo y la fecha (AAAA-MM-DD).',
      );
      return;
    }

    savingRef.current = true;
    setSavingGoal(true);
    try {
      await dispatch.configuration.apiPost({
        url: '/api/v1/piggy-banks',
        body: payload,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCreateGoalVisible(false);
      await loadData(true);
      dispatch.piggyBanks.getPiggyBanks().catch(() => {});
    } catch {
      Alert.alert('Error', 'No se pudo crear la meta de ahorro.');
    } finally {
      savingRef.current = false;
      setSavingGoal(false);
    }
  };

  const adjustPreviewAmount = useMemo(() => {
    if (!adjustTarget) return null;
    const raw = sanitizeNumericInput(adjustAmountInput);
    if (!raw) return null;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return null;
    try {
      const next = buildPiggyBankAdjustPayload({
        currentAmount: adjustTarget.attributes.currentAmount ?? 0,
        delta: adjustMode === 'deposit' ? num : -num,
      });
      return parseFloat(next.current_amount);
    } catch {
      return null;
    }
  }, [adjustAmountInput, adjustMode, adjustTarget]);

  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const emeraldColor = colors.brandSuccess;
  const emeraldBg = colors.brandSuccessLight;
  const warningColor = colors.brandWarning;
  const warningBg = colors.brandWarningLight;
  const dangerColor = colors.brandDanger;
  const dangerBg = colors.brandDangerLight;

  const inputThemedStyle = [
    styles.input,
    {
      backgroundColor: colors.backgroundColor,
      color: colors.text,
      borderColor: colors.listBorderColor,
    },
  ];

  const periodLabel = `${moment(periodStart).format('DD MMM')} – ${moment(periodEnd).format('DD MMM YYYY')}`;

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={[styles.screen, { backgroundColor: colors.backgroundColor }]}
        contentContainerStyle={styles.content}
        refreshControl={(
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadData(true)}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        )}
      >
        {/* Segmented Control */}
        <View
          style={[
            styles.segmentContainer,
            {
              backgroundColor: colors.tileBackgroundColor,
              borderColor: colors.listBorderColor,
            },
          ]}
        >
          <TouchableOpacity
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'budgets' }}
            activeOpacity={0.8}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setActiveTab('budgets');
            }}
            style={[
              styles.segmentButton,
              activeTab === 'budgets' && { backgroundColor: colors.primary },
            ]}
          >
            <Ionicons
              name="pie-chart-outline"
              size={16}
              color={activeTab === 'budgets' ? primaryContrast : colors.textSecondary}
            />
            <AText
              fontSize={13}
              bold
              color={activeTab === 'budgets' ? primaryContrast : colors.textSecondary}
            >
              Presupuestos
            </AText>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'goals' }}
            activeOpacity={0.8}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setActiveTab('goals');
            }}
            style={[
              styles.segmentButton,
              activeTab === 'goals' && { backgroundColor: colors.primary },
            ]}
          >
            <Ionicons
              name="wallet-outline"
              size={16}
              color={activeTab === 'goals' ? primaryContrast : colors.textSecondary}
            />
            <AText
              fontSize={13}
              bold
              color={activeTab === 'goals' ? primaryContrast : colors.textSecondary}
            >
              Metas
            </AText>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <AText fontSize={13} color={colors.textSecondary}>
              Cargando presupuestos y metas...
            </AText>
          </View>
        ) : activeTab === 'budgets' ? (
          <>
            <View style={styles.headerRow}>
              <View style={{ flex: 1 }}>
                <AText fontSize={16} bold color={colors.text}>
                  Presupuestos activos
                </AText>
                <AText fontSize={12} color={colors.textSecondary}>
                  {periodLabel}
                </AText>
              </View>
              <View
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 9,
                  backgroundColor: emeraldBg,
                }}
              >
                <AText fontSize={11} bold tabular color={emeraldColor}>
                  {activeCurrencyCode}
                </AText>
              </View>
            </View>

            {availableCurrencies.length > 1 && (
              <View style={styles.pillRow}>
                {availableCurrencies.map((code) => {
                  const isSelected = code === activeCurrencyCode;
                  return (
                    <TouchableOpacity
                      key={code}
                      activeOpacity={0.8}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setSelectedCurrency(code);
                      }}
                      style={[
                        styles.currencyPill,
                        {
                          backgroundColor: isSelected ? colors.primary : colors.tileBackgroundColor,
                          borderColor: isSelected ? colors.primary : colors.listBorderColor,
                        },
                      ]}
                    >
                      <AText
                        fontSize={12}
                        bold
                        color={isSelected ? primaryContrast : colors.textSecondary}
                      >
                        {code}
                      </AText>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {budgetItems.length === 0 ? (
              <AGlassCard borderRadius={20} intensity={30}>
                <View style={styles.emptyState}>
                  <Ionicons name="pie-chart-outline" size={34} color={colors.textSecondary} />
                  <AText fontSize={15} bold color={colors.text} textAlign="center">
                    Sin presupuestos activos
                  </AText>
                  <AText fontSize={13} color={colors.textSecondary} textAlign="center">
                    Crea presupuestos en Firefly III y luego ajusta sus límites mensuales desde aquí.
                  </AText>
                </View>
              </AGlassCard>
            ) : (
              budgetItems.map((item) => {
                const progress = computeBudgetProgress({
                  spent: item.spentAmount,
                  limit: item.limitAmount,
                });

                const barWidth = `${Math.min(100, Math.max(0, progress.percentUsed))}%` as const;
                let accentColor = emeraldColor;
                let badgeBg = emeraldBg;
                let statusLabel = `${Math.round(progress.percentUsed)}%`;

                if (progress.status === 'exceeded') {
                  accentColor = dangerColor;
                  badgeBg = dangerBg;
                  statusLabel = item.limitAmount > 0 ? 'Excedido' : 'Sin límite';
                } else if (progress.status === 'warning') {
                  accentColor = warningColor;
                  badgeBg = warningBg;
                }

                return (
                  <AGlassCard
                    key={item.id}
                    borderRadius={20}
                    intensity={35}
                    style={{ marginBottom: 12 }}
                    contentStyle={{ padding: 16 }}
                  >
                    <View style={styles.cardHeader}>
                      <View style={styles.titleGroup}>
                        <View style={[styles.iconBadge, { backgroundColor: badgeBg }]}>
                          <Ionicons name="layers-outline" size={17} color={accentColor} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <AText fontSize={15} bold color={colors.text} numberOfLines={1}>
                            {item.name}
                          </AText>
                          <AText fontSize={11} color={colors.textSecondary}>
                            {item.limitAmount > 0 ? statusLabel : 'Sin límite asignado'}
                          </AText>
                        </View>
                      </View>

                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Editar límite de ${item.name}`}
                        activeOpacity={0.8}
                        onPress={() => openEditLimitModal(item)}
                        style={[
                          styles.compactButton,
                          { backgroundColor: colors.surfaceElevated },
                        ]}
                      >
                        <Ionicons name="create-outline" size={14} color={colors.primary} />
                        <AText fontSize={12} bold color={colors.primary}>
                          Editar límite
                        </AText>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.amountRow}>
                      <AText fontSize={13} bold tabular color={colors.text}>
                        {`Gastado: ${formatPrivateAmount(item.currencyCode, progress.spent)}`}
                      </AText>
                      <AText fontSize={12} tabular color={colors.textSecondary}>
                        {item.limitAmount > 0
                          ? `Límite: ${formatPrivateAmount(item.currencyCode, progress.limit)}`
                          : 'Sin límite'}
                      </AText>
                    </View>

                    <View
                      style={[
                        styles.progressTrack,
                        { backgroundColor: colors.surfaceElevated },
                      ]}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: barWidth,
                            backgroundColor: accentColor,
                          },
                        ]}
                      />
                    </View>

                    <View style={styles.amountRow}>
                      <AText fontSize={11} tabular color={accentColor} bold>
                        {item.limitAmount > 0
                          ? progress.remaining >= 0
                            ? `Disponible: ${formatPrivateAmount(item.currencyCode, progress.remaining)}`
                            : `Excedido por: ${formatPrivateAmount(item.currencyCode, Math.abs(progress.remaining))}`
                          : 'Define un límite para seguir tu avance'}
                      </AText>
                      {item.limitAmount > 0 && (
                        <AText fontSize={11} tabular color={colors.textSecondary}>
                          {`${Math.round(progress.percentUsed)}% usado`}
                        </AText>
                      )}
                    </View>
                  </AGlassCard>
                );
              })
            )}
          </>
        ) : (
          <>
            <View style={styles.headerRow}>
              <View style={{ flex: 1 }}>
                <AText fontSize={16} bold color={colors.text}>
                  Metas de ahorro
                </AText>
                <AText fontSize={12} color={colors.textSecondary}>
                  Abona o retira en un toque
                </AText>
              </View>

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Crear nueva meta de ahorro"
                activeOpacity={0.85}
                onPress={openCreateGoalModal}
                style={[
                  styles.compactButton,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Ionicons name="add" size={16} color={primaryContrast} />
                <AText fontSize={12} bold color={primaryContrast}>
                  Nueva meta
                </AText>
              </TouchableOpacity>
            </View>

            {piggyBanks.length === 0 ? (
              <AGlassCard borderRadius={20} intensity={30}>
                <View style={styles.emptyState}>
                  <Ionicons name="sparkles-outline" size={34} color={emeraldColor} />
                  <AText fontSize={15} bold color={colors.text} textAlign="center">
                    Aún no tienes metas de ahorro
                  </AText>
                  <AText fontSize={13} color={colors.textSecondary} textAlign="center">
                    Crea una meta vinculada a una cuenta de activo para seguir tu progreso.
                  </AText>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={openCreateGoalModal}
                    style={[
                      styles.compactButton,
                      {
                        backgroundColor: colors.primary,
                        marginTop: 6,
                        minHeight: 40,
                        paddingHorizontal: 18,
                      },
                    ]}
                  >
                    <Ionicons name="add" size={16} color={primaryContrast} />
                    <AText fontSize={13} bold color={primaryContrast}>
                      Nueva meta
                    </AText>
                  </TouchableOpacity>
                </View>
              </AGlassCard>
            ) : (
              piggyBanks.map((goal) => {
                const currencyCode = (goal.attributes.currencyCode || activeCurrencyCode || 'USD').toUpperCase();
                const currentAmount = Number(goal.attributes.currentAmount) || 0;
                const targetAmount = Number(goal.attributes.targetAmount) || 0;
                const progress = computeGoalProgress({ currentAmount, targetAmount });
                const barWidth = `${progress.percentage}%` as const;

                return (
                  <AGlassCard
                    key={goal.id}
                    borderRadius={20}
                    intensity={35}
                    style={{ marginBottom: 12 }}
                    contentStyle={{ padding: 16 }}
                  >
                    <View style={styles.cardHeader}>
                      <View style={styles.titleGroup}>
                        <View style={[styles.iconBadge, { backgroundColor: emeraldBg }]}>
                          <Ionicons
                            name={progress.completed ? 'checkmark-circle-outline' : 'flag-outline'}
                            size={18}
                            color={emeraldColor}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <AText fontSize={15} bold color={colors.text} numberOfLines={1}>
                            {goal.attributes.name}
                          </AText>
                          <AText fontSize={11} color={colors.textSecondary} numberOfLines={1}>
                            {goal.attributes.accountName || 'Cuenta vinculada'}
                            {goal.attributes.targetDate
                              ? ` · Meta ${moment(goal.attributes.targetDate).format('DD MMM YYYY')}`
                              : ''}
                          </AText>
                        </View>
                      </View>

                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 8,
                          backgroundColor: emeraldBg,
                        }}
                      >
                        <AText fontSize={11} bold tabular color={emeraldColor}>
                          {`${Math.round(progress.percentage)}%`}
                        </AText>
                      </View>
                    </View>

                    <View style={styles.amountRow}>
                      <AText fontSize={14} bold tabular color={colors.text}>
                        {formatPrivateAmount(currencyCode, currentAmount)}
                      </AText>
                      <AText fontSize={12} tabular color={colors.textSecondary}>
                        {`de ${formatPrivateAmount(currencyCode, targetAmount)}`}
                      </AText>
                    </View>

                    <View
                      style={[
                        styles.progressTrack,
                        { backgroundColor: colors.surfaceElevated },
                      ]}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: barWidth,
                            backgroundColor: emeraldColor,
                          },
                        ]}
                      />
                    </View>

                    <AText fontSize={11} tabular color={colors.textSecondary}>
                      {progress.completed
                        ? 'Meta completada'
                        : `Faltan ${formatPrivateAmount(currencyCode, progress.remaining)}`}
                    </AText>

                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Abonar a ${goal.attributes.name}`}
                        activeOpacity={0.82}
                        onPress={() => openAdjustModal(goal, 'deposit')}
                        style={[
                          styles.actionButton,
                          { backgroundColor: emeraldBg },
                        ]}
                      >
                        <Ionicons name="add-circle-outline" size={16} color={emeraldColor} />
                        <AText fontSize={13} bold color={emeraldColor}>
                          + Abonar
                        </AText>
                      </TouchableOpacity>

                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`Retirar de ${goal.attributes.name}`}
                        activeOpacity={0.82}
                        onPress={() => openAdjustModal(goal, 'withdraw')}
                        style={[
                          styles.actionButton,
                          { backgroundColor: colors.surfaceElevated },
                        ]}
                      >
                        <Ionicons name="remove-circle-outline" size={16} color={colors.text} />
                        <AText fontSize={13} bold color={colors.text}>
                          - Retirar
                        </AText>
                      </TouchableOpacity>
                    </View>
                  </AGlassCard>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      {/* Modal: Editar límite de presupuesto */}
      <Modal
        visible={Boolean(editingBudget)}
        transparent
        animationType="slide"
        onRequestClose={closeEditLimitModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={{ flex: 1 }} onPress={closeEditLimitModal} />
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.tileBackgroundColor,
                borderTopColor: colors.listBorderColor,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <AText fontSize={16} bold color={colors.text}>
                  Editar límite
                </AText>
                <AText fontSize={12} color={colors.textSecondary} numberOfLines={1}>
                  {editingBudget ? `${editingBudget.name} · ${editingBudget.currencyCode}` : ''}
                </AText>
              </View>
              <TouchableOpacity onPress={closeEditLimitModal} style={{ padding: 4 }}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
              {`Límite mensual (${periodLabel})`}
            </AText>
            <TextInput
              value={limitInput}
              onChangeText={setLimitInput}
              placeholder="Ej. 500.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="decimal-pad"
              style={inputThemedStyle}
              autoFocus
            />

            <View style={styles.modalFooter}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={closeEditLimitModal}
                style={[styles.secondaryCta, { borderColor: colors.listBorderColor }]}
              >
                <AText fontSize={13} bold color={colors.textSecondary}>
                  Cancelar
                </AText>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={savingLimit}
                onPress={handleSaveBudgetLimit}
                style={[styles.primaryCta, { backgroundColor: colors.primary }]}
              >
                {savingLimit ? (
                  <ActivityIndicator size="small" color={primaryContrast} />
                ) : (
                  <AText fontSize={14} bold color={primaryContrast}>
                    Guardar límite
                  </AText>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal: + Abonar / - Retirar de Piggy Bank */}
      <Modal
        visible={Boolean(adjustTarget)}
        transparent
        animationType="slide"
        onRequestClose={closeAdjustModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={{ flex: 1 }} onPress={closeAdjustModal} />
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.tileBackgroundColor,
                borderTopColor: colors.listBorderColor,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <AText fontSize={16} bold color={colors.text}>
                  {adjustMode === 'deposit' ? 'Abonar a meta' : 'Retirar de meta'}
                </AText>
                <AText fontSize={12} color={colors.textSecondary} numberOfLines={1}>
                  {adjustTarget?.attributes.name || ''}
                </AText>
              </View>
              <TouchableOpacity onPress={closeAdjustModal} style={{ padding: 4 }}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {adjustTarget && (
              <View
                style={{
                  backgroundColor: colors.surfaceElevated,
                  borderRadius: 12,
                  padding: 12,
                  marginBottom: 12,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                }}
              >
                <AText fontSize={12} color={colors.textSecondary}>
                  Ahorrado actual
                </AText>
                <AText fontSize={13} bold tabular color={colors.text}>
                  {formatPrivateAmount(
                    (adjustTarget.attributes.currencyCode || activeCurrencyCode).toUpperCase(),
                    Number(adjustTarget.attributes.currentAmount) || 0,
                  )}
                </AText>
              </View>
            )}

            <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
              {adjustMode === 'deposit' ? 'Monto a abonar' : 'Monto a retirar'}
            </AText>
            <TextInput
              value={adjustAmountInput}
              onChangeText={setAdjustAmountInput}
              placeholder="Ej. 100.00"
              placeholderTextColor={colors.textSecondary}
              keyboardType="decimal-pad"
              style={inputThemedStyle}
              autoFocus
            />

            {adjustTarget && adjustPreviewAmount !== null && (
              <AText fontSize={12} tabular color={emeraldColor} style={{ marginBottom: 10 }}>
                {hideBalance
                  ? 'Nuevo saldo: ••••'
                  : `Nuevo saldo: ${formatPrivateAmount(
                    (adjustTarget.attributes.currencyCode || activeCurrencyCode).toUpperCase(),
                    adjustPreviewAmount,
                  )}`}
              </AText>
            )}

            <View style={styles.modalFooter}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={closeAdjustModal}
                style={[styles.secondaryCta, { borderColor: colors.listBorderColor }]}
              >
                <AText fontSize={13} bold color={colors.textSecondary}>
                  Cancelar
                </AText>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={savingAdjust}
                onPress={handleSaveAdjust}
                style={[
                  styles.primaryCta,
                  { backgroundColor: adjustMode === 'deposit' ? colors.primary : dangerColor },
                ]}
              >
                {savingAdjust ? (
                  <ActivityIndicator size="small" color={primaryContrast} />
                ) : (
                  <AText fontSize={14} bold color={primaryContrast}>
                    {adjustMode === 'deposit' ? 'Confirmar abono' : 'Confirmar retiro'}
                  </AText>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal: Nueva meta (Piggy Bank) */}
      <Modal
        visible={createGoalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeCreateGoalModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={{ flex: 1 }} onPress={closeCreateGoalModal} />
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.tileBackgroundColor,
                borderTopColor: colors.listBorderColor,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <AText fontSize={16} bold color={colors.text}>
                Nueva meta de ahorro
              </AText>
              <TouchableOpacity onPress={closeCreateGoalModal} style={{ padding: 4 }}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                Nombre de la meta
              </AText>
              <TextInput
                value={goalName}
                onChangeText={setGoalName}
                placeholder="Ej. Fondo de emergencia"
                placeholderTextColor={colors.textSecondary}
                style={inputThemedStyle}
              />

              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                Cuenta de activo vinculada
              </AText>
              {assetAccounts.length === 0 ? (
                <AText fontSize={12} color={warningColor} style={{ marginBottom: 12 }}>
                  No se encontraron cuentas de activo activas.
                </AText>
              ) : (
                <View style={{ marginBottom: 8 }}>
                  {assetAccounts.map((acc) => {
                    const selected = acc.id === goalAccountId;
                    return (
                      <TouchableOpacity
                        key={acc.id}
                        activeOpacity={0.8}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setGoalAccountId(acc.id);
                        }}
                        style={[
                          styles.accountOption,
                          {
                            backgroundColor: selected ? emeraldBg : colors.backgroundColor,
                            borderColor: selected ? emeraldColor : colors.listBorderColor,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <AText fontSize={13} bold color={colors.text} numberOfLines={1}>
                            {acc.attributes.name}
                          </AText>
                          {acc.attributes.currencyCode && (
                            <AText fontSize={11} color={colors.textSecondary}>
                              {acc.attributes.currencyCode.toUpperCase()}
                            </AText>
                          )}
                        </View>
                        <Ionicons
                          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                          size={18}
                          color={selected ? emeraldColor : colors.textSecondary}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                Monto objetivo
              </AText>
              <TextInput
                value={goalTargetInput}
                onChangeText={setGoalTargetInput}
                placeholder="Ej. 2500.00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="decimal-pad"
                style={inputThemedStyle}
              />

              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                Ahorro inicial (opcional)
              </AText>
              <TextInput
                value={goalCurrentInput}
                onChangeText={setGoalCurrentInput}
                placeholder="0.00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="decimal-pad"
                style={inputThemedStyle}
              />

              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                Fecha objetivo (opcional, AAAA-MM-DD)
              </AText>
              <TextInput
                value={goalDateInput}
                onChangeText={setGoalDateInput}
                placeholder="Ej. 2026-12-31"
                placeholderTextColor={colors.textSecondary}
                style={inputThemedStyle}
              />

              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                Notas (opcional)
              </AText>
              <TextInput
                value={goalNotesInput}
                onChangeText={setGoalNotesInput}
                placeholder="Detalles de la meta"
                placeholderTextColor={colors.textSecondary}
                style={inputThemedStyle}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={closeCreateGoalModal}
                style={[styles.secondaryCta, { borderColor: colors.listBorderColor }]}
              >
                <AText fontSize={13} bold color={colors.textSecondary}>
                  Cancelar
                </AText>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={savingGoal}
                onPress={handleCreateGoal}
                style={[styles.primaryCta, { backgroundColor: colors.primary }]}
              >
                {savingGoal ? (
                  <ActivityIndicator size="small" color={primaryContrast} />
                ) : (
                  <AText fontSize={14} bold color={primaryContrast}>
                    Crear meta
                  </AText>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
