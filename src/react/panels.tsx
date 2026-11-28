import { Fragment, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { PanelModel, SpellFlags } from './models';
import { SettingsPanel } from './settings';

type Model<K extends PanelModel['kind']> = Extract<PanelModel, {kind: K}>;

function Panel({ label, className = '', children }: {label: string; className?: string; children: ReactNode}) {
  return <section className={'tm-hud-wrap' + (className ? ' ' + className : '')} aria-label={label}>{children}</section>;
}
function Split({label, left, right}: {label: string; left: ReactNode; right: ReactNode}) {
  return <Panel label={label} className="tm-hud-wrap-split"><div className="tm-hud-split-left">{left}</div><div className="tm-hud-split-right">{right}</div></Panel>;
}
function Empty({children}: {children: ReactNode}) { return <div className="tm-mod-empty">{children}</div>; }
function Description({value}: {value: string}) {
  const lines = String(value || '').replace(/\r/g,'').trim().split('\n');
  if (lines.length === 1 && !lines[0]) return <span className="tm-detail-empty">Aucune description.</span>;
  return <>{lines.map((line,i) => <Fragment key={i}>{i > 0 && <br/>}{line}</Fragment>)}</>;
}
// Uncontrolled DOM controls retain compatibility with the native delegated
// controller. Sync the property at each committed model, not via a second action.
function checkRef(checked: boolean) { return (element: HTMLInputElement | null) => { if (element && element.checked !== checked) element.checked = checked; }; }
function valueRef(value: string) { return (element: HTMLInputElement | null) => { if (element && element.value !== value) element.value = value; }; }

function CommandsPanel({rows}: Model<'commands'>) {
  return <>{rows.map((row,i) => <div className="tm-row" key={i}>{row.map(cmd => <div className="tm-cell" key={cmd.cmd}><button type="button" className="tm-core-btn" data-cmd={cmd.cmd} data-label={cmd.label} aria-label={cmd.label}><img src={cmd.image} alt="" draggable={false}/></button></div>)}</div>)}</>;
}
function CombatPanel({actions}: Model<'combat'>) {
  return <>{actions.length ? actions.map(action => <div className="tm-row" key={action.sheetAction}><div className="tm-cell tm-cell-wide"><button type="button" className="combat-action" data-sheet-action={action.sheetAction} data-label={'Arme : '+action.label} aria-label={action.label} title={action.label}>{action.label}</button></div></div>) : <div className="tm-row"><div className="tm-cell tm-cell-wide"><div className="tm-empty-combat" data-label="Aucune attaque détectée">Aucune attaque détectée</div></div></div>}</>;
}
function ResourcesPanel({items}: Model<'resource'>) {
  return <div className="tm-mods-wrap"><div className="tm-mod-cat"><div className="tm-mod-title">Ressources</div>{items.length ? items.map(item => {
    const quantity = item.max !== '--' ? item.value + '/' + item.max : item.value;
    const nameClass = 'tm-resource-name' + (item.resetType === 'long' ? ' is-long' : item.resetType === 'short' ? ' is-short' : '');
    return <div className="tm-resource-item" key={item.key} data-label={item.label+' : '+quantity}>
      <span className={nameClass}>{item.label}</span><span className="tm-resource-qty">{quantity}</span>
      {[1,-1].map(delta => <button key={delta} type="button" className="tm-resource-step" data-resource-attr={item.valueAttr} data-resource-max={item.maxAttr || ''} data-resource-delta={delta} data-label={(delta > 0 ? '+1 ' : '-1 ')+item.label}>{delta > 0 ? '+' : '-'}</button>)}
    </div>;
  }) : <Empty>Aucune ressource détectée</Empty>}</div></div>;
}
function CurrencyPanel({items,total}: Model<'currency'>) {
  return <div className="tm-mods-wrap"><div className="tm-mod-cat tm-currency-cat"><div className="tm-mod-title">Argent</div><div className="tm-currency-grid">
    {items.map(item => <label key={item.key} className="tm-currency-row" data-label={'Argent '+item.label}><span className="tm-currency-code">{item.label}</span><input className="tm-currency-input" data-currency-key={item.key} data-currency-attr={item.writeAttr} defaultValue={String(item.value)} ref={valueRef(String(item.value))} inputMode="numeric" autoComplete="off" spellCheck={false}/></label>)}
    </div><div className="tm-currency-total">Total PO : {total}</div></div></div>;
}
function CharactersPanel({total,query,activeName,activeType,items}: Model<'characters'>) {
  if (!total) return <Panel label="Fiches" className="tm-char-picker-wrap"><div className="tm-detail-empty">Aucune fiche disponible.</div></Panel>;
  return <Panel label="Fiches" className="tm-char-picker-wrap">
    <div className="tm-char-active">Fiche active : <span className="tm-char-active-name">{activeName}</span> <span className={'tm-sheet-type-badge '+activeType.className}>{activeType.label}</span></div>
    <div className="tm-char-search"><input type="text" className="tm-char-search-input" data-char-filter="1" defaultValue={query} ref={valueRef(query)} placeholder="Rechercher une fiche..." autoComplete="off" spellCheck={false} data-label="Recherche partielle de fiche"/>
      {query && <button type="button" className="tm-char-search-clear" data-char-filter-clear="1" data-label="Effacer la recherche">✕</button>}
    </div><div className="tm-char-search-meta">{items.length}/{total} fiches</div><div className="tm-char-list">
    {items.length ? items.map(item => <button type="button" key={item.id} className={'tm-list-item tm-char-item '+(item.active?'is-active':'')} data-char-select={item.id} data-label={'Choisir la fiche '+item.name}><span className="tm-char-item-namewrap"><span className="tm-char-item-name">{item.index+1}. {item.name}</span><span className={'tm-sheet-type-badge '+item.className}>{item.label}</span></span>{item.active && <span className="tm-char-item-badge">ACTIF</span>}</button>) : <Empty>Aucune fiche trouvée{query ? ' pour "'+query+'"' : ''}.</Empty>}
    </div>
  </Panel>;
}
function EquipmentPanel({groups,selected}: Model<'equipment'>) {
  if (!groups.length) return <Panel label="Équipement"><div className="tm-mod-title">Équipement</div><Empty>Aucun item détecté</Empty></Panel>;
  return <Split label="Équipement" left={<><div className="tm-mod-title">Équipement</div><div className="tm-fold-block tm-fold-up"><div className="tm-fold-toggle tm-equip-static-toggle">Catégories</div><div className="tm-fold-list tm-equip-cat-list">{groups.map(group => <button key={group.category} type="button" className={'tm-fold-toggle tm-equip-category-btn'+(selected?.category===group.category?' is-active':'')} data-equip-category={group.category} data-label={'Catégorie : '+group.category+' ('+group.items.length+')'}>{group.category} ({group.items.length})</button>)}</div></div></>} right={<div className="tm-detail-panel tm-equip-detail-panel"><div className="tm-detail-title">{selected?.category || 'Aucune catégorie'}</div><div className="tm-fold-list tm-equip-detail-list">{selected?.items.length ? selected.items.map(item => <label key={item.key} className="tm-equip-item" data-label={'Objet : '+item.name}><input type="checkbox" data-equip-attr={item.equipAttr} defaultChecked={item.equipped} ref={checkRef(item.equipped)}/><span className="tm-equip-name">{item.name}</span></label>) : <Empty>Aucun item dans cette catégorie</Empty>}</div></div>}/>;
}
function ModifiersPanel({categories}: Model<'modifiers'>) {
  return <div className="tm-mods-wrap">{categories.map(cat => <div className="tm-mod-cat" key={cat.key}><div className="tm-mod-title">{cat.title}</div>{cat.items.length ? cat.items.map(item => <label key={item.activeAttrName} className="tm-mod-item" data-label={cat.title+' : '+item.label} title={item.label+(item.value?' ('+item.value+')':'')}><input type="checkbox" data-mod-attr={item.activeAttrName} data-mod-master={item.masterFlag||''} data-mod-section={item.section||''} data-mod-rowid={item.rowId||''} data-mod-field={item.activeField||''} data-mod-key={item.key||''} defaultChecked={item.active} ref={checkRef(item.active)}/><span className="tm-mod-name">{item.label}</span><span className="tm-mod-value">{item.value}</span></label>) : <Empty>Aucun modificateur</Empty>}</div>)}</div>;
}
function TraitsPanel({groups,selected}: Model<'traits'>) {
  if (!groups.length) return <Panel label="Capacités"><div className="tm-mod-title">Capacités</div><Empty>Aucune capacité détectée</Empty></Panel>;
  return <Split label="Capacités" left={<><div className="tm-mod-title">Capacités</div>{groups.map(group => <div className={'tm-fold-block '+group.className} key={group.source}>
    <button type="button" className={'tm-fold-toggle tm-trait-source-toggle '+group.className+' '+(group.open?'is-open':'is-closed')} data-trait-source={group.source} aria-expanded={group.open} data-label={'Source : '+group.source}><span className="tm-fold-title tm-trait-source-title">{group.source}</span><span className="tm-fold-chevron" aria-hidden="true">{group.open?'-':'+'}</span></button>
    {group.open && <div className="tm-fold-list">{group.items.map(item => <button type="button" key={item.key} className={'tm-list-item '+group.className+' '+(selected?.key===item.key?'is-active':'')} data-trait-item={item.key} data-label={item.summary?item.name+' : '+item.summary:'Capacité : '+item.name}>{item.name}</button>)}</div>}
    </div>)}</>} right={<div className="tm-detail-panel"><div className="tm-detail-title">{selected?.name || 'Aucune capacité sélectionnée'}</div>{selected && <button type="button" className="tm-detail-chat" data-trait-rowid={selected.rowId} data-trait-section={selected.section||'repeating_traits'} data-trait-rollaction={selected.rollAction||''} data-trait-name={selected.name} data-trait-rollattr={selected.rollAttr||''} data-label={'Envoyer '+selected.name+' dans le chat'}>Envoyer au chat</button>}<div className="tm-detail-body">{selected?<Description value={selected.description}/>:<span className="tm-detail-empty">Clique sur une capacité pour afficher sa description.</span>}</div></div>}/>;
}
const badgeLabels = {v:'Composante verbale',s:'Composante somatique',m:'Composante matérielle',c:'Concentration',r:'Rituel'} as const;
function Badges({flags,keys}: {flags: SpellFlags; keys: (keyof SpellFlags)[]}) {
  const shown=keys.filter(key=>flags[key]);
  return shown.length?<span className="tm-spell-badges">{shown.map(key=><span key={key} className={'tm-spell-badge tm-spell-badge-'+key} data-label={badgeLabels[key]}>{key.toUpperCase()}</span>)}</span>:null;
}
function SpellsPanel({levels,selected,hasMemorized,filterMemOnly}: Model<'spells'>) {
  if (!levels.length) return <Panel label="Sorts"><div className="tm-mod-title">Sorts</div><Empty>Aucun sort détecté</Empty></Panel>;
  return <Split label="Sorts" left={<><div className="tm-mod-title">Sorts</div>{hasMemorized&&<button type="button" className="tm-spell-filter-toggle" data-spell-toggle-all="1" data-label="Filtre de sorts">{filterMemOnly?'Afficher tous les sorts':'Réduire aux mémorisés'}</button>}{levels.map(group=><div className="tm-fold-block" key={group.level}>
    <div className="tm-spell-level-head"><button type="button" className={'tm-fold-toggle tm-spell-level-toggle '+(group.open?'is-open':'is-closed')} data-spell-level={group.level} aria-expanded={group.open} data-label={'Niveau '+group.level}><span className="tm-fold-title">Niv {group.level}</span><span className="tm-fold-chevron" aria-hidden="true">{group.open?'-':'+'}</span></button>
    {group.slots&&<div className="tm-spell-slot-wrap"><span className={'tm-spell-slot-count '+(group.slots.remaining<=0?'is-empty':'')}>{group.slots.remaining}/{group.slots.max}</span><button type="button" className="tm-spell-slot-use" data-spell-slot-use={group.level} data-label={'Utiliser 1 emplacement de niveau '+group.level}>-</button></div>}</div>
    {group.open&&<div className="tm-fold-list">{group.items.map(spell=>{const tooltip=spell.summary?spell.name+' : '+spell.summary:'Sort : '+spell.name;return <div key={spell.key} className={'tm-spell-row '+(spell.memorized?'is-memorized':'')} data-label={tooltip}><input className="tm-spell-mem" type="checkbox" data-spell-mem-rowid={spell.rowId} data-spell-mem-attr={spell.preparedAttr||''} data-spell-cantrip={spell.level===0?'1':undefined} disabled={spell.level===0} defaultChecked={spell.memorized} ref={checkRef(spell.memorized)}/><button type="button" className={'tm-list-item tm-spell-item '+(selected?.key===spell.key?'is-active':'')+' '+(spell.memorized?'is-memorized':'is-unmemorized')} data-spell-item={spell.key} data-spell-rowid={spell.rowId} data-spell-section={spell.section} data-spell-rollattr={spell.rollAttr} data-label={tooltip}><span className="tm-spell-item-name">{spell.name}</span><Badges flags={spell.componentFlags} keys={['c','r']}/></button></div>;})}</div>}
  </div>)}</>} right={<div className="tm-detail-panel"><div className="tm-detail-head"><div className="tm-detail-title">{selected?.name||'Détail'}</div>{selected&&<Badges flags={selected.componentFlags} keys={['v','s','m','r']}/>}</div>
    {selected&&<><button type="button" className="tm-detail-chat" data-spell-output-rowid={selected.rowId} data-spell-output-section={selected.section} data-spell-output-name={selected.name} data-label={'Envoyer '+selected.name+' dans le chat'}>Envoyer au chat</button><div className="tm-spell-meta">{[['Incantation',selected.castingTime],['Portée',selected.range],['Cible',selected.target],['Composante',selected.material],['Durée',selected.duration]].map(([label,value])=><div key={label}><span className="tm-spell-key">{label} :</span> {value||'—'}</div>)}</div></>}
    <div className="tm-detail-body">{selected?<Description value={selected.description}/>:<span className="tm-detail-empty">Aucun sort.</span>}</div></div>}/>;
}
function PanelView({model}: {model: PanelModel}) {
  switch(model.kind) {
    case 'settings': return <SettingsPanel/>;
    case 'commands': return <CommandsPanel {...model}/>;
    case 'combat': return <CombatPanel {...model}/>;
    case 'resource': return <ResourcesPanel {...model}/>;
    case 'currency': return <CurrencyPanel {...model}/>;
    case 'characters': return <CharactersPanel {...model}/>;
    case 'equipment': return <EquipmentPanel {...model}/>;
    case 'modifiers': return <ModifiersPanel {...model}/>;
    case 'traits': return <TraitsPanel {...model}/>;
    case 'spells': return <SpellsPanel {...model}/>;
  }
}
const roots = new WeakMap<HTMLElement, {root: Root; signature: string}>();
export function renderPanel(element: HTMLElement, section: string, model: PanelModel, force = false): boolean {
  const signature = JSON.stringify(model);
  let entry = roots.get(element);
  if (!entry) {
    entry = {root:createRoot(element),signature:''};
    roots.set(element,entry);
  } else if (!force && entry.signature === signature) return false;
  const reactRoot = entry.root;
  element.dataset.hudReact = section;
  flushSync(()=>reactRoot.render(<PanelView model={model}/>));
  entry.signature = signature;
  return true;
}
export function unmountPanel(element: HTMLElement): void {
  const entry=roots.get(element);
  if (!entry) return;
  roots.delete(element);
  entry.root.unmount();
  delete element.dataset.hudReact;
}

export { mountToolbar, updateToolbar, unmountToolbar } from './toolbar';
