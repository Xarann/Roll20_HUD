import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../roll20_hud.user.js', import.meta.url), 'utf8');
const generated = source.split('// BEGIN GENERATED: roll20/equipment-queue.ts')[1].split('// END GENERATED: roll20/equipment-queue.ts')[0];
function fixture() {
  const timers = new Map();
  let next = 0;
  const create = runInNewContext(generated + '\ncreateHudEquipmentQueue', {
    setTimeout(fn) { const id = ++next; timers.set(id, fn); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const queue = create();
  return {queue, timers, drain() {
    for (let count = 0; timers.size; count++) {
      if (count > 50) throw Error('infinite retry');
      const [id, fn] = timers.entries().next().value;
      timers.delete(id); fn();
    }
  }};
}
test('distinct keys run independently and immediately', () => {
  const {queue, drain}=fixture(); const events=[];
  for(const key of ['a','b']) queue.start(key,[0,1,1],n=>{events.push(key+n);return true;},r=>events.push(key+r));
  assert.deepEqual(events,['a0','b0']); assert.equal(queue.size(),2);
  drain(); assert.deepEqual(events,['a0','b0','a1','b1','a2','adone','b2','bdone']); assert.equal(queue.size(),0);
});
test('latest intent supersedes same key, stale callbacks never finish', () => {
  const {queue,timers,drain}=fixture(); const events=[];
  queue.start('a',[0,1],n=>{events.push('old'+n);return true;},r=>events.push('old'+r));
  const stale=timers.values().next().value;
  queue.start('a',[0,1],n=>{events.push('new'+n);return true;},r=>events.push('new'+r));
  stale(); drain(); assert.deepEqual(events,['old0','new0','new1','newdone']);
});
test('clear cancels every job and late timer invocation is harmless', () => {
  const {queue,timers,drain}=fixture(); let runs=0;
  for(const key of ['a','b']) queue.start(key,[0,1],()=>{runs++;return true;},()=>assert.fail('cancelled completion'));
  const stale=[...timers.values()]; queue.clear(); stale.forEach(fn=>fn()); drain();
  assert.equal(runs,2); assert.equal(queue.size(),0); assert.equal(timers.size,0);
});
test('abort and errors release queue entries', () => {
  const {queue,drain}=fixture(); const events=[];
  queue.start('a',[0,1],()=>false,r=>events.push(r));
  queue.start('b',[0,1],()=>{throw Error('test failure');},(r,e)=>events.push(r+':'+e.message));
  drain(); assert.deepEqual(events,['aborted','error:test failure']); assert.equal(queue.size(),0);
});
test('reentrant cancellation during a step cannot schedule another timer', () => {
  const {queue,timers}=fixture();
  queue.start('a',[0,1],()=>{queue.clear();return true;},()=>assert.fail('cancelled completion'));
  assert.equal(queue.size(),0); assert.equal(timers.size,0);
});
test('reentrant replacement does not let the former job finish', () => {
  const {queue,drain}=fixture(); const events=[];
  queue.start('a',[0,1],()=>{
    queue.start('a',[0,1],n=>{events.push(n);return true;},r=>events.push(r));
    return true;
  },()=>assert.fail('stale completion'));
  drain(); assert.deepEqual(events,[0,1,'done']); assert.equal(queue.size(),0);
});
