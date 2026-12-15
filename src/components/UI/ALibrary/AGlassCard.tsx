import React from 'react';
import {
  Platform,
  StyleSheet,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { useThemeColors } from '../../../lib/common';

interface AGlassCardProps {
  children: React.ReactNode;
  intensity?: number;
  borderRadius?: number;
  style?: ViewStyle;
  contentStyle?: ViewStyle;
  onPress?: () => void;
  activeOpacity?: number;
  specular?: boolean;
}

/**
 * Calm Fintech Glass Container
 * Clean obsidian (dark) and pure alabaster (light) surfaces with continuous
 * squircle curvature, subtle hairline borders, and soft ambient elevation.
 */
export default function AGlassCard({
  children,
  intensity = 35,
  borderRadius = 20,
  style,
  contentStyle,
  onPress,
  activeOpacity = 0.82,
  specular = true,
}: AGlassCardProps) {
  const { colorScheme, colors } = useThemeColors();
  const isDark = colorScheme === 'dark';

  const glassBorderColor = isDark
    ? 'rgba(255, 255, 255, 0.08)'
    : 'rgba(15, 23, 42, 0.07)';

  const glassTopBorderColor = specular
    ? (isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.95)')
    : glassBorderColor;

  const glassBackgroundColor = isDark
    ? 'rgba(20, 22, 29, 0.92)'
    : 'rgba(255, 255, 255, 0.96)';

  const shadowStyle: ViewStyle = {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: isDark ? 6 : 3 },
    shadowOpacity: isDark ? 0.28 : 0.05,
    shadowRadius: isDark ? 16 : 10,
    elevation: isDark ? 4 : 2,
  };

  const innerStyle: ViewStyle = {
    borderRadius,
    borderCurve: 'continuous',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: glassBorderColor,
    borderTopColor: glassTopBorderColor,
    backgroundColor: Platform.OS === 'ios' ? glassBackgroundColor : colors.tileBackgroundColor,
  };

  const renderContent = () => {
    if (Platform.OS === 'ios') {
      return (
        <View style={innerStyle}>
          <BlurView
            intensity={intensity}
            tint={colorScheme}
            style={StyleSheet.absoluteFill}
          />
          <View style={contentStyle}>
            {children}
          </View>
        </View>
      );
    }

    return (
      <View
        style={[
          innerStyle,
          {
            borderColor: colors.listBorderColor || glassBorderColor,
            borderTopColor: colors.listBorderColor || glassBorderColor,
          },
        ]}
      >
        <View style={contentStyle}>
          {children}
        </View>
      </View>
    );
  };

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={activeOpacity}
        onPress={onPress}
        style={[shadowStyle, style]}
      >
        {renderContent()}
      </TouchableOpacity>
    );
  }

  return (
    <View style={[shadowStyle, style]}>
      {renderContent()}
    </View>
  );
}
