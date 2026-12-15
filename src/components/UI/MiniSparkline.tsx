import React, { useMemo } from 'react';
import { View } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  Path,
  Stop,
} from 'react-native-svg';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { DatedSparklinePoint } from '../../lib/whisper-analytics';

interface MiniSparklineProps {
  points: number[];
  datedPoints?: DatedSparklinePoint[];
  width?: number;
  height?: number;
  color?: string;
  strokeWidth?: number;
  fillGradient?: boolean;
  idSuffix?: string;
  interactive?: boolean;
  onScrubChange?: (point: DatedSparklinePoint | null) => void;
}

function fireSelectionHaptic() {
  Haptics.selectionAsync().catch();
}

export default function MiniSparkline({
  points,
  datedPoints,
  width = 72,
  height = 28,
  color = '#10B981',
  strokeWidth = 2,
  fillGradient = true,
  idSuffix = 'spark',
  interactive = false,
  onScrubChange,
}: MiniSparklineProps) {
  const geometry = useMemo(() => {
    if (!points || points.length < 2) {
      return null;
    }

    const min = Math.min(...points);
    const max = Math.max(...points);
    const range = max - min;
    const padY = 4;
    const usableHeight = Math.max(1, height - padY * 2);
    const stepX = width / (points.length - 1);

    const coords = points.map((val, idx) => {
      const x = idx * stepX;
      const ratio = range === 0 ? 0.5 : (val - min) / range;
      const y = height - padY - ratio * usableHeight;
      return { x, y };
    });

    const linePath = coords
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');

    const areaPath = `${linePath} L ${width.toFixed(1)} ${height.toFixed(1)} L 0 ${height.toFixed(1)} Z`;
    return {
      linePath, areaPath, coords,
    };
  }, [points, width, height]);

  const active = useSharedValue(0);
  const cursorX = useSharedValue(0);
  const cursorY = useSharedValue(0);
  const lastIndex = useSharedValue(-1);

  const notifyIndex = (idx: number) => {
    fireSelectionHaptic();
    if (onScrubChange) {
      if (datedPoints && datedPoints[idx]) {
        onScrubChange(datedPoints[idx]);
      } else if (points[idx] !== undefined) {
        onScrubChange({ date: '', value: points[idx] });
      }
    }
  };

  const notifyEnd = () => {
    if (onScrubChange) {
      onScrubChange(null);
    }
  };

  const coords = geometry?.coords || [];

  const panGesture = useMemo(() => Gesture.Pan()
    .activeOffsetX([-4, 4])
    .failOffsetY([-18, 18])
    .onBegin((e) => {
      'worklet';

      if (coords.length < 2) return;
      const clampedX = Math.max(0, Math.min(width, e.x));
      const idx = Math.max(0, Math.min(coords.length - 1, Math.round((clampedX / width) * (coords.length - 1))));
      active.set(1);
      cursorX.set(coords[idx].x);
      cursorY.set(coords[idx].y);
      lastIndex.set(idx);
      scheduleOnRN(notifyIndex, idx);
    })
    .onUpdate((e) => {
      'worklet';

      if (coords.length < 2) return;
      const clampedX = Math.max(0, Math.min(width, e.x));
      const idx = Math.max(0, Math.min(coords.length - 1, Math.round((clampedX / width) * (coords.length - 1))));
      cursorX.set(coords[idx].x);
      cursorY.set(coords[idx].y);
      if (idx !== lastIndex.get()) {
        lastIndex.set(idx);
        scheduleOnRN(notifyIndex, idx);
      }
    })
    .onFinalize(() => {
      'worklet';

      active.set(0);
      lastIndex.set(-1);
      scheduleOnRN(notifyEnd);
    }), [coords, width, datedPoints, points]);

  const hairlineStyle = useAnimatedStyle(() => ({
    opacity: active.get(),
    transform: [{ translateX: cursorX.get() }],
  }));

  const dotStyle = useAnimatedStyle(() => ({
    opacity: active.get(),
    transform: [
      { translateX: cursorX.get() - 5 },
      { translateY: cursorY.get() - 5 },
    ] as [{ translateX: number }, { translateY: number }],
  }));

  if (!geometry) {
    return <View style={{ width, height }} />;
  }

  const gradientId = `sparkGrad_${idSuffix.replace(/[^a-zA-Z0-9]/g, '')}`;

  const chart = (
    <View style={{ width, height, position: 'relative' }}>
      <Svg width={width} height={height}>
        {fillGradient && (
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity="0.26" />
              <Stop offset="1" stopColor={color} stopOpacity="0.0" />
            </LinearGradient>
          </Defs>
        )}
        {fillGradient && <Path d={geometry.areaPath} fill={`url(#${gradientId})`} />}
        <Path
          d={geometry.linePath}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>

      {interactive && (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: 1,
                backgroundColor: color,
              },
              hairlineStyle,
            ]}
          />
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: 0,
                left: 0,
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: color,
                borderWidth: 2,
                borderColor: '#FFFFFF',
              },
              dotStyle,
            ]}
          />
        </>
      )}
    </View>
  );

  if (!interactive) {
    return chart;
  }

  return (
    <GestureDetector gesture={panGesture}>
      {chart}
    </GestureDetector>
  );
}
