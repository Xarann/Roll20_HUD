import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

const source=readFileSync(new URL('../src/react/toolbar-state.ts',import.meta.url),'utf8');
const compiled=transpileModule(source,{compilerOptions:{module:ModuleKind.ESNext,target:ScriptTarget.ES2020}}).outputText;
const {initialToolbarState,mergeToolbarState}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));

test('toolbar initial state is independent for each instance',()=>{
  const a=initialToolbarState(),b=initialToolbarState();
  assert.notEqual(a,b);assert.notEqual(a.hp,b.hp);
  assert.deepEqual(a.hp,{max:'--',current:'--',temp:'--',ca:'--',dv:'--'});
});
test('equivalent view patch retains identity and avoids render',()=>{
  const a=initialToolbarState();
  assert.equal(mergeToolbarState(a,{syncStatus:'sync'}),a);
  assert.equal(mergeToolbarState(a,{hp:{...a.hp}}),a);
});
test('state changes preserve unrelated fields without mutating previous state',()=>{
  const a=initialToolbarState();
  const b=mergeToolbarState(a,{mj:true,tokenLabel:'Token',hp:{...a.hp,current:'7'}});
  assert.equal(a.mj,false);assert.equal(a.hp.current,'--');
  assert.equal(b.mj,true);assert.equal(b.hp.current,'7');
  assert.equal(b.rollMode,'normal');assert.equal(b.openSection,null);
});
