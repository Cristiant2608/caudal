import AsyncStorage from '@react-native-async-storage/async-storage';

export type DashboardWidgetId =
  | 'netWorth'
  | 'cashFlow'
  | 'intelligence'
  | 'creditCards'
  | 'upcomingPayments'
  | 'goals';

export interface DashboardWidgetConfig {
  id: DashboardWidgetId;
  visible: boolean;
  label: string;
  description: string;
}

export type DashboardPresetId = 'complete' | 'minimal' | 'savings';

export interface DashboardPreset {
  id: DashboardPresetId;
  label: string;
  description: string;
  order: DashboardWidgetId[];
  visibleIds: DashboardWidgetId[];
}

export interface DashboardLayoutStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
}

export const DASHBOARD_LAYOUT_STORAGE_KEY = '@caudal_dashboard_layout_v1';

export const DEFAULT_DASHBOARD_LAYOUT: readonly DashboardWidgetConfig[] = [
  {
    id: 'netWorth',
    visible: true,
    label: 'Patrimonio Neto',
    description: 'Balance consolidado de activos y pasivos',
  },
  {
    id: 'cashFlow',
    visible: true,
    label: 'Flujo de Caja',
    description: 'Ingresos, gastos y balance neto del periodo',
  },
  {
    id: 'intelligence',
    visible: true,
    label: 'Inteligencia Financiera',
    description: 'Alertas, anomalías y tendencias de gasto',
  },
  {
    id: 'creditCards',
    visible: true,
    label: 'Tarjetas de Crédito',
    description: 'Cupo utilizado, deuda y fechas de corte',
  },
  {
    id: 'upcomingPayments',
    visible: true,
    label: 'Próximos Pagos',
    description: 'Facturas recurrentes y vencimientos cercanos',
  },
  {
    id: 'goals',
    visible: true,
    label: 'Metas de Ahorro',
    description: 'Progreso de objetivos y alcancías activas',
  },
];

const DEFAULT_WIDGET_MAP: ReadonlyMap<DashboardWidgetId, DashboardWidgetConfig> = new Map(
  DEFAULT_DASHBOARD_LAYOUT.map((widget) => [widget.id, widget]),
);

function cloneDefaultLayout(): DashboardWidgetConfig[] {
  return DEFAULT_DASHBOARD_LAYOUT.map((widget) => ({ ...widget }));
}

function isDashboardWidgetId(value: unknown): value is DashboardWidgetId {
  return typeof value === 'string' && DEFAULT_WIDGET_MAP.has(value as DashboardWidgetId);
}

export const DASHBOARD_PRESETS: readonly DashboardPreset[] = [
  {
    id: 'complete',
    label: 'Completo',
    description: 'Muestra todos los módulos del panel principal',
    order: ['netWorth', 'cashFlow', 'intelligence', 'creditCards', 'upcomingPayments', 'goals'],
    visibleIds: ['netWorth', 'cashFlow', 'intelligence', 'creditCards', 'upcomingPayments', 'goals'],
  },
  {
    id: 'minimal',
    label: 'Minimalista',
    description: 'Solo patrimonio, flujo de caja y próximos pagos',
    order: ['netWorth', 'cashFlow', 'upcomingPayments', 'intelligence', 'creditCards', 'goals'],
    visibleIds: ['netWorth', 'cashFlow', 'upcomingPayments'],
  },
  {
    id: 'savings',
    label: 'Enfoque Ahorro',
    description: 'Prioriza metas de ahorro, patrimonio y flujo mensual',
    order: ['goals', 'netWorth', 'cashFlow', 'intelligence', 'upcomingPayments', 'creditCards'],
    visibleIds: ['goals', 'netWorth', 'cashFlow', 'intelligence'],
  },
];

export function normalizeDashboardLayout(saved: unknown): DashboardWidgetConfig[] {
  let parsed: unknown = saved;

  if (typeof saved === 'string') {
    const trimmed = saved.trim();
    if (!trimmed) {
      return cloneDefaultLayout();
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return cloneDefaultLayout();
    }
  }

  if (!Array.isArray(parsed)) {
    return cloneDefaultLayout();
  }

  const seen = new Set<DashboardWidgetId>();
  const normalized: DashboardWidgetConfig[] = [];

  parsed.forEach((entry) => {
    if (!entry || typeof entry !== 'object') {
      return;
    }

    const candidate = entry as { id?: unknown; visible?: unknown };
    if (!isDashboardWidgetId(candidate.id) || seen.has(candidate.id)) {
      return;
    }

    const base = DEFAULT_WIDGET_MAP.get(candidate.id);
    if (!base) {
      return;
    }

    seen.add(candidate.id);
    normalized.push({
      ...base,
      visible: typeof candidate.visible === 'boolean' ? candidate.visible : base.visible,
    });
  });

  DEFAULT_DASHBOARD_LAYOUT.forEach((base) => {
    if (!seen.has(base.id)) {
      normalized.push({ ...base });
    }
  });

  return normalized;
}

export function applyDashboardPreset(presetId: DashboardPresetId): DashboardWidgetConfig[] {
  const preset = DASHBOARD_PRESETS.find((item) => item.id === presetId);
  if (!preset) {
    return cloneDefaultLayout();
  }

  const visibleSet = new Set<DashboardWidgetId>(preset.visibleIds);
  const raw = preset.order.map((id) => ({
    id,
    visible: visibleSet.has(id),
  }));

  return normalizeDashboardLayout(raw);
}

export function detectDashboardPreset(layout: DashboardWidgetConfig[]): DashboardPresetId | null {
  const normalized = normalizeDashboardLayout(layout);

  const match = DASHBOARD_PRESETS.find((preset) => {
    const expected = applyDashboardPreset(preset.id);
    if (expected.length !== normalized.length) {
      return false;
    }
    return expected.every(
      (item, index) => normalized[index].id === item.id
        && normalized[index].visible === item.visible,
    );
  });

  return match ? match.id : null;
}

export function toggleDashboardWidget(
  layout: DashboardWidgetConfig[],
  id: DashboardWidgetId,
): DashboardWidgetConfig[] {
  const normalized = normalizeDashboardLayout(layout);
  return normalized.map((widget) => (
    widget.id === id
      ? { ...widget, visible: !widget.visible }
      : { ...widget }
  ));
}

export function moveDashboardWidget(
  layout: DashboardWidgetConfig[],
  id: DashboardWidgetId,
  direction: 'up' | 'down',
): DashboardWidgetConfig[] {
  const normalized = normalizeDashboardLayout(layout);
  const index = normalized.findIndex((widget) => widget.id === id);

  if (index === -1) {
    return normalized;
  }

  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= normalized.length) {
    return normalized;
  }

  const next = normalized.map((widget) => ({ ...widget }));
  const currentItem = next[index];
  next[index] = next[targetIndex];
  next[targetIndex] = currentItem;
  return next;
}

export async function loadDashboardLayout(
  storage: DashboardLayoutStorage = AsyncStorage,
): Promise<DashboardWidgetConfig[]> {
  try {
    const raw = await storage.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
    if (raw === null || raw === undefined) {
      return cloneDefaultLayout();
    }
    return normalizeDashboardLayout(raw);
  } catch {
    return cloneDefaultLayout();
  }
}

export async function saveDashboardLayout(
  layout: DashboardWidgetConfig[],
  storage: DashboardLayoutStorage = AsyncStorage,
): Promise<DashboardWidgetConfig[]> {
  const normalized = normalizeDashboardLayout(layout);
  const serialized = JSON.stringify(
    normalized.map(({ id, visible }) => ({ id, visible })),
  );
  await storage.setItem(DASHBOARD_LAYOUT_STORAGE_KEY, serialized);
  return normalized;
}
