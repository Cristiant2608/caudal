import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Alert, Keyboard, Platform, KeyboardAvoidingView, Pressable, ScrollView, Switch, ActivityIndicator, View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import axios from 'axios';
import * as Haptics from 'expo-haptics';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import TransactionSplitForm from '../Forms/TransactionSplitForm';
import { RootDispatch, RootState, store } from '../../store';
import translate from '../../i18n/locale';
import GroupTitle from './Fields/GroupTitle';

import Loading from '../UI/Loading';
import { initialSplit, TransactionSplitType } from '../../models/transactions';
import { AStackFlex, AText, AView } from '../UI/ALibrary';
import AButton from '../UI/ALibrary/AButton';
import { useThemeColors } from '../../lib/common';
import { validateMovement } from '../../lib/quick-access';
import apiError from '../../lib/api-error';
import buildTransactionPayload, { normalizeTransactionAmount } from '../../lib/transaction-payload';
import { selectProfileScope } from '../../lib/profile-scope';
import { queuedMovementSender, QueuedMovement } from '../../lib/queued-movement';
import { enqueueOfflineTransaction, flushOfflineQueue, getOfflineQueue } from '../../lib/offline-queue';
import { ExpenseSplitMode } from '../../lib/household-split';
import { DEFAULT_HOUSEHOLD_CATEGORIES } from '../../lib/household-client';
import {
  fetchTransactionAttachments,
  TransactionAttachment,
  uploadTransactionAttachment,
} from '../../lib/attachments';
import { markLocalManualTransactionId } from '../../lib/auto-sync-alerts';

const EMPTY_SPLITS: TransactionSplitType[] = [];

function resolveTransactionJournalId(
  split: TransactionSplitType | undefined,
  fallbackId: string,
): string {
  const record = split as unknown as {
    transactionJournalId?: string | number;
    // eslint-disable-next-line camelcase
    transaction_journal_id?: string | number;
  } | undefined;
  return String(record?.transactionJournalId || record?.transaction_journal_id || fallbackId);
}

function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function TransactionAttachmentsCard({
  transactionId,
  transactionJournalId,
}: {
  transactionId: string;
  transactionJournalId: string;
}) {
  const { colors } = useThemeColors();
  const dispatch = useDispatch<RootDispatch>();
  const backendURL = useSelector((state: RootState) => state.configuration.backendURL);
  const [expanded, setExpanded] = useState(false);
  const [attachments, setAttachments] = useState<TransactionAttachment[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [uploading, setUploading] = useState(false);
  const uploadingRef = useRef(false);

  const loadAttachments = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await fetchTransactionAttachments(
        (params) => dispatch.configuration.apiFetch(params),
        transactionId,
      );
      setAttachments(list);
    } catch {
      // Non-blocking: editing the transaction still works if attachments fail to load.
    } finally {
      setLoadingList(false);
    }
  }, [dispatch, transactionId]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      setLoadingList(true);
      try {
        const list = await fetchTransactionAttachments(
          (params) => dispatch.configuration.apiFetch(params),
          transactionId,
        );
        if (active) setAttachments(list);
      } catch {
        // Non-blocking
      } finally {
        if (active) setLoadingList(false);
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [dispatch, transactionId]);

  const handlePickAndUpload = async (source: 'camera' | 'gallery') => {
    if (uploadingRef.current) return;

    try {
      const permission = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert(
          source === 'camera' ? 'Permiso de cámara requerido' : 'Permiso de galería requerido',
          source === 'camera'
            ? 'Activa el acceso a la cámara en los ajustes del dispositivo para fotografiar recibos.'
            : 'Activa el acceso a tus fotos en los ajustes del dispositivo para adjuntar recibos.',
        );
        return;
      }

      const pickerResult = source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });

      if (pickerResult.canceled || !pickerResult.assets?.[0]?.uri) {
        return;
      }

      const asset = pickerResult.assets[0];
      const authHeader = String(
        axios.defaults.headers.Authorization
        || axios.defaults.headers.common?.Authorization
        || '',
      );

      if (!backendURL || !authHeader) {
        Alert.alert(
          'No se pudo subir el recibo',
          'Verifica tu conexión con Firefly III e inténtalo de nuevo.',
        );
        return;
      }

      uploadingRef.current = true;
      setUploading(true);

      const uploaded = await uploadTransactionAttachment(
        backendURL,
        authHeader,
        transactionJournalId,
        asset.uri,
        asset.fileName || `recibo_${Date.now()}.jpg`,
        asset.mimeType || 'image/jpeg',
      );

      setAttachments((prev) => [...prev, uploaded]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      await loadAttachments();
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch();
      Alert.alert(
        'Error al subir recibo',
        'No se pudo adjuntar la imagen en Firefly III. Verifica tu conexión e inténtalo de nuevo.',
      );
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  };

  return (
    <View
      style={{
        marginVertical: 8,
        borderRadius: 16,
        borderCurve: 'continuous',
        backgroundColor: colors.tileBackgroundColor,
        borderWidth: 1,
        borderColor: colors.listBorderColor,
        overflow: 'hidden',
      }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          Haptics.selectionAsync().catch();
          setExpanded((prev) => !prev);
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 14,
          minHeight: 48,
          gap: 8,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flex: 1,
            gap: 8,
          }}
        >
          <Ionicons name="receipt-outline" size={18} color={colors.primary} />
          <AText fontSize={13} bold color={colors.text} numberOfLines={1}>
            Recibos y adjuntos
          </AText>
          <View
            style={{
              paddingHorizontal: 7,
              paddingVertical: 2,
              borderRadius: 8,
              backgroundColor: colors.backgroundColor,
              minWidth: 24,
              alignItems: 'center',
            }}
          >
            {loadingList ? (
              <ActivityIndicator size="small" color={colors.textSecondary} />
            ) : (
              <AText fontSize={11} bold tabular color={colors.textSecondary}>
                {attachments.length}
              </AText>
            )}
          </View>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={colors.textSecondary}
        />
      </Pressable>

      {expanded && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
          {attachments.length === 0 ? (
            <AText fontSize={12} color={colors.textSecondary}>
              {loadingList ? 'Cargando adjuntos…' : 'Sin recibos adjuntos todavía.'}
            </AText>
          ) : (
            <View style={{ gap: 6 }}>
              {attachments.map((att) => {
                const sizeLabel = formatAttachmentSize(att.size);
                return (
                  <View
                    key={`att-${att.id}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: colors.backgroundColor,
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      gap: 8,
                      borderWidth: 0.5,
                      borderColor: colors.listBorderColor,
                    }}
                  >
                    <Ionicons name="document-attach-outline" size={16} color={colors.textSecondary} />
                    <AText fontSize={12} color={colors.text} numberOfLines={1} style={{ flex: 1 }}>
                      {att.title || att.filename}
                    </AText>
                    {Boolean(sizeLabel) && (
                      <AText fontSize={10} tabular color={colors.textSecondary}>
                        {sizeLabel}
                      </AText>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              disabled={uploading}
              onPress={() => handlePickAndUpload('camera')}
              style={({ pressed }) => ({
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 40,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: colors.backgroundColor,
                borderWidth: 1,
                borderColor: colors.listBorderColor,
                opacity: uploading || pressed ? 0.65 : 1,
                gap: 6,
              })}
            >
              {uploading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="camera-outline" size={16} color={colors.primary} />
              )}
              <AText fontSize={12} bold color={colors.text}>
                Cámara
              </AText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={uploading}
              onPress={() => handlePickAndUpload('gallery')}
              style={({ pressed }) => ({
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 40,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: colors.backgroundColor,
                borderWidth: 1,
                borderColor: colors.listBorderColor,
                opacity: uploading || pressed ? 0.65 : 1,
                gap: 6,
              })}
            >
              {uploading ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="images-outline" size={16} color={colors.primary} />
              )}
              <AText fontSize={12} bold color={colors.text}>
                Galería
              </AText>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function MultipleTransactionSplitForm({
  isNew, splits, title, quick = false,
}) {
  const { colors } = useThemeColors();
  const displayForeignCurrency = useSelector((state: RootState) => state.configuration.displayForeignCurrency);
  const [splitNumber, setSplitNumber] = useState<string[]>([]);
  const dispatch = useDispatch<RootDispatch>();

  useEffect(() => {
    setSplitNumber(splits.length ? splits.map(() => Crypto.randomUUID()) : [Crypto.randomUUID()]);
  }, [splits]);

  const addTransactionSplit = () => {
    setSplitNumber((prevState) => [...prevState, Crypto.randomUUID()]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    dispatch.transactions.addTransactionSplit();
  };

  const deleteTransactionSplit = (index: number) => {
    setSplitNumber((prevState) => prevState.filter((_, i) => i !== index));
    dispatch.transactions.deleteTransactionSplit(index);
  };

  const onSwitch = async (bool: boolean) => {
    dispatch.configuration.setDisplayForeignCurrency(bool);
    return Promise.resolve();
  };

  if (splitNumber.length === 0) {
    return <Loading />;
  }

  return (
    <AView>
      {splitNumber.map((e, i) => (
        <TransactionSplitForm
          key={e}
          index={i}
          isNew={isNew}
          total={splitNumber.length}
          transaction={splits[i] || initialSplit()}
          compact={quick}
          handleDelete={() => deleteTransactionSplit(i)}
        />
      ))}
      {!quick && (
      <>
        <AButton
          style={{
            height: 44,
            marginTop: 5,
            borderWidth: 0.5,
            borderColor: colors.listBorderColor,
          }}
          onPress={addTransactionSplit}
        >
          <AStackFlex row>
            <Ionicons name="add-circle" size={22} color={colors.textSecondary} style={{ margin: 5 }} />
            <AText color={colors.textSecondary} fontSize={15}>{translate('transaction_form_new_split_button')}</AText>
          </AStackFlex>
        </AButton>
        <GroupTitle title={title || ''} />
        <AStackFlex row py={10} alignItems="center" justifyContent="space-between">
          <AText color={colors.textSecondary} fontSize={14} bold>{translate('transaction_form_foreign_currency_label')}</AText>
          <Switch thumbColor="white" trackColor={{ false: '#767577', true: colors.primary }} onValueChange={onSwitch} value={displayForeignCurrency} />
        </AStackFlex>
      </>
      )}
    </AView>
  );
}

function TransactionFormButtons({ handleSubmit, loading, isEditing = false }) {
  const { colors } = useThemeColors();
  const firstSplit = useSelector((state: RootState) => state.transactions.transactionPayload?.transactions?.[0]);

  const txType = firstSplit?.type || 'withdrawal';
  const normalizedAmt = normalizeTransactionAmount(firstSplit?.amount);
  const numericAmt = Number(normalizedAmt);
  const formattedAmount = normalizedAmt && Number.isFinite(numericAmt) && numericAmt > 0
    ? ` · ${firstSplit?.currencySymbol || '$'}${numericAmt.toLocaleString('es-CO', { maximumFractionDigits: 2 })}`
    : '';
  const verb = isEditing ? 'Actualizar' : 'Guardar';
  const actionLabel = txType === 'deposit'
    ? `${verb} ingreso`
    : txType === 'transfer'
      ? `${verb} transferencia`
      : `${verb} gasto`;
  const buttonColor = txType === 'deposit'
    ? colors.green
    : txType === 'transfer'
      ? colors.blue
      : colors.primary;
  const buttonTextColor = txType === 'withdrawal'
    ? (colors.primaryContrast || '#FFFFFF')
    : '#FFFFFF';

  return (
    <AButton
      type="primary"
      loading={loading}
      disabled={loading}
      style={{
        height: 52,
        borderRadius: 16,
        backgroundColor: buttonColor,
      }}
      onPress={handleSubmit}
    >
      <AStackFlex row>
        <Ionicons
          name="checkmark-circle-outline"
          size={20}
          color={buttonTextColor}
          style={{ marginRight: 6 }}
        />
        <AText color={buttonTextColor} fontSize={15} bold tabular>
          {`${actionLabel}${formattedAmount}`}
        </AText>
      </AStackFlex>
    </AButton>
  );
}

export default function TransactionForm({
  navigation,
  title,
  splits = EMPTY_SPLITS,
  id = '-1',
  quick = false,
}) {
  const { colors } = useThemeColors();
  const dispatch = useDispatch<RootDispatch>();
  const [loading, setLoading] = useState(false);
  const scope = useSelector(selectProfileScope);
  const draftKey = useRef<string>('');
  const closeTransactionScreen = useSelector((state: RootState) => state.configuration.closeTransactionScreen);
  const household = useSelector((state: RootState) => state.household);
  const currentSplitType = useSelector(
    (state: RootState) => state.transactions.transactionPayload?.transactions?.[0]?.type || 'withdrawal',
  );
  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const submitting = useRef(false);
  const submitRef = useRef<() => Promise<void>>(async () => {});
  const [isHouseholdShared, setIsHouseholdShared] = useState(false);
  const [householdSplitMode, setHouseholdSplitMode] = useState<ExpenseSplitMode>(
    household.splitMode === 'equal' ? 'equal' : 'proportional',
  );
  const householdCategories = household.snapshot?.categories?.length
    ? household.snapshot.categories
    : DEFAULT_HOUSEHOLD_CATEGORIES;
  const [householdCategory, setHouseholdCategory] = useState(
    householdCategories.find((c) => c.toUpperCase().includes('MERCADO')) || householdCategories[0] || 'MERCADO HOGAR',
  );

  useEffect(() => {
    dispatch.transactions.resetTransaction({ splits, title });
  }, []);

  const validateSplitsBeforeSubmit = (txSplits: TransactionSplitType[]): string | null => {
    if (!txSplits || txSplits.length === 0) {
      return 'Agrega al menos un movimiento antes de guardar.';
    }
    for (let i = 0; i < txSplits.length; i += 1) {
      const split = txSplits[i];
      const prefix = txSplits.length > 1 ? `División ${i + 1}: ` : '';
      const normalized = normalizeTransactionAmount(split?.amount);
      const numeric = Number(normalized);
      if (!normalized || !Number.isFinite(numeric) || numeric <= 0) {
        return `${prefix}Ingresa un monto válido mayor a 0.`;
      }
      if (!split?.description?.trim()) {
        return `${prefix}Ingresa una descripción para el movimiento.`;
      }
      const hasSource = Boolean(split.sourceId) || Boolean(split.sourceName?.trim());
      const hasDest = Boolean(split.destinationId) || Boolean(split.destinationName?.trim());
      if (split.type === 'withdrawal' && !hasSource) {
        return `${prefix}Selecciona la cuenta de origen.`;
      }
      if (split.type === 'deposit' && !hasDest) {
        return `${prefix}Selecciona la cuenta de destino.`;
      }
      if (split.type === 'transfer' && (!hasSource || !hasDest)) {
        return `${prefix}Selecciona tanto la cuenta de origen como la de destino.`;
      }
    }
    return null;
  };

  const handleSubmit = async () => {
    if (submitting.current) return;
    Keyboard.dismiss();
    const currentSplits = store.getState().transactions.transactionPayload?.transactions || [];
    if (quick) {
      const split = currentSplits[0];
      try {
        validateMovement({
          ...split,
          amount: normalizeTransactionAmount(split?.amount),
        });
      } catch (error) {
        Alert.alert(translate((error as Error).message));
        return;
      }
    } else {
      const validationError = validateSplitsBeforeSubmit(currentSplits);
      if (validationError) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch();
        Alert.alert('Revisa los datos', validationError);
        return;
      }
    }
    if (!scope || scope !== selectProfileScope(store.getState())) {
      Alert.alert(translate('movement_verify_profile'));
      return;
    }
    const submittedSplit = currentSplits[0];
    const shared = isHouseholdShared && id === '-1' && submittedSplit.type === 'withdrawal';
    if (shared && (!household.enabled || household.profileKey !== scope || !household.householdUserId
      || currentSplits.length !== 1)) {
      Alert.alert(translate('movement_verify_home'));
      return;
    }

    const homeCurrency = household.snapshot?.currencyCode;
    const sourceCurrency = submittedSplit.currencyCode || store.getState().currencies.currentCode;
    if (shared && (!homeCurrency || sourceCurrency !== homeCurrency
      || !/^\d+(?:\.\d{1,2})?$/.test(normalizeTransactionAmount(submittedSplit.amount)))) {
      Alert.alert(translate('movement_home_currency'));
      return;
    }
    submitting.current = true;
    setLoading(true);
    try {
      if (!draftKey.current) draftKey.current = Crypto.randomUUID();
      const key = draftKey.current;
      const payloadState = store.getState().transactions.transactionPayload;
      const body: QueuedMovement = buildTransactionPayload(currentSplits, payloadState.title, id === '-1' ? key : undefined);
      const method = id === '-1' ? 'POST' : 'PUT';
      const url = method === 'POST' ? '/api/v1/transactions' : `/api/v1/transactions/${id}`;
      const persist = () => enqueueOfflineTransaction(body, {
        scope, id: key, idempotencyKey: key, endpoint: url, method,
      });
      let pending = false;
      if (shared) {
        body.sharedDraft = {
          householdUserId: household.householdUserId,
          paidBy: household.myPartnerId,
          categoryName: householdCategory,
          splitMode: householdSplitMode,
        };
        // Persist both steps before making the first write, including when online.
        await persist();
        await flushOfflineQueue(queuedMovementSender(store.getState, dispatch), scope, false, key);
        const item = (await getOfflineQueue(scope)).find((entry) => entry.id === key);
        pending = Boolean(item);
        if (item) {
          Alert.alert(
            translate('offline_notice_pending_title'),
            translate((item.payload as QueuedMovement).personalSaved ? 'movement_home_pending' : 'movement_shared_pending'),
          );
        }
      } else {
        const priorEdit = method === 'PUT' && (await getOfflineQueue(scope))
          .some((entry) => entry.method === 'PUT' && entry.endpoint === url);
        if (scope !== selectProfileScope(store.getState())) return;
        try {
          if (priorEdit) {
            await persist();
            pending = true;
          } else if (method === 'POST') {
            const created = await dispatch.configuration.apiPost({ url, body }) as {
              data?: { id?: string | number };
            } | undefined;
            if (created?.data?.id !== undefined && created?.data?.id !== null) {
              markLocalManualTransactionId(String(created.data.id)).catch(() => {});
            }
          } else {
            await dispatch.configuration.apiPut({ url, body });
          }
        } catch (error) {
          const status = (error as { response?: { status?: number } })?.response?.status;
          if (status && status < 500 && status !== 408 && status !== 429) throw error;
          await persist();
          pending = true;
        }
        if (pending) Alert.alert(translate('offline_notice_pending_title'), translate('movement_pending'));
      }
      draftKey.current = '';
      if (scope !== selectProfileScope(store.getState())) return;

      // Refrescar saldos y patrimonio en segundo plano para evitar datos viejos al volver
      Promise.allSettled([
        dispatch.accounts.getAccounts(),
        dispatch.firefly.getNetWorth(),
      ]).catch(() => {});

      Haptics.notificationAsync(pending ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success).catch();
      if (pending || closeTransactionScreen || quick) {
        navigation.goBack();
      } else if (id === '-1' && submittedSplit) {
        // Si el usuario eligió mantener la pantalla abierta, limpiar monto/descripción para evitar duplicados
        dispatch.transactions.resetTransaction({
          title: '',
          splits: [{
            ...initialSplit(),
            type: submittedSplit.type,
            sourceId: submittedSplit.sourceId,
            sourceName: submittedSplit.sourceName,
            currencyCode: submittedSplit.currencyCode,
            currencySymbol: submittedSplit.currencySymbol,
          }],
        });
        setIsHouseholdShared(false);
      }
    } catch (e) {
      const normalized = apiError(e);
      if (normalized.key === 'api_error_connection') {
        Alert.alert(translate('error_widget_title'), translate('movement_storage_error'));
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch();
      if (quick) {
        Alert.alert(translate('quick_access_title'), translate('quick_access_save_error'));
      } else {
        const detail = [translate(normalized.key), normalized.details].filter(Boolean).join('\n');
        if (detail) {
          Alert.alert(translate('error_widget_title') || 'Error al guardar', detail);
        }
      }
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  submitRef.current = handleSubmit;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        loading ? <ActivityIndicator size="small" color={colors.text} /> : (
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            hitSlop={{
              top: 10,
              bottom: 10,
              left: 12,
              right: 12,
            }}
            onPress={() => submitRef.current()}
            style={({ pressed }) => ({
              paddingHorizontal: 4,
              paddingVertical: 4,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <AText fontSize={16} bold color={colors.primary}>
              {translate('transaction_form_submit_button')}
            </AText>
          </Pressable>
        )
      ),
    });
  }, [navigation, loading, colors.text, colors.primary]);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.select({ ios: 'padding', android: 'height' })}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 14,
          paddingTop: 10,
          paddingBottom: 24,
        }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        bounces
        alwaysBounceVertical
      >
        {quick && <AText style={{ margin: 12 }} fontSize={14}>{translate('quick_access_review')}</AText>}
        <MultipleTransactionSplitForm isNew={id === '-1'} title={title} splits={splits} quick={quick} />
        {id !== '-1' && !quick && (
          <TransactionAttachmentsCard
            transactionId={String(id)}
            transactionJournalId={resolveTransactionJournalId(splits[0], String(id))}
          />
        )}
        {household.enabled && household.profileKey === scope && Boolean(household.householdUserId) && id === '-1' && currentSplitType === 'withdrawal' && (
          <View
            style={{
              marginVertical: 8,
              padding: 12,
              borderRadius: 16,
              borderCurve: 'continuous',
              backgroundColor: colors.tileBackgroundColor,
              borderWidth: 1,
              borderColor: isHouseholdShared ? '#6366F1' : colors.listBorderColor,
            }}
          >
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
            >
              <View style={{
                flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8,
              }}
              >
                <Ionicons name="home-outline" size={18} color="#6366F1" style={{ marginRight: 8 }} />
                <View style={{ flex: 1 }}>
                  <AText fontSize={13} bold color={colors.text}>
                    Gasto del Fondo Común (Hogar)
                  </AText>
                  <AText fontSize={10} color={colors.textSecondary}>
                    Se acredita a tu aporte proporcional y se sincroniza con tu pareja
                  </AText>
                </View>
              </View>
              <Switch
                thumbColor="#ffffff"
                trackColor={{ false: '#767577', true: '#6366F1' }}
                value={isHouseholdShared}
                onValueChange={(val) => {
                  Haptics.selectionAsync().catch();
                  setIsHouseholdShared(val);
                }}
              />
            </View>

            {isHouseholdShared && (
              <View style={{ marginTop: 10, gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {[
                    { key: 'proportional' as const, label: 'Proporcional' },
                    { key: 'equal' as const, label: '50 / 50' },
                    {
                      key: (household.myPartnerId === 'partnerA' ? 'full_a' : 'full_b') as ExpenseSplitMode,
                      label: 'Aporte libre',
                    },
                  ].map((opt) => {
                    const active = householdSplitMode === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setHouseholdSplitMode(opt.key)}
                        style={{
                          flex: 1,
                          minHeight: 38,
                          paddingVertical: 8,
                          borderRadius: 10,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: active ? colors.primary : colors.backgroundColor,
                        }}
                      >
                        <AText fontSize={11} bold color={active ? primaryContrast : colors.text}>
                          {opt.label}
                        </AText>
                      </Pressable>
                    );
                  })}
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ flexGrow: 0, width: '100%' }}
                  contentContainerStyle={{ gap: 6 }}
                >
                  {householdCategories.map((cat) => {
                    const active = cat === householdCategory;
                    return (
                      <Pressable
                        key={cat}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setHouseholdCategory(cat)}
                        style={{
                          minHeight: 36,
                          justifyContent: 'center',
                          paddingHorizontal: 11,
                          paddingVertical: 7,
                          borderRadius: 9,
                          backgroundColor: active ? '#6366F1' : colors.backgroundColor,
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
            )}
          </View>
        )}
      </ScrollView>
      <SafeAreaView
        edges={['bottom']}
        style={{
          paddingHorizontal: 14,
          paddingTop: 10,
          paddingBottom: Platform.OS === 'ios' ? 4 : 12,
          backgroundColor: colors.backgroundColor,
          borderTopWidth: 0.5,
          borderTopColor: colors.listBorderColor,
        }}
      >
        <TransactionFormButtons loading={loading} handleSubmit={handleSubmit} isEditing={id !== '-1'} />
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
