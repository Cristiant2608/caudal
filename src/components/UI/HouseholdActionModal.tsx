import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import translate from '../../i18n/locale';
import { selectProfileScope } from '../../lib/profile-scope';
import { normalizeTransactionAmount } from '../../lib/transaction-payload';
import { enqueueOfflineTransaction, flushOfflineQueue, getOfflineQueue } from '../../lib/offline-queue';
import { HouseholdOperation, queuedMovementSender } from '../../lib/queued-movement';
import { RootDispatch, RootState, store } from '../../store';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { AText } from './ALibrary';
import {
  computeExpenseShares,
  ExpenseSplitMode,
  PartnerId,
} from '../../lib/household-split';
import { DEFAULT_HOUSEHOLD_CATEGORIES } from '../../lib/household-client';

export type HouseholdActionType = 'contribute' | 'expense' | 'settle';

interface HouseholdActionModalProps {
  visible: boolean;
  action: HouseholdActionType;
  onClose: () => void;
}

export default function HouseholdActionModal({
  visible,
  action,
  onClose,
}: HouseholdActionModalProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<RootDispatch>();
  const formatAmount = usePrivateNumberFormat();

  const accounts = useSelector((state: RootState) => state.accounts.accounts);
  const household = useSelector((state: RootState) => state.household);
  const primaryContrast = colors.primaryContrast || '#FFFFFF';

  const submitting = useRef(false);
  const scope = useSelector(selectProfileScope);
  const currencyCode = household.snapshot?.currencyCode || 'COP';

  // All real active personal asset accounts from Firefly III (Checking, Savings, Cash, etc.)
  const personalAssetAccounts = accounts.filter(
    (a) => a.attributes?.type === 'asset' && a.attributes?.active !== false && a.attributes.currencyCode === currencyCode,
  );

  const myPartner = household.myPartnerId === 'partnerA' ? household.partnerA : household.partnerB;
  const otherPartner = household.myPartnerId === 'partnerA' ? household.partnerB : household.partnerA;
  const { metrics } = household;
  const categories = household.snapshot?.categories?.length
    ? household.snapshot.categories
    : DEFAULT_HOUSEHOLD_CATEGORIES;

  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [paidFrom, setPaidFrom] = useState<'fund' | 'personal'>('personal');
  const [selectedCategory, setSelectedCategory] = useState(categories[0] || 'MERCADO HOGAR');
  const [splitMode, setSplitMode] = useState<ExpenseSplitMode>('proportional');
  const [customShareA, setCustomShareA] = useState('50');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (personalAssetAccounts.length > 0 && !selectedAccountId) {
      setSelectedAccountId(String(personalAssetAccounts[0].id));
    }
    if (action === 'contribute') {
      const remaining = household.myPartnerId === 'partnerA'
        ? (metrics?.remainingToFundA || 0)
        : (metrics?.remainingToFundB || 0);
      setAmountText(remaining > 0 ? String(Math.round(remaining)) : '');
      setDescription(`Aporte Fondo Común (${myPartner.name})`);
    } else if (action === 'expense') {
      setAmountText('');
      setDescription('');
      setPaidFrom('personal');
      setSplitMode(household.splitMode === 'equal' ? 'equal' : 'proportional');
      setSelectedCategory(categories.find((c) => c.toUpperCase().includes('MERCADO')) || categories[0] || '');
    } else if (action === 'settle') {
      const net = Math.abs(metrics?.netBalanceFromBToA || 0);
      setAmountText(net > 0 ? String(Math.round(net)) : '');
      setDescription('Compensación mensual Hogar');
    }
  }, [visible, action]);

  const normalized = normalizeTransactionAmount(amountText);
  const numericAmount = /^\d+(?:\.\d{1,2})?$/.test(normalized) ? Number(normalized) : 0;
  const ratioA = metrics?.ratioA ?? 0.5;
  const customPctA = Number(customShareA.replace(',', '.'));
  const previewShares = computeExpenseShares(
    numericAmount,
    ratioA,
    splitMode,
    splitMode === 'exact' ? customPctA : undefined,
  );

  const settlementFromPartner: PartnerId = (metrics?.netBalanceFromBToA || 0) >= 0
    ? 'partnerB'
    : 'partnerA';

  const handleSubmit = async () => {
    if (submitting.current) return;
    if (!scope || scope !== household.profileKey || !household.householdUserId || !household.enabled) {
      Alert.alert(translate('movement_verify_home'));
      return;
    }
    if (action === 'expense' && splitMode === 'exact'
      && (!customShareA.trim() || !Number.isFinite(customPctA) || customPctA < 0 || customPctA > 100)) {
      Alert.alert('Ingresa un porcentaje entre 0 y 100.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      Alert.alert('Monto inválido', 'Ingresa un valor mayor a cero.');
      return;
    }

    const selectedAccount = personalAssetAccounts.find((a) => String(a.id) === selectedAccountId);

    if ((action === 'contribute' || (action === 'expense' && paidFrom === 'personal')) && !selectedAccount) {
      Alert.alert('Cuenta requerida', 'Selecciona la cuenta desde la cual sale el dinero.');
      return;
    }

    if (action === 'expense' && !description.trim()) {
      Alert.alert('Descripción requerida', 'Escribe brevemente en qué fue el gasto del hogar.');
      return;
    }

    submitting.current = true;
    setSaving(true);
    try {
      const key = Crypto.randomUUID();
      const common = {
        amount: numericAmount,
        date: new Date().toISOString(),
        householdUserId: household.householdUserId,
        paidBy: household.myPartnerId,
      };
      let householdOperation: HouseholdOperation;
      if (action === 'contribute') {
        householdOperation = {
          ...common,
          action,
          personalSourceAccountId: selectedAccountId,
          description: description.trim() || `Aporte ${myPartner.name}`,
        };
      } else if (action === 'expense') {
        householdOperation = {
          ...common,
          action,
          description: description.trim(),
          categoryName: selectedCategory,
          paidFrom,
          personalSourceAccountId: paidFrom === 'personal' ? selectedAccountId : undefined,
          splitMode,
          partnerAPercent: splitMode === 'exact' ? customPctA : undefined,
        };
      } else {
        householdOperation = {
          ...common,
          action,
          fromPartner: settlementFromPartner,
          personalAccountId: selectedAccount ? String(selectedAccount.id) : undefined,
        };
      }
      await enqueueOfflineTransaction({ householdOperation }, { scope, id: key, idempotencyKey: key });
      await flushOfflineQueue(queuedMovementSender(store.getState, dispatch), scope, false, key);
      const pending = (await getOfflineQueue(scope)).some((entry) => entry.id === key);
      if (pending) Alert.alert(translate('offline_notice_pending_title'), translate('movement_pending'));
      Haptics.notificationAsync(pending ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success).catch();
      onClose();
    } catch {
      Alert.alert(translate('movement_storage_title'), translate('movement_storage_error'));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  let modalTitle = 'Aportar al Fondo Común';
  if (action === 'expense') modalTitle = 'Registrar Gasto del Hogar';
  if (action === 'settle') modalTitle = 'Saldar / Compensar Pareja';

  const inputStyle = {
    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          backgroundColor: 'rgba(0,0,0,0.55)',
        }}
      >
        <Pressable
          style={{ flex: 1 }}
          disabled={saving}
          onPress={onClose}
          accessibilityLabel="Cerrar modal"
        />
        <View
          style={{
            backgroundColor: colors.tileBackgroundColor,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderCurve: 'continuous',
            paddingTop: 14,
            paddingBottom: Platform.OS === 'ios' ? 34 : 20,
            maxHeight: '88%',
            borderTopWidth: 1,
            borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)',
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
              borderBottomWidth: 0.5,
              borderColor: colors.listBorderColor,
            }}
          >
            <AText fontSize={17} bold color={colors.text}>
              {modalTitle}
            </AText>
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
              onPress={onClose}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
              }}
            >
              <Ionicons name="close" size={18} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 14 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          >
            {/* Origen del pago cuando es gasto del hogar */}
            {action === 'expense' && (
              <View>
                <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                  ¿Desde dónde se paga este gasto?
                </AText>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {[
                    { key: 'personal' as const, label: 'Mi cuenta personal (Mixto)', icon: 'card-outline' as const },
                    { key: 'fund' as const, label: household.householdAccountName || 'Cuenta del Hogar', icon: 'home-outline' as const },
                  ].map((opt) => {
                    const active = paidFrom === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setPaidFrom(opt.key)}
                        style={{
                          flex: 1,
                          minHeight: 42,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          paddingVertical: 10,
                          paddingHorizontal: 10,
                          borderRadius: 12,
                          backgroundColor: active
                            ? colors.primary
                            : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'),
                        }}
                      >
                        <Ionicons name={opt.icon} size={15} color={active ? primaryContrast : colors.text} />
                        <AText fontSize={11} bold color={active ? primaryContrast : colors.text} numberOfLines={1}>
                          {opt.label}
                        </AText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Monto */}
            <View>
              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                {`Monto (${currencyCode})`}
              </AText>
              <TextInput
                value={amountText}
                onChangeText={setAmountText}
                placeholder="Ej. 250000"
                placeholderTextColor={colors.textSecondary}
                keyboardType="decimal-pad"
                keyboardAppearance={isDark ? 'dark' : 'light'}
                style={[inputStyle, { fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] }]}
              />
            </View>

            {/* Descripción */}
            <View>
              <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                Descripción
              </AText>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder={action === 'expense' ? 'Ej. Mercado, Energía, Administración...' : 'Ej. Aporte quincena'}
                placeholderTextColor={colors.textSecondary}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                style={inputStyle}
              />
            </View>

            {/* Selector de cuenta real personal (cualquier cuenta del usuario en Firefly III) */}
            {(action === 'contribute' || action === 'settle' || (action === 'expense' && paidFrom === 'personal')) && (
              <View>
                <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                  {action === 'settle' ? 'Cuenta personal para registrar el ajuste' : 'Cuenta personal de origen'}
                </AText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ flexGrow: 0, width: '100%' }}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {personalAssetAccounts.map((acc) => {
                    const active = String(acc.id) === selectedAccountId;
                    return (
                      <Pressable
                        key={acc.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setSelectedAccountId(String(acc.id))}
                        style={{
                          minHeight: 38,
                          justifyContent: 'center',
                          paddingHorizontal: 12,
                          paddingVertical: 9,
                          borderRadius: 12,
                          backgroundColor: active
                            ? colors.primary
                            : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'),
                          borderWidth: 1,
                          borderColor: active
                            ? colors.primary
                            : (isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)'),
                        }}
                      >
                        <AText fontSize={12} bold color={active ? primaryContrast : colors.text}>
                          {acc.attributes.name}
                        </AText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Categoría del Hogar y modo de división para gastos */}
            {action === 'expense' && (
              <>
                <View>
                  <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                    Categoría del Hogar
                  </AText>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ flexGrow: 0, width: '100%' }}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {categories.map((cat) => {
                      const active = cat === selectedCategory;
                      return (
                        <Pressable
                          key={cat}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => setSelectedCategory(cat)}
                          style={{
                            minHeight: 36,
                            justifyContent: 'center',
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: 10,
                            backgroundColor: active
                              ? (colors.brandSuccess || '#10B981')
                              : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'),
                          }}
                        >
                          <AText fontSize={11} bold color={active ? '#fff' : colors.text}>
                            {cat}
                          </AText>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>

                {paidFrom === 'personal' && (
                  <View>
                    <AText fontSize={12} bold color={colors.textSecondary} style={{ marginBottom: 6 }}>
                      ¿Cómo dividir este gasto?
                    </AText>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {[
                        { key: 'proportional' as const, label: `Proporcional (${Math.round(ratioA * 100)}/${Math.round((1 - ratioA) * 100)})` },
                        { key: 'equal' as const, label: '50 / 50' },
                        { key: 'exact' as const, label: 'Libre %' },
                      ].map((m) => {
                        const active = splitMode === m.key;
                        return (
                          <Pressable
                            key={m.key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            onPress={() => setSplitMode(m.key)}
                            style={{
                              flex: 1,
                              minHeight: 38,
                              paddingVertical: 8,
                              paddingHorizontal: 6,
                              borderRadius: 10,
                              alignItems: 'center',
                              justifyContent: 'center',
                              backgroundColor: active
                                ? colors.primary
                                : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'),
                            }}
                          >
                            <AText fontSize={10} bold color={active ? primaryContrast : colors.text} numberOfLines={1}>
                              {m.label}
                            </AText>
                          </Pressable>
                        );
                      })}
                    </View>

                    {splitMode === 'exact' && (
                      <View style={{ marginTop: 8 }}>
                        <AText fontSize={11} color={colors.textSecondary} style={{ marginBottom: 4 }}>
                          {`% que asume ${household.partnerA.name} (el resto ${household.partnerB.name})`}
                        </AText>
                        <TextInput
                          value={customShareA}
                          onChangeText={setCustomShareA}
                          keyboardType="numeric"
                          keyboardAppearance={isDark ? 'dark' : 'light'}
                          placeholder="50"
                          placeholderTextColor={colors.textSecondary}
                          style={inputStyle}
                        />
                      </View>
                    )}

                    {numericAmount > 0 && (
                      <View
                        style={{
                          marginTop: 8,
                          padding: 10,
                          borderRadius: 12,
                          backgroundColor: isDark ? 'rgba(16,185,129,0.10)' : 'rgba(16,185,129,0.08)',
                        }}
                      >
                        <AText fontSize={11} tabular color={colors.text}>
                          {`${household.partnerA.name}: ${formatAmount(currencyCode, previewShares.shareA)}  ·  ${household.partnerB.name}: ${formatAmount(currencyCode, previewShares.shareB)}`}
                        </AText>
                        <AText fontSize={10} color={colors.textSecondary} style={{ marginTop: 2 }}>
                          {`Se descuenta de tu cuenta personal y suma a tu aporte efectivo del mes (${myPartner.name}).`}
                        </AText>
                      </View>
                    )}
                  </View>
                )}
              </>
            )}

            {action === 'settle' && (
              <View
                style={{
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
                }}
              >
                <AText fontSize={12} color={colors.text}>
                  {settlementFromPartner === 'partnerB'
                    ? `${household.partnerB.name} compensa a ${household.partnerA.name} para equilibrar el mes.`
                    : `${household.partnerA.name} compensa a ${household.partnerB.name} para equilibrar el mes.`}
                </AText>
                <AText fontSize={11} color={colors.textSecondary} style={{ marginTop: 3 }}>
                  {`Tu rol actual: ${myPartner.name} (pareja: ${otherPartner.name}).`}
                </AText>
              </View>
            )}

            {/* Botón Guardar */}
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={handleSubmit}
              style={({ pressed }) => ({
                marginTop: 6,
                backgroundColor: colors.primary,
                borderRadius: 16,
                minHeight: 50,
                paddingVertical: 14,
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: 8,
                opacity: saving || pressed ? 0.8 : 1,
              })}
            >
              {saving ? (
                <ActivityIndicator color={primaryContrast} size="small" />
              ) : (
                <>
                  <Ionicons name="checkmark-circle-outline" size={18} color={primaryContrast} />
                  <AText fontSize={15} bold color={primaryContrast}>
                    Guardar en Firefly III
                  </AText>
                </>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
