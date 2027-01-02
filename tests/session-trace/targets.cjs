// Offline tests in the host's actual sandbox bridge. No external trace service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = process.env.BROWSER || 'chromium';
const bridge = fs.readFileSync(process.argv[2], 'utf8');
const trace = path.resolve(__dirname, '../../plugins/session-trace');
const flow = process.argv[3] || path.resolve(__dirname, '../../plugins/rpi-agent-flow');
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const targets = new Map();
for (const [root, target, ids] of [[trace, 'trace', ['trace-marker','trace-message','trace-turn','trace-tool']],
                                  [flow, 'flow', ['flow-tree','flow-plan','flow-goal']]]) {
  const manifest = JSON.parse(read(root, 'plugin.json'));
  const spec = JSON.parse(read(root, 'panels/component.json'));
  assert.equal(manifest.engines.work, root === trace ? '>=0.1.96, <0.2.0' : '>=0.1.94, <0.2.0');
  if (root === trace) {
    // No inline controls, decorations or plugin-action buttons on transcript rows.
    assert.deepEqual(manifest.contributions.map(({id,slot}) => [id,slot]), [
      ['open-trace', 'composer.footer.items'], ['trace', 'inspector.tabs'],
      ['trace-marker', 'conversation.message.context.menu'],
      ['trace-message', 'conversation.message.context.menu'],
      ['trace-tool', 'conversation.tool.context.menu'],
      ['trace-turn', 'conversation.turn.context.menu'],
    ]);
    assert.equal(manifest.contributions[0].icon, 'workflow');
    assert.deepEqual(manifest.contributions[0].action, {type:'openPanel', target:'trace'});
  }
  assert.equal(manifest.version, spec.version);
  assert.equal(spec.actions.take.capability, 'desktop.takeUiAction');
  const html = read(root, 'panels/' + spec.panels.find(p => p.id === target).entry);
  assert(Buffer.byteLength(html) <= 65536);
  for (const id of ids) {
    const item = manifest.contributions.find(x => x.id === id);
    assert.equal(item.scope, 'session');
    assert.deepEqual(item.action, {type: id === 'trace-marker' ? 'openPanel' : 'runAction', target});
    targets.set(id, {html, slot:item.slot});
  }
}
const text = (text, truncated = false) => ({text, truncated});
const tool = (name, callId = 'request') => ({kind:'tool', name, callId, status:'completed'});
const result = (name, content, callId = 'request') => ({role:'toolResult', name, id:'result-' + callId, callId, isError:false, text:text(content)});
const assistant = (name, input) => ({role:'assistant', id:'answer', text:text('response'), usage:{totalTokens:17}, calls:[{id:'request',name,input}]});
const user = {role:'user', id:'question', text:text('question')};
const cursor = {beforeId:'before',leafId:'leaf'};
const pageOf = (messages, nextCursor = null) => ({messages, nextCursor, olderUnavailable:false});
const history = pageOf([user, assistant('read',text('parameters', true)), {...result('read','<b>failure</b>'), isError:true},
  {role:'assistant',id:'end',text:text('end'),calls:[]}]);
const plan = {action:'run',goal:'original goal',parallel:1,mode:'read',tasks:[{role:'Review',task:'Review docs',deps:[]}]};
const receipt = (goal, id) => result('agent_flow','FLOW/1 '+JSON.stringify({plan:{...plan, goal},rows:[{state:'done',start:0,end:20,turns:1,summary:'verified'}]}),id);
async function run() {
  const browser = await require('playwright')[engine].launch();
  try {
    let page;
    const errors = [];
    async function check() {
      if (!page) return;
      const calls = await page.evaluate(() => window.calls);
      assert.equal(calls.filter(x => x === 'take').length, 1);
      assert(calls.every(x => ['take','session','flow-state','trace','read-trace'].includes(x)), calls.join(','));
      assert.deepEqual(errors, []);
      await page.close();
    }
    async function mount(action, context, pages, options = {}) {
      await check();
      const {html, slot} = targets.get(action);
      page = await browser.newPage({viewport:{width:340,height:840}});
      page.setDefaultTimeout(4000);
      page.on('pageerror', e => errors.push(e));
      await page.setContent('<style>body{margin:0}iframe{border:none;width:100%;height:100vh}</style><body></body>');
      await page.addScriptTag({content:bridge});
      await page.evaluate(({html, invocation, pages, options}) => {
        window.calls = [];
        window.webkit = {messageHandlers:{workInspectorPanel:{postMessage(raw){
          if (raw === 'ready') return;
          const {action, id, arguments: args} = JSON.parse(raw);
          calls.push(action);
          const answer = (value, error) => workInspectorPanelReply(JSON.stringify({id,value,error}));
          if (action === 'take') {
            if (options.hold) window.release = () => answer(invocation);
            else answer(invocation, options.deny ? 'denied' : undefined);
          } else if (action === 'session') answer({value:{activity:'inactive',id:'s'}});
          else if (action === 'flow-state') answer({subscribed:true,value:null});
          else if (['trace','read-trace'].includes(action)) {
            const next = pages.shift();
            if (args.cursor) window.older = args.cursor;
            if (options.holdHistory) window.releaseHistory = () => answer(next);
            else answer(next, next ? undefined : 'revoked');
          } else answer(null,'unexpected');
        }}}};
        workInspectorPanelMount(html);
      },{html, invocation:context ? {action,slot:options.slot ?? slot,context} : null,pages,options});
      await page.waitForFunction(() => calls.includes('take'));
      return page.frameLocator('iframe');
    }
    let f = await mount('trace-marker', null, [history]);
    await f.locator('#detail').getByText('end').waitFor();
    assert(await f.locator('#origin').isHidden());
    f = await mount('trace-message',{kind:'message',role:'user',row:'user/question'},[history]);
    await f.getByText(/用户消息 · 已定位/).waitFor();
    assert.equal(await f.locator('#detail h1').textContent(),'question');
    f = await mount('trace-message',{kind:'message',role:'user',row:'user/question'},[history],{slot:'conversation.message.footer'});
    await f.locator('#detail').getByText('end').waitFor();
    assert(await f.locator('#origin').isHidden());
    f = await mount('trace-message',{kind:'message',role:'assistant',row:'text/answer-text-2'},[history]);
    await f.locator('#detail').getByText('response').waitFor();
    await f.locator('#tree').getByText('question').click();
    await f.locator('#detail').getByText('1 项 · 完成 0 · 失败 1 · 未知 0').waitFor();
    assert.match(await f.locator('#detail').textContent(),/17（1\/2/);
    f = await mount('trace-turn',{kind:'turn',row:'text/end-text-0',calls:2,failed:1,files:3},[history]);
    await f.getByText(/回合快照 · 调用 2 · 失败 1 · 文件 3 · 已定位/).waitFor();
    assert.equal(await f.locator('#detail h1').textContent(),'question');
    f = await mount('trace-tool',tool('read'),[pageOf([result('read','unrelated','different')],cursor),history]);
    await f.getByText(/未能唯一匹配/).waitFor();
    assert.equal(await f.locator('#detail').textContent(),'');
    await f.locator('#earlier').click();
    await f.locator('#detail').getByText('<b>failure</b>').waitFor();
    assert.equal(await f.locator('#detail b').count(),0);
    assert.match(await f.locator('#detail').textContent(),/parameters内容已截断/);
    assert.deepEqual(await page.evaluate(() => window.older),cursor);
    await f.getByText('查看发起请求').click();
    await f.locator('#detail').getByText('response').waitFor();
    await f.locator('#refresh').click();
    await f.getByText('revoked').waitFor();
    assert.equal(await f.locator('#detail').textContent(),'');
    f = await mount('trace-tool',tool('read'),[history],{deny:true});
    await f.locator('#detail').getByText('end').waitFor();
    assert(await f.locator('#origin').isHidden());
    f = await mount('trace-turn',{kind:'turn',row:'user/question',calls:0,failed:1,files:0},[history]);
    await f.locator('#detail').getByText('end').waitFor();
    assert(await f.locator('#origin').isHidden());
    f = await mount('flow-tree',tool('agent_flow'),[pageOf([receipt('other','another')],cursor),pageOf([receipt('correct','request')])]);
    await f.getByText(/已加载历史中未找到结果/).waitFor();
    assert.equal(await f.locator('#board').textContent(),'');
    await f.locator('#older').click();
    await f.locator('#board').getByText('correct',{exact:true}).waitFor();
    await f.locator('#board details[open] .node').getByText('完成').waitFor();
    await f.getByText('全部记录').click();
    await f.locator('#history').selectOption('0');
    await f.getByText('other',{exact:true}).waitFor();
    const planCall = tool('plan_mode_complete');
    const call = assistant(planCall.name,text(JSON.stringify({plan:'Read the proposal'})));
    const response = result(planCall.name,'saved');
    f = await mount('flow-plan',planCall,[pageOf([call,response])]);
    await f.getByText('载入只读复核编排').click();
    assert.equal(await f.locator('#goal').inputValue(),'Read the proposal');
    assert.equal(await f.locator('#mode').inputValue(),'read');
    f = await mount('flow-plan',planCall,[pageOf([{...call,calls:[{...call.calls[0],input:{...call.calls[0].input,truncated:true}}]},response])]);
    await f.getByText('saved').waitFor();
    assert.equal(await f.getByText('载入只读复核编排').count(),0);
    f = await mount('flow-goal',{kind:'message',role:'goal',row:'goal/notice'},[pageOf([result('goal','Paused'),result('other','unrelated','b')])]);
    await f.getByText('Paused').waitFor();
    assert.doesNotMatch(await f.locator('#origin').textContent(),/unrelated/);
    await f.locator('#refresh').click();
    await f.getByText(/revoked/).waitFor();
    assert.equal(await f.locator('#origin').textContent(),'');
    f = await mount('flow-tree',tool('agent_flow'),[pageOf([receipt('outdated','request')])],{holdHistory:true});
    await page.waitForFunction(() => !!window.releaseHistory);
    await f.getByText('会话空闲').waitFor();
    await page.evaluate(() => {
      workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'session',value:{id:'different',activity:'inactive'}}));
      window.releaseHistory();
    });
    await f.getByText(/会话已变更/).waitFor();
    assert.equal(await f.locator('#board').textContent(),'');
    f = await mount('flow-tree',tool('agent_flow'),[pageOf([receipt('one','request'),receipt('two','request')])]);
    await f.getByText(/无法唯一定位/).waitFor();
    assert.equal(await f.locator('#board').textContent(),'');
    f = await mount('flow-tree',tool('functions.spawn_agent'),[pageOf([result('functions.spawn_agent','worker response')])]);
    await f.getByText('worker response').waitFor();
    for (const options of [{deny:true},{hold:true},{}]) {
      f = await mount('flow-plan',options.hold || options.deny ? planCall : tool('agent_flow'),[], options);
      await f.getByText('会话空闲').waitFor();
      await f.locator('#goal').fill('local only');
      if (options.hold) await page.evaluate(() => window.release());
      await f.locator('#goal').evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await f.locator('#goal').inputValue(),'local only');
      assert(await f.locator('#records').isHidden());
      assert(!await page.evaluate(() => calls.includes('trace')));
    }
    await check();
    console.log(engine,'conversation trace and Flow actions passed');
  } finally { await browser.close(); }
}
run().catch(e => {console.error(e); process.exitCode = 1;});
