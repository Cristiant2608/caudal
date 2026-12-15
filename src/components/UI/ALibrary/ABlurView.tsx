import React from 'react';
import { BlurView } from 'expo-blur';
import {
  Platform,
  StyleProp,
  View,
  ViewStyle,
} from 'react-native';

import { useThemeColors } from '../../../lib/common';

const CurrentBlur = (Platform.OS === 'ios') ? BlurView : View;

export default function ABlurView({
  intensity = 50,
  style = {},
  children = null,
}: {
  intensity?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}) {
  const { colorScheme, colors } = useThemeColors();

  return (
    <CurrentBlur
      intensity={intensity}
      tint={colorScheme}
      style={[
        {
          borderColor: colors.listBorderColor,
          backgroundColor: Platform.select({ ios: 'transparent', android: colors.tileBackgroundColor }),
        },
        style,
      ]}
    >
      {children}
    </CurrentBlur>
  );
}
