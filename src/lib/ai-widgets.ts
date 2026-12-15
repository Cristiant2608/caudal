export type AiWidgetKind = 'kpi' | 'category_bars' | 'budget_watch' | 'custom_note';

export interface AiWidgetConfig {
  id: string;
  title: string;
  subtitle?: string;
  kind: AiWidgetKind;
  accentColor?: string;
  // Filter/query metadata interpreted safely without eval
  categoryFilter?: string[];
  budgetFilter?: string[];
  metric?: 'net_worth' | 'savings_rate' | 'free_cashflow' | 'total_spent' | 'total_earned';
  noteText?: string;
  limit?: number;
  version: number;
  updatedAt: string;
  previousVersions?: Array<Omit<AiWidgetConfig, 'previousVersions'>>;
}

export interface AiWidgetRegistry {
  schemaVersion: number;
  widgets: AiWidgetConfig[];
}

export const AI_WIDGETS_TAG_NAME = 'caudal-ai-widgets';

const ALLOWED_KINDS: AiWidgetKind[] = ['kpi', 'category_bars', 'budget_watch', 'custom_note'];

export function validateAiWidget(raw: unknown): AiWidgetConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 80) : '';
  const kind = ALLOWED_KINDS.includes(obj.kind as AiWidgetKind) ? (obj.kind as AiWidgetKind) : null;

  if (!id || !title || !kind) return null;

  return {
    id,
    title,
    subtitle: typeof obj.subtitle === 'string' ? obj.subtitle.slice(0, 120) : undefined,
    kind,
    accentColor: typeof obj.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(obj.accentColor)
      ? obj.accentColor
      : undefined,
    categoryFilter: Array.isArray(obj.categoryFilter)
      ? obj.categoryFilter.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : undefined,
    budgetFilter: Array.isArray(obj.budgetFilter)
      ? obj.budgetFilter.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : undefined,
    metric: typeof obj.metric === 'string'
      ? (obj.metric as AiWidgetConfig['metric'])
      : undefined,
    noteText: typeof obj.noteText === 'string' ? obj.noteText.slice(0, 400) : undefined,
    limit: typeof obj.limit === 'number' ? Math.max(1, Math.min(10, Math.round(obj.limit))) : undefined,
    version: typeof obj.version === 'number' && obj.version >= 1 ? Math.round(obj.version) : 1,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
    previousVersions: Array.isArray(obj.previousVersions)
      ? (obj.previousVersions as Array<Omit<AiWidgetConfig, 'previousVersions'>>).slice(-10)
      : undefined,
  };
}

export function parseWidgetRegistryFromDescription(description?: string | null): AiWidgetRegistry {
  if (!description || typeof description !== 'string') {
    return { schemaVersion: 1, widgets: [] };
  }
  try {
    const parsed = JSON.parse(description);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.widgets)) {
      return { schemaVersion: 1, widgets: [] };
    }
    const validWidgets = parsed.widgets
      .map(validateAiWidget)
      .filter((w): w is AiWidgetConfig => w !== null);
    return {
      schemaVersion: 1,
      widgets: validWidgets,
    };
  } catch {
    return { schemaVersion: 1, widgets: [] };
  }
}

export function serializeWidgetRegistry(registry: AiWidgetRegistry): string {
  return JSON.stringify({
    schemaVersion: 1,
    widgets: (registry.widgets || []).slice(0, 20),
  });
}
