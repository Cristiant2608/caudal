import React, { useMemo } from 'react';
import {
  View,
  Platform,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useDispatch, useSelector } from 'react-redux';
import moment from 'moment';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { CommonActions } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AText } from './ALibrary';
import { RootDispatch, RootState } from '../../store';
import { useThemeColors } from '../../lib/common';
import translate from '../../i18n/locale';

export default function NavigationHeader({ navigation }): React.ReactNode {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const safeAreaInsets = useSafeAreaInsets();
  const currentCode = useSelector((state: RootState) => state.currencies.currentCode);
  const title = useSelector((state: RootState) => state.firefly.rangeDetails.title);
  const range = useSelector((state: RootState) => state.firefly.rangeDetails.range);
  const start = useSelector((state: RootState) => state.firefly.rangeDetails.start);
  const end = useSelector((state: RootState) => state.firefly.rangeDetails.end);
  const { firefly: { setRange } } = useDispatch<RootDispatch>();

  const isCurrentPeriod = useMemo(() => {
    const today = moment();
    const s = moment(start, 'YYYY-MM-DD');
    const e = moment(end, 'YYYY-MM-DD');
    return s.isValid() && e.isValid() && today.isBetween(s, e, 'day', '[]');
  }, [start, end]);

  const dateSubtitle = useMemo(() => {
    const dateRange = range === 1
      ? `${moment(start).format('D')}–${moment(end).format('D MMM')}`
      : `${moment(start).format('D MMM')}–${moment(end).format('D MMM')}`;
    const meta = [dateRange, currentCode, range ? `${range}M` : ''].filter(Boolean);
    return meta.join(' · ');
  }, [start, end, range, currentCode]);

  return useMemo(() => (
    <View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 100,
      }}
    >
      <View
        style={{
          borderBottomWidth: 0.5,
          borderBottomColor: colors.listBorderColor,
          backgroundColor: Platform.select({
            ios: isDark ? 'rgba(11, 12, 16, 0.78)' : 'rgba(246, 247, 249, 0.82)',
            android: colors.backgroundColor,
          }),
          overflow: 'hidden',
        }}
      >
        {Platform.OS === 'ios' && (
          <BlurView
            intensity={65}
            tint={colorScheme}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: safeAreaInsets.top + 6,
            paddingBottom: 10,
            paddingHorizontal: 16,
          }}
        >
          {/* Izquierda: Período anterior (simétrico con la derecha) */}
          <View style={{ flexDirection: 'row', alignItems: 'center', width: 76 }}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                setRange({ direction: -1 });
              }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                justifyContent: 'center',
                alignItems: 'center',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(15, 23, 42, 0.05)',
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
              }}
              accessibilityRole="button"
              accessibilityLabel="Periodo anterior"
            >
              <Ionicons name="chevron-back" size={18} color={colors.text} />
            </TouchableOpacity>
          </View>

          {/* Centro: Selector interactivo de período/moneda */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => {
              Haptics.selectionAsync().catch();
              navigation.dispatch(CommonActions.navigate({ name: 'FiltersScreen' }));
            }}
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 8,
            }}
            accessibilityRole="button"
            accessibilityLabel="Filtros de período y moneda"
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <AText fontSize={16} lineHeight={20} bold numberOfLines={1} color={colors.text}>
                {title}
              </AText>
              <Ionicons name="chevron-down" size={13} color={colors.textSecondary} />
            </View>
            <AText fontSize={11} tabular color={colors.textSecondary} numberOfLines={1} style={{ marginTop: 1 }}>
              {dateSubtitle}
            </AText>
          </TouchableOpacity>

          {/* Derecha: Pill 'Hoy' (solo si estás en otro mes) + Período siguiente */}
          <View style={{
            flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', width: 76, gap: 6,
          }}
          >
            {!isCurrentPeriod && (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  Haptics.selectionAsync().catch();
                  setRange({ range: 1 });
                }}
                style={{
                  paddingHorizontal: 8,
                  height: 28,
                  borderRadius: 14,
                  justifyContent: 'center',
                  alignItems: 'center',
                  backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)',
                }}
                accessibilityRole="button"
                accessibilityLabel={translate('header_today')}
              >
                <AText fontSize={10} bold color={colors.text}>
                  {translate('header_today')}
                </AText>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
                setRange({ direction: +1 });
              }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                justifyContent: 'center',
                alignItems: 'center',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(15, 23, 42, 0.05)',
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
              }}
              accessibilityRole="button"
              accessibilityLabel="Periodo siguiente"
            >
              <Ionicons name="chevron-forward" size={18} color={colors.text} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  ), [
    title,
    dateSubtitle,
    isCurrentPeriod,
    colors,
    colorScheme,
    isDark,
    safeAreaInsets.top,
    navigation,
    setRange,
  ]);
}
