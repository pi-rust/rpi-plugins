// Only simulated local sessions. Use the actual sandbox bridge and packaged HTML.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const bridge = fs.readFileSync(process.argv[2], 'utf8');
const read = (name) => fs.readFileSync(path.join(process.argv[3], name), 'utf8');
const html = read('panels/inbox.html'), spec = JSON.parse(read('panels/component.json'));
assert.ok(Buffer.byteLength(html) <= 65536);
for (const name of ['create','open','send','stop','observe','resources','subscribe','unsubscribe'])
  assert.deepEqual(spec.actions['member-' + name], {
    capability: 'desktop.' + (name.endsWith('subscribe') ? 'events.' : 'sessions.') + name, localOnly:true,
  });
for (const name of ['flow-start','flow-state','flow-open','flow-control']) assert.ok(spec.actions[name]?.localOnly);
const a = 'a'.repeat(32), b = 'b'.repeat(32), p = JSON.stringify(['bots.v1','local','demo']);
const mail = p.replace('bots.v1','mail.v1');
const people = [{key:a, name:'质量保障', tools:'read', memory:'私有记忆不可发送', purpose:'核对证据'},
  {key:b, name:'发布负责人', tools:'none', purpose:'准备发布'}];
const dest = ({key,name,tools}) => ({key,name,tools,topic:'',title:'主对话'});
const note = '请核对跨月退款和抵扣规则，指出还缺哪些证据。';
const values = { [p]:people, [mail]:{ project:p,items:[{id:'c'.repeat(32),created:1799024400000,
  kind:'help',from:dest(people[1]),text:note,to:[{...dest(people[0]),id:'d'.repeat(32)}]}]}};
function setup({html,values}) {
  Object.assign(window,{values,calls:[],workspace:{nodeId:'local',local:true,connected:true,project:{id:'demo',name:'订单服务'}},
    selected:{id:'selected',projectId:'demo',title:'项目评审',activity:'inactive'},
    resources:{readiness:'verified',executable:true,truncated:false,tools:['read'],extensions:['fixture'],skills:['核对规范']},
    state:{activity:'inactive',cursor:0,runId:null}, serial:0});
  window.eventFor = (subscription,handle,event) => workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'sessionEvent',value:{subscription,handle,event}}));
  window.webkit = {messageHandlers:{workInspectorPanel:{postMessage(raw) {
    if (raw === 'ready') return;
    const {id,action,arguments:args} = JSON.parse(raw);
    calls.push({action,args});
    let value, error;
    if (action === 'workspace') value={value:workspace};
    else if (action === 'session') value={value:selected};
    else if (action === 'bots-get') value={found:args.key in values, value:values[args.key]};
    else if (action === 'member-create' || action === 'member-open') value={handle:'handle-'+ ++serial};
    else if (action === 'member-access') value={protocol:1,session:{send:!window.noSend,stop:!window.noStop},actions:{
      'member-send':{capability:'desktop.sessions.send',localOnly:true},'member-stop':{capability:'desktop.sessions.stop',localOnly:true}}};
    else if (action === 'member-observe') value=state;
    else if (action === 'member-resources') value=resources;
    else if (action === 'member-catalog') value={supported:!window.legacy,generation:window.generation || 'd734f327-af03-4086-b91a-39925539e91a',
      tools:[{name:'agent_flow',schemaId:'f'.repeat(64)}],truncated:false};
    else if (action === 'member-receipt') value=window.receipt;
    else if (action === 'member-cancel') value={requested:true};
    else if (action === 'agent_flow') {
      const plan=args.arguments, callId='task-'+ ++serial;
      value={callId};
      const rows=plan.action==='plan'?[]:plan.tasks.map(()=>({state:'done',summary:'通过'}));
      const text='FLOW/1 '+JSON.stringify({plan,rows})+'\n实际只读执行报告';
      window.deliver=(overrides={},handle=args.handle)=>workInspectorPanelEvent(JSON.stringify({
        type:'hostState',field:'toolResult',value:{handle,result:{callId,isError:false,text,truncated:false,...overrides}}
      }));
      window.receipt={callId,state:'completed',result:{callId,isError:false,text,truncated:false}};
      if(window.lostTool)error='未收到受理回执';
      else if(!window.defer)deliver();
    }
    else if (action === 'member-send') {
      if (window.cancel) error='已取消。';
      else if (window.lose) error='回执丢失';
      else {
        state={activity:'running',cursor:state.cursor+1,runId:'run-'+ ++serial};
        value={accepted:true,runId:window.precise?state.runId:null};
      }
    } else if (action === 'member-stop') value={requested:true,runId:args.runId};
    else if (action === 'member-subscribe') {
      value={subscription:'sub-'+ ++serial,cursor:args.after};
      if (window.early) {
        state={activity:'running',cursor:2,runId:'early'};
        eventFor(value.subscription,args.handle,{cursor:2,kind:'agent_start',runId:'early'});
      }
    } else if (action === 'member-unsubscribe') value={removed:true};
    else throw Error('Unexpected call '+action);
    const reply = () => workInspectorPanelReply(JSON.stringify({id,value,error}));
    if (window.hold===action) window.release=reply;
    else reply();
  }}}};
  workInspectorPanelMount(html);
}
(async()=>{
  const browser=await require('playwright').chromium.launch();
  let page;
  const errors=[], $=(q)=>page.frameLocator('iframe').locator(q),
    idle=()=>$('#mail[aria-busy=false]').waitFor(),
    click=async(id)=>{await $('#'+id).click();await idle();},
    log=(name)=>page.evaluate((name)=>calls.filter((x)=>x.action===name).map((x)=>x.args),name),
    notice=(re)=>$('#result').filter({hasText:re}).waitFor(),
    status=(text)=>$('#memberState').filter({hasText:text}).waitFor(),
    shot=async(name)=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')});};
  async function mount(){
    if(page)await page.close();
    page=await browser.newPage({ viewport:{width:390,height:920}, deviceScaleFactor:2 });
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4000);
    await page.setContent('<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>');
    await page.addScriptTag({content:bridge});await page.evaluate(setup,{html,values});await idle();
    assert.equal((await log('session')).length,0);
    await $('#mailList').getByText('带到成员会话',{exact:true}).click();await idle();
    assert.equal(await $('#memberDraft').inputValue(),note);
    assert.equal((await log('member-send')).length,0);
  }
  try {
    await mount();await click('memberRole');await click('memberRole');
    const draft = await $('#memberDraft').inputValue();
    assert.equal(draft, '项目成员「质量保障」\n职责：核对证据\n\n' + note);
    assert.doesNotMatch(draft,/私有记忆/);
    await $('#mailBot').selectOption(b);assert.equal(await $('#memberDraft').inputValue(),'');
    await $('#mailBot').selectOption(a);assert.equal(await $('#memberDraft').inputValue(),draft);
    await click('memberCreate');await status('空闲');
    assert.deepEqual(await log('member-create'),[{tools:'read'}]);
    assert.match(await $('#memberResources').textContent(),/核对规范/);
    await page.setViewportSize({width:280,height:920});
    assert.ok(await $('body').evaluate((x)=>x.scrollWidth<=innerWidth));
    await page.setViewportSize({width:395,height:920});
    await $('#memberBound summary').click();
    await require('./theme.cjs')(page,$,()=>shot('member-bound'));
    assert.equal(await $('#memberDraft').inputValue(),draft);
    await page.evaluate(()=>window.early=true);
    await click('memberWatch');await status('运行中');
    assert.deepEqual(await log('member-subscribe'),[{handle:'handle-1',after:0}]);
    assert.ok(await $('#memberSend').isDisabled());
    await page.evaluate(()=>{
      eventFor('other','handle-1',{kind:'reset'});
      eventFor('sub-2','handle-1',{kind:'agent_settled',cursor:1,runId:'other'});
      state={activity:'running',runId:'new-main',cursor:3};
    });
    await click('memberStop');await notice(/运行已变化/);
    assert.equal((await log('member-stop')).length,0);
    await click('memberStop');assert.deepEqual(await log('member-stop'),[{handle:'handle-1',runId:'new-main'}]);
    assert.equal(await $('#memberStop').isVisible(),false);
    await page.evaluate(()=>{
      state={activity:'inactive',runId:null,cursor:4};
      eventFor('sub-2','handle-1',{kind:'agent_settled',cursor:4,runId:'new-main'});
    });
    await status('空闲');
    await page.evaluate(()=>eventFor('sub-2','handle-1',{kind:'reset'}));
    await status('待刷新');
    await page.waitForFunction(()=>calls.some((x)=>x.action==='member-unsubscribe'));
    assert.deepEqual(await log('member-unsubscribe'),[{subscription:'sub-2'}]);
    await page.evaluate(()=>window.early=false);
    await click('memberWatch');await click('memberWatch');
    assert.deepEqual((await log('member-unsubscribe')).at(-1),{subscription:'sub-3'});
    await page.evaluate(()=>resources.tools.push('write'));
    await click('memberSend');await notice(/资源已变化/);
    assert.equal((await log('member-send')).length,0);
    await page.evaluate(()=>resources.tools=['read']);await click('memberRead');
    await $('#memberDraft').fill('/invalid');await click('memberSend');await notice(/普通消息/);
    await $('#memberDraft').fill(note);await page.evaluate(()=>window.cancel=true);
    await click('memberSend');await notice(/已取消/);assert.equal(await $('#memberDraft').inputValue(),note);
    await page.evaluate(()=>window.cancel=false);await click('memberSend');
    assert.deepEqual((await log('member-send')).at(-1),{handle:'handle-1',text:note});
    await status('运行中');assert.equal(await $('#memberDraft').inputValue(),'');
    assert.equal((await log('flow-start')).length,0);assert.equal((await log('bots-set')).length,0);
    assert.ok(await $('#memberStop').isHidden());
    assert.match(await $('#memberEvents').textContent(),/未能匹配/);
    await shot('member-followup');
    await $('#mailBot').selectOption(b);
    await page.evaluate(()=>{resources.tools=[];state={activity:null,runId:null,cursor:6};});
    await click('memberOpen');await status('未见主运行');assert.deepEqual(await log('member-open'),[{}]);
    assert.equal(await $('#memberRoster button').count(),2);
    await page.evaluate(()=>state.activity='awaitingApproval');
    await click('memberRead');
    assert.ok(await $('#memberSend').isDisabled());
    assert.match(await $('#memberCount').innerText(),/1 待审批/);
    await shot('member-team');
    await page.evaluate(()=>state.activity=null);await click('memberRead');
    await $('#memberDraft').fill('待核对的请求');await page.evaluate(()=>window.lose=true);
    await click('memberSend');await notice(/勿重复/);assert.ok(await $('#memberSend').isDisabled());
    await page.evaluate(()=>workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'session',value:{id:'different'}})));
    await status('未关联');assert.equal(await $('#memberRoster button').count(),0);
    await mount();await click('memberOpen');
    await page.evaluate(()=>resources.truncated=true);await click('memberRead');
    assert.ok(await $('#memberSend').isDisabled());
    await page.evaluate(()=>resources.truncated=false);await click('memberRead');
    await page.evaluate((k)=>values[k].items[0].text='另一个窗口更新',mail);
    await click('memberSend');await notice(/已更新/);assert.equal((await log('member-send')).length,0);
    await mount();await click('memberCreate');
    await page.evaluate(()=>window.hold='member-resources');
    await $('#memberSend').click();await page.waitForFunction(()=>!!window.release);
    await page.evaluate(()=>{
      workspace={...workspace,project:{id:'two',name:'其他项目'}};
      workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'workspace',value:workspace}));
      release();
    });
    await $('#project').filter({hasText:'其他项目'}).waitFor();
    assert.equal((await log('member-send')).length,0);
    assert.equal(await $('#memberDraft').inputValue(),'');
    await mount();await page.evaluate(()=>window.noSend=true);await click('memberOpen');assert.ok(await $('#memberSend').isDisabled());
    await page.evaluate(()=>{window.noSend=false;window.precise=true;});await click('memberRead');
    await click('memberSend');await status('运行中');assert.ok(await $('#memberStop').isVisible());
    await page.evaluate(()=>window.noStop=true);await click('memberRead');assert.ok(await $('#memberStop').isHidden());
    await page.evaluate(()=>{window.noStop=false;state.runId='other-run';state.cursor++;});await click('memberRead');assert.ok(await $('#memberStop').isHidden());
    await mount();await click('memberOpen');await $('#sessionFlow summary').click();
    await page.evaluate(()=>{window.legacy=true;resources.tools.push('agent_flow');});
    await click('flowCatalog');await notice(/不支持会话工具/);assert.equal((await log('agent_flow')).length,0);
    await page.evaluate(()=>window.legacy=false);await click('flowCatalog');
    await $('#flowTemplate').selectOption('audit');assert.ok(await $('#memberSend').isDisabled());
    await click('toolPreview');await $('#toolRun').waitFor();
    const first=(await log('agent_flow'))[0];assert.deepEqual(Object.keys(first).sort(),['arguments','generation','handle','requestId','schemaId']);
    assert.equal(first.handle,'handle-1');assert.equal(first.arguments.goal,note);assert.equal(first.arguments.mode,'read');
    assert.equal(first.arguments.action,'plan');assert.deepEqual(first.arguments.tasks[2].deps,[1,2]);
    await $('#memberDraft').fill('核对订单退款与跨月抵扣规则');assert.ok(await $('#toolRun').isHidden());await click('toolPreview');
    await page.evaluate(()=>window.generation='421153ac-bd8e-4456-ac55-525075ce5c10');await click('toolRun');
    await notice(/工具已变化/);assert.equal((await log('agent_flow')).length,2);
    await click('flowCatalog');await click('toolPreview');await shot('relay-plan');await click('toolRun');
    assert.equal((await log('agent_flow')).at(-1).arguments.action,'run');
    assert.match(await $('#toolStatus').innerText(),/完成 4\/4/);assert.match(await $('#toolOutput').innerText(),/执行报告/);
    await click('toolReply');assert.match(await $('[aria-label="答复内容"]').inputValue(),/通过/);
    assert.equal((await log('bots-set')).length,0);await click('toolClear');await click('flowCatalog');
    await page.evaluate(()=>window.defer=true);await click('toolPreview');await $('#toolCancel').waitFor();
    await page.evaluate(()=>{deliver({},'foreign');deliver({callId:'unrelated'});});await click('toolCancel');
    const cancel=(await log('member-cancel'))[0];assert.equal(cancel.handle,first.handle);assert.match(cancel.callId,/^task-/);
    assert.ok(await $('#toolRun').isHidden());await page.evaluate(()=>deliver({cancelled:true}));
    await $('#toolStatus').filter({hasText:'已取消'}).waitFor();await click('toolClear');await click('flowCatalog');
    await click('toolPreview');await page.evaluate(()=>deliver({unknown:true}));await $('#toolStatus').filter({hasText:'结果未知'}).waitFor();
    assert.ok(await $('#toolPreview').isHidden());assert.ok(await $('#flowCatalog').isDisabled());
    await click('toolClear');await click('flowCatalog');await page.evaluate(()=>window.lostTool=true);
    await click('toolPreview');await notice(/受理回执/);
    const requests=await log('agent_flow');assert.equal(new Set(requests.map(x=>x.requestId)).size,requests.length);
    const request=requests.at(-1);assert.match(request.requestId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    await page.evaluate(()=>{window.saved=receipt;window.receipt={state:'notFound'};});await click('toolReceipt');await notice(/人工核对/);
    await page.evaluate(()=>window.receipt={callId:saved.callId,state:'pending'});await click('toolReceipt');assert.ok(await $('#toolCancel').isVisible());
    await page.evaluate(()=>window.receipt=saved);await click('toolReceipt');await $('#toolRun').waitFor();
    assert.equal((await log('agent_flow')).length,requests.length);
    assert.deepEqual((await log('member-receipt')).at(-1),{handle:request.handle,requestId:request.requestId});
    await page.evaluate(()=>{workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'session',value:{id:'next'}}));deliver();});
    await status('未关联');assert.equal(await $('#toolOutput').textContent(),'');
    assert.deepEqual(errors,[]);
    console.log('Full member sessions: grants, drafts, events, run changes, revocation boundaries and project isolation passed');
  } catch(e) { console.error(errors,await $('body').innerText().catch(()=>''));throw e; }
  finally {await browser.close();}
})().catch((e)=>{console.error(e);process.exitCode=1;});
