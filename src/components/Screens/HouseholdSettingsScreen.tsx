import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import axios from 'axios';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { AGlassCard, AText } from '../UI/ALibrary';
import {
  computePartnerRatios,
  HouseholdSplitMode,
  PartnerId,
} from '../../lib/household-split';
import { getHouseholdToken } from '../../lib/household-client';
import { HouseholdHttpClient } from '../../lib/household-v2';
import HouseholdV2Section from '../UI/HouseholdV2Section';

export default function HouseholdSettingsScreen({ navigation }) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const dispatch = useDispatch<RootDispatch>();

  const household = useSelector((state: RootState) => state.household);
  const backendURL = useSelector((state: RootState) => state.configuration.backendURL);
  const hideBalance = useSelector((state: RootState) => state.configuration.hideBalance);
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode || 'COP');
  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const [householdClient, setHouseholdClient] = useState<HouseholdHttpClient | null>(null);

  useEffect(() => {
    let active = true;
    if (!household.enabled || !backendURL || !household.profileKey || !household.householdUserId) {
      setHouseholdClient(null);
      return () => { active = false; };
    }
    getHouseholdToken(household.profileKey, household.householdUserId)
      .then((token) => {
        if (!active || !token) return;
        const cleanBase = backendURL.replace(/\/+$/, '');
        setHouseholdClient(axios.create({
          baseURL: cleanBase,
          timeout: 15000,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
        }));
      })
      .catch(() => {
        if (active) setHouseholdClient(null);
      });
    return () => { active = false; };
  }, [household.enabled, backendURL, household.profileKey, household.householdUserId]);

  const [tokenInput, setTokenInput] = useState('');
  const [accountName, setAccountName] = useState(household.householdAccountName || 'Cuenta del Hogar');
  const [myPartnerId, setMyPartnerId] = useState<PartnerId>(household.myPartnerId || 'partnerA');
  const [splitMode, setSplitMode] = useState<HouseholdSplitMode>(household.splitMode || 'proportional');
  const [monthlyTarget, setMonthlyTarget] = useState(
    household.monthlyTarget > 0 ? String(household.monthlyTarget) : '',
  );
  const [partnerAName, setPartnerAName] = useState(household.partnerA.name || 'Partner A');
  const [partnerAIncome, setPartnerAIncome] = useState(
    household.partnerA.monthlyIncome > 0 ? String(household.partnerA.monthlyIncome) : '',
  );
  const [partnerBName, setPartnerBName] = useState(household.partnerB.name || 'Partner B');
  const [partnerBIncome, setPartnerBIncome] = useState(
    household.partnerB.monthlyIncome > 0 ? String(household.partnerB.monthlyIncome) : '',
  );
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const actionInFlightRef = useRef(false);

  const incomeANum = parseFloat(partnerAIncome.replace(/,/g, '.')) || 0;
  const incomeBNum = parseFloat(partnerBIncome.replace(/,/g, '.')) || 0;
  const targetNum = parseFloat(monthlyTarget.replace(/,/g, '.')) || 0;

  const { ratioA, ratioB } = computePartnerRatios(
    { id: 'partnerA', name: partnerAName || 'Partner A', monthlyIncome: incomeANum },
    { id: 'partnerB', name: partnerBName || 'Partner B', monthlyIncome: incomeBNum },
    splitMode,
  );

  const inputStyle = {
    backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 14,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
  };

  const persistPreferences = () => {
    dispatch.household.setConfig({
      householdAccountName: accountName.trim() || 'Cuenta del Hogar',
      myPartnerId,
      splitMode,
      monthlyTarget: targetNum,
      partnerA: {
        id: 'partnerA',
        name: partnerAName.trim() || 'Partner A',
        monthlyIncome: incomeANum,
      },
      partnerB: {
        id: 'partnerB',
        name: partnerBName.trim() || 'Partner B',
        monthlyIncome: incomeBNum,
      },
    });
  };

  const handleSaveAndConnect = async () => {
    if (actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setConnecting(true);
    try {
      persistPreferences();

      if (tokenInput.trim()) {
        try {
          const verified = await dispatch.household.connectHousehold({
            token: tokenInput.trim(),
            initializeLedger: true,
          });
          setTokenInput('');
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
          Alert.alert(
            'Fondo Común conectado',
            `Vinculado en producción con ${verified.email}. Ya verás tu Cuenta del Hogar directamente en la pantalla principal.`,
          );
          navigation.goBack();
        } catch (e) {
          Alert.alert(
            'No se pudo conectar',
            (e as Error)?.message || 'Verifica que el Personal Access Token pertenezca al usuario de tu libro compartido en Firefly III.',
          );
        }
        return;
      }

      if (household.enabled) {
        await dispatch.household.fetchSnapshot();
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch();
      Alert.alert('Configuración guardada', 'Los parámetros del Fondo Común se actualizaron.');
      navigation.goBack();
    } finally {
      actionInFlightRef.current = false;
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    if (actionInFlightRef.current || disconnecting) return;
    Alert.alert(
      'Desvincular Fondo Común',
      'Tus datos en Firefly III no se borran. Solo dejarás de ver la tarjeta compartida en este teléfono.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desvincular',
          style: 'destructive',
          onPress: async () => {
            if (actionInFlightRef.current) return;
            actionInFlightRef.current = true;
            setDisconnecting(true);
            try {
              await dispatch.household.disconnectHousehold();
              navigation.goBack();
            } finally {
              actionInFlightRef.current = false;
              setDisconnecting(false);
            }
          },
        },
      ],
    );
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.backgroundColor }}
      behavior={Platform.select({ ios: 'padding', android: 'height' })}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
    >
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.backgroundColor }}
        contentContainerStyle={{ padding: 16, paddingBottom: 120, gap: 14 }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      >
        {/* 1. Conexión con el libro compartido en Firefly III */}
        <AGlassCard borderRadius={22} intensity={55} contentStyle={{ padding: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="link-outline" size={18} color="#6366F1" />
              <AText fontSize={15} bold color={colors.text}>
                Conexión Firefly III (Hogar)
              </AText>
            </View>
            {household.enabled && (
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 8,
                backgroundColor: 'rgba(16,185,129,0.16)',
              }}
            >
              <AText fontSize={10} bold color={colors.brandSuccess || '#10B981'}>
                CONECTADO
              </AText>
            </View>
            )}
          </View>

          <AText fontSize={12} color={colors.textSecondary}>
            {household.enabled
              ? `Espacio activo: ${household.householdEmail || 'Fondo Común'} en ${backendURL}`
              : `Inicia sesión en ${backendURL || 'Firefly III'} con tu cuenta del hogar, genera un Token de Acceso Personal (Perfil → OAuth) y pégalo aquí.`}
          </AText>

          {!!backendURL && (
          <Pressable
            accessibilityRole="link"
            hitSlop={{
              top: 6,
              bottom: 6,
              left: 6,
              right: 6,
            }}
            onPress={() => {
              Linking.openURL(`${backendURL.replace(/\/+$/, '')}/profile`).catch(() => {
                Alert.alert('Error', 'No se pudo abrir Firefly III en el navegador.');
              });
            }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              alignSelf: 'flex-start',
              minHeight: 36,
              paddingVertical: 8,
              paddingHorizontal: 12,
              borderRadius: 10,
              backgroundColor: isDark ? 'rgba(99,102,241,0.20)' : 'rgba(99,102,241,0.12)',
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons name="open-outline" size={14} color="#6366F1" />
            <AText fontSize={12} bold color="#6366F1">
              Abrir Firefly III para crear token
            </AText>
          </Pressable>
          )}

          <TextInput
            value={tokenInput}
            onChangeText={setTokenInput}
            placeholder={household.enabled ? 'Pegar nuevo token (opcional para renovar)' : 'Pega aquí el Personal Access Token del Fondo Común'}
            placeholderTextColor={colors.textSecondary}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            keyboardAppearance={isDark ? 'dark' : 'light'}
            style={inputStyle}
          />

          <View>
            <AText fontSize={11} bold color={colors.textSecondary} style={{ marginBottom: 4 }}>
              Nombre de la cuenta común en Firefly III
            </AText>
            <TextInput
              value={accountName}
              onChangeText={setAccountName}
              placeholder="Cuenta del Hogar"
              placeholderTextColor={colors.textSecondary}
              keyboardAppearance={isDark ? 'dark' : 'light'}
              style={inputStyle}
            />
          </View>
        </AGlassCard>

        {/* 2. Identidad en este teléfono */}
        <AGlassCard borderRadius={22} intensity={55} contentStyle={{ padding: 16, gap: 10 }}>
          <AText fontSize={15} bold color={colors.text}>
            ¿Quién usa este iPhone?
          </AText>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[
              { id: 'partnerA' as const, label: partnerAName || 'Partner A' },
              { id: 'partnerB' as const, label: partnerBName || 'Partner B' },
            ].map((p) => {
              const active = myPartnerId === p.id;
              return (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setMyPartnerId(p.id)}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    paddingVertical: 10,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active
                      ? colors.primary
                      : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'),
                  }}
                >
                  <AText fontSize={13} bold color={active ? primaryContrast : colors.text}>
                    {p.label}
                  </AText>
                </Pressable>
              );
            })}
          </View>
        </AGlassCard>

        {/* 3. Modo de reparto e ingresos proporcionales */}
        <AGlassCard borderRadius={22} intensity={55} contentStyle={{ padding: 16, gap: 12 }}>
          <AText fontSize={15} bold color={colors.text}>
            Reparto de Aportes (Splitwise + Proporcional)
          </AText>

          <View style={{ flexDirection: 'row', gap: 6 }}>
            {[
              { key: 'proportional' as const, label: 'Proporcional' },
              { key: 'equal' as const, label: '50 / 50' },
              { key: 'variable' as const, label: 'Libre / Variable' },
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
                    minHeight: 40,
                    paddingVertical: 9,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active
                      ? '#6366F1'
                      : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'),
                  }}
                >
                  <AText fontSize={11} bold color={active ? '#fff' : colors.text}>
                    {m.label}
                  </AText>
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, gap: 6 }}>
              <AText fontSize={11} bold color={colors.textSecondary}>
                Integrante 1
              </AText>
              <TextInput
                value={partnerAName}
                onChangeText={setPartnerAName}
                placeholder="Partner A"
                placeholderTextColor={colors.textSecondary}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                style={inputStyle}
              />
              <TextInput
                value={partnerAIncome}
                onChangeText={setPartnerAIncome}
                placeholder="Ingreso mensual"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                keyboardAppearance={isDark ? 'dark' : 'light'}
                style={inputStyle}
              />
            </View>

            <View style={{ flex: 1, gap: 6 }}>
              <AText fontSize={11} bold color={colors.textSecondary}>
                Integrante 2
              </AText>
              <TextInput
                value={partnerBName}
                onChangeText={setPartnerBName}
                placeholder="Partner B"
                placeholderTextColor={colors.textSecondary}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                style={inputStyle}
              />
              <TextInput
                value={partnerBIncome}
                onChangeText={setPartnerBIncome}
                placeholder="Ingreso mensual"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numeric"
                keyboardAppearance={isDark ? 'dark' : 'light'}
                style={inputStyle}
              />
            </View>
          </View>

          <View
            style={{
              padding: 10,
              borderRadius: 12,
              backgroundColor: isDark ? 'rgba(99,102,241,0.14)' : 'rgba(99,102,241,0.09)',
            }}
          >
            <AText fontSize={12} bold tabular color={colors.text}>
              {`Proporción calculada: ${partnerAName || 'Partner A'} ${Math.round(ratioA * 100)}%  ·  ${partnerBName || 'Partner B'} ${Math.round(ratioB * 100)}%`}
            </AText>
          </View>

          <View>
            <AText fontSize={11} bold color={colors.textSecondary} style={{ marginBottom: 4 }}>
              Meta mensual del Fondo Común (opcional — 0 para cálculo libre sobre gastos reales)
            </AText>
            <TextInput
              value={monthlyTarget}
              onChangeText={setMonthlyTarget}
              placeholder="Ej. 2500000 (o déjalo vacío para modo libre)"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              keyboardAppearance={isDark ? 'dark' : 'light'}
              style={inputStyle}
            />
          </View>
        </AGlassCard>

        {/* Guardar / Conectar */}
        <Pressable
          accessibilityRole="button"
          disabled={connecting || disconnecting}
          onPress={handleSaveAndConnect}
          style={({ pressed }) => ({
            backgroundColor: colors.primary,
            borderRadius: 16,
            minHeight: 50,
            paddingVertical: 15,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 8,
            opacity: connecting || disconnecting || pressed ? 0.8 : 1,
          })}
        >
          {connecting ? (
            <ActivityIndicator color={primaryContrast} size="small" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color={primaryContrast} />
              <AText fontSize={15} bold color={primaryContrast}>
                {tokenInput.trim() ? 'Conectar e inicializar Cuenta del Hogar' : 'Guardar configuración'}
              </AText>
            </>
          )}
        </Pressable>

        {household.enabled && householdClient && (
          <HouseholdV2Section
            client={householdClient}
            metrics={household.metrics}
            partnerA={household.partnerA}
            partnerB={household.partnerB}
            currencyCode={currentCode}
            currencySymbol="$"
            hideBalance={hideBalance}
          />
        )}

        {household.enabled && (
        <Pressable
          accessibilityRole="button"
          disabled={connecting || disconnecting}
          onPress={handleDisconnect}
          style={({ pressed }) => ({
            minHeight: 44,
            paddingVertical: 12,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: disconnecting || pressed ? 0.65 : 1,
          })}
        >
          <AText fontSize={13} bold color={colors.brandDanger || '#EF4444'}>
            {disconnecting ? 'Desvinculando...' : 'Desvincular espacio del Hogar en este teléfono'}
          </AText>
        </Pressable>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
