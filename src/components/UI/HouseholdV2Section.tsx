import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { localNumberFormat, useThemeColors } from '../../lib/common';
import {
  HouseholdMonthlyMetrics,
  PartnerConfig,
} from '../../lib/household-split';
import {
  buildHouseholdSettlementPlan,
  contributeToHouseholdGoal,
  fetchHouseholdBudgets,
  fetchHouseholdGoals,
  HouseholdBudgetItem,
  HouseholdGoalItem,
  HouseholdHttpClient,
  HouseholdSettlementPlan,
  upsertHouseholdBudgetLimit,
} from '../../lib/household-v2';
import {
  AGlassCard,
  AProgressBar,
  AText,
} from './ALibrary';

const MASKED_AMOUNT = '••••••';

export interface HouseholdV2SectionProps {
  client: HouseholdHttpClient | null;
  metrics: HouseholdMonthlyMetrics | null;
  partnerA: PartnerConfig;
  partnerB: PartnerConfig;
  currencyCode: string;
  currencySymbol?: string;
  hideBalance: boolean;
  start?: string;
  end?: string;
  onExecuteSettlement?: (plan: HouseholdSettlementPlan) => Promise<void> | void;
}

function getCurrentMonthRange(): { start: string; end: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    start: `${firstDay.getFullYear()}-${pad(firstDay.getMonth() + 1)}-${pad(firstDay.getDate())}`,
    end: `${lastDay.getFullYear()}-${pad(lastDay.getMonth() + 1)}-${pad(lastDay.getDate())}`,
  };
}

function parseNumericInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,-]/g, '').replace(',', '.');
  return parseFloat(cleaned);
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
  },
  itemRow: {
    paddingVertical: 10,
    gap: 6,
  },
  itemTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  smallPillBtn: {
    minHeight: 32,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 22,
    padding: 18,
    gap: 12,
    borderWidth: 1,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    borderWidth: 1,
  },
});

export default function HouseholdV2Section({
  client,
  metrics,
  partnerA,
  partnerB,
  currencyCode,
  currencySymbol = '$',
  hideBalance,
  start,
  end,
  onExecuteSettlement,
}: HouseholdV2SectionProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const emerald = colors.brandSuccess || '#10B981';
  const emeraldBg = isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(5, 150, 105, 0.12)';
  const subtleSurface = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.04)';
  const borderHairline = isDark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(15, 23, 42, 0.09)';

  const defaultRange = useMemo(() => getCurrentMonthRange(), []);
  const effectiveStart = start || defaultRange.start;
  const effectiveEnd = end || defaultRange.end;

  const [budgets, setBudgets] = useState<HouseholdBudgetItem[]>([]);
  const [goals, setGoals] = useState<HouseholdGoalItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [settling, setSettling] = useState(false);

  // Inline Edit Budget Limit Modal state
  const [editingBudget, setEditingBudget] = useState<HouseholdBudgetItem | null>(null);
  const [limitInput, setLimitInput] = useState('');
  const [savingLimit, setSavingLimit] = useState(false);

  // 1-Tap Contribute Goal Modal state
  const [contributingGoal, setContributingGoal] = useState<HouseholdGoalItem | null>(null);
  const [goalDeltaInput, setGoalDeltaInput] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);

  const formatDisplayAmount = useCallback(
    (amount: number, code?: string) => {
      if (hideBalance) return MASKED_AMOUNT;
      return localNumberFormat(code || currencyCode || 'USD', amount);
    },
    [hideBalance, currencyCode],
  );

  const settlementPlan = useMemo(
    () => buildHouseholdSettlementPlan(metrics, partnerA, partnerB, currencySymbol),
    [metrics, partnerA, partnerB, currencySymbol],
  );

  const loadHouseholdData = useCallback(async () => {
    if (!client) {
      setBudgets([]);
      setGoals([]);
      setLoadError(null);
      return;
    }

    setLoadingData(true);
    setLoadError(null);
    try {
      const [fetchedBudgets, fetchedGoals] = await Promise.all([
        fetchHouseholdBudgets(client, effectiveStart, effectiveEnd),
        fetchHouseholdGoals(client),
      ]);
      setBudgets(fetchedBudgets);
      setGoals(fetchedGoals);
    } catch (e) {
      setLoadError((e as Error)?.message || 'No se pudieron cargar los presupuestos y metas del hogar.');
    } finally {
      setLoadingData(false);
    }
  }, [client, effectiveStart, effectiveEnd]);

  useEffect(() => {
    loadHouseholdData();
  }, [loadHouseholdData]);

  const handleShareSummary = async () => {
    Haptics.selectionAsync().catch(() => undefined);
    try {
      await Share.share({
        message: settlementPlan.shareableSummaryText,
      });
    } catch {
      Alert.alert('No se pudo compartir', 'Intenta nuevamente para compartir el resumen del hogar.');
    }
  };

  const handleConfirmSettlement = () => {
    if (settlementPlan.isSettled || settling) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    const amountLabel = formatDisplayAmount(settlementPlan.amount);
    Alert.alert(
      'Confirmar liquidación',
      `¿Registrar liquidación de ${settlementPlan.fromPartnerName} → ${settlementPlan.toPartnerName} por ${amountLabel}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Liquidar ahora',
          onPress: async () => {
            if (!onExecuteSettlement) return;
            setSettling(true);
            try {
              await onExecuteSettlement(settlementPlan);
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
            } catch (e) {
              Alert.alert(
                'Error al liquidar',
                (e as Error)?.message || 'No se pudo registrar la liquidación del hogar.',
              );
            } finally {
              setSettling(false);
            }
          },
        },
      ],
    );
  };

  const openBudgetEditor = (budget: HouseholdBudgetItem) => {
    Haptics.selectionAsync().catch(() => undefined);
    setEditingBudget(budget);
    setLimitInput(budget.limit > 0 ? String(budget.limit) : '');
  };

  const handleSaveBudgetLimit = async () => {
    if (!client || !editingBudget || savingLimit) return;
    const parsedAmount = parseNumericInput(limitInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      Alert.alert('Monto inválido', 'Ingresa un límite mensual válido mayor o igual a 0.');
      return;
    }

    setSavingLimit(true);
    try {
      await upsertHouseholdBudgetLimit(client, {
        budgetId: editingBudget.id,
        limitId: editingBudget.limitId,
        amount: parsedAmount,
        currencyCode: editingBudget.currencyCode || currencyCode || 'USD',
        start: effectiveStart,
        end: effectiveEnd,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setEditingBudget(null);
      setLimitInput('');
      await loadHouseholdData();
    } catch (e) {
      Alert.alert(
        'Error al guardar límite',
        (e as Error)?.message || 'No se pudo actualizar el presupuesto del hogar.',
      );
    } finally {
      setSavingLimit(false);
    }
  };

  const openGoalContributor = (goal: HouseholdGoalItem) => {
    Haptics.selectionAsync().catch(() => undefined);
    setContributingGoal(goal);
    setGoalDeltaInput('');
  };

  const handleSaveGoalContribution = async () => {
    if (!client || !contributingGoal || savingGoal) return;
    const delta = parseNumericInput(goalDeltaInput);
    if (!Number.isFinite(delta) || delta === 0) {
      Alert.alert('Monto inválido', 'Ingresa un monto distinto de cero para abonar a la meta.');
      return;
    }

    setSavingGoal(true);
    try {
      await contributeToHouseholdGoal(client, {
        goalId: contributingGoal.id,
        currentAmount: contributingGoal.currentAmount,
        delta,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setContributingGoal(null);
      setGoalDeltaInput('');
      await loadHouseholdData();
    } catch (e) {
      Alert.alert(
        'Error al abonar',
        (e as Error)?.message || 'No se pudo actualizar la meta en pareja.',
      );
    } finally {
      setSavingGoal(false);
    }
  };

  const getBudgetBarColor = (percentUsed: number) => {
    if (percentUsed >= 100) return colors.brandDanger || '#F87171';
    if (percentUsed >= 80) return colors.brandWarning || '#FBBF24';
    return emerald;
  };

  return (
    <View style={styles.container}>
      {/* 1. Liquidación 1-Toque */}
      <AGlassCard borderRadius={22} intensity={55} contentStyle={{ padding: 16, gap: 10 }}>
        <View style={styles.headerRow}>
          <View style={styles.titleGroup}>
            <Ionicons name="swap-horizontal-outline" size={18} color={emerald} />
            <AText fontSize={15} bold color={colors.text}>
              Liquidación 1-Toque
            </AText>
          </View>
          <View style={[styles.badge, { backgroundColor: subtleSurface }]}>
            <AText fontSize={11} bold color={colors.textSecondary}>
              {settlementPlan.splitLabel}
            </AText>
          </View>
        </View>

        {settlementPlan.isSettled ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              padding: 12,
              borderRadius: 14,
              backgroundColor: emeraldBg,
            }}
          >
            <Ionicons name="checkmark-circle" size={20} color={emerald} />
            <View style={{ flex: 1 }}>
              <AText fontSize={14} bold color={emerald}>
                Están al día
              </AText>
              <AText fontSize={12} color={colors.textSecondary}>
                {`No hay saldos pendientes entre ${partnerA.name || 'Partner A'} y ${partnerB.name || 'Partner B'}.`}
              </AText>
            </View>
          </View>
        ) : (
          <View
            style={{
              padding: 12,
              borderRadius: 14,
              backgroundColor: subtleSurface,
              borderWidth: 1,
              borderColor: borderHairline,
              gap: 4,
            }}
          >
            <AText fontSize={12} color={colors.textSecondary}>
              {`${settlementPlan.fromPartnerName} debe a ${settlementPlan.toPartnerName}`}
            </AText>
            <AText fontSize={22} bold tabular color={colors.text}>
              {formatDisplayAmount(settlementPlan.amount)}
            </AText>
          </View>
        )}

        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            disabled={settlementPlan.isSettled || settling || !onExecuteSettlement}
            onPress={handleConfirmSettlement}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: settlementPlan.isSettled || !onExecuteSettlement
                  ? subtleSurface
                  : emerald,
                opacity: settling || pressed ? 0.78 : 1,
              },
            ]}
          >
            {settling ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons
                  name="flash-outline"
                  size={15}
                  color={settlementPlan.isSettled || !onExecuteSettlement ? colors.textSecondary : '#FFFFFF'}
                />
                <AText
                  fontSize={13}
                  bold
                  color={settlementPlan.isSettled || !onExecuteSettlement ? colors.textSecondary : '#FFFFFF'}
                >
                  Liquidar ahora
                </AText>
              </>
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={handleShareSummary}
            style={({ pressed }) => [
              styles.secondaryBtn,
              {
                backgroundColor: subtleSurface,
                borderColor: borderHairline,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
          >
            <Ionicons name="share-outline" size={15} color={colors.text} />
            <AText fontSize={13} bold color={colors.text}>
              Compartir resumen
            </AText>
          </Pressable>
        </View>
      </AGlassCard>

      {/* 2. Presupuestos del Hogar */}
      <AGlassCard borderRadius={22} intensity={55} contentStyle={{ padding: 16, gap: 10 }}>
        <View style={styles.headerRow}>
          <View style={styles.titleGroup}>
            <Ionicons name="pie-chart-outline" size={18} color={emerald} />
            <AText fontSize={15} bold color={colors.text}>
              Presupuestos del Hogar
            </AText>
          </View>
          {loadingData && <ActivityIndicator size="small" color={emerald} />}
        </View>

        {!client ? (
          <AText fontSize={12} color={colors.textSecondary}>
            Conecta el Fondo Común para gestionar presupuestos compartidos.
          </AText>
        ) : loadError ? (
          <View style={{ gap: 8 }}>
            <AText fontSize={12} color={colors.brandDanger || '#F87171'}>
              {loadError}
            </AText>
            <Pressable
              accessibilityRole="button"
              onPress={loadHouseholdData}
              style={[styles.smallPillBtn, { alignSelf: 'flex-start', backgroundColor: subtleSurface }]}
            >
              <Ionicons name="refresh-outline" size={14} color={colors.text} />
              <AText fontSize={12} bold color={colors.text}>
                Reintentar
              </AText>
            </Pressable>
          </View>
        ) : budgets.length === 0 ? (
          <AText fontSize={12} color={colors.textSecondary}>
            Aún no hay presupuestos activos en el libro del hogar.
          </AText>
        ) : (
          budgets.map((budget, index) => (
            <View
              key={budget.id}
              style={[
                styles.itemRow,
                index > 0 && { borderTopWidth: 1, borderTopColor: borderHairline },
              ]}
            >
              <View style={styles.itemTopRow}>
                <View style={{ flex: 1 }}>
                  <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                    {budget.name}
                  </AText>
                  <AText fontSize={11} tabular color={colors.textSecondary}>
                    {`${formatDisplayAmount(budget.spent, budget.currencyCode)} / ${formatDisplayAmount(budget.limit, budget.currencyCode)}`}
                  </AText>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AText fontSize={12} bold tabular color={getBudgetBarColor(budget.percentUsed)}>
                    {`${budget.percentUsed}%`}
                  </AText>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Editar límite de ${budget.name}`}
                    onPress={() => openBudgetEditor(budget)}
                    style={({ pressed }) => [
                      styles.smallPillBtn,
                      { backgroundColor: subtleSurface, opacity: pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Ionicons name="create-outline" size={14} color={colors.text} />
                    <AText fontSize={11} bold color={colors.text}>
                      Límite
                    </AText>
                  </Pressable>
                </View>
              </View>

              <AProgressBar
                value={budget.percentUsed}
                color={getBudgetBarColor(budget.percentUsed)}
              />
            </View>
          ))
        )}
      </AGlassCard>

      {/* 3. Metas en Pareja */}
      <AGlassCard borderRadius={22} intensity={55} contentStyle={{ padding: 16, gap: 10 }}>
        <View style={styles.headerRow}>
          <View style={styles.titleGroup}>
            <Ionicons name="sparkles-outline" size={18} color={emerald} />
            <AText fontSize={15} bold color={colors.text}>
              Metas en Pareja
            </AText>
          </View>
          {loadingData && <ActivityIndicator size="small" color={emerald} />}
        </View>

        {!client ? (
          <AText fontSize={12} color={colors.textSecondary}>
            Conecta el Fondo Común para ver y abonar a sus metas compartidas.
          </AText>
        ) : goals.length === 0 ? (
          <AText fontSize={12} color={colors.textSecondary}>
            Crea alcancías (Piggy Banks) en el libro del hogar para ahorrar juntos.
          </AText>
        ) : (
          goals.map((goal, index) => (
            <View
              key={goal.id}
              style={[
                styles.itemRow,
                index > 0 && { borderTopWidth: 1, borderTopColor: borderHairline },
              ]}
            >
              <View style={styles.itemTopRow}>
                <View style={{ flex: 1 }}>
                  <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                    {goal.name}
                  </AText>
                  <AText fontSize={11} tabular color={colors.textSecondary}>
                    {`${formatDisplayAmount(goal.currentAmount, goal.currencyCode)} / ${formatDisplayAmount(goal.targetAmount, goal.currencyCode)} · ${goal.percentage}%`}
                  </AText>
                  {!!goal.targetDate && (
                    <AText fontSize={10} color={colors.textSecondary}>
                      {`Objetivo: ${goal.targetDate.slice(0, 10)}`}
                    </AText>
                  )}
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Abonar a ${goal.name}`}
                  onPress={() => openGoalContributor(goal)}
                  style={({ pressed }) => [
                    styles.smallPillBtn,
                    { backgroundColor: emeraldBg, opacity: pressed ? 0.75 : 1 },
                  ]}
                >
                  <AText fontSize={12} bold color={emerald}>
                    + Abonar
                  </AText>
                </Pressable>
              </View>

              <AProgressBar
                value={goal.percentage}
                color={emerald}
              />
            </View>
          ))
        )}
      </AGlassCard>

      {/* Modal: Editar Límite de Presupuesto */}
      <Modal
        visible={Boolean(editingBudget)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingBudget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.tileBackgroundColor || (isDark ? '#14161D' : '#FFFFFF'),
                borderColor: borderHairline,
              },
            ]}
          >
            <AText fontSize={16} bold color={colors.text}>
              {editingBudget ? `Límite: ${editingBudget.name}` : 'Editar límite'}
            </AText>
            <AText fontSize={12} color={colors.textSecondary}>
              Define el presupuesto mensual compartido para esta categoría en el libro del hogar.
            </AText>

            <TextInput
              value={limitInput}
              onChangeText={setLimitInput}
              placeholder="Ej. 500"
              placeholderTextColor={colors.textSecondary}
              keyboardType="decimal-pad"
              keyboardAppearance={isDark ? 'dark' : 'light'}
              style={[
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: subtleSurface,
                  borderColor: borderHairline,
                },
              ]}
            />

            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                disabled={savingLimit}
                onPress={() => setEditingBudget(null)}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: subtleSurface, borderColor: borderHairline },
                ]}
              >
                <AText fontSize={13} bold color={colors.text}>
                  Cancelar
                </AText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={savingLimit}
                onPress={handleSaveBudgetLimit}
                style={[styles.primaryBtn, { backgroundColor: emerald }]}
              >
                {savingLimit ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <AText fontSize={13} bold color="#FFFFFF">
                    Guardar
                  </AText>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Abonar a Meta en Pareja */}
      <Modal
        visible={Boolean(contributingGoal)}
        transparent
        animationType="fade"
        onRequestClose={() => setContributingGoal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.tileBackgroundColor || (isDark ? '#14161D' : '#FFFFFF'),
                borderColor: borderHairline,
              },
            ]}
          >
            <AText fontSize={16} bold color={colors.text}>
              {contributingGoal ? `Abonar a ${contributingGoal.name}` : 'Abonar a meta'}
            </AText>
            {contributingGoal && (
              <AText fontSize={12} tabular color={colors.textSecondary}>
                {`Saldo actual: ${formatDisplayAmount(contributingGoal.currentAmount, contributingGoal.currencyCode)}`}
              </AText>
            )}

            <TextInput
              value={goalDeltaInput}
              onChangeText={setGoalDeltaInput}
              placeholder="Monto a abonar (ej. 100)"
              placeholderTextColor={colors.textSecondary}
              keyboardType="decimal-pad"
              keyboardAppearance={isDark ? 'dark' : 'light'}
              style={[
                styles.input,
                {
                  color: colors.text,
                  backgroundColor: subtleSurface,
                  borderColor: borderHairline,
                },
              ]}
            />

            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                disabled={savingGoal}
                onPress={() => setContributingGoal(null)}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: subtleSurface, borderColor: borderHairline },
                ]}
              >
                <AText fontSize={13} bold color={colors.text}>
                  Cancelar
                </AText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={savingGoal}
                onPress={handleSaveGoalContribution}
                style={[styles.primaryBtn, { backgroundColor: emerald }]}
              >
                {savingGoal ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <AText fontSize={13} bold color="#FFFFFF">
                    Abonar
                  </AText>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
