import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

interface ToolbarModel { icons: Record<string,string>; labels: Record<string,string> }
interface ToolbarProps { model: ToolbarModel }
function Icon({name,model}: {name:string;model:ToolbarModel}) { return <img src={model.icons[name]} alt="" draggable={false}/>; }
function Toggle({section,name,label,model,extra='',badge=false}: {section:string;name:string;label:string;model:ToolbarModel;extra?:string;badge?:boolean}) {
  return <div className="tm-toggle-anchor"><button type="button" className={'toggle'+(extra?' '+extra:'')} data-sec={section} data-label={label} aria-label={label} aria-expanded={false}><Icon name={name} model={model}/>{badge&&<span className="tm-char-mode-badge" data-char-mode-badge="">PJ</span>}</button></div>;
}
function Command({cmd,model}: {cmd:string;model:ToolbarModel}) {
  const label=model.labels[cmd]; const text=['dv','death','rest_long','rest_short'].includes(cmd);
  const cls='tm-core-btn'+(text?' txt':'')+(cmd==='rest_long'?' rest-btn rest-long':cmd==='rest_short'?' rest-btn rest-short':'');
  return <button type="button" className={cls} data-cmd={cmd} data-label={label} aria-label={label}>{text?label:<Icon name={cmd} model={model}/>}</button>;
}
function Vital({kind,caption,label,aria,cmd}: {kind:string;caption:string;label:string;aria:string;cmd?:string}) {
  const isHp=['max','current','temp'].includes(kind);
  return <button type="button" className={'hp-value'+(kind==='dv'?' dv-value':'')} data-hp-value={isHp?kind:undefined} data-vital-value={!isHp?kind:undefined} data-cmd={cmd} data-label={label+' : --'} aria-label={aria}><span className="hp-number">--</span><span className="hp-caption">{caption}</span></button>;
}
function Adjust({target,delta,icon,label,aria,model}: {target:string;delta:number;icon:string;label:string;aria:string;model:ToolbarModel}) {
  return <button type="button" className={'hp-adjust hp-'+(delta>0?'plus':'minus')} data-hp-target={target} data-delta={delta} data-label={label} aria-label={aria}><Icon name={icon} model={model}/></button>;
}
function Toolbar({model}:ToolbarProps) {
  return <div id="tm-bar" role="toolbar" aria-label="HUD Roll20" data-hud-react-toolbar="">
    <div id="tm-left-tools" role="group" aria-label="Fiche et réglages">
      <Toggle section="characters" name="Fiches" label="Fiches" extra="icon-only" badge model={model}/>
      <Toggle section="currency" name="coins" label="Bourse" extra="icon-only" model={model}/>
      <div className="tm-toggle-anchor"><button type="button" className="toggle settings tm-sync-indicator tm-sync-sync" data-sec="settings" data-sync-indicator="" data-sync-status="sync" data-label="HUD SYNC : Initialisation" aria-label="Réglages du HUD" aria-expanded={false}>⚙️</button></div>
    </div>
    <div id="tm-roll-hp-wrap">
      <div id="tm-selected-token-debug" data-selected-token-debug="" data-label=""/>
      <div id="tm-stats-grid" role="group" aria-label="Combat, points de vie et modes" data-label="Combat, points de vie et modes">
        <div className="tm-stats-col" data-col="1"><Vital kind="max" caption="Max" label="HP Max" aria="HP Max"/><Command cmd="initiative" model={model}/><Vital kind="ca" caption="CA" label="CA" aria="Classe d'armure"/></div>
        <div className="tm-stats-col" data-col="2"><Vital kind="current" caption="Current" label="HP Current" aria="HP actuels"/><Adjust target="current" delta={1} icon="Red_Heart_plus" label="+1 HP Current" aria="Ajouter 1 HP" model={model}/><Adjust target="current" delta={-1} icon="Red_Heart_minus" label="-1 HP Current" aria="Retirer 1 HP" model={model}/></div>
        <div className="tm-stats-col" data-col="3"><Vital kind="temp" caption="Temp" label="HP Temp" aria="HP temporaires"/><Adjust target="temp" delta={1} icon="Green_Heart_plus" label="+1 HP Temp" aria="Ajouter 1 HP temporaire" model={model}/><Adjust target="temp" delta={-1} icon="Green_Heart_minus" label="-1 HP Temp" aria="Retirer 1 HP temporaire" model={model}/></div>
        <div className="tm-stats-col" data-col="4"><Vital kind="dv" caption="DV" label="DV" aria="Dés de vie" cmd="dv"/><Adjust target="dv" delta={1} icon="Blue_Hearth_plus" label="+1 DV" aria="Ajouter 1 dé de vie" model={model}/><Adjust target="dv" delta={-1} icon="Blue_Hearth_minus" label="-1 DV" aria="Retirer 1 dé de vie" model={model}/></div>
        <div className="tm-stats-col" data-col="5">{['death','rest_long','rest_short'].map(cmd=><Command key={cmd} cmd={cmd} model={model}/>)}</div>
        <div className="tm-stats-col" data-col="6">{[['advantage','adv','Mode avantage'],['normal','normal','Mode normal'],['disadvantage','dis','Mode désavantage']].map(([mode,cls,label])=><button type="button" key={mode} className={'mode-btn mode-'+cls} data-roll-mode={mode} data-label={label} aria-label={label}><Icon name={mode} model={model}/></button>)}</div>
      </div>
    </div>
    <div id="tm-right-big-wrap" role="group" aria-label="Actions de fiche">
      <div id="tm-left-col"><Toggle section="skill" name="Skills" label="Compétences" model={model}/><Toggle section="jds" name="Saves" label="Jet de Sauvegarde" model={model}/><Toggle section="attr" name="Attributs" label="Attribut" model={model}/></div>
      <div id="tm-mid-col"><Toggle section="resource" name="Ressources" label="Ressources" model={model}/><Toggle section="traits" name="Capacity" label="Capacité et dons Raciaux" model={model}/><Toggle section="equipment" name="Equipements" label="Equipement" model={model}/></div>
      <div id="tm-extra-col"><Toggle section="combat" name="Fight" label="Combats" model={model}/><Toggle section="spells" name="Spells" label="Sorts" model={model}/><Toggle section="mods" name="Mods" label="Modificateurs Globaux" model={model}/></div>
    </div>
    <div id="tm-popup-zone" data-label="Zone accordéon"/>
  </div>;
}
// This static shell is mounted once. The existing controller owns dynamic
// text/classes and popup hosts during the staged state-controller migration.
const toolbarRoots = new WeakMap<HTMLElement,Root>();
export function mountToolbar(element:HTMLElement, model:ToolbarModel):void {
  if(toolbarRoots.has(element)) return;
  const root=createRoot(element); toolbarRoots.set(element,root);
  flushSync(()=>root.render(<Toolbar model={model}/>));
}
export function unmountToolbar(element:HTMLElement):void {
  const root=toolbarRoots.get(element); if(!root) return;
  toolbarRoots.delete(element); root.unmount();
}
