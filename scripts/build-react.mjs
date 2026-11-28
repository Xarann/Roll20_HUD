import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const result = await build({
  configFile: false,
  root,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    target: 'es2020',
    lib: {
      entry: join(root, 'src/react/panels.tsx'),
      name: 'Roll20HudReact',
      formats: ['iife'],
      fileName: 'hud-react',
    },
    write: false,
    minify: true,
    sourcemap: false,
  },
});
const outputs = Array.isArray(result) ? result : [result];
const chunks = outputs.flatMap(output => output.output ?? []);
if (chunks.length !== 1 || chunks[0].type !== 'chunk' || chunks[0].imports.length || chunks[0].dynamicImports.length) {
  throw new Error('Expected exactly one self-contained React bundle');
}

let source = readFileSync(join(root, 'roll20_hud.user.js'), 'utf8').replace(/\r\n/g, '\n');
function replaceOnce(from, to) {
  if (source.split(from).length !== 2) throw new Error('Missing/ambiguous integration anchor: ' + from);
  source = source.replace(from, () => to);
}
replaceOnce('// @name         Roll20 HUD Next (Full)', '// @name         Roll20 HUD Next (React alpha)');
replaceOnce('// @namespace    http://tampermonkey.net/', '// @namespace    http://tampermonkey.net/roll20-hud-react-alpha');
replaceOnce('// @version      8.21', '// @version      9.0.0-alpha.3');
if (source.split("version: '8.21'").length !== 3) throw new Error('Unexpected debug version count');
source = source.replaceAll("version: '8.21'", "version: '9.0.0-alpha.3'");
const licenses = ['react', 'react-dom', 'scheduler'].map(name =>
  '/* ' + name + '\n' + readFileSync(join(root, 'node_modules', name, 'LICENSE'), 'utf8').replaceAll('*/', '* /') + '\n*/'
).join('\n');
replaceOnce("  'use strict';", "  'use strict';\n" + licenses + "\n" + chunks[0].code + "\n");
replaceOnce('  function buildPopupContent(sec) {', "  // React receives plain serializable presentation data only.\n  function getReactPanelModel(sec) {\n    switch (sec) {\n      case 'settings': return { kind: 'settings' };\n      case 'attr':\n      case 'jds':\n      case 'skill': {\n        const cols = sec === 'attr'\n          ? [['strength','dexterity','constitution'],['intelligence','wisdom','charisma']]\n          : sec === 'jds'\n          ? [['save_strength','save_dexterity','save_constitution'],['save_intelligence','save_wisdom','save_charisma']]\n          : Array.from({length:6}, (_, i) => [SKILLS[i],SKILLS[i+6],SKILLS[i+12]]);\n        const rows = [0,1,2].map(i => cols.map(col => ({ cmd: col[i], label: LABELS[col[i]], image: icon(col[i]) })));\n        return {kind:'commands',rows};\n      }\n      case 'combat': return {kind:'combat',actions:getCombatActions()};\n      case 'resource': {\n        const items=getResourcesState(); updateResourcePanelWidth(items);\n        return {kind:'resource',items};\n      }\n      case 'currency': {\n        const state=getCurrencyState();\n        return {kind:'currency',items:state.items,total:formatPoTotal(state.totalPo)};\n      }\n      case 'characters': {\n        const chars=getAvailableCharacters();\n        const active=getSelectedChar();\n        const query=String(CHARACTER_FILTER_QUERY||'').trimStart();\n        const token=normalizeSheetTypeToken(query);\n        const items=chars.filter(char=>!token||normalizeSheetTypeToken(getCharacterDisplayName(char)).includes(token)).map((char,index)=>({\n          id:getCharacterId(char),name:getCharacterDisplayName(char),...getCharacterSheetTypeUi(char),\n          index,active:getCharacterId(char)===getCharacterId(active)\n        })).reverse();\n        return {kind:'characters',total:chars.length,query,activeName:getCharacterDisplayName(active),activeType:getCharacterSheetTypeUi(active),items};\n      }\n      case 'equipment': return {kind:'equipment',...getEquipmentState()};\n      case 'mods': if (!isCurrentPlayerGm()) return {kind:'modifiers',categories:getGlobalModifiersState()};\n      // fall through: MJ uses the traits view\n      case 'traits': {\n        const state=getTraitsState();\n        return {kind:'traits',selected:state.selected,groups:state.groups.map(group=>({...group,className:traitSourceClass(group.source),open:Boolean(TRAIT_SOURCE_OPEN[group.source])}))};\n      }\n      case 'spells': {\n        const state=getSpellsState();\n        // getSpellsState already merges the explicitly owned sheet DOM flags.\n        return {kind:'spells',...state,levels:state.levels.map(group=>({...group,open:Boolean(SPELL_LEVEL_OPEN[group.level])}))};\n      }\n      default: throw new Error('Unsupported panel: '+sec);\n    }\n  }\n" + '\n  function buildPopupContent(sec) {');
replaceOnce('    if (currentPopup) currentPopup.remove();', '    if (currentPopup) { Roll20HudReact.unmountPanel(currentPopup); currentPopup.remove(); }');
replaceOnce('    const content = buildPopupContent(currentSection);\n    CURRENT_POPUP_CHAR = getSelectedChar();\n    if (!content) return false;\n    if (!opts.force && currentPopup.innerHTML === content) return false;','    const model = getReactPanelModel(currentSection);\n    CURRENT_POPUP_CHAR = getSelectedChar();');
replaceOnce('    currentPopup.innerHTML = content;', '    if (!Roll20HudReact.renderPanel(currentPopup, currentSection, model, Boolean(opts.force))) return false;');
replaceOnce('    popup.innerHTML = buildPopupContent(sec);', '');
replaceOnce('    getPopupMountTarget(sec, el).appendChild(popup);', '    getPopupMountTarget(sec, el).appendChild(popup);\n    Roll20HudReact.renderPanel(popup, sec, getReactPanelModel(sec));');
// Replace only the explicitly delimited legacy toolbar shell.
const toolbarStart = "  root.innerHTML = `";
const toolbarEnd = "\n\n  document.body.appendChild(root);";
const startAt = source.indexOf(toolbarStart);
const endAt = source.indexOf(toolbarEnd,startAt);
if (startAt < 0 || endAt <= startAt || source.indexOf(toolbarStart,startAt+toolbarStart.length)!==-1) throw new Error('Invalid toolbar integration anchors');
const toolbarCode = "  Roll20HudReact.mountToolbar(root, {labels:LABELS,icons:Object.fromEntries(['Fiches','coins','initiative','Red_Heart_plus','Red_Heart_minus','Green_Heart_plus','Green_Heart_minus','Blue_Hearth_plus','Blue_Hearth_minus','advantage','normal','disadvantage','Skills','Saves','Attributs','Ressources','Capacity','Equipements','Fight','Spells','Mods'].map(name=>[name,icon(name)]))});";
source = source.slice(0,startAt)+toolbarCode+source.slice(endAt);
replaceOnce('    root.remove();','    Roll20HudReact.unmountToolbar(root);\n    root.remove();');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/roll20-hud-react.user.js'), source);
