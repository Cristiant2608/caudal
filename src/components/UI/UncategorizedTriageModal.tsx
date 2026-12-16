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
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  View,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import moment from 'moment';
import { useDispatch, useSelector } from 'react-redux';

import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { getCategoryVisuals } from '../../lib/category-visuals';
import { formatCurrencyAmount } from '../../lib/movement-totals';
import { maskDescriptionForPrivacy } from '../../lib/whisper-analytics';
import {
  buildAutoCategoryRulePayload,
  buildCategoryUpdatePayload,
  UncategorizedTriageItem,
} from '../../lib/uncategorized-triage';
import { AText } from './ALibrary';

interface CategoryChipOption {
  id?: string;
  name: string;
}

interface UncategorizedTriageModalProps {
  visible: boolean;
  items: UncategorizedTriageItem[];
  onClose: () => void;
  onComplete: (categorizedCount: number) => void;
}

export default function UncategorizedTriageModal({
  visible,
  items,
  onClose,
  onComplete,
}: UncategorizedTriageModalProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<RootDispatch>();
  const formatAmount = usePrivateNumberFormat();

  const insightCategories = useSelector(
    (state: RootState) => state.categories.insightCategories || [],
  );
  const hideBalance = useSelector(
    (state: RootState) => Boolean(state.configuration.hideBalance),
  );
  const hideTransactionDescriptions = useSelector(
    (state: RootState) => state.configuration.hideTransactionDescriptions ?? false,
  );

  const [queue, setQueue] = useState<UncategorizedTriageItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [categorizedCount, setCategorizedCount] = useState(0);
  const [createRule, setCreateRule] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingCategoryName, setSavingCategoryName] = useState<string | null>(null);
  const [fallbackCategories, setFallbackCategories] = useState<CategoryChipOption[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);

  const savingRef = useRef(false);
  const ruleGroupIdRef = useRef<string | null>(null);
  const categorizedCountRef = useRef(0);

  const insightCategoryOptions = useMemo<CategoryChipOption[]>(() => {
    const seen = new Set<string>();
    const options: CategoryChipOption[] = [];

    insightCategories.forEach((cat) => {
      const name = String(cat?.name || '').trim();
      const id = String(cat?.id || '').trim();
      const lower = name.toLowerCase();
      if (!name || id === 'no-cat' || lower === 'no-category' || seen.has(lower)) {
        return;
      }
      seen.add(lower);
      options.push({
        id: id || undefined,
        name,
      });
    });

    return options;
  }, [insightCategories]);

  const categoryChips = insightCategoryOptions.length > 0
    ? insightCategoryOptions
    : fallbackCategories;

  useEffect(() => {
    if (!visible) return;
    setQueue(items);
    setCurrentIndex(0);
    setCategorizedCount(0);
    categorizedCountRef.current = 0;
    setCreateRule(false);
    setSaving(false);
    setSavingCategoryName(null);
    savingRef.current = false;
  }, [visible, items]);

  useEffect(() => {
    if (!visible || insightCategoryOptions.length > 0 || fallbackCategories.length > 0) {
      return undefined;
    }

    let cancelled = false;
    setLoadingCategories(true);
    dispatch.configuration.apiFetch({ url: '/api/v1/categories?limit=100' })
      .then((res) => {
        if (cancelled) return;
        const data = (res as { data?: Array<{ id?: string; attributes?: { name?: string } }> })?.data || [];
        const seen = new Set<string>();
        const mapped: CategoryChipOption[] = [];

        data.forEach((cat) => {
          const name = String(cat?.attributes?.name || '').trim();
          const lower = name.toLowerCase();
          if (!name || seen.has(lower)) return;
          seen.add(lower);
          mapped.push({
            id: cat?.id ? String(cat.id) : undefined,
            name,
          });
        });

        setFallbackCategories(mapped);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setLoadingCategories(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [visible, insightCategoryOptions.length, fallbackCategories.length, dispatch]);

  const finishSession = useCallback((finalCount: number) => {
    if (finalCount > 0) {
      onComplete(finalCount);
    } else {
      onClose();
    }
  }, [onComplete, onClose]);

  const handleClose = useCallback(() => {
    if (savingRef.current) return;
    finishSession(categorizedCountRef.current);
  }, [finishSession]);

  const advanceOrFinish = useCallback((nextCategorizedCount: number) => {
    if (currentIndex + 1 < queue.length) {
      setCurrentIndex((prev) => prev + 1);
      setCreateRule(false);
    } else {
      finishSession(nextCategorizedCount);
    }
  }, [currentIndex, queue.length, finishSession]);

  const resolveActiveRuleGroupId = useCallback(async (): Promise<string> => {
    if (ruleGroupIdRef.current) {
      return ruleGroupIdRef.current;
    }
    const groupsRes = await dispatch.configuration.apiFetch({
      url: '/api/v1/rule-groups?limit=10',
    }) as {
      data?: Array<{ id: string; attributes?: { active?: boolean } }>;
    };
    const activeGroup = groupsRes?.data?.find((g) => g.attributes?.active !== false)
      || groupsRes?.data?.[0];
    const resolvedId = activeGroup?.id ? String(activeGroup.id) : '1';
    ruleGroupIdRef.current = resolvedId;
    return resolvedId;
  }, [dispatch]);

  const currentItem = queue[currentIndex];

  const handleSelectCategory = useCallback(async (category: CategoryChipOption) => {
    if (savingRef.current || !currentItem) return;
    savingRef.current = true;
    setSaving(true);
    setSavingCategoryName(category.name);

    try {
      const updatePayload = buildCategoryUpdatePayload(
        currentItem.rawSplits,
        category.name,
        category.id,
      );

      await dispatch.configuration.apiPut({
        url: `/api/v1/transactions/${currentItem.id}`,
        body: updatePayload,
      });

      if (createRule) {
        const triggerText = (currentItem.description || currentItem.cleanMerchant).trim();
        if (triggerText) {
          try {
            const ruleGroupId = await resolveActiveRuleGroupId();
            const rulePayload = buildAutoCategoryRulePayload(
              triggerText,
              category.name,
              ruleGroupId,
            );
            await dispatch.configuration.apiPost({
              url: '/api/v1/rules',
              body: rulePayload,
            });
          } catch {
            // Transaction categorization already succeeded; surface rule failure softly.
            Alert.alert(
              'Categoría guardada',
              'La transacción se categorizó, pero no se pudo crear la regla automática en Firefly.',
            );
          }
        }
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      const nextCount = categorizedCountRef.current + 1;
      categorizedCountRef.current = nextCount;
      setCategorizedCount(nextCount);
      advanceOrFinish(nextCount);
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch();
      Alert.alert(
        'Error al categorizar',
        'No se pudo actualizar la categoría en Firefly III. Intenta de nuevo.',
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
      setSavingCategoryName(null);
    }
  }, [currentItem, createRule, dispatch, resolveActiveRuleGroupId, advanceOrFinish]);

  const handleSkip = useCallback(() => {
    if (savingRef.current) return;
    Haptics.selectionAsync().catch();
    advanceOrFinish(categorizedCountRef.current);
  }, [advanceOrFinish]);

  if (!visible || !currentItem) {
    return null;
  }

  const totalItems = queue.length;
  const progressRatio = totalItems > 0 ? (currentIndex + 1) / totalItems : 0;
  const primaryContrast = colors.primaryContrast || '#FFFFFF';

  const displayMerchant = hideBalance && hideTransactionDescriptions
    ? maskDescriptionForPrivacy(currentItem.description || currentItem.cleanMerchant)
    : (currentItem.cleanMerchant || currentItem.description || 'Movimiento sin descripción');

  const accountLabel = currentItem.type === 'deposit'
    ? (currentItem.destinationName || currentItem.sourceName)
    : (currentItem.sourceName || currentItem.destinationName);

  const formattedDate = currentItem.date
    ? moment(currentItem.date).format('ll')
    : '';

  const amountPrefix = currentItem.type === 'deposit' ? '+' : '-';
  const amountColor = currentItem.type === 'deposit' ? colors.brandSuccess : colors.brandDanger;
  const formattedAmount = hideBalance
    ? '••••'
    : formatCurrencyAmount(currentItem.amount, currentItem.currencyCode, formatAmount, {
      prefix: amountPrefix,
    });

  const metaLine = [accountLabel, formattedDate].filter(Boolean).join(' · ');

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleClose}
    >
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          backgroundColor: 'rgba(0, 0, 0, 0.62)',
        }}
      >
        <Pressable
          style={{ flex: 1 }}
          disabled={saving}
          onPress={handleClose}
          accessibilityLabel="Cerrar triage"
        />

        <View
          style={{
            backgroundColor: colors.tileBackgroundColor,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderCurve: 'continuous',
            paddingTop: 14,
            paddingBottom: Platform.OS === 'ios' ? 34 : 22,
            maxHeight: '88%',
            borderTopWidth: 1,
            borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingBottom: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  borderCurve: 'continuous',
                  backgroundColor: colors.brandSuccessLight,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="pricetags" size={16} color={colors.primary} />
              </View>
              <View>
                <AText fontSize={16} bold color={colors.text}>
                  Triage rápido
                </AText>
                <AText fontSize={12} tabular color={colors.textSecondary}>
                  {`${currentIndex + 1} / ${totalItems}`}
                  {categorizedCount > 0 ? ` · ${categorizedCount} listas` : ''}
                </AText>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
              disabled={saving}
              hitSlop={{
                top: 10,
                bottom: 10,
                left: 10,
                right: 10,
              }}
              onPress={handleClose}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
              }}
            >
              <Ionicons name="close" size={18} color={colors.text} />
            </Pressable>
          </View>

          {/* Emerald Progress Bar */}
          <View
            style={{
              height: 3,
              backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
              marginHorizontal: 20,
              borderRadius: 2,
              overflow: 'hidden',
              marginBottom: 16,
            }}
          >
            <View
              style={{
                height: '100%',
                width: `${Math.min(100, Math.round(progressRatio * 100))}%`,
                backgroundColor: colors.primary,
                borderRadius: 2,
              }}
            />
          </View>

          <ScrollView
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8, gap: 16 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Transaction Summary Card */}
            <View
              style={{
                backgroundColor: colors.surfaceElevated || colors.backgroundColor,
                borderRadius: 18,
                borderCurve: 'continuous',
                padding: 16,
                borderWidth: 1,
                borderColor: colors.listBorderColor,
                gap: 6,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                }}
              >
                <AText
                  fontSize={18}
                  bold
                  color={colors.text}
                  numberOfLines={2}
                  style={{ flex: 1 }}
                >
                  {displayMerchant}
                </AText>
                <AText
                  fontSize={18}
                  bold
                  tabular
                  color={hideBalance ? colors.textSecondary : amountColor}
                >
                  {formattedAmount}
                </AText>
              </View>

              {metaLine ? (
                <AText fontSize={12} color={colors.textSecondary} numberOfLines={1}>
                  {metaLine}
                </AText>
              ) : null}
            </View>

            {/* 1-Tap Category Grid */}
            <View style={{ gap: 10 }}>
              <AText fontSize={12} bold color={colors.textSecondary}>
                TOCA UNA CATEGORÍA PARA ASIGNAR
              </AText>

              {loadingCategories ? (
                <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              ) : categoryChips.length > 0 ? (
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  {categoryChips.map((cat) => {
                    const visual = getCategoryVisuals(cat.name, currentItem.type);
                    const iconName = visual.icon as React.ComponentProps<typeof MaterialCommunityIcons>['name'];
                    const isSavingThis = saving && savingCategoryName === cat.name;

                    return (
                      <Pressable
                        key={cat.id ? `${cat.id}-${cat.name}` : cat.name}
                        accessibilityRole="button"
                        accessibilityLabel={`Asignar categoría ${cat.name}`}
                        disabled={saving}
                        onPress={() => { handleSelectCategory(cat); }}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          borderRadius: 14,
                          borderCurve: 'continuous',
                          backgroundColor: isSavingThis
                            ? colors.primary
                            : (pressed ? colors.listPressed : (colors.surfaceElevated || colors.backgroundColor)),
                          borderWidth: 1,
                          borderColor: isSavingThis
                            ? colors.primary
                            : (isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)'),
                          opacity: saving && !isSavingThis ? 0.45 : 1,
                        })}
                      >
                        {isSavingThis ? (
                          <ActivityIndicator size="small" color={primaryContrast} />
                        ) : (
                          <MaterialCommunityIcons
                            name={iconName}
                            size={15}
                            color={visual.color}
                          />
                        )}
                        <AText
                          fontSize={13}
                          bold={isSavingThis}
                          color={isSavingThis ? primaryContrast : colors.text}
                        >
                          {cat.name}
                        </AText>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View
                  style={{
                    padding: 16,
                    borderRadius: 14,
                    backgroundColor: colors.surfaceElevated || colors.backgroundColor,
                    borderWidth: 0.5,
                    borderColor: colors.listBorderColor,
                  }}
                >
                  <AText fontSize={13} color={colors.textSecondary}>
                    No hay categorías disponibles en Firefly III todavía.
                  </AText>
                </View>
              )}
            </View>

            {/* Optional Auto-Rule Switch */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                paddingHorizontal: 14,
                paddingVertical: 12,
                borderRadius: 14,
                borderCurve: 'continuous',
                backgroundColor: colors.surfaceElevated || colors.backgroundColor,
                borderWidth: 0.5,
                borderColor: createRule ? colors.primary : colors.listBorderColor,
              }}
            >
              <View style={{ flex: 1 }}>
                <AText fontSize={13} bold color={colors.text}>
                  Crear regla automática en Firefly para este comercio
                </AText>
              </View>
              <Switch
                value={createRule}
                onValueChange={(nextValue) => {
                  Haptics.selectionAsync().catch();
                  setCreateRule(nextValue);
                }}
                disabled={saving}
                trackColor={{
                  false: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.16)',
                  true: colors.primary,
                }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Crear regla automática en Firefly para este comercio"
              />
            </View>

            {/* Footer Action: Skip */}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'flex-end',
                alignItems: 'center',
                paddingTop: 4,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Omitir transacción"
                disabled={saving}
                onPress={handleSkip}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 12,
                  borderCurve: 'continuous',
                  backgroundColor: pressed
                    ? colors.listPressed
                    : (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)'),
                  opacity: saving ? 0.5 : 1,
                })}
              >
                <AText fontSize={13} bold color={colors.textSecondary}>
                  {currentIndex + 1 < totalItems ? 'Omitir' : 'Terminar'}
                </AText>
                <Ionicons
                  name={currentIndex + 1 < totalItems ? 'arrow-forward' : 'checkmark'}
                  size={15}
                  color={colors.textSecondary}
                />
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
