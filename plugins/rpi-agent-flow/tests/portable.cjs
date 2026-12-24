// Exercise the packaged workflow through a real MessageChannel. The mock host
// accepts only declared generic actions, and never creates a real session.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const bridge = fs.readFileSync(process.argv[2], 'utf8');
const read = (name) => fs.readFileSync(path.join(process.argv[3], name), 'utf8');
const manifest = JSON.parse(read('plugin.json')), spec = JSON.parse(read('panels/component.json'));
const project = JSON.stringify(['bots.v1', 'local', 'demo']);
const planKey = project.replace('bots.v1', 'portfolio.v1');
assert.equal(spec.version, manifest.version);
assert.equal(spec.panels.length, 10);
assert.equal(Object.keys(spec.actions).length, 12);
assert.ok(Object.values(spec.actions).every((a) => !a.capability.includes('AgentFlow')));
assert.equal(spec.actions.plan.capability, 'desktop.agent.run');
assert.equal(spec.actions.plan.localOnly, true);
const rail = manifest.contributions.filter((x) => x.slot === 'sidebar.rail.actions');
assert.equal(rail.length, 1);
assert.equal(rail[0].action.target, 'board');
const slot = spec.version === '0.53.1' ? 'sidebar.tabs' : 'inspector.tabs';
assert.equal(manifest.contributions.find((x) => x.id === 'board').slot, slot);
assert.equal(spec.panels.find((x) => x.id === 'board').slot, slot);
for (const x of manifest.contributions.filter((x) => x.action?.target === 'board')) {
  if (slot === 'sidebar.tabs') assert.equal(x.slot, 'sidebar.rail.actions');
}
assert.ok(manifest.contributions.filter((x) => x.slot === 'sidebar.entries').every((x) => x.when?.field === 'sidebar-links'));
for (const { entry } of spec.panels) assert.ok(Buffer.byteLength(read('panels/' + entry)) <= 65536);
function setup({ actions, html, values }) {
  Object.assign(window, { values, calls: [], workspace: { nodeId:'local',local:true,connected:true,project:{id:'demo', name:'验收项目'} } });
  window.webkit = { messageHandlers: { workInspectorPanel: { postMessage(raw) {
    if (raw === 'ready') return;
    const { id, action, arguments: args } = JSON.parse(raw);
    calls.push({ action, args });
    if (!Object.hasOwn(actions, action)) throw Error('undeclared action ' + action);
    let value, error;
    if (action === 'workspace') value = { value: workspace };
    else if (action === 'bots-get') value = {found:args.key in values, value:values[args.key]};
    else if (action === 'bots-set') {
      values[args.key] = args.value;
      if (window.lose) { window.lose = false; error = '模拟回执丢失'; }
      else value = {stored:true};
    } else if (action === 'models') value = {models:[{provider:'fixture',id:'demo'}]};
    else if (action === 'plan') {
      value = {text:'演示回复 · 请核对',truncated:!!window.truncated};
      if (window.hold) { window.release = () => workInspectorPanelReply(JSON.stringify({id,value})); return; }
    } else throw Error('unexpected request ' + action);
    workInspectorPanelReply(JSON.stringify({id,value,error}));
  } } } };
  workInspectorPanelMount(html);
}
(async () => {
  const browser = await require('playwright').chromium.launch();
  let page;
  const errors = [], $ = (q) => page.frameLocator('iframe').locator(q),
    state = () => page.evaluate(() => values), calls = () => page.evaluate(() => calls),
    requests = async () => (await calls()).filter((x) => x.action === 'plan'),
    idle = () => $('#studio[aria-busy=false]').waitFor(),
    press = async (name) => { await $('body').getByRole('button',{name, exact:true}).first().click(); await idle(); },
    click = async (q) => { await $(q).click(); await idle(); },
    shot = async (name) => { if (process.env.SHOTS) await page.screenshot({path:path.join(process.env.SHOTS, name+'.png')}); };
  async function mount(view, values) {
    if (page) await page.close();
    page = await browser.newPage({viewport:{width:390,height:950},deviceScaleFactor:2});
    page.setDefaultTimeout(4500);
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setContent('<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>');
    await page.addScriptTag({content:bridge});
    await page.evaluate(setup,{html:read(`panels/${view}.html`), values, actions:spec.actions});
    if (view === 'workflow') await idle();
  }
  try {
    await mount('workflow',{});
    await click('#startProject');
    await $('#startText').fill('梳理退款规则和验收标准');
    await press('选择成员'); await press('核对启动内容'); await press('确认保存并预览');
    assert.ok(await $('#review').isVisible(), await $('#result').textContent());
    assert.equal(await $('#assign select option').count(),3);
    assert.deepEqual(await $('#assign select').evaluateAll((xs) => xs.map((x) => x.value)), ['none','none','none']);
    const started = await state(), source = started[planKey].links[0].source, q = 'flow.goals.v1:' + source;
    await click('#launch');
    await $('#runs .step').first().waitFor();
    const ready = await state();
    assert.equal((await requests()).length,0);
    assert.equal(await $('#runs textarea').count(),2);
    assert.equal(await $('#runs .step').nth(2).locator('textarea').count(),0);
    const monitor = async (values) => { await mount('workflow', values); await click('[data-tab=monitor]'); await $('#runs .step').first().waitFor(); };
    const selectModel = async () => {
      await press('读取可用模型');
      await $('#runs select').first().selectOption({ index:1 });
    };
    await selectModel();
    await page.evaluate(() => window.lose = true);
    await press('请求无工具模型');
    assert.equal((await requests()).length,0);
    const uncertain = await state();
    await monitor(uncertain);
    assert.equal(await $('#runs .step').first().getByText('请求无工具模型').count(),0);
    await monitor(ready);
    await selectModel();
    await press('请求无工具模型');
    const first = (await requests())[0].args;
    assert.deepEqual(first.model,{ provider:'fixture', id:'demo' });
    assert.deepEqual(Object.keys(first).sort(), ['model','prompt']);
    assert.ok(!JSON.stringify(await state()).includes('演示回复'));
    assert.equal(await $('#runs textarea').first().inputValue(),'演示回复 · 请核对');
    await require('./theme.cjs')(page,$,()=>shot('portable-review'));
    assert.equal(await $('#runs textarea').first().inputValue(),'演示回复 · 请核对');
    await $('#runs textarea').first().fill('原文测试 · 满一万元');
    await press('确认公开交付');
    await $('#runs textarea').first().fill('退款场景已整理');
    await press('确认公开交付');
    assert.equal(await $('#runs textarea').count(),1);
    await selectModel();await press('请求无工具模型');
    const second = (await requests())[1].args;
    assert.match(second.prompt,/原文测试/);assert.match(second.prompt,/退款场景/);
    await press('确认公开交付');
    assert.match(await $('#runs').innerText(),/已交付 3\/3/);
    const completed = await state();
    await mount('inbox',completed);
    await $('#showReport').click();
    await $('#health').filter({hasText:'100%'}).waitFor();
    await mount('board',completed);
    await $('.home-summary').filter({hasText:'1/1 已交付'}).waitFor();
    await mount('knowledge',completed);
    await $('#teamReview').click();
    await $('#cycleSource').selectOption(source);
    await $('#cycle').getByText('转为人工复盘').waitFor();
    await monitor(ready);
    await selectModel();
    await page.evaluate(() => window.hold = true);
    await $('#runs').getByText('请求无工具模型',{exact:true}).first().click();
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
      workspace = {...workspace,project:{id:'two',name:'其他项目'}};
      workInspectorPanelEvent(JSON.stringify({type:'hostState',field:'workspace',value:workspace}));
      release();
    });
    await $('#project').filter({hasText:'其他项目'}).waitFor();
    assert.doesNotMatch(await $('body').textContent(),/演示回复|梳理退款/);
    assert.equal((await state())[q].items[0].workflow.run.workers[0].state,'unknown');
    await monitor(completed);
    await press('整理已结束记录');
    await press('确认移除待办和公开报告');
    assert.match(await $('#result').innerText(), /仍引用/);
    assert.deepEqual(await state(),completed);
    await monitor(ready);
    await selectModel();
    await page.evaluate(() => (window.truncated = true));
    await press('请求无工具模型');
    assert.match(await $('#result').innerText(), /截断/);
    assert.equal(await $('#runs textarea').first().inputValue(), '');
    await press('结束未完成步骤');
    await press('确认结束 · 已发请求可能计费');
    assert.equal(await $('#runs textarea').count(), 0);
    assert.equal((await requests()).length, 1);
    await monitor(ready);
    await page.evaluate((q) => values[q].items[0].rank = 2, q);
    await $('#runs textarea').first().fill('手写报告');
    await press('确认公开交付');
    assert.match(await $('#result').innerText(), /队列已变化/);
    assert.equal((await state())[q].items[0].rank, 2);
    const broken = structuredClone(completed);
    broken[q].items[0].workflow.run.workers[2].deps = [3];
    await mount('inbox', broken);
    await $('#showReport').click();
    await $('#health h2').waitFor();
    assert.doesNotMatch(await $('#health').innerText(),/100%/);
    // A transferred pending task must remain associated with its original
    // owner while the recipient publishes reports through generic actions.
    const [owner, recipient] = started[project];
    const recipientSource = recipient.key + ':read';
    const other = 'flow.goals.v1:' + recipientSource;
    const transfer = { [project]: started[project], [q]: {project,items:[{id:'4'.repeat(32),text:'复核退款'}]} };
    await mount('inbox', transfer);
    const mailIdle = () => $('#mail[aria-busy=false]').waitFor();
    const inboxButton = async (name) => {
      await $('#mailList').getByRole('button',{ name,exact:true }).click();
      await mailIdle();
    };
    await $('#newMail').click(); await mailIdle();
    await $('#origin').selectOption('4'.repeat(32));
    await $('#kind').selectOption('transfer');
    await $('#addresses input').first().check();
    await $('#request').fill('请核对金额边界');
    await $('#submitMail').click(); await mailIdle();
    await $('#mailBot').selectOption(recipient.key);
    await $('[data-box=in]').click();
    await inboxButton('接管原任务'); await inboxButton('确认接管原任务');
    const accepted = await state();
    assert.ok(accepted[other].items[0].take);
    const runFor = async (data) => {
      await mount('workflow',data);
      await $('#templates').selectOption('agent-flow/verify');
      await click('#apply'); await click('[data-tab=execute]');
      await $('#scope').selectOption(recipientSource); await idle();
      await click('#preview'); await click('#launch');
      await $('#runs textarea').first().waitFor();
    };
    const facts = project.replace('bots.v1','facts.v1');
    const withFacts = structuredClone(accepted), rev = 'f'.repeat(32);
    withFacts[other].items[0].refs = withFacts[q].items[0].refs = [rev];
    withFacts[facts] = {project,items:[{rev,state:'active',text:'按分计价'}]};
    await runFor(withFacts);
    await selectModel();
    await page.evaluate((k) => values[k].items[0].state='expired',facts);
    await press('请求无工具模型');
    assert.match(await $('#result').innerText(),/知识已变/);
    assert.equal((await requests()).length,0);
    await runFor(accepted);
    for (const text of ['建议按分核对','核对通过']) {
      await $('#runs textarea').first().fill(text); await press('确认公开交付');
    }
    const delivered = await state();
    assert.equal((await requests()).length,0);
    await mount('inbox', delivered);
    await $('#mailBot').selectOption(recipient.key);
    await $('[data-box=in]').click();
    await inboxButton('核对公开交付');
    await $('[aria-label="回传交付"]').fill('两份核对已完成');
    await inboxButton('确认回传交付');
    await $('#mailBot').selectOption(owner.key); await $('[data-box=out]').click();
    await inboxButton('接受交付'); await inboxButton('确认接受交付');
    assert.match(await $('#result').textContent(), /已确认转派交付/);
    assert.equal((await requests()).length, 0);
    assert.deepEqual(errors,[]);
    console.log('Portable workflow, explicit requests, recovery, review, report, board, team cycle, transfer, expired knowledge and isolation passed');
  } catch (e) {
    console.error(errors, await $('#result').textContent().catch(()=>''));throw e;
  } finally { await browser.close(); }
})().catch((e)=>{console.error(e);process.exitCode=1;});
