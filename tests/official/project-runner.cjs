const panel = require('./panel.cjs');
const assert = require('node:assert/strict');
let state = {status:'idle'}, runs = 0, draft, deny = false;
const storage=new Map(), cards=[];
let denyCard = false;
let project='demo', storageDenied=false;
panel('project-runner',async (action,args)=>{
  if(action==='publish'){
    assert(!JSON.stringify(args).includes('private-value'));
    if (denyCard) throw Error('卡片未授权');
    cards.push(args.items);
    return {count:args.items.length};
  }
  if(action==='workspace'){
    assert.deepEqual(args,{subscribe:true});
    return {value:{connected:true,local:true,nodeId:'test',project:{id:project,name:project}}};
  }
  if(action==='get'){
    if(storageDenied) throw Error('访问被拒绝');
    return {found:storage.has(args.key),value:storage.get(args.key)};
  }
  if(action==='set'){
    const data=args.value.map(x=>({code:x.code,id:x.id,status:x.status,suite:x.suite,time:x.time}));
    assert(!JSON.stringify(args.value).includes('private-value'));
    assert(args.value.length<=10);
    storage.set(args.key,data);
    return {stored:true};
  }
  if (action==='status') {
    assert.deepEqual(args,{});
    return state;
  }
  if (action==='run') {
    assert.deepEqual(args,{suite:'python'});
    if (deny) throw Error('已取消操作');
    return state = {id:'run-'+(++runs),status:'running'};
  }
  assert.equal(action,'draft');
  draft=args.text;
  return {inserted:true};
},async ({page,$,click,wait,mount,snap,theme})=>{
  await wait('#state','暂无近期记录');
  for (const [value,command] of [['git','--cached'],['cargo','--locked'],['npm','--offline'],['python','unittest']]) {
    await $('#suite').selectOption(value);
    await wait('#command',command);
  }
  await $('#run').evaluate(b=>{b.click(); b.click()});
  await wait('#state','运行中');
  assert(await $('#run').isDisabled());
  assert.equal(runs,1);
  state={...state,status:'failed',code:1,log:'FAIL: test_total\nAssertionError: 4 != 5\nToken=private-value\n<img src=x onerror=alert()>'};
  await wait('#state','检查失败');
  await wait('#detail','退出码 1');
  assert.equal(await $('#log img').count(),0);
  await snap('failed');
  assert.equal(cards.at(-1)[0].id,'check-state');
  assert.equal(cards.at(-1)[0].component.label,'检查失败 · 退出码 1 · run-1');
  await click('prepare');
  assert(!/private-value/.test(await $('#text').inputValue()));
  assert.equal(draft,undefined);
  await click('cancel');
  await $('#filter').fill('Assertion');
  await click('prepare');
  const text=await $('#text').inputValue();
  assert.match(text,/AssertionError/);
  assert(!text.includes('Token'));
  await $('#text').fill('测'.repeat(1400));
  assert(await $('#insert').isDisabled());
  await $('#text').fill(text);
  await theme('dark');
  await snap('draft');
  await click('insert');
  await wait('#message','已追加');
  assert.equal(draft,text);
  deny=true;
  await click('run');
  await wait('#message','已取消');
  assert(await $('#run').isDisabled());
  deny=false;
  await click('refresh');
  await wait('#state','检查失败');
  await click('run');
  await wait('#state','运行中');
  await mount();
  await wait('#state','运行中');
  await wait('#detail','python3');
  await wait('#runs','退出码 1');
  state={...state,status:'passed',code:0,log:'Ran 1 test in 0.01s\nOK'};
  await wait('#state','检查通过');
  await wait('#comparison','检查失败 · 退出码 1 → 检查通过 · 退出码 0');
  assert.equal(await $('#runs article').count(),2);
  await $('#runs button').first().click();
  assert.equal(await $('#suite').inputValue(),'python');
  await click('forget');await click('keep');assert.equal(await $('#runs article').count(),2);
  await click('forget');await click('erase');await wait('#runs','暂无本机记录');
  assert.deepEqual([...storage.values()][0],[]);
  denyCard=true;
  storageDenied=true;await click('refresh');await wait('#storage','未同步');
  assert(await $('#run').isEnabled());
  storageDenied=false;denyCard=false;
  assert.equal(runs,2);
  state={id:'rerun',status:'failed',code:1,log:'API_KEY='+'PRIVATE'.repeat(150)+'\n/Users/demo/project/file.py:5\nAuthorization: Bearer private'};
  await click('refresh');await wait('#state','检查失败');await click('prepare');
  const safe=await $('#text').inputValue();
  assert(!/private|demo/i.test(safe));assert(safe.includes('~/project/file.py'));
  await click('cancel');
  state={id:'rerun',status:'failed',code:1,log:'-----BEGIN PRIVATE KEY-----\nbody\n-----END PRIVATE KEY-----'};
  await click('refresh');await wait('#log','BEGIN');await $('#filter').fill('body');await click('prepare');
  assert(!(await $('#text').inputValue()).includes('body'));await click('cancel');
  state={id:'malformed',status:'passed',code:1};
  await click('refresh');await wait('#state','状态待核对');
  assert(await $('#run').isDisabled());
  assert.deepEqual(cards.at(-1),[]);
  for(const [status,label] of [['timeout','已超时'],['interrupted','已中断'],['error','执行错误'],['unexpected','状态待核对']]){
    state={id:'other',status};
    await click('refresh');
    await wait('#state',label);
  }
  assert(await $('#run').isDisabled());
  state={status:'idle'};
  await click('refresh');
  await wait('#state','暂无近期记录');
  await page.clock.install();
  await page.evaluate(()=>window.webkit.messageHandlers.workInspectorPanel.postMessage=()=>{});
  await click('refresh');
  await page.clock.fastForward(16000);
  await wait('#message','超时');
  assert(await $('#run').isDisabled());
  await page.clock.resume().catch(()=>{});
  await mount();await wait('#state','暂无近期记录');
  const key=[...storage.keys()][0];
  storage.set(key,[{id:'bad'}]);
  await click('refresh');await wait('#storage','格式异常');
  assert.deepEqual(storage.get(key),[{id:'bad'}]);
  storage.set(key,Array.from({length:10},(_,i)=>({id:'prev-'+i,suite:'python',status:'failed',code:1,time:Date.now()})));
  await click('refresh');await wait('#runs','退出码 1');
  await $('#suite').selectOption('python');
  await click('run');await wait('#state','运行中');
  assert.equal(storage.get(key).length,10);
  assert(!storage.get(key).some(x=>x.id==='prev-9'));
  project='other';
  await page.evaluate(()=>workInspectorPanelEvent(JSON.stringify({
    type:'hostState',field:'workspace',value:{local:true,connected:true,nodeId:'test',project:{id:'other'}}
  })));
  await wait('#message','项目或节点已变化');
  assert.equal(await $('#runs article').count(),0);
  assert(await $('#run').isDisabled());
  state={status:'idle'};
  await mount();await wait('#workspace','other');await wait('#runs','暂无本机记录');
}).catch(err => {console.error(err);process.exitCode=1});
