/** Read only explicit current selection, never remembered or guessed tokens. */
interface Roll20SelectionEngine {
  canvas?: {
    getActiveObjects?: () => unknown;
    getActiveObject?: () => unknown;
  };
  selected?: unknown;
}
function roll20SelectionEntries(engine: Roll20SelectionEngine | null | undefined): unknown[] {
  try {
    const canvas = engine?.canvas;
    if (typeof canvas?.getActiveObjects === 'function') {
      const entries = canvas.getActiveObjects();
      return Array.isArray(entries) ? entries : [];
    }
    const raw = typeof canvas?.getActiveObject === 'function'
      ? canvas.getActiveObject()
      : typeof engine?.selected === 'function' ? engine.selected() : engine?.selected;
    if (raw == null) return [];
    if (Array.isArray(raw)) return raw;
    const group = raw as { getObjects?: () => unknown; models?: unknown; _objects?: unknown };
    if (typeof group.getObjects === 'function') {
      const entries = group.getObjects();
      return Array.isArray(entries) ? entries : [];
    }
    if (Array.isArray(group.models)) return group.models;
    if (Array.isArray(group._objects)) return group._objects;
    return [raw];
  } catch {
    return [];
  }
}
function roll20SingleSelection<T>(entries: unknown[], resolve: (entry: unknown) => T | null): T | null {
  return entries.length === 1 ? resolve(entries[0]) : null;
}
interface Roll20BarModel {
  get?: (key: string) => unknown;
  set?: (key: string, value: string) => unknown;
  save?: () => unknown;
}
function roll20WriteBarField(model: Roll20BarModel | null | undefined, field: string, value: string): boolean {
  if (!/^bar[123]_(?:link|value|max)$/.test(field) || typeof model?.get !== 'function' || typeof model.set !== 'function') return false;
  if (String(model.get(field) ?? '') === value) return false;
  model.set(field, value);
  return true;
}
/** Read canonical numeric bar values; do not turn missing or malformed data into HP. */
function roll20ReadBarInteger(model: Roll20BarModel | null | undefined, field: string): number {
  try {
    if (!/^bar[123]_(?:value|max)$/.test(field) || typeof model?.get !== 'function') return NaN;
    const raw = model.get(field);
    if (typeof raw !== 'number' && (typeof raw !== 'string' || !/^-?\d+$/.test(raw.trim()))) return NaN;
    const value = Number(raw);
    return Number.isSafeInteger(value) ? value : NaN;
  } catch {
    return NaN;
  }
}
