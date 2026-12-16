import {
  applyDashboardPreset,
  DASHBOARD_LAYOUT_STORAGE_KEY,
  DASHBOARD_PRESETS,
  DashboardLayoutStorage,
  DashboardPresetId,
  DashboardWidgetConfig,
  DashboardWidgetId,
  DEFAULT_DASHBOARD_LAYOUT,
  detectDashboardPreset,
  loadDashboardLayout,
  moveDashboardWidget,
  normalizeDashboardLayout,
  saveDashboardLayout,
  toggleDashboardWidget,
} from '../dashboard-layout';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

function createMemoryStorage(initial: Record<string, string> = {}): DashboardLayoutStorage & {
  store: Record<string, string>;
} {
  const store: Record<string, string> = { ...initial };
  return {
    store,
    async getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    async setItem(key: string, value: string) {
      store[key] = value;
    },
  };
}

describe('dashboard-layout', () => {
  describe('DEFAULT_DASHBOARD_LAYOUT and DASHBOARD_PRESETS', () => {
    it('defines all six dashboard widgets visible by default', () => {
      expect(DEFAULT_DASHBOARD_LAYOUT.map((w) => w.id)).toEqual([
        'netWorth',
        'cashFlow',
        'intelligence',
        'creditCards',
        'upcomingPayments',
        'goals',
      ]);
      expect(DEFAULT_DASHBOARD_LAYOUT.every((w) => w.visible)).toBe(true);
      expect(DEFAULT_DASHBOARD_LAYOUT.every((w) => w.label.length > 0 && w.description.length > 0)).toBe(true);
    });

    it('exposes the three Spanish presets Completo, Minimalista, and Enfoque Ahorro', () => {
      expect(DASHBOARD_PRESETS.map((p) => ({ id: p.id, label: p.label }))).toEqual([
        { id: 'complete', label: 'Completo' },
        { id: 'minimal', label: 'Minimalista' },
        { id: 'savings', label: 'Enfoque Ahorro' },
      ]);
    });
  });

  describe('applyDashboardPreset and detectDashboardPreset', () => {
    it('applies each preset and detects it back accurately', () => {
      const presetIds: DashboardPresetId[] = ['complete', 'minimal', 'savings'];

      presetIds.forEach((presetId) => {
        const applied = applyDashboardPreset(presetId);
        expect(applied).toHaveLength(DEFAULT_DASHBOARD_LAYOUT.length);
        expect(detectDashboardPreset(applied)).toBe(presetId);
      });
    });

    it('minimal preset keeps only netWorth, cashFlow, and upcomingPayments visible', () => {
      const minimal = applyDashboardPreset('minimal');
      const visibleIds = minimal.filter((w) => w.visible).map((w) => w.id);
      expect(visibleIds).toEqual(['netWorth', 'cashFlow', 'upcomingPayments']);
    });

    it('savings preset puts goals first and highlights savings-oriented modules', () => {
      const savings = applyDashboardPreset('savings');
      expect(savings[0].id).toBe('goals');
      expect(savings[0].visible).toBe(true);
      const visibleIds = savings.filter((w) => w.visible).map((w) => w.id);
      expect(visibleIds).toEqual(['goals', 'netWorth', 'cashFlow', 'intelligence']);
    });

    it('returns null from detectDashboardPreset when user customizes layout', () => {
      const custom = toggleDashboardWidget(applyDashboardPreset('complete'), 'creditCards');
      expect(detectDashboardPreset(custom)).toBeNull();
    });

    it('falls back to default layout for unknown runtime preset id', () => {
      const fallback = applyDashboardPreset('unknown-preset' as DashboardPresetId);
      expect(fallback).toEqual(DEFAULT_DASHBOARD_LAYOUT);
    });
  });

  describe('toggleDashboardWidget', () => {
    it('toggles widget visibility without mutating the original array', () => {
      const initial = applyDashboardPreset('complete');
      const toggled = toggleDashboardWidget(initial, 'intelligence');

      expect(initial.find((w) => w.id === 'intelligence')?.visible).toBe(true);
      expect(toggled.find((w) => w.id === 'intelligence')?.visible).toBe(false);

      const toggledBack = toggleDashboardWidget(toggled, 'intelligence');
      expect(toggledBack.find((w) => w.id === 'intelligence')?.visible).toBe(true);
    });
  });

  describe('moveDashboardWidget', () => {
    it('moves a widget up and down without mutating the input layout', () => {
      const initial = applyDashboardPreset('complete');
      const movedUp = moveDashboardWidget(initial, 'creditCards', 'up');

      expect(initial.map((w) => w.id)).toEqual([
        'netWorth',
        'cashFlow',
        'intelligence',
        'creditCards',
        'upcomingPayments',
        'goals',
      ]);
      expect(movedUp.map((w) => w.id)).toEqual([
        'netWorth',
        'cashFlow',
        'creditCards',
        'intelligence',
        'upcomingPayments',
        'goals',
      ]);

      const movedDown = moveDashboardWidget(movedUp, 'creditCards', 'down');
      expect(movedDown.map((w) => w.id)).toEqual(initial.map((w) => w.id));
    });

    it('keeps order unchanged when moving first item up or last item down', () => {
      const initial = applyDashboardPreset('complete');
      const firstId = initial[0].id;
      const lastId = initial[initial.length - 1].id;

      expect(moveDashboardWidget(initial, firstId, 'up').map((w) => w.id)).toEqual(
        initial.map((w) => w.id),
      );
      expect(moveDashboardWidget(initial, lastId, 'down').map((w) => w.id)).toEqual(
        initial.map((w) => w.id),
      );
    });

    it('returns unchanged order when moving an unknown widget id', () => {
      const initial = applyDashboardPreset('complete');
      const result = moveDashboardWidget(initial, 'nonexistent' as DashboardWidgetId, 'up');
      expect(result.map((w) => w.id)).toEqual(initial.map((w) => w.id));
    });
  });

  describe('normalizeDashboardLayout', () => {
    it('merges newly added widgets at the end while preserving saved order and visibility', () => {
      const partialSaved = [
        { id: 'goals', visible: true },
        { id: 'netWorth', visible: false },
      ];

      const normalized = normalizeDashboardLayout(partialSaved);
      expect(normalized.map((w) => w.id)).toEqual([
        'goals',
        'netWorth',
        'cashFlow',
        'intelligence',
        'creditCards',
        'upcomingPayments',
      ]);
      expect(normalized[0].visible).toBe(true);
      expect(normalized[1].visible).toBe(false);
      expect(normalized.slice(2).every((w) => w.visible)).toBe(true);
    });

    it('deduplicates repeated entries, strips unknown IDs, and restores canonical copy', () => {
      const messy = [
        {
          id: 'cashFlow',
          visible: false,
          label: 'Stale Label',
          description: 'Old description',
        },
        { id: 'cashFlow', visible: true },
        { id: 'legacyWidget', visible: true },
        null,
        'bad-entry',
        { id: 'netWorth', visible: 'not-a-boolean' },
      ];

      const normalized = normalizeDashboardLayout(messy);
      expect(normalized).toHaveLength(DEFAULT_DASHBOARD_LAYOUT.length);
      expect(normalized[0]).toEqual({
        ...DEFAULT_DASHBOARD_LAYOUT.find((w) => w.id === 'cashFlow'),
        visible: false,
      });
      expect(normalized[1]).toEqual({
        ...DEFAULT_DASHBOARD_LAYOUT.find((w) => w.id === 'netWorth'),
        visible: true,
      });
    });

    it('handles corrupt JSON strings and non-array inputs gracefully', () => {
      expect(normalizeDashboardLayout('{corrupt json')).toEqual(DEFAULT_DASHBOARD_LAYOUT);
      expect(normalizeDashboardLayout('')).toEqual(DEFAULT_DASHBOARD_LAYOUT);
      expect(normalizeDashboardLayout(null)).toEqual(DEFAULT_DASHBOARD_LAYOUT);
      expect(normalizeDashboardLayout(undefined)).toEqual(DEFAULT_DASHBOARD_LAYOUT);
      expect(normalizeDashboardLayout({ id: 'netWorth' })).toEqual(DEFAULT_DASHBOARD_LAYOUT);
    });

    it('parses valid JSON strings directly', () => {
      const raw = JSON.stringify([
        { id: 'upcomingPayments', visible: true },
        { id: 'netWorth', visible: false },
      ]);
      const normalized = normalizeDashboardLayout(raw);
      expect(normalized[0].id).toBe('upcomingPayments');
      expect(normalized[1].id).toBe('netWorth');
      expect(normalized[1].visible).toBe(false);
    });
  });

  describe('loadDashboardLayout and saveDashboardLayout', () => {
    it('returns default layout when storage is empty', async () => {
      const storage = createMemoryStorage();
      const loaded = await loadDashboardLayout(storage);
      expect(loaded).toEqual(DEFAULT_DASHBOARD_LAYOUT);
    });

    it('saves and reloads a custom layout round-trip', async () => {
      const storage = createMemoryStorage();
      let custom: DashboardWidgetConfig[] = applyDashboardPreset('savings');
      custom = moveDashboardWidget(custom, 'creditCards', 'up');
      custom = toggleDashboardWidget(custom, 'creditCards');

      const saved = await saveDashboardLayout(custom, storage);
      expect(storage.store[DASHBOARD_LAYOUT_STORAGE_KEY]).toBeDefined();

      const reloaded = await loadDashboardLayout(storage);
      expect(reloaded).toEqual(saved);
      expect(reloaded.find((w) => w.id === 'creditCards')?.visible).toBe(true);
    });

    it('recovers gracefully from corrupt JSON in storage', async () => {
      const storage = createMemoryStorage({
        [DASHBOARD_LAYOUT_STORAGE_KEY]: '<<<invalid-json>>>',
      });
      const loaded = await loadDashboardLayout(storage);
      expect(loaded).toEqual(DEFAULT_DASHBOARD_LAYOUT);
    });

    it('recovers gracefully when storage.getItem rejects', async () => {
      const failingStorage: DashboardLayoutStorage = {
        getItem: jest.fn(async () => {
          throw new Error('Disk error');
        }),
        setItem: jest.fn(async () => undefined),
      };
      const loaded = await loadDashboardLayout(failingStorage);
      expect(loaded).toEqual(DEFAULT_DASHBOARD_LAYOUT);
    });
  });
});
