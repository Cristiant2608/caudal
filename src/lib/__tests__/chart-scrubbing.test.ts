import {
  ChartPoint,
  computePeriodDelta,
  findNearestPointIndex,
  mapPointsToSvgCoordinates,
} from '../chart-scrubbing';

describe('mapPointsToSvgCoordinates', () => {
  it('returns empty structure for empty points or invalid dimensions', () => {
    expect(mapPointsToSvgCoordinates([], { width: 300, height: 150 })).toEqual({
      coords: [],
      linePath: '',
      areaPath: '',
      minValue: 0,
      maxValue: 0,
    });

    const sample: ChartPoint[] = [
      { date: '2026-01-01', value: 100 },
      { date: '2026-02-01', value: 200 },
    ];
    expect(mapPointsToSvgCoordinates(sample, { width: 0, height: 150 }).coords).toEqual([]);
    expect(mapPointsToSvgCoordinates(sample, { width: 300, height: -10 }).coords).toEqual([]);
    expect(mapPointsToSvgCoordinates(sample, { width: Number.NaN, height: 150 }).coords).toEqual([]);
  });

  it('centers a single point safely without NaN or Infinity', () => {
    const result = mapPointsToSvgCoordinates(
      [{ date: '2026-01-01', value: 500, label: 'Ene 2026' }],
      {
        width: 200,
        height: 100,
        paddingTop: 10,
        paddingBottom: 10,
        paddingX: 10,
      },
    );

    expect(result.coords).toHaveLength(1);
    expect(result.coords[0].x).toBe(100);
    expect(result.coords[0].y).toBe(50);
    expect(result.coords[0].index).toBe(0);
    expect(result.linePath).toBe('M 100.00 50.00');
    expect(result.areaPath).toBe('');
    expect(result.linePath).not.toContain('NaN');
    expect(result.linePath).not.toContain('Infinity');
  });

  it('handles flat-line series vertically centered without division by zero', () => {
    const points: ChartPoint[] = [
      { date: '2026-01-01', value: 1200 },
      { date: '2026-02-01', value: 1200 },
      { date: '2026-03-01', value: 1200 },
    ];

    const result = mapPointsToSvgCoordinates(points, {
      width: 220,
      height: 120,
      paddingTop: 20,
      paddingBottom: 20,
      paddingX: 10,
    });

    expect(result.coords).toHaveLength(3);
    expect(result.coords.map((c) => c.x)).toEqual([10, 110, 210]);
    expect(result.coords.map((c) => c.y)).toEqual([60, 60, 60]);
    expect(result.linePath).toBe('M 10.00 60.00 L 110.00 60.00 L 210.00 60.00');
    expect(result.areaPath).toBe(
      'M 10.00 60.00 L 110.00 60.00 L 210.00 60.00 L 210.00 120.00 L 10.00 120.00 Z',
    );
  });

  it('maps negative and mixed values accurately with higher values closer to top', () => {
    const points: ChartPoint[] = [
      { date: '2026-01-01', value: -500 },
      { date: '2026-02-01', value: 0 },
      { date: '2026-03-01', value: 500 },
    ];

    const result = mapPointsToSvgCoordinates(points, {
      width: 220,
      height: 120,
      paddingTop: 10,
      paddingBottom: 10,
      paddingX: 10,
    });

    expect(result.minValue).toBe(-500);
    expect(result.maxValue).toBe(500);
    expect(result.coords[0]).toMatchObject({ x: 10, y: 110, index: 0 });
    expect(result.coords[1]).toMatchObject({ x: 110, y: 60, index: 1 });
    expect(result.coords[2]).toMatchObject({ x: 210, y: 10, index: 2 });
    expect(result.areaPath.endsWith('Z')).toBe(true);
  });

  it('sanitizes non-finite values and excessive padding safely', () => {
    const points: ChartPoint[] = [
      { date: '2026-01-01', value: Number.NaN },
      { date: '2026-02-01', value: Number.POSITIVE_INFINITY },
      { date: '2026-03-01', value: -100 },
    ];

    const result = mapPointsToSvgCoordinates(points, {
      width: 100,
      height: 80,
      paddingTop: 60,
      paddingBottom: 60,
      paddingX: 80,
    });

    expect(result.coords).toHaveLength(3);
    result.coords.forEach((coord) => {
      expect(Number.isFinite(coord.x)).toBe(true);
      expect(Number.isFinite(coord.y)).toBe(true);
    });
    expect(result.linePath).not.toContain('NaN');
    expect(result.linePath).not.toContain('Infinity');
    expect(result.areaPath).not.toContain('NaN');
    expect(result.areaPath).not.toContain('Infinity');
  });
});

describe('findNearestPointIndex', () => {
  const coords = [{ x: 10 }, { x: 110 }, { x: 210 }, { x: 310 }];

  it('returns -1 for empty coordinates and 0 for single coordinate', () => {
    expect(findNearestPointIndex(50, [])).toBe(-1);
    expect(findNearestPointIndex(999, [{ x: 40 }])).toBe(0);
  });

  it('snaps to the closest coordinate index and clamps out-of-bounds touches', () => {
    expect(findNearestPointIndex(-50, coords)).toBe(0);
    expect(findNearestPointIndex(10, coords)).toBe(0);
    expect(findNearestPointIndex(59, coords)).toBe(0);
    expect(findNearestPointIndex(61, coords)).toBe(1);
    expect(findNearestPointIndex(190, coords)).toBe(2);
    expect(findNearestPointIndex(500, coords)).toBe(3);
  });

  it('handles non-finite touchX safely', () => {
    expect(findNearestPointIndex(Number.NaN, coords)).toBe(0);
    expect(findNearestPointIndex(Number.NEGATIVE_INFINITY, coords)).toBe(0);
    expect(findNearestPointIndex(Number.POSITIVE_INFINITY, coords)).toBe(3);
  });
});

describe('computePeriodDelta', () => {
  it('computes upward, downward, and flat deltas accurately', () => {
    expect(computePeriodDelta(1000, 1250)).toEqual({
      delta: 250,
      percentChange: 25,
      direction: 'up',
    });

    expect(computePeriodDelta(1000, 800)).toEqual({
      delta: -200,
      percentChange: -20,
      direction: 'down',
    });

    expect(computePeriodDelta(1000, 1000)).toEqual({
      delta: 0,
      percentChange: 0,
      direction: 'flat',
    });
  });

  it('handles zero start values and negative start values without NaN/Infinity', () => {
    expect(computePeriodDelta(0, 500)).toEqual({
      delta: 500,
      percentChange: 100,
      direction: 'up',
    });

    expect(computePeriodDelta(0, -250)).toEqual({
      delta: -250,
      percentChange: -100,
      direction: 'down',
    });

    expect(computePeriodDelta(0, 0)).toEqual({
      delta: 0,
      percentChange: 0,
      direction: 'flat',
    });

    expect(computePeriodDelta(-100, -50)).toEqual({
      delta: 50,
      percentChange: 50,
      direction: 'up',
    });

    expect(computePeriodDelta(-100, -150)).toEqual({
      delta: -50,
      percentChange: -50,
      direction: 'down',
    });
  });

  it('sanitizes non-finite inputs safely', () => {
    const result = computePeriodDelta(Number.NaN, Number.POSITIVE_INFINITY);
    expect(Number.isFinite(result.delta)).toBe(true);
    expect(Number.isFinite(result.percentChange)).toBe(true);
    expect(result.direction).toBe('flat');
  });
});
