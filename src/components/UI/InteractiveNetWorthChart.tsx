import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  GestureResponderEvent,
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Stop,
} from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { D_WIDTH, localNumberFormat, useThemeColors } from '../../lib/common';
import {
  ChartPoint,
  computePeriodDelta,
  findNearestPointIndex,
  mapPointsToSvgCoordinates,
  SvgCoordinatePoint,
} from '../../lib/chart-scrubbing';

export interface InteractiveNetWorthChartProps {
  points: ChartPoint[];
  currencyCode?: string;
  hideBalance?: boolean;
  height?: number;
  width?: number;
  title?: string;
  emptyMessage?: string;
  idSuffix?: string;
  onScrubChange?: (point: ChartPoint | null, index: number | null) => void;
}

const SPANISH_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

const CHART_PADDING_TOP = 16;
const CHART_PADDING_BOTTOM = 14;
const CHART_PADDING_X = 12;

function formatSpanishDate(rawDate: string): string {
  const trimmed = rawDate.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = isoMatch[1];
    const monthIndex = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    if (monthIndex >= 0 && monthIndex < 12) {
      return `${day} ${SPANISH_MONTHS[monthIndex]} ${year}`;
    }
  }
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (monthMatch) {
    const year = monthMatch[1];
    const monthIndex = parseInt(monthMatch[2], 10) - 1;
    if (monthIndex >= 0 && monthIndex < 12) {
      return `${SPANISH_MONTHS[monthIndex]} ${year}`;
    }
  }
  return trimmed || 'Sin fecha';
}

function triggerSelectionHaptic(): void {
  Haptics.selectionAsync().catch(() => {});
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleText: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  hintText: {
    fontSize: 11,
    fontWeight: '500',
  },
  pillContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 10,
  },
  pillLeft: {
    flex: 1,
    marginRight: 10,
  },
  pillDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  pillDateText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pillValueText: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  deltaBadge: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    alignItems: 'flex-end',
  },
  deltaText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chartTouchArea: {
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 12,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
  },
});

export default function InteractiveNetWorthChart({
  points,
  currencyCode = 'USD',
  hideBalance = false,
  height = 168,
  width,
  title = 'Evolución del patrimonio',
  emptyMessage = 'Sin datos suficientes para graficar',
  idSuffix = 'networth',
  onScrubChange,
}: InteractiveNetWorthChartProps) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';

  const [measuredWidth, setMeasuredWidth] = useState<number>(
    width ?? Math.max(240, D_WIDTH - 64),
  );
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const pillScaleAnim = useRef(new Animated.Value(1)).current;

  const effectiveWidth = width ?? measuredWidth;

  const chartGeometry = useMemo(
    () => mapPointsToSvgCoordinates(points, {
      width: effectiveWidth,
      height,
      paddingTop: CHART_PADDING_TOP,
      paddingBottom: CHART_PADDING_BOTTOM,
      paddingX: CHART_PADDING_X,
    }),
    [points, effectiveWidth, height],
  );

  const coordsRef = useRef<SvgCoordinatePoint[]>(chartGeometry.coords);
  const lastIndexRef = useRef<number | null>(null);
  const onScrubChangeRef = useRef(onScrubChange);

  useEffect(() => {
    coordsRef.current = chartGeometry.coords;
  }, [chartGeometry.coords]);

  useEffect(() => {
    onScrubChangeRef.current = onScrubChange;
  }, [onScrubChange]);

  const animatePill = useCallback((isScrubbing: boolean) => {
    Animated.spring(pillScaleAnim, {
      toValue: isScrubbing ? 1.015 : 1,
      useNativeDriver: true,
      speed: 28,
      bounciness: 4,
    }).start();
  }, [pillScaleAnim]);

  const updateScrubFromEvent = useCallback((evt: GestureResponderEvent) => {
    const currentCoords = coordsRef.current;
    if (currentCoords.length === 0) {
      return;
    }

    const touchX = evt.nativeEvent.locationX;
    const nearestIdx = findNearestPointIndex(touchX, currentCoords);
    if (nearestIdx < 0) {
      return;
    }

    if (nearestIdx !== lastIndexRef.current) {
      lastIndexRef.current = nearestIdx;
      triggerSelectionHaptic();
      setScrubIndex(nearestIdx);
      if (onScrubChangeRef.current) {
        onScrubChangeRef.current(currentCoords[nearestIdx].point, nearestIdx);
      }
    }
  }, []);

  const clearScrub = useCallback(() => {
    lastIndexRef.current = null;
    setScrubIndex(null);
    animatePill(false);
    if (onScrubChangeRef.current) {
      onScrubChangeRef.current(null, null);
    }
  }, [animatePill]);

  const panResponder = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: () => coordsRef.current.length > 0,
      onMoveShouldSetPanResponder: () => coordsRef.current.length > 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        animatePill(true);
        updateScrubFromEvent(evt);
      },
      onPanResponderMove: (evt) => {
        updateScrubFromEvent(evt);
      },
      onPanResponderRelease: () => {
        clearScrub();
      },
      onPanResponderTerminate: () => {
        clearScrub();
      },
    }),
    [animatePill, clearScrub, updateScrubFromEvent],
  );

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    if (width !== undefined) {
      return;
    }
    const nextWidth = Math.floor(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== measuredWidth) {
      setMeasuredWidth(nextWidth);
    }
  }, [measuredWidth, width]);

  if (!points || points.length === 0) {
    return (
      <View style={styles.container}>
        {title ? (
          <View style={styles.headerRow}>
            <Text style={[styles.titleText, { color: colors.textSecondary }]}>
              {title}
            </Text>
          </View>
        ) : null}
        <View
          style={[
            styles.emptyBox,
            {
              height,
              backgroundColor: colors.subtleSurface,
              borderColor: colors.listBorderColor,
            },
          ]}
        >
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {emptyMessage}
          </Text>
        </View>
      </View>
    );
  }

  const isScrubbing = scrubIndex !== null && scrubIndex >= 0 && scrubIndex < chartGeometry.coords.length;
  const activeCoord = isScrubbing
    ? chartGeometry.coords[scrubIndex]
    : chartGeometry.coords[chartGeometry.coords.length - 1];
  const activePoint = activeCoord ? activeCoord.point : points[points.length - 1];
  const firstPoint = points[0];

  const periodDelta = computePeriodDelta(firstPoint.value, activePoint.value);
  const isNegative = periodDelta.direction === 'down';

  const positiveColor = colors.brandSuccess || '#10B981';
  const negativeColor = colors.brandDanger || '#EF4444';
  const lineColor = isNegative ? negativeColor : positiveColor;
  const glowColor = isNegative
    ? (colors.brandRedGlow || '#EF4444')
    : (colors.brandSuccessGlow || '#10B981');
  const deltaBgColor = isNegative
    ? (colors.brandDangerLight || 'rgba(239, 68, 68, 0.16)')
    : (colors.brandSuccessLight || 'rgba(16, 185, 129, 0.16)');

  const formattedDate = activePoint.label || formatSpanishDate(activePoint.date);
  const formattedValue = hideBalance
    ? '••••'
    : localNumberFormat(currencyCode, activePoint.value);

  const deltaSign = periodDelta.delta > 0 ? '+' : periodDelta.delta < 0 ? '-' : '';
  const formattedDeltaAmount = localNumberFormat(currencyCode, Math.abs(periodDelta.delta));
  const formattedPercent = `${deltaSign}${Math.abs(periodDelta.percentChange).toFixed(1)}%`;
  const formattedDeltaLabel = hideBalance
    ? '••••'
    : `${deltaSign}${formattedDeltaAmount} (${formattedPercent})`;

  const sanitizedSuffix = idSuffix.replace(/[^a-zA-Z0-9]/g, '') || 'networth';
  const gradientId = `interactiveNetWorthGrad_${sanitizedSuffix}`;
  const midY = CHART_PADDING_TOP + (height - CHART_PADDING_TOP - CHART_PADDING_BOTTOM) / 2;
  const bottomGuideY = height - CHART_PADDING_BOTTOM;

  return (
    <View style={styles.container} onLayout={handleLayout}>
      <View style={styles.headerRow}>
        <Text style={[styles.titleText, { color: colors.textSecondary }]}>
          {title}
        </Text>
        <Text style={[styles.hintText, { color: colors.textSecondary }]}>
          {isScrubbing ? 'Explorando punto' : 'Mantén y desliza'}
        </Text>
      </View>

      <Animated.View
        style={[
          styles.pillContainer,
          {
            backgroundColor: isDark ? colors.surfaceElevated : colors.tileBackgroundColor,
            borderColor: isScrubbing ? lineColor : colors.listBorderColor,
            transform: [{ scale: pillScaleAnim }],
          },
        ]}
      >
        <View style={styles.pillLeft}>
          <View style={styles.pillDateRow}>
            <View style={[styles.liveDot, { backgroundColor: lineColor }]} />
            <Text style={[styles.pillDateText, { color: colors.textSecondary }]} numberOfLines={1}>
              {formattedDate}
            </Text>
          </View>
          <Text style={[styles.pillValueText, { color: colors.text }]} numberOfLines={1}>
            {formattedValue}
          </Text>
        </View>

        <View style={[styles.deltaBadge, { backgroundColor: deltaBgColor }]}>
          <Text style={[styles.deltaText, { color: lineColor }]} numberOfLines={1}>
            {formattedDeltaLabel}
          </Text>
        </View>
      </Animated.View>

      <View
        style={[styles.chartTouchArea, { height }]}
        onStartShouldSetResponder={panResponder.panHandlers.onStartShouldSetResponder}
        onMoveShouldSetResponder={panResponder.panHandlers.onMoveShouldSetResponder}
        onResponderGrant={panResponder.panHandlers.onResponderGrant}
        onResponderMove={panResponder.panHandlers.onResponderMove}
        onResponderRelease={panResponder.panHandlers.onResponderRelease}
        onResponderTerminate={panResponder.panHandlers.onResponderTerminate}
        onResponderTerminationRequest={panResponder.panHandlers.onResponderTerminationRequest}
      >
        <Svg width={effectiveWidth} height={height}>
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={lineColor} stopOpacity={isDark ? '0.32' : '0.22'} />
              <Stop offset="0.75" stopColor={lineColor} stopOpacity="0.06" />
              <Stop offset="1" stopColor={lineColor} stopOpacity="0.0" />
            </LinearGradient>
          </Defs>

          <Line
            x1={CHART_PADDING_X}
            y1={CHART_PADDING_TOP}
            x2={effectiveWidth - CHART_PADDING_X}
            y2={CHART_PADDING_TOP}
            stroke={colors.dividerColor}
            strokeWidth={0.75}
            strokeDasharray="3,5"
            opacity={0.45}
          />
          <Line
            x1={CHART_PADDING_X}
            y1={midY}
            x2={effectiveWidth - CHART_PADDING_X}
            y2={midY}
            stroke={colors.dividerColor}
            strokeWidth={0.75}
            strokeDasharray="3,5"
            opacity={0.45}
          />
          <Line
            x1={CHART_PADDING_X}
            y1={bottomGuideY}
            x2={effectiveWidth - CHART_PADDING_X}
            y2={bottomGuideY}
            stroke={colors.dividerColor}
            strokeWidth={0.75}
            strokeDasharray="3,5"
            opacity={0.35}
          />

          {chartGeometry.areaPath ? (
            <Path d={chartGeometry.areaPath} fill={`url(#${gradientId})`} />
          ) : null}

          {chartGeometry.linePath ? (
            <Path
              d={chartGeometry.linePath}
              fill="none"
              stroke={lineColor}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {isScrubbing && activeCoord ? (
            <>
              <Line
                x1={activeCoord.x}
                y1={CHART_PADDING_TOP - 4}
                x2={activeCoord.x}
                y2={height - CHART_PADDING_BOTTOM + 4}
                stroke={lineColor}
                strokeWidth={1.25}
                strokeDasharray="4,4"
                opacity={0.85}
              />
              <Circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={12}
                fill={glowColor}
                opacity={0.2}
              />
              <Circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={7.5}
                fill={glowColor}
                opacity={0.36}
              />
              <Circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={4.5}
                fill={lineColor}
                stroke={isDark ? '#0B0C10' : '#FFFFFF'}
                strokeWidth={2}
              />
            </>
          ) : activeCoord ? (
            <>
              <Circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={6.5}
                fill={glowColor}
                opacity={0.22}
              />
              <Circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r={3.5}
                fill={lineColor}
                stroke={isDark ? '#0B0C10' : '#FFFFFF'}
                strokeWidth={1.5}
              />
            </>
          ) : null}
        </Svg>
      </View>
    </View>
  );
}
