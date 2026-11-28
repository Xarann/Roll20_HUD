import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../roll20_hud.user.js', import.meta.url), 'utf8');
const generated = source.split('// BEGIN GENERATED: roll20/tokens.ts')[1].split('// END GENERATED: roll20/tokens.ts')[0];
const { roll20SelectionEntries: entries, roll20SingleSelection: single, roll20WriteBarField: write, roll20ReadBarInteger: read } =
  runInNewContext(generated + '\n({roll20SelectionEntries,roll20SingleSelection,roll20WriteBarField,roll20ReadBarInteger})');
const a = {id:'a'}, b = {id:'b'};
test('explicit empty canvas selection overrides stale alternate source', () => {
  assert.equal(entries({canvas:{getActiveObjects:()=>[]},selected:()=>[a]}).length,0);
});
test('failed or malformed explicit selection never falls back', () => {
  assert.equal(entries({canvas:{getActiveObjects(){throw Error('offline')}},selected:[a]}).length,0);
  assert.equal(entries({canvas:{getActiveObjects:()=>a},selected:[a]}).length,0);
});
test('single-object canvas and engine compatibility preserve receiver', () => {
  const canvas={value:a,getActiveObject(){return this.value}};
  const engine={value:b,selected(){return [this.value]}};
  assert.equal(entries({canvas})[0],a);
  assert.equal(entries(engine)[0],b);
});
test('group and multiple selection are never silently reduced to first object', () => {
  assert.equal(single(entries({canvas:{getActiveObject:()=>({getObjects:()=>[a,b]})}}),x=>x),null);
  assert.equal(single([a,b],x=>x),null);
  assert.equal(single([],x=>x),null);
  assert.equal(single([a],x=>x),a);
});
test('bar writer requires model methods and an allowed field', () => {
  const model={get:()=> '3', set(){assert.fail('unexpected write')}};
  assert.equal(write(model,'name','oops'),false);
  assert.equal(write({bar3_value:'3'},'bar3_value','4'),false);
  assert.equal(write(model,'bar3_value','3'),false);
});
test('bar write changes only requested field', () => {
  const data={bar3_value:'3',bar1_value:'5'};
  const model={get:key=>data[key],set:(key,value)=>{data[key]=value}};
  assert.equal(write(model,'bar3_value','4'),true);
  assert.deepEqual(data,{bar3_value:'4',bar1_value:'5'});
});
test('mutation failure cannot be reported as success', () => {
  assert.throws(()=>write({get:()=> '2',set(){throw Error('failed')}},'bar3_value','3'),/failed/);
});

test('canonical numeric HP reads preserve zero and reject malformed or missing data', () => {
  for (const [raw,expected] of [[0,0],['0',0],[' 12 ',12],[-3,-3],['-3',-3]]) {
    assert.equal(read({get:()=>raw},'bar3_value'),expected);
  }
  for (const raw of [null,undefined,'',' ','9oops','3.5','1e2',NaN,Infinity,{},false,Number.MAX_SAFE_INTEGER+1]) {
    assert.ok(Number.isNaN(read({get:()=>raw},'bar3_value')));
  }
  assert.ok(Number.isNaN(read({get(){throw Error('offline')}},'bar3_value')));
  assert.ok(Number.isNaN(read({get:()=>9},'name')));
});
