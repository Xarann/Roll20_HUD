/** View state is separate from the Roll20 domain/controller. */
export type VitalKey = 'max'|'current'|'temp'|'ca'|'dv';
export interface ToolbarState {
  mj: boolean; tokenLabel: string; characterLabel: string; modsLabel: string;
  syncStatus: 'sync'|'ok'|'warn'; syncReason: string;
  rollMode: 'advantage'|'normal'|'disadvantage';
  openSection: string|null;
  hp: Record<VitalKey,string>;
  easterEgg: boolean;
}
export function initialToolbarState(): ToolbarState {
  return {mj:false,tokenLabel:'',characterLabel:'Fiches',modsLabel:'Modificateurs Globaux',
    syncStatus:'sync',syncReason:'Initialisation',rollMode:'normal',openSection:null,
    hp:{max:'--',current:'--',temp:'--',ca:'--',dv:'--'},easterEgg:false};
}
export function mergeToolbarState(previous: ToolbarState, patch: Partial<ToolbarState>): ToolbarState {
  const keys=Object.keys(patch) as (keyof ToolbarState)[];
  if(keys.every(key=>key==='hp' ? JSON.stringify(previous.hp)===JSON.stringify(patch.hp) : previous[key]===patch[key])) return previous;
  return {...previous,...patch};
}
