import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { initialToolbarState, mergeToolbarState, type ToolbarState, type VitalKey } from './toolbar-state';

interface ToolbarModel { icons: Record<string,string>; labels: Record<string,string> }
interface ToolbarProps { model: ToolbarModel; state: ToolbarState }
function Icon({name,model}: {name:string;model:ToolbarModel}) { return <img src={model.icons[name]} alt="" draggable={false}/>; }
const eggLabels: Record<string,string> = {currency:"Enculé de Banquier ;)",combat:"A toi qui n'épargne personne",skill:"Pour le roi de l'optimisation burlesque",jds:"le gentil devant l'éternité"};
function PopupHost({section}:{section:string}) {return <div data-hud-popup-host={section} style={{display:'contents'}}/>;}
function Toggle({section,name,label,model,state,extra='',badge=false}: {section:string;name:string;label:string;model:ToolbarModel;state:ToolbarState;extra?:string;badge?:boolean}) {
  const disabled=state.mj&&['characters','currency','skill'].includes(section);
  const expanded=state.openSection===section;
  const actualLabel=section==='characters'?state.characterLabel:section==='mods'?state.modsLabel:label;
  return <div className="tm-toggle-anchor"><button type="button" className={'toggle'+(extra?' '+extra:'')+(disabled?' is-disabled':'')} data-sec={section} data-label={state.easterEgg&&eggLabels[section]?eggLabels[section]:actualLabel} aria-label={actualLabel} aria-expanded={expanded} aria-controls={expanded?'tm-popup-'+section:undefined} aria-disabled={disabled} data-toggle-disabled={disabled?'1':undefined}><Icon name={name} model={model}/>{badge&&<span className="tm-char-mode-badge" data-char-mode-badge="">{state.mj?'MJ':'PJ'}</span>}</button>{['characters','currency'].includes(section)&&<PopupHost section={section}/>}</div>;
}
function Command({cmd,model,state}: {cmd:string;model:ToolbarModel;state:ToolbarState}) {
  const label=model.labels[cmd]; const text=['dv','death','rest_long','rest_short'].includes(cmd);
  const cls='tm-core-btn'+(text?' txt':'')+(cmd==='rest_long'?' rest-btn rest-long':cmd==='rest_short'?' rest-btn rest-short':'');
  return <button type="button" className={cls} data-cmd={cmd} data-label={state.easterEgg&&cmd==='death'?"Mille et une facon de faire souffrir ses PJ)":label} aria-label={label}>{text?label:<Icon name={cmd} model={model}/>}</button>;
}
function Vital({kind,caption,label,aria,cmd,state}: {kind:VitalKey;caption:string;label:string;aria:string;cmd?:string;state:ToolbarState}) {
  const isHp=['max','current','temp'].includes(kind);
  return <button type="button" className={'hp-value'+(kind==='dv'?' dv-value':'')} data-hp-value={isHp?kind:undefined} data-vital-value={!isHp?kind:undefined} data-cmd={cmd} data-label={label+' : '+state.hp[kind]} aria-label={aria}><span className="hp-number">{state.hp[kind]}</span><span className="hp-caption">{caption}</span></button>;
}
function Adjust({target,delta,icon,label,aria,model}: {target:string;delta:number;icon:string;label:string;aria:string;model:ToolbarModel}) {
  return <button type="button" className={'hp-adjust hp-'+(delta>0?'plus':'minus')} data-hp-target={target} data-delta={delta} data-label={label} aria-label={aria}><Icon name={icon} model={model}/></button>;
}
function Toolbar({model,state}:ToolbarProps) {
  const syncLabel='HUD '+state.syncStatus.toUpperCase()+(state.syncReason?' : '+state.syncReason:'');
  return <div id="tm-bar" role="toolbar" aria-label="HUD Roll20" data-hud-react-toolbar="">
    <div id="tm-left-tools" role="group" aria-label="Fiche et réglages">
      <Toggle section="characters" name="Fiches" label="Fiches" extra="icon-only" badge model={model} state={state}/>
      <Toggle section="currency" name="coins" label="Bourse" extra="icon-only" model={model} state={state}/>
      <div className="tm-toggle-anchor"><button type="button" className={"toggle settings tm-sync-indicator tm-sync-"+state.syncStatus} data-sec="settings" data-sync-indicator="" data-sync-status={state.syncStatus} data-label={syncLabel} aria-label={syncLabel} aria-expanded={state.openSection==="settings"} aria-controls={state.openSection==="settings"?"tm-popup-settings":undefined}>⚙️</button><PopupHost section="settings"/></div>
    </div>
    <div id="tm-roll-hp-wrap">
      <div id="tm-selected-token-debug" data-selected-token-debug="" data-label={state.tokenLabel}>{state.tokenLabel}</div>
      <div id="tm-stats-grid" role="group" aria-label="Combat, points de vie et modes" data-label="Combat, points de vie et modes">
        <div className="tm-stats-col" data-col="1"><Vital kind="max" caption="Max" label="HP Max" aria="HP Max" state={state}/><Command cmd="initiative" model={model} state={state}/><Vital kind="ca" caption="CA" label="CA" aria="Classe d'armure" state={state}/></div>
        <div className="tm-stats-col" data-col="2"><Vital kind="current" caption="Current" label="HP Current" aria="HP actuels" state={state}/><Adjust target="current" delta={1} icon="Red_Heart_plus" label="+1 HP Current" aria="Ajouter 1 HP" model={model}/><Adjust target="current" delta={-1} icon="Red_Heart_minus" label="-1 HP Current" aria="Retirer 1 HP" model={model}/></div>
        <div className="tm-stats-col" data-col="3"><Vital kind="temp" caption="Temp" label="HP Temp" aria="HP temporaires" state={state}/><Adjust target="temp" delta={1} icon="Green_Heart_plus" label="+1 HP Temp" aria="Ajouter 1 HP temporaire" model={model}/><Adjust target="temp" delta={-1} icon="Green_Heart_minus" label="-1 HP Temp" aria="Retirer 1 HP temporaire" model={model}/></div>
        <div className="tm-stats-col" data-col="4"><Vital kind="dv" caption="DV" label="DV" aria="Dés de vie" cmd="dv" state={state}/><Adjust target="dv" delta={1} icon="Blue_Hearth_plus" label="+1 DV" aria="Ajouter 1 dé de vie" model={model}/><Adjust target="dv" delta={-1} icon="Blue_Hearth_minus" label="-1 DV" aria="Retirer 1 dé de vie" model={model}/></div>
        <div className="tm-stats-col" data-col="5">{['death','rest_long','rest_short'].map(cmd=><Command key={cmd} cmd={cmd} model={model} state={state}/>)}</div>
        <div className="tm-stats-col" data-col="6">{[['advantage','adv','Mode avantage'],['normal','normal','Mode normal'],['disadvantage','dis','Mode désavantage']].map(([mode,cls,label])=><button type="button" key={mode} className={'mode-btn mode-'+cls+(state.rollMode===mode?' active':'')+(state.mj?' is-disabled':'')} data-roll-mode={mode} data-label={label} aria-label={label} aria-pressed={state.rollMode===mode} aria-disabled={state.mj} data-btn-disabled={state.mj?'1':undefined}><Icon name={mode} model={model}/></button>)}</div>
      </div>
    </div>
    <div id="tm-right-big-wrap" role="group" aria-label="Actions de fiche">
      <div id="tm-left-col"><Toggle section="skill" name="Skills" label="Compétences" model={model} state={state}/><Toggle section="jds" name="Saves" label="Jet de Sauvegarde" model={model} state={state}/><Toggle section="attr" name="Attributs" label="Attribut" model={model} state={state}/></div>
      <div id="tm-mid-col"><Toggle section="resource" name="Ressources" label="Ressources" model={model} state={state}/><Toggle section="traits" name="Capacity" label="Capacité et dons Raciaux" model={model} state={state}/><Toggle section="equipment" name="Equipements" label="Equipement" model={model} state={state}/></div>
      <div id="tm-extra-col"><Toggle section="combat" name="Fight" label="Combats" model={model} state={state}/><Toggle section="spells" name="Spells" label="Sorts" model={model} state={state}/><Toggle section="mods" name="Mods" label="Modificateurs Globaux" model={model} state={state}/></div>
    </div>
    <div id="tm-popup-zone" data-label="Zone accordéon"/>
  </div>;
}
// The toolbar owns its live view state. Popups mount in permanently empty host
// nodes whose children are owned by independent popup roots.
const toolbarRoots = new WeakMap<HTMLElement,{root:Root;model:ToolbarModel;state:ToolbarState}>();
function render(entry:{root:Root;model:ToolbarModel;state:ToolbarState}) { flushSync(()=>entry.root.render(<Toolbar model={entry.model} state={entry.state}/>)); }
export function mountToolbar(element:HTMLElement, model:ToolbarModel):void {
  if(toolbarRoots.has(element)) return;
  const entry={root:createRoot(element),model,state:initialToolbarState()};
  toolbarRoots.set(element,entry); render(entry);
}
export function updateToolbar(element:HTMLElement, patch:Partial<ToolbarState>):void {
  const entry=toolbarRoots.get(element); if(!entry) return;
  const next=mergeToolbarState(entry.state,patch); if(next===entry.state) return;
  entry.state=next; render(entry);
}
export function unmountToolbar(element:HTMLElement):void {
  const entry=toolbarRoots.get(element); if(!entry) return;
  toolbarRoots.delete(element); entry.root.unmount();
}
