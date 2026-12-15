import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useNavigation, CommonActions } from '@react-navigation/native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { initialSplit } from '../../models/transactions';
import { useThemeColors } from '../../lib/common';
import { usePrivateNumberFormat } from '../../lib/use-private-number-format';
import { AText } from './ALibrary';
import translate from '../../i18n/locale';

interface QuickPreset {
  id: string;
  label: string;
  amount: number;
  description: string;
  category: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  destination: string;
}

const PRESETS: QuickPreset[] = [
  {
    id: 'fuel',
    label: 'Combustible',
    amount: 30000,
    description: 'Combustible',
    category: 'Transporte',
    icon: 'gas-station',
    color: '#3B82F6',
    destination: 'Estación de Servicio',
  },
  {
    id: 'lunch',
    label: 'Almuerzo',
    amount: 17000,
    description: 'Almuerzo',
    category: 'Restaurantes',
    icon: 'silverware-fork-knife',
    color: '#F97316',
    destination: 'Restaurante',
  },
  {
    id: 'groceries',
    label: 'Supermercado',
    amount: 40000,
    description: 'Supermercado',
    category: 'Supermercado',
    icon: 'cart',
    color: '#10B981',
    destination: 'Supermercado',
  },
  {
    id: 'coffee',
    label: 'Café',
    amount: 10000,
    description: 'Café / Snack',
    category: 'Café y Snacks',
    icon: 'coffee',
    color: '#8B5CF6',
    destination: 'Cafetería',
  },
];

interface QuickSpeedDialFABProps {
  visible?: boolean;
  onClose?: () => void;
}

export default function QuickSpeedDialFAB({
  visible = false,
  onClose = () => {},
}: QuickSpeedDialFABProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const insets = useSafeAreaInsets();
  const formatAmount = usePrivateNumberFormat();
  const navigation = useNavigation();
  const openDraft = (preset?: QuickPreset) => {
    Haptics.selectionAsync().catch(() => {});
    onClose();
    const split = {
      ...initialSplit(),
      date: new Date().toISOString(),
      ...(preset && {
        amount: String(preset.amount),
        description: preset.description,
        categoryName: preset.category,
        destinationName: preset.destination,
        currencyCode: 'COP',
        currencySymbol: '$',
      }),
    };
    navigation.dispatch(CommonActions.navigate({
      name: 'TransactionCreateScreen',
      params: { payload: { splits: [split] } },
    }));
  };

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable
        style={[
          StyleSheet.absoluteFill,
          { justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
        ]}
        onPress={onClose}
      >
        {Platform.OS === 'ios' && (
          <BlurView
            intensity={20}
            tint={colorScheme}
            style={StyleSheet.absoluteFill}
          />
        )}

        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{
            marginHorizontal: 14,
            marginBottom: Math.max(insets.bottom, 16) + 8,
            borderRadius: 24,
            borderCurve: 'continuous',
            backgroundColor: colors.tileBackgroundColor,
            borderWidth: 1,
            borderColor: colors.listBorderColor,
            padding: 18,
            gap: 10,
          }}
        >
          <View style={{
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4,
          }}
          >
            <View>
              <AText fontSize={16} bold color={colors.text}>
                {translate('quick_presets_title')}
              </AText>
              <AText fontSize={11} color={colors.textSecondary} style={{ marginTop: 2 }}>
                {translate('quick_presets_hint')}
              </AText>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
              hitSlop={{
                top: 10,
                bottom: 10,
                left: 10,
                right: 10,
              }}
              onPress={onClose}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {PRESETS.map((preset) => (
            <TouchableOpacity
              key={preset.id}
              accessibilityRole="button"
              activeOpacity={0.78}
              onPress={() => openDraft(preset)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: 11,
                paddingHorizontal: 12,
                borderRadius: 14,
                borderCurve: 'continuous',
                backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                borderWidth: 0.5,
                borderColor: colors.listBorderColor,
              }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  backgroundColor: `${preset.color}20`,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: 12,
                }}
              >
                <MaterialCommunityIcons name={preset.icon} size={18} color={preset.color} />
              </View>
              <View style={{ flex: 1 }}>
                <AText fontSize={14} bold color={colors.text}>
                  {preset.label}
                </AText>
                <AText fontSize={11} color={colors.textSecondary}>
                  {preset.category}
                </AText>
              </View>
              <AText fontSize={14} bold tabular color={colors.text}>
                {formatAmount('COP', preset.amount)}
              </AText>
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.8}
            onPress={() => openDraft()}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 48,
              paddingVertical: 12,
              borderRadius: 14,
              borderCurve: 'continuous',
              backgroundColor: colors.primary,
              marginTop: 4,
              gap: 8,
            }}
          >
            <Ionicons name="create-outline" size={18} color={primaryContrast} />
            <AText fontSize={14} bold color={primaryContrast}>
              {translate('quick_presets_manual')}
            </AText>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
