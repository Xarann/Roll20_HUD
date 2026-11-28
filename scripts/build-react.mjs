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
replaceOnce('// @version      8.21', '// @version      9.0.0-alpha.6');
if (source.split("version: '8.21'").length !== 3) throw new Error('Unexpected debug version count');
source = source.replaceAll("version: '8.21'", "version: '9.0.0-alpha.6'");
const licenses = ['react', 'react-dom', 'scheduler'].map(name =>
  '/* ' + name + '\n' + readFileSync(join(root, 'node_modules', name, 'LICENSE'), 'utf8').replaceAll('*/', '* /') + '\n*/'
).join('\n');
// The only executable-source integration point is the explicit view adapter.
replaceOnce('  const HUD_REACT_VIEW = null; // HUD_REACT_VIEW', licenses + '\n' + chunks[0].code + '\n  const HUD_REACT_VIEW = Roll20HudReact;');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/roll20-hud-react.user.js'), source);
