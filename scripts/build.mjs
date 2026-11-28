import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'roll20-hud-'));
const output = join(root, 'roll20_hud.user.js');
const regions = ['viewport.ts', 'roll20/models.ts', 'roll20/equipment-queue.ts', 'roll20/tokens.ts', 'roll20/sheets.ts'];
try {
  const source = readFileSync(output, 'utf8');
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  let normalized = source.replace(/\r\n/g, '\n');
  for (const [index, region] of regions.entries()) {
    const compiled = join(temp, index + '.js');
    execFileSync(process.execPath, [
      require.resolve('typescript/bin/tsc'), '--strict', '--typeRoots', temp, '--module', 'none', '--target', 'ES2020', '--outFile', compiled,
      join(root, 'src', region),
    ], { stdio: 'inherit' });
    const start = '  // BEGIN GENERATED: ' + region;
    const end = '  // END GENERATED: ' + region;
    if (normalized.split(start).length !== 2 || normalized.split(end).length !== 2 || normalized.indexOf(start) >= normalized.indexOf(end)) {
      throw new Error('Missing, duplicate or reversed generated markers: ' + region);
    }
    const js = readFileSync(compiled, 'utf8').replace(/\r\n/g, '\n').trimEnd()
      .split('\n').map(line => line ? '  ' + line : '').join('\n');
    normalized = normalized.slice(0, normalized.indexOf(start) + start.length) + '\n' + js + '\n' + normalized.slice(normalized.indexOf(end));
  }
  const bytes = normalized.replace(/\n/g, newline);
  if (process.argv.includes('--check')) {
    if (source !== bytes) throw new Error('Userscript is stale; run npm run build');
  } else {
    writeFileSync(output, bytes);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
