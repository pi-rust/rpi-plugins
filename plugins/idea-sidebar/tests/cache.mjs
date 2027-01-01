import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../src/workrpiCache.ts',import.meta.url),'utf8');
const adapter=stripTypeScriptTypes(`export const timers=[];
  const setTimeout=(fn,ms)=>{timers.push({fn,ms});return timers.length;};
  const clearTimeout=()=>{};\n`+source);
const {viewBudget,toggleBudget,installIdleRelease,timers}=await import('data:text/javascript;base64,'+Buffer.from(adapter).toString('base64'));

test('cache budget is bounded and can return to the original default',()=>{
  assert.equal(viewBudget(),8);
  assert.equal(toggleBudget(),2);
  assert.equal(viewBudget(),2);
  assert.equal(toggleBudget(),8);
});
test('hidden timer releases once and late callbacks cannot act after showing or disposal',()=>{
  class Page extends EventTarget {
    hidden=false;
    change(hidden){this.hidden=hidden;this.dispatchEvent(new Event('visibilitychange'));}
  }
  const page=new Page();
  let count=0;
  const dispose=installIdleRelease(page,()=>count++);
  assert.equal(timers.length,0);
  page.change(true);
  assert.equal(timers[0].ms,30000);
  page.change(false);
  page.change(true);
  timers[0].fn();assert.equal(count,0);
  timers[1].fn();assert.equal(count,1);
  page.change(false);page.change(true);
  dispose();timers[2].fn();assert.equal(count,1);
  page.change(true);assert.equal(timers.length,3);
});
