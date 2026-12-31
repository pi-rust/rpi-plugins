// Run the delivered entries with the host's project-worker queue, no desktop or node jobs.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const host = process.env.RPI_WORK || path.resolve(__dirname,'../../../rpi-work');
const runtime = fs.readFileSync(path.join(host,'crates/host/work-host/src/plugins/background/project.js'),'utf8');
const runner = 'project-runner', scheduler = 'job-scheduler';
const start = Date.parse('2027-01-01T00:00:00Z');

function worker(id, omit) {
  const root = path.resolve(__dirname,'../../plugins',id);
  const spec = require(path.join(root,'plugin.json'));
  const component = require(path.join(root,'panels/component.json'));
  assert.equal(spec.version,component.version);
  assert.equal(spec.engines.work,'>=0.1.94, <0.2.0');
  assert.equal(spec.background.activation,'project');
  const grants = ['background.run','background.host.setUiItems',...(id === runner ?
    ['background.host.tasks.status','background.host.observeLifecycle'] : ['background.host.state.get','background.host.schedules.summary'])];
  assert.deepEqual([...spec.background.permissions].sort(),grants.sort());
  assert(component.panels.some(p=>p.id===(id===runner?'main':'jobs-panel')));
  assert(component.actions.publish.localOnly);
  assert.equal(component.actions.publish.capability,'desktop.setUiItems');
  if (id===runner) assert.deepEqual(spec.contributions.find(c=>c.slot==='workspace.tasks.actions').action,
    {type:'openPanel',target:'main'});
  const actions = grants.filter(g=>g.startsWith('background.host.')).map(g=>g.replace('background.host.','desktop.'));
  const context = vm.createContext({now:start});
  vm.runInContext('Date.now = () => now',context);
  const api = vm.runInContext(runtime,context)(id,actions.filter(a=>a!==omit));
  vm.runInContext(fs.readFileSync(path.join(root,'background/project.js'),'utf8'),context);
  async function send(frame,advance=0) {
    context.now += advance;
    api.receive(JSON.stringify(frame));
    await new Promise(resolve=>setImmediate(resolve));
    const result = JSON.parse(api.flush());
    assert.deepEqual(result.logs,[]);
    assert(result.calls.length<=1);
    for (const call of result.calls) {
      assert(actions.includes(call.action));
      if (call.action === 'desktop.setUiItems') {
        for (const item of call.args.items) {
          assert(spec.contributions.some(c=>c.id===item.id && c.scope==='project'));
          assert.equal(item.component.kind,'badge');
          assert(Buffer.byteLength(item.component.label)<=160);
        }
      }
    }
    return result.calls[0];
  }
  return {send,activate:()=>send({kind:'activate'}),reply:(call,value)=>send({kind:'reply',key:call.key,value})};
}

async function initial(w,id) {
  const first = await w.activate();
  if(id===scheduler) {
    assert.equal(first.action,'desktop.state.get');
    assert.deepEqual(first.args,{key:'schedule-reminder-v1'});
    return first;
  }
  assert.equal(first.action,'desktop.observeLifecycle');
  assert.deepEqual(first.args,{subscribe:true});
  const read=await w.reply(first,{subscribed:true});
  assert.equal(read.action,'desktop.tasks.status');
  assert.deepEqual(read.args,{});
  return read;
}

test('task registry results, lifecycle refresh, invalid response and no log disclosure',async()=>{
  const w=worker(runner);
  const read=await initial(w,runner);
  let card=await w.reply(read,{id:'check-1',status:'running'});
  assert.equal(card.args.items[0].component.label,'运行中 · check-1');
  await w.reply(card,{count:1});
  const poll=await w.send({kind:'tick'},2000);
  assert.equal(poll.action,'desktop.tasks.status');
  card=await w.reply(poll,{id:'check-1',status:'passed',code:0,log:'private'});
  assert.deepEqual(card.args.items,[{id:'check-state',component:{kind:'badge',label:'检查通过 · 退出码 0 · check-1'}}]);
  await w.reply(card,{count:1});
  assert.equal(await w.send({kind:'tick'},2000),undefined);
  const event={field:'lifecycle',value:{events:[{kind:'file.saved',seq:1}]}};
  const refresh=await w.send({kind:'event',event},2000);
  assert.equal(refresh.action,'desktop.tasks.status');
  const clear=await w.reply(refresh,{id:'bad',status:'passed',code:1});
  assert.deepEqual(clear.args,{items:[]});
});

test('the scheduler observes the recorded time, never reports an inferred outcome',async()=>{
  const w=worker(scheduler);
  const read=await initial(w,scheduler);
  const state={found:true,value:{checkedAt:start,nextAt:start+15000}};
  const details={total:2,enabled:1,active:1,nextAt:new Date(state.value.nextAt).toISOString(),latest:null};
  async function report(call,source,summary){
    const request=await w.reply(call,source);
    assert.equal(request.action,'desktop.schedules.summary');assert.deepEqual(request.args,{});
    return w.reply(request,summary);
  }
  let card=await report(read,state,details);
  assert.deepEqual(card.args.items.map(i=>i.id),['schedule-state']);
  await w.reply(card,{count:1});
  const poll=await w.send({kind:'tick'},15000);
  assert.equal(poll.action,'desktop.state.get');
  card=await report(poll,state,details);
  assert.equal(card.args.items[1].id,'schedule-notice');
  assert.match(card.args.items[1].component.label,/计划时间已到.*刷新核对/);
  await w.reply(card,{count:2});
  assert.equal(await report(await w.send({kind:'tick'},15000),state,details),undefined);
  const update=await report(await w.send({kind:'tick'},15000),state,{...details,active:0,latest:{at:details.nextAt,status:'failed',stderr:'do not show'}});
  assert.match(update.args.items[1].component.label,/失败/);
  assert.ok(!JSON.stringify(update.args).includes('do not show'));
  await w.reply(update,{count:2});
  const clear=await report(await w.send({kind:'tick'},15000),{found:true,value:{checkedAt:start,nextAt:null}},{total:0,active:0,enabled:0,nextAt:null,latest:null});
  assert.deepEqual(clear.args,{items:[]});
});

for(const id of [runner,scheduler]) test(id+' missing grants, denied read and reply after shutdown',async()=>{
  assert.equal(await worker(id,'desktop.setUiItems').activate(),undefined);
  assert.equal(await worker(id,id===runner?'desktop.tasks.status':'desktop.state.get').activate(),undefined);
  const denied=worker(id), pending=await initial(denied,id);
  await assert.rejects(denied.send({kind:'reply',key:pending.key,error:'denied'}),/Project callback failed/);
  const w=worker(id), read=await initial(w,id);
  assert.equal(await w.send({kind:'shutdown'}),undefined);
  await assert.rejects(w.reply(read,{status:'idle'}),/Unknown request/);
});
