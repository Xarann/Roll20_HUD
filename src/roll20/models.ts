/** Boundary for Roll20's undocumented model objects. No DOM or UI state. */
interface Roll20Model {
  id?: unknown;
  is_gm?: unknown;
  get?: (key: string) => unknown;
  set?: (key: string, value: unknown) => unknown;
  save?: () => unknown;
  attribs?: Roll20Collection;
}
interface Roll20Collection {
  models?: unknown;
  create?: (data: { name: string; current: unknown }) => unknown;
}
interface Roll20Host {
  currentPlayer?: Roll20Model;
  is_gm?: unknown;
  Campaign?: { characters?: Roll20Collection };
}
function roll20Read(model: Roll20Model | null | undefined, key: string): unknown {
  try {
    return typeof model?.get === 'function' ? model.get(key) : undefined;
  } catch {
    return undefined;
  }
}
function roll20Models(collection: Roll20Collection | undefined): Roll20Model[] {
  return Array.isArray(collection?.models)
    ? collection.models.filter((model): model is Roll20Model => Boolean(model && typeof model === 'object' && typeof model.get === 'function'))
    : [];
}
function roll20PlayerId(host: Roll20Host): string {
  return String(host.currentPlayer?.id ?? '').trim();
}
function roll20IsGm(host: Roll20Host): boolean {
  const value = roll20Read(host.currentPlayer, 'is_gm') ?? host.currentPlayer?.is_gm ?? host.is_gm;
  return value === true || value === 1 || value === '1' || value === 'true';
}
function roll20CharacterId(model: Roll20Model | null | undefined): string {
  return String(model?.id || roll20Read(model, '_id') || '').trim();
}
function roll20AvailableCharacters(host: Roll20Host): Roll20Model[] {
  const chars = roll20Models(host.Campaign?.characters);
  if (roll20IsGm(host)) return chars;
  const playerId = roll20PlayerId(host);
  return chars.filter(char => {
    const controllers = String(roll20Read(char, 'controlledby') ?? '').split(',').map(value => value.trim());
    return controllers.includes('all') || Boolean(playerId && controllers.includes(playerId));
  });
}
function roll20FindAttribute(char: Roll20Model | null | undefined, name: string): Roll20Model | null {
  if (!name) return null;
  const models = roll20Models(char?.attribs);
  // A failed attribute lookup must not look like a missing attribute to a writer.
  const exact = models.find(attr => attr.get!('name') === name);
  return exact ?? models.find(attr => String(attr.get!('name') ?? '').toLowerCase() === name.toLowerCase()) ?? null;
}
function roll20WriteAttribute(char: Roll20Model | null | undefined, name: string, value: unknown): boolean {
  if (!char || !name) return false;
  const attr = roll20FindAttribute(char, name);
  if (attr) {
    // Do not suppress mutation errors or claim server acknowledgement.
    if (typeof attr.set !== 'function' || typeof attr.get !== 'function') return false;
    if (String(attr.get('current') ?? '') === String(value ?? '')) return false;
    attr.set('current', value);
    if (typeof attr.save === 'function') attr.save();
    return true;
  }
  if (typeof char.attribs?.create !== 'function') return false;
  char.attribs.create({ name, current: value });
  return true;
}
