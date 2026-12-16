export interface ChartPoint {
  date: string;
  value: number;
  label?: string;
}

export interface SvgChartDimensions {
  width: number;
  height: number;
  paddingTop?: number;
  paddingBottom?: number;
  paddingX?: number;
}

export interface SvgCoordinatePoint {
  x: number;
  y: number;
  point: ChartPoint;
  index: number;
}

export interface MappedSvgChart {
  coords: SvgCoordinatePoint[];
  linePath: string;
  areaPath: string;
  minValue: number;
  maxValue: number;
}

export type DeltaDirection = 'up' | 'down' | 'flat';

export interface PeriodDelta {
  delta: number;
  percentChange: number;
  direction: DeltaDirection;
}

const EPSILON = 1e-9;

function toSafeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function formatCoord(value: number): string {
  const safe = toSafeFinite(value, 0);
  const normalized = Math.abs(safe) < EPSILON ? 0 : safe;
  return normalized.toFixed(2);
}

/**
 * Maps an ordered series of ChartPoints into normalized SVG coordinates,
 * a polyline SVG `linePath`, and a closed gradient `areaPath`.
 * Safely handles empty arrays, single-point arrays, flat lines, negative values,
 * and non-finite inputs without ever producing NaN or Infinity.
 */
export function mapPointsToSvgCoordinates(
  points: ReadonlyArray<ChartPoint>,
  dimensions: SvgChartDimensions,
): MappedSvgChart {
  const safeWidth = toSafeFinite(dimensions.width, 0);
  const safeHeight = toSafeFinite(dimensions.height, 0);

  if (!points || points.length === 0 || safeWidth <= 0 || safeHeight <= 0) {
    return {
      coords: [],
      linePath: '',
      areaPath: '',
      minValue: 0,
      maxValue: 0,
    };
  }

  const rawPadTop = dimensions.paddingTop !== undefined
    ? Math.max(0, toSafeFinite(dimensions.paddingTop, 12))
    : 12;
  const rawPadBottom = dimensions.paddingBottom !== undefined
    ? Math.max(0, toSafeFinite(dimensions.paddingBottom, 12))
    : 12;
  const rawPadX = dimensions.paddingX !== undefined
    ? Math.max(0, toSafeFinite(dimensions.paddingX, 8))
    : 8;

  const effectivePadX = rawPadX * 2 >= safeWidth ? safeWidth / 2 : rawPadX;
  const usableWidth = Math.max(0, safeWidth - effectivePadX * 2);

  const verticalPadSum = rawPadTop + rawPadBottom;
  const effectivePadTop = verticalPadSum >= safeHeight ? safeHeight / 2 : rawPadTop;
  const usableHeight = Math.max(0, safeHeight - verticalPadSum);

  const safeValues = points.map((pt) => toSafeFinite(pt.value, 0));
  const minValue = Math.min(...safeValues);
  const maxValue = Math.max(...safeValues);
  const range = maxValue - minValue;

  const coords: SvgCoordinatePoint[] = points.map((point, index) => {
    const val = safeValues[index];
    const x = points.length === 1
      ? effectivePadX + usableWidth / 2
      : effectivePadX + (index / (points.length - 1)) * usableWidth;

    const ratio = range === 0 ? 0.5 : (val - minValue) / range;
    const y = effectivePadTop + (1 - ratio) * usableHeight;

    return {
      x: toSafeFinite(x, 0),
      y: toSafeFinite(y, 0),
      point,
      index,
    };
  });

  const linePath = coords
    .map((coord, idx) => `${idx === 0 ? 'M' : 'L'} ${formatCoord(coord.x)} ${formatCoord(coord.y)}`)
    .join(' ');

  let areaPath = '';
  if (coords.length >= 2) {
    const first = coords[0];
    const last = coords[coords.length - 1];
    const bottomY = formatCoord(safeHeight);
    areaPath = `${linePath} L ${formatCoord(last.x)} ${bottomY} L ${formatCoord(first.x)} ${bottomY} Z`;
  }

  return {
    coords,
    linePath,
    areaPath,
    minValue,
    maxValue,
  };
}

/**
 * Returns the index of the coordinate whose `x` is closest to `touchX`,
 * clamped to `[0, coords.length - 1]`. Returns `-1` if `coords` is empty.
 */
export function findNearestPointIndex(
  touchX: number,
  coords: ReadonlyArray<Pick<SvgCoordinatePoint, 'x'>>,
): number {
  if (!coords || coords.length === 0) {
    return -1;
  }

  if (coords.length === 1) {
    return 0;
  }

  if (touchX === Infinity) {
    return coords.length - 1;
  }

  if (touchX === -Infinity || Number.isNaN(touchX)) {
    return 0;
  }

  let bestIndex = 0;
  let bestDistance = Math.abs(coords[0].x - touchX);

  for (let i = 1; i < coords.length; i += 1) {
    const distance = Math.abs(coords[i].x - touchX);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }

  return Math.max(0, Math.min(coords.length - 1, bestIndex));
}

/**
 * Computes the absolute delta, percentage change, and trend direction
 * between the period start value and the currently selected value.
 */
export function computePeriodDelta(
  firstValue: number,
  selectedValue: number,
): PeriodDelta {
  const safeFirst = toSafeFinite(firstValue, 0);
  const safeSelected = toSafeFinite(selectedValue, 0);
  const rawDelta = safeSelected - safeFirst;
  const delta = Math.abs(rawDelta) < EPSILON ? 0 : rawDelta;

  let direction: DeltaDirection = 'flat';
  if (delta > 0) {
    direction = 'up';
  } else if (delta < 0) {
    direction = 'down';
  }

  let percentChange = 0;
  if (Math.abs(safeFirst) < EPSILON) {
    if (delta > 0) {
      percentChange = 100;
    } else if (delta < 0) {
      percentChange = -100;
    }
  } else {
    const rawPercent = (delta / Math.abs(safeFirst)) * 100;
    const rounded = Math.round(rawPercent * 100) / 100;
    percentChange = Math.abs(rounded) < EPSILON ? 0 : rounded;
  }

  return {
    delta,
    percentChange,
    direction,
  };
}
