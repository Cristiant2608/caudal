import {
  parseWidgetRegistryFromDescription,
  serializeWidgetRegistry,
  validateAiWidget,
} from '../ai-widgets';

describe('ai-widgets declarative schema', () => {
  test('validates safe declarative widget specs and rejects malformed or invalid kinds', () => {
    const valid = validateAiWidget({
      id: 'w-groceries',
      title: 'Mercado y Comida',
      kind: 'category_bars',
      categoryFilter: ['COMIDA', 'COMIDA FUERA DE CASA'],
      accentColor: '#10B981',
      version: 2,
    });
    expect(valid).not.toBeNull();
    expect(valid?.title).toBe('Mercado y Comida');
    expect(valid?.version).toBe(2);

    expect(validateAiWidget({ id: 'bad', title: 'X', kind: 'eval_js' })).toBeNull();
    expect(validateAiWidget({ title: 'No ID', kind: 'kpi' })).toBeNull();
  });

  test('round-trips widget registry cleanly through Firefly tag description JSON', () => {
    const raw = serializeWidgetRegistry({
      schemaVersion: 1,
      widgets: [
        {
          id: 'kpi-free',
          title: 'Efectivo Libre',
          kind: 'kpi',
          metric: 'free_cashflow',
          version: 1,
          updatedAt: '2026-12-02T10:00:00Z',
        },
      ],
    });
    const parsed = parseWidgetRegistryFromDescription(raw);
    expect(parsed.widgets).toHaveLength(1);
    expect(parsed.widgets[0].metric).toBe('free_cashflow');

    expect(parseWidgetRegistryFromDescription('corrupted { json')).toEqual({
      schemaVersion: 1,
      widgets: [],
    });
  });
});
