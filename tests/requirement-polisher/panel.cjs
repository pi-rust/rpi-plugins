const assert=require('node:assert/strict');
const panel=require('../official/panel.cjs');
const spec=require('../../plugins/requirement-polisher/plugin.json');
const component=require('../../plugins/requirement-polisher/panels/component.json');
const entry=slot=>spec.contributions.find(item=>item.slot===slot);
const selection=entry('composer.selection.actions'),menu=entry('composer.context.menu');
for(const item of [selection,menu]){
  assert.equal(item.scope,entry('inspector.tabs').scope);
  assert.deepEqual(item.action,{type:'runAction',target:'main'});
}
assert.equal(entry('inspector.tabs').scope,'project');
assert.deepEqual(entry('composer.actions').action,{type:'openPanel',target:'main'});
assert.deepEqual(component.actions.take,{capability:'desktop.takeUiAction',localOnly:true});
assert(!Object.values(component.actions).some(a=>a.capability==='desktop.observeInput'));
const text='调整筛选条件\n保留搜索 🔍';
const picked={action:selection.id,slot:selection.slot,context:{kind:'draftSelection',text,start:4,end:4+Buffer.byteLength(text),revision:0}};
const model={provider:'demo',id:'local'};
const result={text:JSON.stringify({core:['基础一','基础二','基础三','基础四'],enhance:['增强一','增强二','增强三'],recommend:['推荐一','推荐二','推荐三']})};
let action=picked,session={id:'a',projectId:'p'},deny,hold,release,signal;
function pause(name){
  hold=name;
  return new Promise(resolve=>{signal=resolve});
}
panel(spec.id,async(name,args)=>{
  if(name===deny)throw Error('denied');
  if(name===hold){hold=null;await new Promise(resolve=>{release=resolve;signal()})}
  switch(name){
    case 'take': assert.deepEqual(args,{});return action;
    case 'session': return {field:name,subscribed:true,value:session};
    case 'models': return {models:[model,model]};
    case 'analyze': assert.deepEqual(args.model,model);return result;
    case 'draft': return {inserted:true};
    default: assert.fail(name);
  }
},async({page,$,wait,click,mount,calls})=>{
  const count=name=>calls.filter(x=>x.action===name).length;
  const settled=()=>page.frames().find(f=>f.parentFrame()).waitForFunction(()=>pending.size===0);
  const source=()=>$('#sourceText').inputValue();
  const choose=async()=>$('#modelSelect').selectOption({index:1});
  const change=async id=>{
    session={id,projectId:'p'};
    await page.evaluate(value=>workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'session',value})),session);
    await wait('#status','切换会话');
  };
  await wait('#status','已预填');assert.equal(await source(),text);
  assert.equal(count('take'),1);assert.equal(count('analyze')+count('draft'),0);
  await choose();await click('analyze');await wait('#selected','10 条');
  assert(calls.find(c=>c.action==='analyze').arguments.prompt.endsWith(text));
  await $('.item input').first().uncheck();await wait('#selected','9 条');
  await $('#goalMode').check();assert.equal(count('draft'),0);
  await click('insert');await wait('#status','已写入');
  const draft=calls.find(c=>c.action==='draft').arguments.text;
  assert(draft.includes(text)&&draft.includes('Goal 模式')&&!draft.includes('基础一'));
  deny='draft';await click('insert');await wait('#status','denied');
  deny='analyze';await click('analyze');await wait('#status','denied');assert(await $('#insert').isDisabled());
  deny=null;action={slot:menu.slot,action:menu.id,context:{kind:'composer',text:'ignored'}};
  await mount();await wait('#status','手动输入');assert.equal(await source(),'');
  deny='take';await mount();await wait('#status','权限');assert.equal(await source(),'');
  await $('#sourceText').fill('manual');await choose();assert(await $('#analyze').isEnabled());
  deny=null;action=null;await mount();await choose();assert.equal(await source(),'');
  for(const invalid of [{...picked,slot:menu.slot},{...picked,action:menu.id},
    ...[{revision:-1},{end:text.length+4},{start:-1},{text:'x'.repeat(16385),end:16389}].map(change=>({...picked,context:{...picked.context,...change}}))]){
    action=invalid;await mount();await wait('#status','无法领取');assert.equal(await source(),'');
  }
  action={...picked,context:{...picked.context,text:'x'.repeat(16384),end:16388}};
  await mount();await wait('#status','缩短需求');assert(await $('#analyze').isDisabled());
  action=picked;
  let started=pause('take');await mount();await started;
  await $('#sourceText').fill('typing');release();await settled();await choose();assert.equal(await source(),'typing');
  started=pause('take');await mount();await started;await change('b');release();await settled();await choose();
  assert.equal(await source(),'');assert.equal(count('analyze'),2);assert.equal(count('draft'),2);
  await $('#sourceText').fill('manual');started=pause('analyze');await click('analyze');await started;
  await change('c');release();await settled();await choose();assert.equal(await source(),'');assert.equal(await $('.item').count(),0);
  await $('#sourceText').fill('updated');await click('analyze');await wait('#selected','10 条');
  started=pause('draft');await click('insert');await started;await change('d');release();await settled();
  await $('#modelSelect:not(:disabled)').waitFor();await wait('#status','切换会话');assert(await $('#insert').isDisabled());
  assert.equal(count('draft'),3);
}).catch(err=>{console.error(err);process.exitCode=1});
