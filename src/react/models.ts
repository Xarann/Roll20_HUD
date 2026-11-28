/** Serializable view models. Roll20 models and workers never cross into React. */
export interface Command { cmd: string; label: string; image: string }
export interface Resource { key: string; label: string; value: string; max: string; valueAttr: string; maxAttr: string; resetType: string }
export interface Currency { key: string; label: string; value: number; writeAttr: string }
export interface Character { id: string; name: string; label: string; className: string; index: number; active: boolean }
export interface Trait { key: string; name: string; rowId: string; section: string; rollAction: string; rollAttr: string; description: string; summary: string }
export interface SpellFlags { v?: boolean; s?: boolean; m?: boolean; c?: boolean; r?: boolean }
export interface Spell extends Omit<Trait, 'rollAction'> { level: number; preparedAttr: string; memorized: boolean; castingTime: string; range: string; target: string; material: string; duration: string; componentFlags: SpellFlags }
export interface EquipItem { key: string; name: string; equipAttr: string; equipped: boolean }
export interface EquipGroup { category: string; items: EquipItem[] }
export interface Modifier { label: string; value: string; active: boolean; activeAttrName: string; masterFlag: string; section: string; rowId: string; activeField: string; key: string }

export type PanelModel =
  | { kind: 'settings' }
  | { kind: 'commands'; rows: Command[][] }
  | { kind: 'combat'; actions: { label: string; sheetAction: string }[] }
  | { kind: 'resource'; items: Resource[] }
  | { kind: 'currency'; items: Currency[]; total: string }
  | { kind: 'characters'; total: number; query: string; activeName: string; activeType: {label: string; className: string}; items: Character[] }
  | { kind: 'equipment'; groups: EquipGroup[]; selected: EquipGroup | null }
  | { kind: 'modifiers'; categories: {title: string; key: string; items: Modifier[]}[] }
  | { kind: 'traits'; groups: {source: string; className: string; open: boolean; items: Trait[]}[]; selected: Trait | null }
  | { kind: 'spells'; levels: {level: number; open: boolean; slots: {remaining: number; max: number} | null; items: Spell[]}[]; selected: Spell | null; hasMemorized: boolean; filterMemOnly: boolean };
