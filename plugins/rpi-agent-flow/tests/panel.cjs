// Run with Playwright and WorkrPi's actual sandbox bootstrap. The host replies are fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = process.env.BROWSER || 'chromium';
const html = fs.readFileSync(path.join(process.argv[4] || path.resolve(__dirname, '..'), 'panels/flow.html'), 'utf8');
assert.ok(Buffer.byteLength(html) <= 64 * 1024);
const bridge = fs.readFileSync(process.argv[2], 'utf8');
const output = fs.readFileSync(process.argv[3], 'utf8');
const result = JSON.parse(output.split('\n')[0].slice(7));
const record = (id, data) => ({
  role: 'toolResult',
  name: 'agent_flow',
  callId: id,
  text: { text: 'FLOW/1 ' + JSON.stringify(data) },
});

async function main() {
  const browser = await require('playwright')[engine].launch({ executablePath: process.env.BROWSER_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 410, height: 990 } });
    page.setDefaultTimeout(3500);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err));
    await page.setContent(
      '<style>body{margin:0}iframe{border:none;width:100%;height:100vh}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate((html) => {
      window.drafts = [];
      window.messages = [];
      window.webkit = {
        messageHandlers: {
          workInspectorPanel: {
            postMessage(raw) {
              if (raw === 'ready') return;
              const { action, id, arguments: args } = JSON.parse(raw);
              if (html.includes('<html lang="zh-CN" data-compat>') && action.startsWith('flow-'))
                throw Error('Unsupported action on stock desktop');
              let value;
              if (action === 'draft') {
                window.drafts.push(args.text);
                value = { inserted: true };
              } else if (action === 'bots-get' && args.key === 'flow.focus.v1') {
                window.focusReads = (window.focusReads || 0) + 1;
                value = { found: true, value: { time: Date.now(), ...window.hint } };
              }
              else if (action === 'take') value = null;
              else if (action === 'session') value = { value: { activity: 'inactive' } };
              else if (action === 'trace') value = { messages: window.messages };
              else if (action === 'flow-state') {
                if(args.roomPage && window.readFailure){
                  workInspectorPanelReply(JSON.stringify({id,error:window.readFailure}));
                  return;
                }
                if(args.roomPage && window.delivering){
                  workInspectorPanelReply(JSON.stringify({id,value:{busy:true}}));
                  return;
                }
                value = args.roomPage ? { messages:[], agents:window.members || [] } : args.models ? { models: [
                  { provider: 'local', id: 'analyst' }, { provider: 'cloud', id: 'analyst' },
                  { provider: 'local', id: 'coder' }, { provider: 'local', id: 'lead' },
                ] } : args.history ? [
                  { id: 'run-1', goal: '检查桌面应用的安装流程', updated: 1783395600000, done: 1, total: 3, waiting: 1 },
                  { id: 'run-0', goal: '验证新会话的项目配置和启动流程', updated: 1783377600000, done: 2, total: 4, waiting: 2 },
                ] : { subscribed: true, field: 'agentFlow', value: window.restored || null };
              }
              else if (action === 'flow-start') {
                window.plan = args;
                value = { id: 'run-1' };
              } else if (action === 'flow-control') {
                window.operations ??= [];
                window.operations.push(args);
                if (args.operation.startsWith('room')) {
                  const agent='c113058a-9861-4712-9be0-f299d3ca1137';
                  let receipt={seq:4};
                  if(args.operation==='roomCreate'){
                    window.automation=null;
                    window.members=Array.from({length:args.count},(_,i)=>({id:`member-${i}`,name:`Worker ${i+1}`}));
                    window.room={local:true,key:'local-binding',room:'private',kind:'human',name:'本机团队',display:'本机用户',
                      peers:window.members.map((m,index)=>({index,member:m.id,name:m.name}))};
                    receipt={agents:window.members,messages:[]};
                  } else if(args.operation==='roomBind'){
                    window.members=args.kind==='human'?[{name:'测试助手',id:agent}]:[];
                    window.room={peers:args.kind==='human'?[{index:1,member:agent,name:'测试助手'}]:[],name:'发布协作',display:args.kind==='human'?'项目负责人':'交付助手',kind:args.kind,key:'binding',room:args.room};
                    receipt={agents:window.members,messages:[
                      {seq:1, messageId:'uuid-1', sender:{name:'测试助手'},text:'安装回归已完成，等待桌面端复核。'},
                      {seq:2, messageId:'uuid-2', sender:{name:'发布协调者'},text:'核对 macOS 安装包的签名及校验值。',task:{taskSeq:2,state:'queued'}},
                    ]};
                  } else if(args.operation==='roomLeave'){window.room=null;window.automation=null;receipt=null;}
                  else if(args.operation==='roomAsk') {receipt={seq:5}; window.room={...window.room,key:'asked',thread:{from:0,to:1,attempt:1,peerAttempt:2,seq:5}};}
                  else if(args.operation==='roomAnswer') window.room={...window.room,key:'answered',thread:null};
                  else if(args.operation==='roomClaim') window.room={...window.room,key:'claim',claim:{seq:2,text:'核对 macOS 安装包的签名及校验值。'}};
                  else if(args.operation==='roomFinish')window.room={...window.room,key:'settled',claim:null};
                  else if(args.operation==='roomAutomate'){
                    window.room={...window.room,key:'authorized'};
                    window.automation={active:true,token:'grant1',rounds:args.rounds,calls:0,from:0,to:1,status:'正在核对公开提问'};
                  } else if(args.operation==='roomRevoke') window.automation={...window.automation,active:false,status:'已撤销'};
                  value={binding:window.room,receipt,automation:window.automation};
                } else if (args.operation === 'restore') {
                  window.restored = { ...window.fixture, id: args.id, goal: '已恢复的批次', storage_error: 'disk' };
                  value = { id: args.id };
                } else if (args.operation === 'inspect') {
                  value = { items: [
                    { index: 0, attempt: 1, digest: 'a'.repeat(64), files: ['README.md'], check: '',
                      patch: 'diff --git a/README.md b/README.md\n@@ -10,2 +10,2 @@\n ## 安装插件\n-rpi-work install demo.tar\n+rpi-work install ./dist/demo.tar\n' },
                    { index: 1, attempt: 1, digest: 'b'.repeat(64), files: ['tests/install.py'], check: '',
                      patch: 'diff --git a/tests/install.py b/tests/install.py\n@@ -12,1 +12,2 @@\n assert app.ready\n+assert app.version == expected\n' },
                    { index: 2, attempt: 1, files: ['CHANGELOG.md'], truncated: true, patch: '+<img src=x onerror=alert()>' },
                  ] };
                } else if (args.operation === 'integrate') {
                  value = { token: 'conflict', path: '/project/integration-demo', branch: 'rpi-agent-flow/demo/integration-demo', applied: [1], error: '#2 补丁冲突，已停止。' };
                } else value = { submitted: true };
              } else if (action === 'flow-open') {
                window.openRequest = args;
                value = { opened: true };
              } else throw Error(action);
              workInspectorPanelReply(JSON.stringify({ id, value }));
            },
          },
        },
      };
      workInspectorPanelMount(html);
    }, html);
    const frame = page.frameLocator('iframe');
    const find = (selector) => frame.locator(selector);
    const click = (selector) => find(selector).click();
    const screenshot = async (name) => {
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
    };
    await frame.getByText('会话空闲').waitFor();
    if (!html.includes(' data-compat>')) {
      const worker = { role:'审查', state:'failed', attempt:2, session:'fixture', activity:[], deps:[], text:'', task:'核对' };
      // The only effect of a fresh, matching pointer is keyboard focus.
      for (const [n, change] of [{time:0},{attempt:1},{state:'done'},{id:'other'},{}].entries()) {
        await page.evaluate(({n, change, worker}) => {
          const id = `test-${n}`;
          window.hint = {id, index:0, attempt:2, state:'failed', ...change};
          workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'agentFlow',value:{id,base:'abc',goal:'test',workers:[worker]}}));
        },{n, change, worker});
        await page.waitForFunction(n => window.focusReads === n + 1,n);
        await find('.live-worker').waitFor();
        if (n === 4) await find('.live-worker.located:focus').waitFor();
        else assert.equal(await find('.live-worker.located').count(), 0);
      }
      const uuid='782e751f-8655-408f-878d-6f8705bd39bb';
      for(const [n, change] of [{time:0},{room:'not-a-room'},{},{id:'wrong'}].entries()) {
        await page.evaluate(({n,change,worker,uuid})=>{
          const id=`room-${n}`;
          window.hint={id,index:9,room:uuid,...change};
          workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'agentFlow',value:{id,base:'abc',goal:'test',workers:[worker]}}));
        },{n,change,worker,uuid});
        await page.waitForFunction(n => window.focusReads === n+6,n);
        await find('#mess').waitFor({state:n===1||n===2?'visible':'hidden'});
        assert.equal(await find('#roomId').inputValue(),n===2?uuid:'');
      }
      assert.equal(await page.evaluate(()=>window.operations),undefined);
      await click('#composeTab');
    }
    await click('#example');
    assert.equal(await find('.task').count(), 3);
    assert.equal(await find('#graph .stage').count(), 2);
    // Prime WebKit's computed style cache in the hidden Mess subtree, then
    // check that the dark theme is cleared without reopening the worker tab.
    const roomButton = find('#createRoom');
    const checkHiddenRoom = async () => {
      assert.ok(await roomButton.isHidden());
      assert.equal(await roomButton.evaluate(el => getComputedStyle(el).backgroundColor),
        await find('body').evaluate(el => getComputedStyle(el).color));
    };
    await checkHiddenRoom();
    await require('./theme.cjs')(page,find,()=>screenshot('flow-dark'));
    await checkHiddenRoom();
    await screenshot('compose');
    await click('#auto summary');
    await click('#split');
    await find('#notice').waitFor();
    const split = await page.evaluate(() => window.drafts[0]);
    assert.match(split, /action=plan/);
    await click('#run');
    await page.waitForFunction(() => window.drafts.length === 2);
    const plan = JSON.parse((await page.evaluate(() => window.drafts[1])).split('\n').at(-1));
    assert.deepEqual(plan.tasks[2].deps, [1, 2]);
    assert.equal(plan.mode, 'read');
    await find('.task button').first().click();
    assert.equal(await find('.deps input:checked').count(), 1);
    await click('#run');
    await page.waitForFunction(() => window.drafts.length === 3);
    assert.deepEqual(
      JSON.parse((await page.evaluate(() => window.drafts[2])).split('\n').at(-1)).tasks[1].deps,
      [1],
    );
    await page.evaluate(
      (msg) => {
        window.messages = [msg];
      },
      record('plan', { plan: { ...result.plan, action: 'plan' }, rows: [] }),
    );
    await click('#historyTab');
    await frame.getByText('计划 · 未执行').waitFor();
    await click('#board button');
    await click('#board button');
    assert.equal(await find('#goal').inputValue(), result.plan.goal);
    await click('#historyTab');
    await page.evaluate(() =>
      workInspectorPanelEvent(
        JSON.stringify({ type: 'hostState', field: 'session', value: { activity: 'running' } }),
      ),
    );
    await find('#live').waitFor();
    await page.evaluate(
      (msg) => {
        window.messages.push(msg);
        workInspectorPanelEvent(
          JSON.stringify({ type: 'hostState', field: 'session', value: { activity: 'inactive' } }),
        );
      },
      record('run', result),
    );
    await frame.getByText('成功 3/3').waitFor();
    assert.equal(await find('.segment').count(), 3);
    await screenshot('timeline');
    await page.setViewportSize({ width: 860, height: 800 });
    await find('.delivery').first().click();
    await find('.focus select').selectOption('1');
    assert.equal(await find('.worker-pane').count(), 2);
    await find('.focus textarea').fill('请补充验证证据');
    await screenshot('compare');
    await click('#refresh');
    await find('.lead').click();
    await find('.member').nth(1).click();
    await find('.focus select').selectOption('1');
    assert.equal(await find('.focus textarea').inputValue(), '请补充验证证据');
    await click('.focus .primary');
    await page.waitForFunction(() => window.drafts.length === 4);
    const reply = await page.evaluate(() => window.drafts.at(-1));
    assert.match(reply, /请补充验证证据/);
    assert.match(reply, /测试已核对/);
    assert.doesNotMatch(reply, /两份报告均已收齐/);
    const reversed = structuredClone(result);
    [reversed.rows[1].end, reversed.rows[0].end] = [reversed.rows[0].end, reversed.rows[1].end];
    await page.evaluate((msg) => window.messages.push(msg), record('later', reversed));
    await click('#refresh');
    await find('.delivery').first().waitFor();
    assert.match(await find('.delivery').first().textContent(), /#2 测试/);
    await page.setViewportSize({ width: 315, height: 950 });
    await page.evaluate(() => workInspectorPanelTheme(JSON.stringify({ mode: 'dark' })));
    await find('html[data-theme=dark]').waitFor();
    assert.ok(await find('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    const bad = structuredClone(result);
    bad.rows[0].state = 'failed';
    bad.rows[0].summary = '<img src=x onerror=alert()>';
    bad.rows[2].state = 'blocked';
    await page.evaluate((msg) => window.messages.push(msg), record('failure', bad));
    await click('#refresh');
    await frame.getByText('成功 1/3').waitFor();
    assert.equal(await find('img').count(), 0);
    assert.equal(await find('.segment').count(), 2);
    await page.evaluate(
      (msg) => window.messages.push(msg),
      record('blocked-demo', {
        ...bad,
        rows: bad.rows.map((row, i) => ({
          ...row,
          summary: ['未找到安装说明', '验证命令可用', '依赖 #1 未成功，未启动。'][i],
        })),
      }),
    );
    await click('#refresh');
    await frame.getByText('未找到安装说明').waitFor();
    await screenshot('blocked');
    await click('#retry');
    await click('#retry');
    assert.equal(await find('.task').count(), 2);
    assert.equal(await find('.deps input:checked').count(), 1);
    await click('#run');
    await page.waitForFunction(() => window.drafts.length === 5);
    const retry = JSON.parse((await page.evaluate(() => window.drafts.at(-1))).split('\n').at(-1));
    assert.deepEqual(
      retry.tasks.map((t) => t.role),
      ['文档', '汇总'],
    );
    assert.deepEqual(retry.tasks[1].deps, [1]);
    assert.equal(retry.goal, result.plan.goal);
    assert.doesNotMatch(retry.tasks[0].task, /验证命令可用/);
    assert.match(retry.tasks[1].task, /验证命令可用/);
    assert.equal(retry.mode, 'read');
    assert.ok(await find('#delegate').isHidden());
    await click('#auto summary');
    await click('#delegate');
    await page.waitForFunction(() => window.drafts.length === 6);
    const auto = await page.evaluate(() => window.drafts.at(-1));
    assert.match(auto, /action=run，parallel=2，mode=read/);
    assert.doesNotMatch(auto, /合并两份报告/);
    assert.ok(await find('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await click('#example');
    await click('#example');
    if (html.includes('<html lang="zh-CN" data-compat>')) {
      assert.equal(await find('#isolated').count(), 0);
      assert.deepEqual(errors, []);
      console.log(engine, 'stock desktop panel passed');
      return;
    }
    await find('#mode').selectOption('isolated');
    assert.ok(await find('#auto').isHidden());
    await click('#run');
    await find('#workers').waitFor();
    const isolated = await page.evaluate(() => window.plan);
    assert.deepEqual(Object.keys(isolated).sort(), ['goal', 'parallel', 'tasks']);
    assert.deepEqual(isolated.tasks[2].deps, [1, 2]);
    const live = {
      id: 'run-1',
      base: 'ead17b9cfb2452e',
      goal: isolated.goal,
      workers: isolated.tasks.map((t, i) => ({
        ...t,
        attempt: 1,
        state: ['running', 'approval', 'waiting'][i],
        path: i < 2 ? '/work/rpi-agent-flow-demo/worker-' + (i + 1) : '',
        branch: 'rpi-agent-flow/demo/' + (i + 1),
        session: i < 2 ? 'session-' + i : null,
        activity: i === 0 ? ['read · Completed', 'bash · Running'] : [],
        text: i === 0 ? '正在核对 README 中的命令。' : '',
        start: i < 2 ? 10 : null,
        end: null,
      })),
    };
    const emit = (data) =>
      page.evaluate(
        (value) => workInspectorPanelEvent(JSON.stringify({ type: 'hostState', field: 'agentFlow', value })),
        data,
      );
    await emit(live);
    await frame.getByText('需要你处理').waitFor();
    assert.ok(await find('.live-worker').last().locator('button').first().isDisabled());
    assert.ok(await find('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await page.setViewportSize({ width: 830, height: 810 });
    await screenshot('worktrees');
    await find('.live-worker button').first().click();
    await page.waitForFunction(() => Boolean(window.openRequest));
    assert.deepEqual(await page.evaluate(() => window.openRequest), { id: 'run-1', index: 0 });
    const operation = async (count) => {
      await page.waitForFunction((n) => window.operations?.length === n, count);
      return page.evaluate(() => window.operations.at(-1));
    };
    await frame.getByText('追加指令', { exact: true }).click();
    await find('#instruction').fill('保持向后兼容');
    await click('#sendWorker');
    assert.deepEqual(await operation(1), {
      id: 'run-1',
      index: 0,
      attempt: 1,
      operation: 'steer',
      text: '保持向后兼容',
    });
    await find('.controls .danger').first().click();
    assert.equal((await operation(2)).operation, 'stop');
    await frame.getByText('取消排队').click();
    assert.equal((await operation(3)).operation, 'cancel');
    await click('#extend');
    await find('#extraRole').fill('发布复核');
    await find('#instruction').fill('检查变更记录');
    await find('#extraDeps input').first().check();
    await click('#sendWorker');
    const added = await operation(4);
    assert.equal(added.index, 3);
    assert.deepEqual(added.task.deps, [1]);
    live.workers[0].text = '<img src=x onerror=alert()>已完成';
    live.workers[0].state = 'done';
    live.workers[0].end = 1500;
    await emit(live);
    await frame.getByText('成功 1/3 · 未结束 2 · 需处理 1').waitFor();
    assert.equal(await find('img').count(), 0);
    live.workers[0].text = '安装命令已核对。';
    Object.assign(live.workers[1], { state: 'question', text: '是否覆盖 macOS 之外的平台？', end: 2300 });
    Object.assign(live.workers[2], { state: 'blocked', text: '前置任务未完成。' });
    live.workers.push({
      ...live.workers[2],
      ...added.task,
      state: 'running',
      session: 'extra',
      start: 1600,
      end: null,
      text: '正在检查本次发布说明。',
    });
    live.inbox = [
      { seq: 1, index: 0, attempt: 1, ms: 1500, kind: '已交付', text: live.workers[0].text },
      { seq: 2, index: 1, attempt: 1, ms: 2300, kind: '需要答复', text: live.workers[1].text },
    ];
    await emit(live);
    await frame.getByText('答复问题', { exact: true }).waitFor();
    assert.equal(await find('.live-worker').count(), 4);
    await page.setViewportSize({ width: 1160, height: 820 });
    for (const [name, count] of [
      ['kanban', 4],
      ['graph', 4],
      ['time', 4],
      ['mail', 2],
    ]) {
      await click(`[data-view=${name}]`);
      assert.equal(await find('#compact .ticket').count(), count);
      await screenshot(name);
    }
    await find('#compact .ticket').first().click();
    await frame.getByText('答复问题', { exact: true }).click();
    await find('#instruction').fill('只检查 macOS');
    await find('#forward').selectOption('0');
    await click('#sendWorker');
    const replyOp = await operation(5);
    assert.equal(replyOp.operation, 'continue');
    assert.match(replyOp.text, /安装命令已核对/);
    live.workers[1].state = 'failed';
    await emit(live);
    await frame.getByText('原地重试').click();
    assert.equal((await operation(6)).operation, 'retry');
    await click('#composeTab');
    assert.ok(await find('#run').isDisabled());
    assert.equal(await page.evaluate(() => window.drafts.length), 6);
    live.workers[2].state = 'blocked';
    await emit(live);
    await page.evaluate((value) => (window.fixture = value), live);
    await click('#recent');
    await find('#runs .ticket').first().waitFor();
    assert.equal(await find('#runs .ticket').count(), 2);
    assert.equal(await page.evaluate(() => window.operations.length), 6);
    await screenshot('history');
    await find('#runs button').first().click();
    assert.equal(await page.evaluate(() => window.operations.length), 6);
    await click('#recent');
    await find('#runs button').last().click();
    assert.deepEqual(await operation(7), { operation: 'restore', id: 'run-0' });
    await frame.getByText('已恢复的批次').waitFor();
    assert.ok(await find('#saveError').isVisible());
    assert.ok(await find('#saved').isHidden());
    live.workers.pop();
    live.workers[0].activity = ['read · Completed'];
    live.coordinator = { revision: 0, remaining: 0, round: 0, busy: false };
    await emit(live);
    await click('#coordinate');
    assert.deepEqual(await operation(8), { operation: 'coordinate', index: 8, attempt: 0, id: live.id });
    const c = live.coordinator;
    Object.assign(c, { revision: 2, round: 1, remaining: 2, session: 'coordinator-id', busy: true });
    await emit(live);
    await frame.getByText('正在核对提问、阻塞与交付…').waitFor();
    c.busy = false;
    c.advice = {
      summary: '安装命令已经核对。测试成员还需要确认平台范围，建议先答复，再补充安装回归测试。',
      replies: [{ worker: 2, text: '先验证 macOS 安装流程并列出执行结果。' }],
      next: { role: '回归验证', task: '核对安装后的首轮会话', deps: [1] },
    };
    live.workers[1].state = 'question';
    await emit(live);
    await find('#suggestions button').first().waitFor();
    await click('#workersTab');
    await screenshot('coordinator');
    await page.setViewportSize({ width: 360, height: 850 });
    assert.ok(await find('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await find('#suggestions button').first().click();
    assert.equal(await find('#instruction').inputValue(), c.advice.replies[0].text);
    await click('#dismiss');
    await find('#suggestions button').last().click();
    assert.equal(await find('#extraRole').inputValue(), '回归验证');
    assert.equal(await find('#extraDeps input:checked').count(), 1);
    assert.equal(await find('#extraDeps input:checked').inputValue(), '1');
    assert.equal(await page.evaluate(() => window.operations.length), 8);
    await click('#dismiss');
    await click('#openReview');
    await page.waitForFunction(() => window.openRequest?.index === 8);
    await click('#coordinate');
    assert.deepEqual(await operation(9), { operation: 'pause', index: 8, attempt: 2, id: live.id });
    live.coordinator = { revision: 3, remaining: 0, round: 1, busy: false };
    live.workers.forEach(w => Object.assign(w, { state: 'done', session: 'test', end: 2500 }));
    await emit(live);
    await click('[data-view="git"]');
    await click('#inspect');
    assert.deepEqual(await operation(10), { id: live.id, operation: 'inspect', selection: [] });
    await find('#changes article').last().waitFor();
    assert.equal(await find('#changes article').count(), 3);
    assert.ok(await find('#changes input').last().isDisabled());
    assert.ok(await find('#integrate').isHidden());
    assert.equal(await find('#changes img').count(), 0);
    await find('#changes input').nth(1).check();
    await find('#changes input').first().check();
    await find('#changes summary').first().click();
    assert.ok(await find('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await page.setViewportSize({ width: 880, height: 1050 });
    await find('#workersTab').scrollIntoViewIfNeeded();
    await screenshot('delivery');
    await click('#integrate');
    assert.deepEqual(await operation(11), { id: live.id, operation: 'integrate', selection: [
      { index: 0, attempt: 1, digest: 'a'.repeat(64) },
      { index: 1, attempt: 1, digest: 'b'.repeat(64) },
    ] });
    await frame.getByText('#2 补丁冲突，已停止。').waitFor();
    assert.ok(await find('#integrate').isHidden());
    assert.equal(await find('#changes input').count(), 0);
    assert.ok(await find('#runner').isHidden());
    assert.ok(await find('#repair').isVisible());
    live.integration = { path: '/work/rpi-agent-flow-demo/integration-b921', branch: 'rpi-agent-flow/demo/integration-b921', tree: '123', token: 'first', applied: [1, 2], error: null };
    await emit(live);
    await find('#suite').selectOption('python');
    await click('#verify');
    assert.deepEqual(await operation(12), { operation: 'verify', id: live.id, token: 'first', suite: 'python' });
    const v = live.integration.verification = { command: 'python3 -B -m unittest discover -v', status: 'running' };
    await emit(live);
    await frame.getByText(/验收中…/).waitFor();
    assert.ok(await find('#verify').isDisabled());
    live.integration.token = 'failed';
    Object.assign(v, { status: 'failed', ms: 1260, code: 1 });
    live.testLog = 'FAIL: test_install_path (tests.test_install)\nAssertionError: expected ./dist/demo.tar\nRan 4 tests in 1.25s\nFAILED (failures=1)';
    await emit(live);
    await find('#excerpt').waitFor();
    assert.equal(await find('#excerpt').inputValue(), live.testLog);
    await page.setViewportSize({ width: 870, height: 1060 });
    await screenshot('verification');
    await find('#excerpt').fill('仅反馈安装路径断言失败');
    await click('#diagnose');
    assert.deepEqual(await operation(13), { operation: 'diagnose', id: live.id, token: 'failed', text: '仅反馈安装路径断言失败' });
    live.integration.stale = true;
    await emit(live);
    await frame.getByText('分工已变化，请重新试合并。').waitFor();
    assert.ok(await find('#runner').isHidden());
    assert.ok(await find('#repair').isHidden());
    await click('#composeTab');
    await find('#mode').selectOption('isolated');
    await find('#catalogInfo').getByText(/4 个模型/).waitFor();
    await find('#goal').fill('完善安装流程，补充测试，检查发布风险。');
    const loadTemplate = async name => {
      await find('#template').selectOption(name);
      await click('#loadTeam');
      await click('#loadTeam');
    };
    const policies = () => find('.task .tools').evaluateAll(nodes => nodes.map(n => n.value));
    await loadTemplate('docs');
    assert.deepEqual(await policies(), ['edit', 'read']);
    await loadTemplate('audit');
    assert.deepEqual(await policies(), ['read', 'read', 'none']);
    await loadTemplate('build');
    assert.deepEqual(await policies(), ['develop', 'develop', 'read']);
    await find('#lead select').selectOption({label:'local / lead'});
    await find('.task .model').nth(0).selectOption({label:'local / coder'});
    await find('.task .tools').nth(0).selectOption('edit');
    await find('.task .model').nth(1).selectOption({label:'local / analyst'});
    await find('.task .model').nth(2).selectOption({label:'cloud / analyst'});
    await click('#reloadModels');
    await page.setViewportSize({width:360,height:890});
    assert.ok(await find('body').evaluate(b => b.scrollWidth <= b.clientWidth));
    await page.setViewportSize({width:870,height:1250});
    await find('#composeTab').scrollIntoViewIfNeeded();
    await screenshot('team');
    await find('#mode').selectOption('read');
    assert.ok(await find('#team').isHidden());
    await click('#run');
    await page.waitForFunction(()=>window.drafts.length===7);
    const draftTeam = JSON.parse((await page.evaluate(()=>window.drafts.at(-1))).split('\n').at(-1));
    assert.ok(draftTeam.tasks.every(t => !t.model && !t.tools));
    assert.ok(!draftTeam.coordinatorModel);
    await find('#mode').selectOption('isolated');
    await click('#run');
    await page.waitForFunction(()=>window.plan.coordinatorModel);
    const spec=await page.evaluate(()=>window.plan);
    assert.deepEqual(spec.coordinatorModel,{provider:'local',id:'lead'});
    assert.deepEqual(spec.tasks[2].model,{provider:'cloud',id:'analyst'});
    assert.deepEqual(spec.tasks.map(t=>t.tools),['edit','develop','read']);
    assert.deepEqual(spec.tasks[2].deps,[1,2]);
    await click('#extend');
    await find('#extraRole').fill('复核');
    await find('#extraPolicy .tools').selectOption('none');
    await find('#extraPolicy .model').selectOption({label:'local / analyst'});
    await find('#instruction').fill('汇总交付');
    await click('#sendWorker');
    const extra = await operation(14);
    assert.deepEqual(extra.task.model,{provider:'local',id:'analyst'});
    assert.equal(extra.task.tools,'none');
    await click('[data-view="room"]');
    const roomId='9e9e54e4-4d0c-4ebc-ad20-2f30581e38a2';
    await find('#roomId').fill(roomId);
    await click('#bindRoom');
    assert.deepEqual(await operation(15),{operation:'roomBind',id:live.id,room:roomId,kind:'human'});
    await find('#roomMessages article').first().waitFor();
    assert.ok(await find('#claimBox').isHidden());
    await find('#mention').selectOption({index:1});
    await find('#assign').check();
    await find('#roomText').fill('确认发布范围');
    await click('#postRoom');
    const post=await operation(16);
    assert.match(post.messageId,/^[0-9a-f-]{36}$/);
    assert.ok(post.task && post.mention==='c113058a-9861-4712-9be0-f299d3ca1137');
    await click('#leaveRoom');
    assert.equal((await operation(17)).operation,'roomLeave');
    await find('#roomKind').selectOption('agent');
    await click('#bindRoom');
    assert.equal((await operation(18)).kind,'agent');
    await find('#relay').selectOption('0');
    await click('#claimRoom');
    assert.equal((await operation(19)).key,'binding');
    await find('#claimBody button').waitFor();
    await click('#claimBody button');
    assert.match(await find('#instruction').inputValue(),/核对 macOS 安装包/);
    assert.equal(await page.evaluate(()=>window.operations.length),19);
    await click('#dismiss');
    await click('#useReport');
    assert.equal(await find('#roomText').inputValue(),live.workers[0].text);
    await page.setViewportSize({width:360,height:800});
    assert.ok(await find('body').evaluate(b=>b.scrollWidth<=b.clientWidth));
    await page.setViewportSize({width:910,height:1100});
    await find('#workersTab').scrollIntoViewIfNeeded();
    await screenshot('mess');
    await find('#roomText').fill('结果已复核');
    await click('#finishRoom');
    assert.deepEqual(await operation(20),{id:live.id,key:'claim',operation:'roomFinish',seq:2,text:'结果已复核',failed:false});
    await find('#claimRoom').waitFor();
    await click('#leaveRoom');
    await operation(21);
    await find('#roomKind').selectOption('human');
    await click('#bindRoom');
    await operation(22);
    const questions = structuredClone(live);
    questions.room=await page.evaluate(()=>window.room);
    Object.assign(questions.workers[0],{role:'开发',state:'question',attempt:1,text:'#2 发布前需要覆盖哪些平台？'});
    Object.assign(questions.workers[1],{role:'测试',state:'done',attempt:1,text:'回归检查完成。'});
    await emit(questions);
    await frame.getByRole('button',{name:/指定求助/}).click();
    assert.equal(await find('#peerText').inputValue(),'发布前需要覆盖哪些平台？');
    assert.ok(await find('#autoPeer').isHidden());
    await find('#peerText').fill('请确认本轮测试范围。');
    await emit(questions);
    assert.equal(await page.evaluate(()=>window.operations.length),22);
    await click('#transfer');
    assert.deepEqual(await operation(23),{operation:'roomAsk',key:'binding',id:live.id,attempt:1,peerAttempt:1,from:0,to:1,text:'请确认本轮测试范围。'});
    questions.room=await page.evaluate(()=>window.room);
    Object.assign(questions.workers[1],{state:'running',attempt:2});
    await emit(questions);
    assert.equal(await find('#routes button').count(),0);
    Object.assign(questions.workers[1],{state:'done',deliveryReport:'回归检查完成。',text:'本轮覆盖 macOS 和 Linux。请分别核对签名和安装路径。'});
    await emit(questions);
    await frame.getByText('通信 · 待回传').waitFor();
    await click('#routes button');
    assert.equal(await find('#peerText').inputValue(),questions.workers[1].text);
    await find('#relay').selectOption('1');
    await click('#useReport');
    assert.equal(await find('#roomText').inputValue(),questions.workers[1].deliveryReport);
    await find('#roomText').fill('');
    await page.setViewportSize({width:360,height:800});
    assert.ok(await find('body').evaluate(b=>b.scrollWidth<=b.clientWidth));
    await page.setViewportSize({width:820,height:1050});
    await find('#workersTab').scrollIntoViewIfNeeded();
    await screenshot('peer');
    await find('#peerText').fill('本轮覆盖 macOS 和 Linux。');
    await click('#transfer');
    assert.deepEqual(await operation(24),{operation:'roomAnswer',key:'asked',id:live.id,attempt:1,peerAttempt:2,from:0,to:1,text:'本轮覆盖 macOS 和 Linux。'});
    await find('#peerEdit').waitFor({state:'hidden'});
    questions.room=await page.evaluate(()=>window.room);
    questions.workers[0].tools=questions.workers[1].tools='none';
    questions.workers[0].attempt=3;
    questions.workers[0].text='#2\n发布前需要覆盖哪些平台？';
    await emit(questions);
    await click('#routes button');
    assert.ok(await find('#autoPeer').isVisible());
    assert.equal(await find('#peerText').inputValue(),'发布前需要覆盖哪些平台？');
    assert.equal(await find('#peerRounds').inputValue(),'1');
    await find('#peerText').fill('仅手动发送');
    assert.ok(await find('#grantPeer').isDisabled());
    await click('#discard');
    await click('#routes button');
    await find('#peerRounds').selectOption('2');
    await page.setViewportSize({width:360,height:800});
    assert.ok(await find('body').evaluate(b=>b.scrollWidth<=b.clientWidth));
    await page.setViewportSize({width:820,height:1080});
    await find('#workersTab').scrollIntoViewIfNeeded();
    await screenshot('automatic');
    assert.equal(await page.evaluate(()=>window.operations.length),24);
    await page.evaluate(()=>{window.delivering=true;});
    await click('#grantPeer');
    assert.deepEqual(await operation(25),{id:live.id,key:'answered',operation:'roomAutomate',from:0,attempt:3,to:1,peerAttempt:2,rounds:2});
    await find('#revokePeer').waitFor();
    await find('#roomReadStatus').waitFor();
    assert.match(await find('#roomReadStatus').textContent(),/正在投递/);
    assert.notEqual(await find('#roomReadStatus').getAttribute('class'),'danger');
    await page.evaluate(()=>{window.delivering=false;window.readFailure='临时断线';});
    await click('#refreshRoom');
    await frame.getByText('临时断线').waitFor();
    assert.equal(await find('#roomReadStatus').getAttribute('class'),'danger');
    await page.evaluate(()=>{window.readFailure=null;});
    await find('#roomReadStatus').waitFor({state:'hidden',timeout:8500});
    assert.equal(await find('#roomReadStatus').textContent(),'');
    assert.notEqual(await find('#roomReadStatus').getAttribute('class'),'danger');
    assert.ok(await find('#postRoom').isDisabled());
    assert.equal(await find('#routes button').count(),0);
    questions.room=await page.evaluate(()=>window.room);
    questions.automation=await page.evaluate(()=>({...window.automation,calls:1}));
    await emit(questions);
    await frame.getByText('通信 · 自动中').waitFor();
    assert.match(await find('#autoStatus').textContent(),/1\/4/);
    await click('#revokePeer');
    assert.deepEqual(await operation(26),{id:live.id,token:'grant1',operation:'roomRevoke'});
    await find('#revokePeer').waitFor({state:'hidden'});
    assert.ok(await find('#postRoom').isEnabled());
    assert.match(await find('#autoStatus').textContent(),/已撤销/);
    await click('#digest');
    await page.waitForFunction(()=>window.drafts.length===8);
    const summary=await page.evaluate(()=>window.drafts.at(-1));
    assert.ok(summary.includes('回归检查完成。') && !summary.includes('本轮覆盖'));
    await click('[data-view="grid"]');
    const helper=await find('.live-worker .answer').nth(1).textContent();
    assert.ok(helper.includes('回归检查完成。') && helper.includes('本轮覆盖'));
    await find('.live-worker').first().getByRole('button',{name:'答复问题'}).click();
    await find('#forward').selectOption('1');
    const forwarded=await find('#instruction').inputValue();
    assert.ok(forwarded.includes('回归检查完成。') && !forwarded.includes('本轮覆盖'));
    await click('#dismiss');
    await click('[data-view="room"]');
    await click('#leaveRoom');
    await operation(27);
    await emit({...questions,room:null,automation:null});
    await find('#roomId').fill('');
    await find('#roomId').blur();
    await find('#createRoom').waitFor();
    await find('#workersTab').scrollIntoViewIfNeeded();
    await screenshot('create-room');
    await click('#createRoom');
    assert.deepEqual(await operation(28),{id:live.id,operation:'roomCreate',count:questions.workers.length});
    await find('#conversation').waitFor();
    assert.match(await find('#roomTitle').textContent(),/本机团队/);
    assert.match(await find('#peerHint').textContent(),/Worker 2/);
    assert.equal(await find('#mention option').count(),questions.workers.length+1);
    assert.ok(await find('#assign').isHidden());
    assert.ok(await find('#createRoom').isHidden());
    assert.equal(await find('#leaveRoom').textContent(),'关闭并清理');
    await find('#routes button').first().click();
    assert.ok(await find('#autoPeer').isVisible());
    assert.equal(await page.evaluate(()=>window.operations.length),28);
    await page.setViewportSize({width:360,height:810});
    assert.ok(await find('body').evaluate(b=>b.scrollWidth<=b.clientWidth));
    await page.setViewportSize({width:820,height:1080});
    await find('#workersTab').scrollIntoViewIfNeeded();
    await screenshot('local-room');
    await click('#leaveRoom');
    assert.deepEqual(await operation(29),{id:live.id,operation:'roomLeave',key:'local-binding'});
    await find('#createRoom').waitFor();
    assert.deepEqual(errors, []);
    console.log(engine, 'panel passed');
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
