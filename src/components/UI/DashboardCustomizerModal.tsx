import React, { useCallback, useMemo } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { useThemeColors } from '../../lib/common';
import {
  applyDashboardPreset,
  DASHBOARD_PRESETS,
  DashboardPresetId,
  DashboardWidgetConfig,
  DashboardWidgetId,
  detectDashboardPreset,
  moveDashboardWidget,
  normalizeDashboardLayout,
  toggleDashboardWidget,
} from '../../lib/dashboard-layout';
import { AText } from './ALibrary';

export interface DashboardCustomizerModalProps {
  visible: boolean;
  layout: DashboardWidgetConfig[];
  onChangeLayout: (nextLayout: DashboardWidgetConfig[]) => void;
  onClose: () => void;
}

const WIDGET_ICONS: Record<DashboardWidgetId, keyof typeof Ionicons.glyphMap> = {
  netWorth: 'wallet-outline',
  cashFlow: 'swap-vertical-outline',
  intelligence: 'sparkles-outline',
  creditCards: 'card-outline',
  upcomingPayments: 'calendar-outline',
  goals: 'flag-outline',
};

function triggerLightHaptic(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

function triggerSelectionHaptic(): void {
  Haptics.selectionAsync().catch(() => {});
}

export default function DashboardCustomizerModal({
  visible,
  layout,
  onChangeLayout,
  onClose,
}: DashboardCustomizerModalProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';

  const normalizedLayout = useMemo(() => normalizeDashboardLayout(layout), [layout]);
  const activePresetId = useMemo(
    () => detectDashboardPreset(normalizedLayout),
    [normalizedLayout],
  );
  const visibleCount = useMemo(
    () => normalizedLayout.filter((widget) => widget.visible).length,
    [normalizedLayout],
  );

  const handleSelectPreset = useCallback((presetId: DashboardPresetId) => {
    triggerLightHaptic();
    onChangeLayout(applyDashboardPreset(presetId));
  }, [onChangeLayout]);

  const handleToggleWidget = useCallback((id: DashboardWidgetId) => {
    triggerSelectionHaptic();
    onChangeLayout(toggleDashboardWidget(normalizedLayout, id));
  }, [normalizedLayout, onChangeLayout]);

  const handleMoveWidget = useCallback((id: DashboardWidgetId, direction: 'up' | 'down') => {
    triggerSelectionHaptic();
    onChangeLayout(moveDashboardWidget(normalizedLayout, id, direction));
  }, [normalizedLayout, onChangeLayout]);

  const handleReset = useCallback(() => {
    triggerLightHaptic();
    onChangeLayout(applyDashboardPreset('complete'));
  }, [onChangeLayout]);

  const handleDone = useCallback(() => {
    triggerLightHaptic();
    onClose();
  }, [onClose]);

  if (!visible) {
    return null;
  }

  const primaryContrast = colors.primaryContrast || '#FFFFFF';
  const subtleSurface = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)';
  const modalBorderColor = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';
  const switchTrackOff = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.25)';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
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
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Cerrar personalización del panel"
        />

        <View
          style={{
            backgroundColor: colors.tileBackgroundColor,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderCurve: 'continuous',
            paddingTop: 12,
            paddingBottom: Platform.OS === 'ios' ? 34 : 22,
            maxHeight: '88%',
            borderTopWidth: 1,
            borderColor: modalBorderColor,
          }}
        >
          {/* Grabber */}
          <View
            style={{
              alignSelf: 'center',
              width: 38,
              height: 4,
              borderRadius: 2,
              backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.15)',
              marginBottom: 14,
            }}
          />

          {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingBottom: 14,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 11,
                  borderCurve: 'continuous',
                  backgroundColor: colors.brandSuccessLight,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="grid-outline" size={17} color={colors.primary} />
              </View>
              <View>
                <AText fontSize={16} bold color={colors.text}>
                  Personalizar panel
                </AText>
                <AText fontSize={12} tabular color={colors.textSecondary}>
                  {`${visibleCount} de ${normalizedLayout.length} módulos activos`}
                </AText>
              </View>
            </View>

            <Pressable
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
                width: 32,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: subtleSurface,
              }}
            >
              <Ionicons name="close" size={18} color={colors.text} />
            </Pressable>
          </View>

          {/* Preset Selector Pills */}
          <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}>
            <AText
              fontSize={11}
              bold
              color={colors.textSecondary}
              style={{ marginBottom: 8 }}
            >
              PERFILES RÁPIDOS
            </AText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {DASHBOARD_PRESETS.map((preset) => {
                const isActive = activePresetId === preset.id;
                return (
                  <Pressable
                    key={preset.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    accessibilityLabel={`Aplicar perfil ${preset.label}`}
                    onPress={() => handleSelectPreset(preset.id)}
                    style={({ pressed }) => ({
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: isActive ? colors.primary : colors.listBorderColor,
                      backgroundColor: isActive ? colors.primary : subtleSurface,
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <AText
                      fontSize={12}
                      bold
                      color={isActive ? primaryContrast : colors.text}
                    >
                      {preset.label}
                    </AText>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          {/* Divider */}
          <View
            style={{
              height: 1,
              backgroundColor: colors.listBorderColor,
              marginHorizontal: 20,
              marginBottom: 12,
            }}
          />

          {/* Reorderable Widget List */}
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12, gap: 10 }}
            showsVerticalScrollIndicator={false}
          >
            {normalizedLayout.map((widget, index) => {
              const isFirst = index === 0;
              const isLast = index === normalizedLayout.length - 1;
              const iconName = WIDGET_ICONS[widget.id];

              return (
                <View
                  key={widget.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    backgroundColor: colors.surfaceElevated || colors.backgroundColor,
                    borderRadius: 16,
                    borderCurve: 'continuous',
                    paddingHorizontal: 12,
                    paddingVertical: 12,
                    borderWidth: 1,
                    borderColor: widget.visible ? colors.listBorderColor : subtleSurface,
                    opacity: widget.visible ? 1 : 0.62,
                  }}
                >
                  {/* Reorder Controls */}
                  <View style={{ gap: 4 }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Subir ${widget.label}`}
                      disabled={isFirst}
                      hitSlop={{
                        top: 4,
                        bottom: 2,
                        left: 6,
                        right: 6,
                      }}
                      onPress={() => handleMoveWidget(widget.id, 'up')}
                      style={({ pressed }) => ({
                        width: 28,
                        height: 24,
                        borderRadius: 8,
                        borderCurve: 'continuous',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: subtleSurface,
                        opacity: isFirst ? 0.28 : (pressed ? 0.65 : 1),
                      })}
                    >
                      <Ionicons name="chevron-up" size={16} color={colors.text} />
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Bajar ${widget.label}`}
                      disabled={isLast}
                      hitSlop={{
                        top: 2,
                        bottom: 4,
                        left: 6,
                        right: 6,
                      }}
                      onPress={() => handleMoveWidget(widget.id, 'down')}
                      style={({ pressed }) => ({
                        width: 28,
                        height: 24,
                        borderRadius: 8,
                        borderCurve: 'continuous',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: subtleSurface,
                        opacity: isLast ? 0.28 : (pressed ? 0.65 : 1),
                      })}
                    >
                      <Ionicons name="chevron-down" size={16} color={colors.text} />
                    </Pressable>
                  </View>

                  {/* Widget Icon */}
                  <View
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 12,
                      borderCurve: 'continuous',
                      backgroundColor: widget.visible ? colors.brandSuccessLight : subtleSurface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons
                      name={iconName}
                      size={18}
                      color={widget.visible ? colors.primary : colors.textSecondary}
                    />
                  </View>

                  {/* Widget Copy */}
                  <View style={{ flex: 1 }}>
                    <AText fontSize={14} bold color={colors.text} numberOfLines={1}>
                      {widget.label}
                    </AText>
                    <AText
                      fontSize={11}
                      color={colors.textSecondary}
                      numberOfLines={2}
                      style={{ marginTop: 2 }}
                    >
                      {widget.description}
                    </AText>
                  </View>

                  {/* Visibility Switch */}
                  <Switch
                    value={widget.visible}
                    onValueChange={() => handleToggleWidget(widget.id)}
                    trackColor={{ false: switchTrackOff, true: colors.primary }}
                    thumbColor={Platform.OS === 'android' ? '#FFFFFF' : undefined}
                    ios_backgroundColor={switchTrackOff}
                    accessibilityLabel={`Mostrar ${widget.label}`}
                  />
                </View>
              );
            })}
          </ScrollView>

          {/* Footer Actions */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 20,
              paddingTop: 12,
              borderTopWidth: 1,
              borderColor: colors.listBorderColor,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Restablecer panel por defecto"
              onPress={handleReset}
              style={({ pressed }) => ({
                flex: 1,
                height: 46,
                borderRadius: 14,
                borderCurve: 'continuous',
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: colors.listBorderColor,
                backgroundColor: subtleSurface,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <AText fontSize={14} bold color={colors.text}>
                Restablecer
              </AText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Guardar y cerrar"
              onPress={handleDone}
              style={({ pressed }) => ({
                flex: 1.4,
                height: 46,
                borderRadius: 14,
                borderCurve: 'continuous',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.primary,
                opacity: pressed ? 0.82 : 1,
              })}
            >
              <AText fontSize={14} bold color={primaryContrast}>
                Listo
              </AText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
