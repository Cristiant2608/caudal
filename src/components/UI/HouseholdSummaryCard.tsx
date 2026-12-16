import React, { useEffect, useState } from 'react';
import {
  Pressable,
  Share,
  View,
} from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import { Ionicons } from '@expo/vector-icons';
import { CommonActions, useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { formatHouseholdSettlementShareText } from '../../lib/summary-export';
import { AGlassCard, ASkeleton, AText } from './ALibrary';
import HouseholdActionModal, { HouseholdActionType } from './HouseholdActionModal';

export default function HouseholdSummaryCard() {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const navigation = useNavigation();
  const dispatch = useDispatch<RootDispatch>();
  const formatAmount = usePrivateNumberFormat();

  const household = useSelector((state: RootState) => state.household);
  const start = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const end = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const loading = useSelector(
    (state: RootState) => state.loading.effects.household?.fetchSnapshot?.loading,
  );
  const selectedBrandStyle = useSelector(
    (state: RootState) => state.configuration.selectedBrandStyle || colors.brandStyleOrange,
  );
  const hideBalance = useSelector((state: RootState) => Boolean(state.configuration.hideBalance));

  const [modalVisible, setModalVisible] = useState(false);
  const [modalAction, setModalAction] = useState<HouseholdActionType>('contribute');

  useEffect(() => {
    if (household.enabled) {
      dispatch.household.fetchSnapshot();
    }
  }, [household.enabled, start, end]);

  const openSettings = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    navigation.dispatch(CommonActions.navigate({ name: 'HouseholdSettingsScreen' }));
  };

  const openAction = (action: HouseholdActionType) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
    setModalAction(action);
    setModalVisible(true);
  };

  // Estado inicial limpio antes de vincular el token del Hogar en Firefly III
  if (!household.enabled) {
    return (
      <View style={{ marginHorizontal: 16, marginBottom: 14 }}>
        <AGlassCard borderRadius={24} intensity={55} contentStyle={{ padding: 16 }}>
          <Pressable
            onPress={openSettings}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View style={{
              flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 10,
            }}
            >
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.20)' : 'rgba(99, 102, 241, 0.12)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: 12,
                }}
              >
                <Ionicons name="people-outline" size={20} color="#6366F1" />
              </View>
              <View style={{ flex: 1 }}>
                <AText fontSize={14} bold color={colors.text}>
                  Fondo Común en Pareja
                </AText>
                <AText fontSize={11} color={colors.textSecondary} style={{ marginTop: 2 }}>
                  Conecta tu Cuenta del Hogar para ver aportes proporcionales y gastos compartidos aquí mismo.
                </AText>
              </View>
            </View>
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 12,
                backgroundColor: selectedBrandStyle,
              }}
            >
              <AText fontSize={11} bold color="#fff">
                Configurar
              </AText>
            </View>
          </Pressable>
        </AGlassCard>
      </View>
    );
  }

  const {
    snapshot,
    metrics,
    partnerA,
    partnerB,
    splitMode,
    myPartnerId,
  } = household;

  const currencyCode = snapshot?.currencyCode || 'COP';
  const fundBalance = snapshot?.fundAccount?.currentBalance ?? 0;

  let modeLabel = 'Proporcional';
  if (splitMode === 'equal') modeLabel = '50 / 50';
  else if (splitMode === 'variable') modeLabel = 'Libre';
  else if (metrics) modeLabel = `Proporcional ${metrics.ratioAPercent}/${metrics.ratioBPercent}`;

  const progressA = metrics && metrics.expectedA > 0
    ? Math.min(100, Math.round((metrics.effectiveContributionA / metrics.expectedA) * 100))
    : 0;
  const progressB = metrics && metrics.expectedB > 0
    ? Math.min(100, Math.round((metrics.effectiveContributionB / metrics.expectedB) * 100))
    : 0;

  const myRemaining = myPartnerId === 'partnerA'
    ? (metrics?.remainingToFundA || 0)
    : (metrics?.remainingToFundB || 0);

  const netSettlement = metrics?.netBalanceFromBToA || 0;
  const recentHousehold = (snapshot?.entries || []).slice(0, 3);

  const handleShare = async () => {
    Haptics.selectionAsync().catch();
    const accountName = snapshot?.fundAccount?.name || household.householdAccountName || 'Cuenta del Hogar';
    const message = formatHouseholdSettlementShareText(
      {
        accountName,
        currencyCode,
        fundBalance,
        totalContributions: metrics?.totalContributions || 0,
        totalFundExpenses: metrics?.totalFundExpenses || 0,
        effectiveContributionA: metrics?.effectiveContributionA,
        effectiveContributionB: metrics?.effectiveContributionB,
        netBalanceFromBToA: netSettlement,
        splitLabel: modeLabel,
      },
      {
        partnerAName: partnerA.name,
        partnerBName: partnerB.name,
        hideAmounts: hideBalance,
      },
    );
    await Share.share({
      title: `Fondo Común · ${accountName}`,
      message,
    });
  };

  return (
    <View style={{ marginHorizontal: 16, marginBottom: 14 }}>
      <AGlassCard borderRadius={24} intensity={55} contentStyle={{ padding: 18 }}>
        {/* Cabecera */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: isDark ? 'rgba(99, 102, 241, 0.22)' : 'rgba(99, 102, 241, 0.14)',
                alignItems: 'center',
                justifyContent: 'center',
                marginRight: 8,
              }}
            >
              <Ionicons name="home-outline" size={16} color="#6366F1" />
            </View>
            <View style={{ flex: 1 }}>
              <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                {snapshot?.fundAccount?.name || household.householdAccountName || 'Cuenta del Hogar'}
              </AText>
              <AText fontSize={10} color={colors.textSecondary}>
                {`Fondo Común · ${modeLabel}`}
              </AText>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable
              onPress={handleShare}
              hitSlop={{
                top: 10, bottom: 10, left: 10, right: 10,
              }}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
              }}
              accessibilityRole="button"
              accessibilityLabel="Compartir resumen del Fondo Común"
            >
              <Ionicons name="share-outline" size={15} color={colors.textSecondary} />
            </Pressable>

            <Pressable
              onPress={openSettings}
              hitSlop={{
                top: 10, bottom: 10, left: 10, right: 10,
              }}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
              }}
              accessibilityRole="button"
              accessibilityLabel="Configurar Fondo Común"
            >
              <Ionicons name="settings-outline" size={15} color={colors.textSecondary} />
            </Pressable>
          </View>
        </View>

        {/* Saldo del Fondo + Gasto del mes */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            marginBottom: 14,
          }}
        >
          <View>
            <AText fontSize={10} color={colors.textSecondary}>
              Saldo en Cuenta del Hogar
            </AText>
            <ASkeleton loading={loading && !snapshot}>
              <AText fontSize={22} bold color={colors.text}>
                {formatAmount(currencyCode, fundBalance)}
              </AText>
            </ASkeleton>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <AText fontSize={10} color={colors.textSecondary}>
              Gastos del hogar (mes)
            </AText>
            <ASkeleton loading={loading && !snapshot}>
              <AText fontSize={14} bold color={colors.brandDanger || '#EF4444'}>
                {formatAmount(currencyCode, metrics?.totalFundExpenses || 0)}
              </AText>
            </ASkeleton>
          </View>
        </View>

        {/* Error si existe */}
        {!!household.error && (
          <View
            style={{
              padding: 10,
              borderRadius: 12,
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              marginBottom: 12,
            }}
          >
            <AText fontSize={11} color={colors.brandDanger || '#EF4444'}>
              {household.error}
            </AText>
          </View>
        )}

        {/* Progreso conjunto de aportes (Transferido + Pagado directo desde bancos personales) */}
        {metrics && (
          <View style={{ gap: 10, marginBottom: 12 }}>
            {[
              {
                partner: partnerA,
                effective: metrics.effectiveContributionA,
                expected: metrics.expectedA,
                outOfPocket: metrics.outOfPocketA,
                progress: progressA,
                color: '#6366F1',
              },
              {
                partner: partnerB,
                effective: metrics.effectiveContributionB,
                expected: metrics.expectedB,
                outOfPocket: metrics.outOfPocketB,
                progress: progressB,
                color: '#EC4899',
              },
            ].map((row) => (
              <View key={row.partner.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <AText fontSize={11} bold color={colors.text}>
                    {`${row.partner.name}${row.partner.id === myPartnerId ? ' (Tú)' : ''}`}
                  </AText>
                  <AText fontSize={11} color={colors.textSecondary}>
                    {row.expected > 0
                      ? `${formatAmount(currencyCode, row.effective)} / ${formatAmount(currencyCode, row.expected)}`
                      : formatAmount(currencyCode, row.effective)}
                  </AText>
                </View>
                <View
                  style={{
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
                    overflow: 'hidden',
                  }}
                >
                  <View
                    style={{
                      width: `${Math.min(100, row.progress)}%`,
                      height: '100%',
                      backgroundColor: row.color,
                      borderRadius: 3,
                    }}
                  />
                </View>
                {row.outOfPocket > 0 && (
                  <AText fontSize={9} color={colors.textSecondary} style={{ marginTop: 2 }}>
                    {`Incluye ${formatAmount(currencyCode, row.outOfPocket)} pagados desde cuenta personal`}
                  </AText>
                )}
              </View>
            ))}
          </View>
        )}

        {/* Balance estilo Splitwise / Pendiente de aporte */}
        {metrics && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: 10,
              borderRadius: 12,
              backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
              marginBottom: 12,
            }}
          >
            <View style={{ flex: 1, marginRight: 8 }}>
              {Math.abs(netSettlement) >= 100 ? (
                <AText fontSize={11} bold color={colors.text}>
                  {netSettlement > 0
                    ? `${partnerB.name} debe compensar ${formatAmount(currencyCode, Math.abs(netSettlement))} a ${partnerA.name}`
                    : `${partnerA.name} debe compensar ${formatAmount(currencyCode, Math.abs(netSettlement))} a ${partnerB.name}`}
                </AText>
              ) : myRemaining > 100 ? (
                <AText fontSize={11} bold color={colors.text}>
                  {`Te faltan ${formatAmount(currencyCode, myRemaining)} para tu cuota del mes`}
                </AText>
              ) : (
                <AText fontSize={11} bold color={colors.brandSuccess || '#10B981'}>
                  Al día con los aportes proporcionales del mes
                </AText>
              )}
            </View>

            {Math.abs(netSettlement) >= 100 && (
              <Pressable
                onPress={() => openAction('settle')}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 10,
                  backgroundColor: isDark ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.14)',
                }}
              >
                <AText fontSize={10} bold color="#6366F1">
                  Saldar
                </AText>
              </Pressable>
            )}
          </View>
        )}

        {/* Últimos movimientos reales del Hogar */}
        {recentHousehold.length > 0 && (
          <View style={{ marginBottom: 12, gap: 6 }}>
            <AText fontSize={10} bold color={colors.textSecondary}>
              ÚLTIMOS MOVIMIENTOS DEL HOGAR
            </AText>
            {recentHousehold.map((item) => {
              const isInflow = item.kind === 'contribution';
              let badge = 'Cuenta Hogar';
              if (item.kind === 'out_of_pocket') {
                badge = `Pagó ${item.paidBy === 'partnerA' ? partnerA.name : partnerB.name}`;
              } else if (item.kind === 'contribution') {
                badge = `Aporte ${item.paidBy === 'partnerA' ? partnerA.name : partnerB.name}`;
              }
              return (
                <View
                  key={item.id}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingVertical: 4,
                  }}
                >
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <AText fontSize={12} color={colors.text} numberOfLines={1}>
                      {item.description}
                    </AText>
                    <AText fontSize={10} color={colors.textSecondary} numberOfLines={1}>
                      {`${badge}${item.categoryName ? ` · ${item.categoryName}` : ''}`}
                    </AText>
                  </View>
                  <AText
                    fontSize={12}
                    bold
                    color={isInflow ? (colors.brandSuccess || '#10B981') : colors.text}
                  >
                    {`${isInflow ? '+' : '-'}${formatAmount(currencyCode, item.amount)}`}
                  </AText>
                </View>
              );
            })}
          </View>
        )}

        {/* Botones rápidos de 1 toque */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => openAction('contribute')}
            style={({ pressed }) => ({
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 10,
              borderRadius: 14,
              backgroundColor: selectedBrandStyle,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Ionicons name="arrow-up-circle-outline" size={16} color="#fff" />
            <AText fontSize={12} bold color="#fff">
              Aportar
            </AText>
          </Pressable>

          <Pressable
            onPress={() => openAction('expense')}
            style={({ pressed }) => ({
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingVertical: 10,
              borderRadius: 14,
              backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Ionicons name="cart-outline" size={16} color={colors.text} />
            <AText fontSize={12} bold color={colors.text}>
              Gasto Hogar
            </AText>
          </Pressable>
        </View>
      </AGlassCard>

      <HouseholdActionModal
        visible={modalVisible}
        action={modalAction}
        onClose={() => setModalVisible(false)}
      />
    </View>
  );
}
