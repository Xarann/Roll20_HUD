import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../roll20_hud.user.js', import.meta.url), 'utf8');
const generated = source.split('// BEGIN GENERATED: roll20/models.ts')[1].split('// END GENERATED: roll20/models.ts')[0];
const { roll20IsGm: gm, roll20AvailableCharacters: available, roll20FindAttribute: find, roll20WriteAttribute: write } =
  runInNewContext(generated + '\n({roll20IsGm, roll20AvailableCharacters, roll20FindAttribute, roll20WriteAttribute})');

function model(data) {
  return { id: data.id, get: k => data[k], set: (k,v) => { data[k] = v; }, save() { this.saves++; }, saves: 0 };
}
function host(role, chars, extra = {}) {
  return { currentPlayer: model({id:'p1', is_gm:role}), Campaign:{characters:{models:chars}}, ...extra };
}
const own = model({id:'own',controlledby:'p2, p1'});
const shared = model({id:'shared',controlledby:'all'});
const other = model({id:'other',controlledby:'p2'});
const ids = result => Array.from(result, x => x.id);

test('PJ sees own and shared but not unrelated or malformed models', () => {
  assert.deepEqual(ids(available(host(false, [own, shared, other, null, {}]))), ['own','shared']);
});
test('no controlled character fails closed', () => {
  assert.deepEqual(ids(available(host(false,[other]))), []);
  assert.deepEqual(ids(available({})), []);
});
test('explicit false GM wins over stale global true', () => {
  for (const role of [false,0,'0','false','unexpected']) {
    assert.equal(gm(host(role,[],{is_gm:true})), false);
  }
  for (const role of [true,1,'1','true']) assert.equal(gm(host(role,[])),true);
  assert.equal(gm({is_gm:true}),true);
});
test('GM can see all valid models', () => {
  assert.deepEqual(ids(available(host(true,[own,shared,other]))), ['own','shared','other']);
});
test('throwing controlledby getter does not grant access', () => {
  assert.deepEqual(ids(available(host(false,[{get(){throw Error('unavailable')}}]))), []);
});
test('exact attribute name wins over case-insensitive match', () => {
  const a=model({name:'HP',current:'1'}), b=model({name:'hp',current:'2'});
  const char={attribs:{models:[a,b]}};
  assert.equal(find(char,'hp'),b);
  assert.equal(find(char,'Hp'),a);
  assert.equal(find(char,'missing'),null);
});
test('write saves exactly once and no-op never saves', () => {
  const a=model({name:'hp',current:'8'}), char={attribs:{models:[a]}};
  assert.equal(write(char,'hp','8'),false);
  assert.equal(a.saves,0);
  assert.equal(write(char,'hp','7'),true);
  assert.equal(a.get('current'),'7');
  assert.equal(a.saves,1);
});
test('missing attribute created once, unavailable writer refused', () => {
  const models=[]; const char={attribs:{models,create(data){models.push(model(data));}}};
  assert.equal(write(char,'hp','8'),true);
  assert.equal(write(char,'hp','8'),false);
  assert.equal(models.length,1);
  assert.equal(write({attribs:{models:[{get:()=> 'hp'}]}},'hp','8'),false);
  assert.equal(write({},'hp','8'),false);
});
test('lookup and save failures do not report success or create duplicates', () => {
  let creates=0;
  const char={attribs:{models:[{get(){throw Error('lookup')}}],create(){creates++;}}};
  assert.throws(()=>write(char,'hp','1'),/lookup/);
  assert.equal(creates,0);
  const a=model({name:'hp',current:'8'}); a.save=()=>{throw Error('save')};
  assert.throws(()=>write({attribs:{models:[a]}},'hp','7'),/save/);
});
