import React, { useRef, useState } from 'react';
import {
  Alert,
  Switch,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Linking from 'expo-linking';
import * as Application from 'expo-application';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useDispatch, useSelector } from 'react-redux';
import { CommonActions } from '@react-navigation/native';
import { useAppAccess } from '../../lib/use-app-lock';

import translate, { applyLocalePreference } from '../../i18n/locale';
import { useThemeColors } from '../../lib/common';
import { RootDispatch, RootState, store } from '../../store';
import {
  buildReminderPlan,
  cancelAllLocalReminders,
  extractReminderBills,
  extractReminderCreditCards,
  requestReminderPermissions,
  syncLocalReminders,
} from '../../lib/local-reminders';
import { sendTestAutoSyncNotification } from '../../lib/auto-sync-alerts';
import {
  registerAutoSyncBackgroundTask,
  runAutoSyncNotificationCheck,
  unregisterAutoSyncBackgroundTask,
} from '../../lib/auto-sync-background-task';
import {
  AccentColorPreference,
  ColorSchemePreference,
  LanguagePreference,
} from '../../models/configuration';
import { ScreenType } from '../../types/screen';
import {
  AScrollView,
  AText,
  AView,
} from '../UI/ALibrary';

function SettingRow({
  icon,
  iconBg,
  label,
  rightElement,
  onPress,
  isLast = false,
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  rightElement?: React.ReactNode;
  onPress?: () => void;
  isLast?: boolean;
}) {
  const { colors } = useThemeColors();

  const content = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 11,
        paddingHorizontal: 14,
        minHeight: 48,
      }}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          backgroundColor: iconBg,
          justifyContent: 'center',
          alignItems: 'center',
          marginRight: 12,
        }}
      >
        {icon}
      </View>
      <AText fontSize={14} style={{ flex: 1, marginRight: 8 }}>
        {label}
      </AText>
      {rightElement}
    </View>
  );

  return (
    <View>
      {onPress ? (
        <TouchableOpacity
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
            onPress();
          }}
          activeOpacity={0.7}
        >
          {content}
        </TouchableOpacity>
      ) : (
        content
      )}
      {!isLast && (
        <View
          style={{
            height: 0.5,
            backgroundColor: colors.listBorderColor,
            marginLeft: 56,
          }}
        />
      )}
    </View>
  );
}

function SettingSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { colors } = useThemeColors();

  return (
    <View style={{ marginTop: 20 }}>
      <AText
        fontSize={12}
        bold
        color={colors.textSecondary}
        style={{
          marginLeft: 20,
          marginBottom: 8,
        }}
      >
        {title.toUpperCase()}
      </AText>
      <View
        style={{
          marginHorizontal: 16,
          borderRadius: 16,
          borderCurve: 'continuous',
          backgroundColor: colors.tileBackgroundColor,
          overflow: 'hidden',
          borderWidth: 0.5,
          borderColor: colors.listBorderColor,
        }}
      >
        {children}
      </View>
    </View>
  );
}

const ACCENT_SWATCHES: Array<{ key: AccentColorPreference; color: string }> = [
  { key: 'emerald', color: '#10B981' },
  { key: 'blue', color: '#3B82F6' },
  { key: 'indigo', color: '#6366F1' },
  { key: 'charcoal', color: '#334155' },
];

export default function SettingsScreen({ navigation }: ScreenType) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const actionRunningRef = useRef(false);
  const closeTransactionScreen = useSelector((state: RootState) => state.configuration.closeTransactionScreen);
  const backendURL = useSelector((state: RootState) => state.configuration.backendURL);
  const useBiometricAuth = useSelector((state: RootState) => state.configuration.useBiometricAuth);
  const dispatch = useDispatch<RootDispatch>();
  const useCreditCardRunningBalance = useSelector((state: RootState) => state.configuration.useCreditCardRunningBalance);
  const autocompleteTransaction = useSelector((state: RootState) => state.configuration.autocompleteTransaction ?? true);
  const hideBalance = useSelector((state: RootState) => state.configuration.hideBalance);
  const hideTransactionDescriptions = useSelector((state: RootState) => state.configuration.hideTransactionDescriptions ?? false);
  const colorSchemePreference = useSelector((state: RootState) => state.configuration.colorSchemePreference || 'system');
  const languagePreference = useSelector((state: RootState) => state.configuration.languagePreference || 'system');
  const accentColorPreference = useSelector((state: RootState) => state.configuration.accentColorPreference || 'emerald');
  const localRemindersEnabled = useSelector((state: RootState) => state.configuration.localRemindersEnabled ?? false);
  const autoSyncNotificationsEnabled = useSelector((state: RootState) => state.configuration.autoSyncNotificationsEnabled ?? true);
  const [remindersUpdating, setRemindersUpdating] = useState(false);
  const [autoSyncUpdating, setAutoSyncUpdating] = useState(false);
  const remindersUpdatingRef = useRef(false);

  const {
    configuration: {
      setUseBiometricAuth,
      resetAllStates,
    },
  } = useDispatch<RootDispatch>();

  const { verifyChange } = useAppAccess();
  const handleToggleLocalReminders = async (nextEnabled: boolean) => {
    if (remindersUpdatingRef.current) return;
    remindersUpdatingRef.current = true;
    setRemindersUpdating(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();

    try {
      if (!nextEnabled) {
        await cancelAllLocalReminders();
        dispatch.configuration.setLocalRemindersEnabled(false);
        return;
      }

      const granted = await requestReminderPermissions();
      if (!granted) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch();
        dispatch.configuration.setLocalRemindersEnabled(false);
        Alert.alert(
          'Permisos de notificación requeridos',
          'Activa las notificaciones para Caudal en Ajustes del dispositivo o verifica que esta compilación incluya notificaciones locales.',
        );
        return;
      }

      if (store.getState().bills.bills.length === 0) {
        try {
          await dispatch.bills.getBills();
        } catch {
          // Proceed with currently cached data when offline.
        }
      }

      const latestState = store.getState();
      const plan = buildReminderPlan({
        bills: extractReminderBills(latestState.bills.bills),
        creditCards: extractReminderCreditCards(latestState.accounts.accounts),
      });
      const result = await syncLocalReminders(plan);

      if (!result.supported) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch();
        dispatch.configuration.setLocalRemindersEnabled(false);
        Alert.alert(
          'Recordatorios no disponibles',
          'Esta compilación no incluye soporte nativo para notificaciones locales.',
        );
        return;
      }

      dispatch.configuration.setLocalRemindersEnabled(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      const countText = result.scheduled === 1
        ? '1 recordatorio programado'
        : `${result.scheduled} recordatorios programados`;
      Alert.alert(
        'Recordatorios locales activados',
        `${countText} en este dispositivo. Nunca mostramos montos en la pantalla bloqueada.`,
      );
    } finally {
      remindersUpdatingRef.current = false;
      setRemindersUpdating(false);
    }
  };

  const bioAuthCallback = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    if (await verifyChange()) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      setUseBiometricAuth();
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch();
    }
  };

  const resetCache = async () => {
    if (actionRunningRef.current) return;
    actionRunningRef.current = true;
    try {
      await resetAllStates();
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name: 'dashboard' }],
        }),
      );
    } finally {
      actionRunningRef.current = false;
    }
  };

  const showResetCacheAlert = () => Alert.alert(
    translate('configuration_clear_alert_title'),
    translate('configuration_clear_alert_text'),
    [
      {
        text: translate('configuration_clear_confirm_button'),
        onPress: () => resetCache(),
        style: 'destructive',
      },
      {
        text: translate('cancel'),
        style: 'cancel',
      },
    ],
  );

  const goToAccounts = () => navigation.dispatch(
    CommonActions.navigate({ name: 'CredentialsScreen' }),
  );

  const goToCredentials = async () => {
    if (actionRunningRef.current) return;
    actionRunningRef.current = true;
    try {
      await resetAllStates();
      navigation.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name: 'credentials', params: { noRedirect: true } }],
        }),
      );
    } finally {
      actionRunningRef.current = false;
    }
  };

  const showLogoutAlert = () => Alert.alert(
    translate('go_to_credentials'),
    'Se cerrará la sesión local en este dispositivo. Tus datos en Firefly III permanecerán intactos.',
    [
      {
        text: 'Cerrar sesión',
        onPress: () => goToCredentials(),
        style: 'destructive',
      },
      {
        text: translate('cancel'),
        style: 'cancel',
      },
    ],
  );

  const bentoTools = [
    {
      key: 'quick',
      title: translate('quick_access_title'),
      subtitle: translate('quick_access_templates'),
      icon: 'flash' as const,
      color: '#F59E0B',
      route: 'QuickAccessScreen',
    },
    {
      key: 'household',
      title: 'Fondo Común',
      subtitle: 'Hogar y pareja',
      icon: 'people' as const,
      color: '#6366F1',
      route: 'HouseholdSettingsScreen',
    },
    {
      key: 'summary',
      title: translate('monthly_summary_title'),
      subtitle: translate('monthly_summary_worth_5_min'),
      icon: 'document-text-outline' as const,
      color: '#10B981',
      route: 'MonthlySummaryScreen',
    },
    {
      key: 'rules',
      title: translate('rules_screen_title'),
      subtitle: translate('settings_rules_diagnostics_subtitle'),
      icon: 'git-branch-outline' as const,
      color: '#3B82F6',
      route: 'AutomationRulesScreen',
    },
    {
      key: 'recurring',
      title: 'Pagos Recurrentes',
      subtitle: 'Suscripciones y cobros',
      icon: 'repeat-outline' as const,
      color: '#14B8A6',
      route: 'RecurringPaymentsScreen',
    },
    {
      key: 'reconciliation',
      title: 'Conciliación',
      subtitle: 'Duplicados y pendientes',
      icon: 'checkmark-done-outline' as const,
      color: '#8B5CF6',
      route: 'ReconciliationInboxScreen',
    },
    {
      key: 'budgetsGoals',
      title: 'Presupuestos y Metas',
      subtitle: 'Límites y alcancías',
      icon: 'flag-outline' as const,
      color: '#10B981',
      route: 'BudgetsAndGoalsScreen',
    },
    {
      key: 'liabilities',
      title: 'Tarjetas y Deudas',
      subtitle: 'Cuotas y préstamos',
      icon: 'card-outline' as const,
      color: '#EC4899',
      route: 'LiabilitiesHubScreen',
    },
  ];

  return (
    <AScrollView>
      {/* 2x2 Bento Grid de Herramientas Financieras */}
      <View style={{ marginHorizontal: 16, marginTop: 14 }}>
        <AText
          fontSize={12}
          bold
          color={colors.textSecondary}
          style={{ marginLeft: 4, marginBottom: 8 }}
        >
          {translate('settings_tools_section').toUpperCase()}
        </AText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {bentoTools.map((tool) => (
            <TouchableOpacity
              key={tool.key}
              activeOpacity={0.78}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                navigation.dispatch(CommonActions.navigate({ name: tool.route }));
              }}
              style={{
                width: '48.4%',
                padding: 14,
                borderRadius: 18,
                borderCurve: 'continuous',
                backgroundColor: colors.tileBackgroundColor,
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
              }}
            >
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 11,
                  backgroundColor: `${tool.color}20`,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 10,
                }}
              >
                <Ionicons name={tool.icon} size={18} color={tool.color} />
              </View>
              <AText fontSize={14} bold numberOfLines={1} color={colors.text}>
                {tool.title}
              </AText>
              <AText fontSize={11} color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 2 }}>
                {tool.subtitle}
              </AText>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Tema, Idioma y Preferencias */}
      <SettingSection title={translate('configuration_theme')}>
        <SettingRow
          icon={<Ionicons name="contrast-outline" size={17} color="#fff" />}
          iconBg={isDark ? '#334155' : '#0F172A'}
          label={translate('appearance_title')}
          rightElement={(
            <View
              style={{
                flexDirection: 'row',
                borderRadius: 10,
                padding: 2,
                backgroundColor: colors.brandNeutralLight,
              }}
            >
              {([
                { key: 'system', label: translate('appearance_system') },
                { key: 'dark', label: translate('appearance_dark') },
                { key: 'light', label: translate('appearance_light') },
              ] as Array<{ key: ColorSchemePreference; label: string }>).map((opt) => {
                const active = colorSchemePreference === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    hitSlop={{
                      top: 6,
                      bottom: 6,
                      left: 2,
                      right: 2,
                    }}
                    onPress={() => {
                      Haptics.selectionAsync().catch();
                      dispatch.configuration.setColorSchemePreference(opt.key);
                    }}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 7,
                      borderRadius: 8,
                      backgroundColor: active ? colors.tileBackgroundColor : 'transparent',
                    }}
                  >
                    <AText fontSize={11} bold={active} color={active ? colors.text : colors.textSecondary}>
                      {opt.label}
                    </AText>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
        <SettingRow
          icon={<Ionicons name="color-palette-outline" size={17} color={colors.primaryContrast || '#FFFFFF'} />}
          iconBg={colors.primary}
          label={translate('accent_title')}
          rightElement={(
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {ACCENT_SWATCHES.map((swatch) => {
                const active = accentColorPreference === swatch.key;
                return (
                  <TouchableOpacity
                    key={swatch.key}
                    accessibilityRole="button"
                    accessibilityLabel={swatch.key}
                    accessibilityState={{ selected: active }}
                    hitSlop={{
                      top: 10,
                      bottom: 10,
                      left: 6,
                      right: 6,
                    }}
                    onPress={() => {
                      Haptics.selectionAsync().catch();
                      dispatch.configuration.setAccentColorPreference(swatch.key);
                    }}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 13,
                      backgroundColor: swatch.color,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderWidth: active ? 2 : 0,
                      borderColor: colors.text,
                    }}
                  >
                    {active && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
        <SettingRow
          icon={<Ionicons name="language-outline" size={17} color="#fff" />}
          iconBg="#2563EB"
          label={translate('language_title')}
          rightElement={(
            <View
              style={{
                flexDirection: 'row',
                borderRadius: 10,
                padding: 2,
                backgroundColor: colors.brandNeutralLight,
              }}
            >
              {([
                { key: 'system', label: translate('language_system') },
                { key: 'es', label: 'ES' },
                { key: 'en', label: 'EN' },
              ] as Array<{ key: LanguagePreference; label: string }>).map((opt) => {
                const active = languagePreference === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    hitSlop={{
                      top: 6,
                      bottom: 6,
                      left: 2,
                      right: 2,
                    }}
                    onPress={() => {
                      Haptics.selectionAsync().catch();
                      applyLocalePreference(opt.key);
                      dispatch.configuration.setLanguagePreference(opt.key);
                    }}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 7,
                      borderRadius: 8,
                      backgroundColor: active ? colors.tileBackgroundColor : 'transparent',
                    }}
                  >
                    <AText fontSize={11} bold={active} color={active ? colors.text : colors.textSecondary}>
                      {opt.label}
                    </AText>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />
        <SettingRow
          icon={<Ionicons name="eye-off-outline" size={17} color="#fff" />}
          iconBg="#64748B"
          label={translate('private_mode')}
          rightElement={(
            <Switch
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={(val) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                dispatch.configuration.setHideBalance(val);
              }}
              value={hideBalance}
            />
          )}
        />
        <SettingRow
          icon={<Ionicons name="shield-outline" size={17} color="#fff" />}
          iconBg="#6366F1"
          label={translate('privacy_hide_merchants')}
          rightElement={(
            <Switch
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={(val) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                dispatch.configuration.setHideTransactionDescriptions(val);
              }}
              value={hideTransactionDescriptions}
            />
          )}
        />
        <SettingRow
          icon={<Ionicons name="card-outline" size={17} color="#fff" />}
          iconBg="#F59E0B"
          label={translate('configuration_credit_card_running_balance')}
          rightElement={(
            <Switch
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={(val) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                dispatch.configuration.setUseCreditCardRunningBalance(val);
              }}
              value={useCreditCardRunningBalance}
            />
          )}
        />
        <SettingRow
          icon={<Ionicons name="flash-outline" size={17} color="#fff" />}
          iconBg="#EC4899"
          label={translate('configuration_autocomplete_transaction')}
          rightElement={(
            <Switch
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={(val) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                dispatch.configuration.setAutocompleteTransaction(val);
              }}
              value={autocompleteTransaction}
            />
          )}
        />
        <SettingRow
          icon={<Ionicons name="checkmark-circle-outline" size={17} color="#fff" />}
          iconBg="#10B981"
          label={translate('close_after_transaction')}
          rightElement={(
            <Switch
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={(val) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                dispatch.configuration.setCloseTransactionScreen(val);
              }}
              value={closeTransactionScreen}
            />
          )}
        />
        <SettingRow
          icon={<Ionicons name="notifications-outline" size={17} color="#fff" />}
          iconBg="#8B5CF6"
          label="Recordatorios locales"
          rightElement={(
            <Switch
              disabled={remindersUpdating}
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={handleToggleLocalReminders}
              value={localRemindersEnabled}
            />
          )}
        />
        <SettingRow
          icon={<Ionicons name="sync-circle-outline" size={17} color="#fff" />}
          iconBg="#10B981"
          label="Avisar movimientos automáticos"
          rightElement={(
            <Switch
              disabled={autoSyncUpdating}
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={async (nextValue) => {
                if (autoSyncUpdating) return;
                setAutoSyncUpdating(true);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                try {
                  if (nextValue) {
                    const granted = await requestReminderPermissions();
                    if (!granted) {
                      dispatch.configuration.setAutoSyncNotificationsEnabled(false);
                      Alert.alert(
                        'Permiso de notificaciones',
                        'Activa las notificaciones para Caudal en Ajustes de iOS para recibir avisos de movimientos automáticos.',
                      );
                      return;
                    }
                    dispatch.configuration.setAutoSyncNotificationsEnabled(true);
                    await registerAutoSyncBackgroundTask();
                    runAutoSyncNotificationCheck().catch(() => {});
                  } else {
                    dispatch.configuration.setAutoSyncNotificationsEnabled(false);
                    await unregisterAutoSyncBackgroundTask();
                  }
                } finally {
                  setAutoSyncUpdating(false);
                }
              }}
              value={autoSyncNotificationsEnabled}
            />
          )}
        />
        <SettingRow
          icon={<Ionicons name="paper-plane-outline" size={17} color="#fff" />}
          iconBg="#0EA5E9"
          label="Probar notificación de movimiento"
          isLast
          onPress={async () => {
            Haptics.selectionAsync().catch();
            const granted = await requestReminderPermissions();
            if (!granted) {
              Alert.alert(
                'Permiso requerido',
                'Activa las notificaciones para Caudal en Ajustes de iOS primero.',
              );
              return;
            }
            const ok = await sendTestAutoSyncNotification({
              hideBalance,
              hideMerchants: hideTransactionDescriptions,
            });
            if (!ok) {
              Alert.alert('No disponible', 'No se pudo enviar la notificación de prueba en este dispositivo.');
            }
          }}
          rightElement={(
            <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
          )}
        />
      </SettingSection>

      {/* Seguridad & Servidor Firefly III */}
      <SettingSection title={translate('configuration_security')}>
        <SettingRow
          icon={<Ionicons name="server-outline" size={17} color="#fff" />}
          iconBg="#0EA5E9"
          label="Firefly III"
          onPress={() => {
            if (backendURL) {
              Linking.openURL(backendURL).catch(() => {
                Alert.alert('Error', 'No se pudo abrir la URL de Firefly III.');
              });
            }
          }}
          rightElement={(
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <AText fontSize={12} color={colors.textSecondary} numberOfLines={1} style={{ maxWidth: 165, marginRight: 6 }}>
                {backendURL}
              </AText>
              <Ionicons name="open-outline" size={15} color={colors.textSecondary} />
            </View>
          )}
        />
        <SettingRow
          icon={<Ionicons name="key-outline" size={17} color="#fff" />}
          iconBg="#5856D6"
          label={translate('configuration_manage_credentials')}
          onPress={goToAccounts}
          rightElement={<Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />}
        />
        <SettingRow
          icon={<Ionicons name="finger-print-outline" size={17} color="#fff" />}
          iconBg="#F97316"
          label={translate('auth_form_biometrics_lock')}
          isLast
          rightElement={(
            <Switch
              thumbColor="#ffffff"
              trackColor={{ false: '#767577', true: colors.primary }}
              onValueChange={bioAuthCallback}
              value={useBiometricAuth}
            />
          )}
        />
      </SettingSection>

      {/* Sistema y Cuenta */}
      <SettingSection title={translate('configuration_about')}>
        <SettingRow
          icon={<Ionicons name="information-circle-outline" size={17} color="#fff" />}
          iconBg="#10B981"
          label={translate('configuration_app_version')}
          rightElement={(
            <AText fontSize={13} tabular color={colors.textSecondary}>
              {`Caudal · ${Application.nativeApplicationVersion || '1.0.0'}`}
            </AText>
          )}
        />
        <SettingRow
          icon={<Ionicons name="trash-outline" size={17} color="#fff" />}
          iconBg="#F59E0B"
          label={translate('configuration_clear_option')}
          onPress={showResetCacheAlert}
          rightElement={<Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />}
        />
        <SettingRow
          icon={<Ionicons name="log-out-outline" size={17} color="#fff" />}
          iconBg="#EF4444"
          label={translate('go_to_credentials')}
          onPress={showLogoutAlert}
          isLast
          rightElement={<Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />}
        />
      </SettingSection>

      <AView style={{ height: 140 }} />
    </AScrollView>
  );
}
