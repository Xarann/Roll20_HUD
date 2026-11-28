import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../roll20_hud.user.js', import.meta.url), 'utf8');
const generated = source.split('// BEGIN GENERATED: viewport.ts')[1].split('// END GENERATED: viewport.ts')[0];
const correct = runInNewContext(generated + '\ngetHudViewportCorrection');
const scenarios = [
  ['already visible', {left:20,top:30,right:120,bottom:130}, 0, 0],
  ['left/top outside', {left:-100,top:-60,right:0,bottom:40}, 104, 64],
  ['right/bottom outside', {left:950,top:750,right:1050,bottom:850}, -54, -54],
  ['entirely outside', {left:50000,top:-50000,right:50100,bottom:-49900}, -49104, 50004],
  ['oversized', {left:100,top:200,right:1600,bottom:1200}, -96, -196],
  ['exact fit', {left:4,top:4,right:996,bottom:796}, 0, 0],
];
for (const [name, bounds, dx, dy] of scenarios) {
  test(name, () => {
    const actual = correct(bounds, 1000, 800);
    assert.equal(actual.dx, dx);
    assert.equal(actual.dy, dy);
    const next = {left:bounds.left+dx,right:bounds.right+dx,top:bounds.top+dy,bottom:bounds.bottom+dy};
    const again = correct(next,1000,800);
    assert.equal(again.dx,0);
    assert.equal(again.dy,0);
  });
}
