const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const panel=require('./panel.cjs');
let body='# 文档\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n## 用法\n\n- [x] 验证 **日志**\n\n![x](https://example.invalid/test)\n\n[x](javascript:alert(1))\n\n<img src=x onerror=alert(2)>\n<script>throw 0</script>';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../../plugins/markdown-preview');
const spec=require(path.join(root,'plugin.json'));
const component=require(path.join(root,'panels/component.json'));
const host=process.env.RPI_WORK||path.resolve(__dirname,'../../../rpi-work');
const bridge=path.join(host,'apps/work-desktop/src/plugins/panel_bridge.js');
const entry=component.panels.find(p=>p.id==='snippet');
const htmlSource=fs.readFileSync(path.join(root,'panels',entry.entry),'utf8');
assert(Buffer.byteLength(htmlSource)<=65536);
assert.equal(component.actions.take.capability,'desktop.takeUiAction');
const action=(slot,context)=>{
  const item=spec.contributions.find(x=>x.slot===slot);
  const snippet=slot==='markdown.code.actions'||slot==='markdown.diagram.actions';
  assert.deepEqual(item.action,{type:'runAction',target:snippet?'snippet':'main'});
  assert.equal(item.scope,snippet?'session':'project');
  return {action:item.id,slot,context};
};
const preview=path=>action('markdown.preview.actions',{kind:'markdown',path});
const block=text=>action('markdown.code.actions',{kind:'code',text,row:'assistant-1',language:'mermaid',index:0});
const diagram=instance=>action('markdown.diagram.actions',{kind:'outlet',instance});
let event=null,denyTake=false,denyRead=false,onTake;
let draft,deny=false,corrupt=false;
const digest=text=>createHash('sha256').update(text).digest('hex');
panel('markdown-preview',(action,args)=>{
  if(action==='take'){
    assert.deepEqual(args,{});onTake?.();
    if(denyTake)throw Error('拒绝上下文');
    return event;
  }
  if(action==='search'){
    assert.equal(args.mode,'fileName');
    return {hits:[{path:'README.md'},{path:'.env.md'},{path:'README.js'}],truncated:true};
  }
  if(action==='draft'){draft=args.text;return {inserted:true}}
  assert.equal(args.path,'README.md');
  if(action==='save'){
    assert.equal(args.expectedSha256,digest(body));
    if(deny)throw Error('拒绝保存');
    body=args.content+(corrupt?'!':'');
    return {saved:true,sha256:digest(args.content)};
  }
  assert.equal(action,'read');
  if(denyRead)throw Error('拒绝读取');
  return {content:body,sha256:createHash('sha256').update(body).digest('hex'),nextOffset:null};
},async ({page,$,wait,click,snap,calls,mount})=>{
  const external=[];
  page.on('request',req=>{if(/^https?:/.test(req.url()))external.push(req.url())});
  for(event of [preview('docs/介绍.md'),action('editor.preview.providers',{kind:'editor',path:'docs/介绍.md'})]){
    await mount();await wait('#message','已预填');
    assert.equal(await $('#path').inputValue(),'docs/介绍.md');
    assert(await $('#document').isHidden());
  }
  for(event of [preview('../x.md'),preview('/x.md'),preview('.env.md'),preview('x.js'),preview('https://example.invalid/x.md'),{...preview('x.md'),action:'editor'}]){
    await mount();await wait('#message','未取得');
    assert.equal(await $('#path').inputValue(),'');
  }
  let release;
  event=new Promise(resolve=>release=resolve);
  const pending=new Promise(resolve=>onTake=resolve);
  await mount();await pending;
  await $('#path').fill('manual.md');
  release(preview('late.md'));
  await page.frames()[1].waitForFunction(()=>pending.size===0);
  assert.equal(await $('#path').inputValue(),'manual.md');
  denyTake=true;event=preview('x.md');
  await mount();await wait('#message','未取得');
  assert(calls.every(c=>c.action==='take'));
  await $('#path').fill('README.md');
  denyRead=true;
  await click('open');await wait('#message','拒绝读取');
  assert(await $('#document').isHidden());
  denyRead=denyTake=false;event=null;
  await mount();
  await click('find');
  await wait('#message','截断');
  assert.equal(await $('#matches button').count(),1);
  await $('#matches button').click();
  await wait('#preview strong','日志');
  assert.equal(await $('#preview img,#preview a,#preview script').count(),0);
  await click('export');
  const html=await $('#html').inputValue();
  assert(html.includes('<table>') && !/<(script|a |img)/i.test(html));
  assert(html.includes('&lt;img'));
  await wait('#preview td','2');
  await snap('view');
  await $('#outline').selectOption('1');
  await click('toggle');
  await wait('#source','## 用法');
  await click('review');
  await click('insert');
  await wait('#message','已追加');
  assert(draft.includes('用法')&&!draft.includes('alert'));
  await click('review');
  body='new';
  await click('insert');
  await wait('#message','已更新');
  await $('#path').fill('../secret.md');
  await click('open');
  await wait('#message','相对路径');
  assert(await $('#document').isHidden());
  body='# 标题\r\n正文\r\n';
  await $('#path').fill('README.md');
  await click('open');
  await click('edit');
  assert(await $('#save').isDisabled());
  assert(await $('#open').isDisabled());
  await $('#input').fill('界'.repeat(2800));
  await wait('#size','超出');
  assert(await $('#save').isDisabled());
  await $('#input').fill('# 实时预览\n修订\n');
  await wait('#preview h1','实时预览');
  await snap('editing');
  await click('back');
  await click('stay');
  deny=true;
  await click('save');
  await wait('#message','拒绝保存');
  assert.equal(await $('#input').inputValue(),'# 实时预览\n修订\n');
  deny=false;
  await click('save');
  await wait('#message','已保存并回读');
  assert.equal(body,'# 实时预览\r\n修订\r\n');
  await click('edit');
  await $('#input').fill('新内容');
  body='来自外部';
  await click('save');
  await wait('#message','磁盘文件已变化');
  assert.equal(calls.filter(c=>c.action==='save').length,2);
  await click('back');await click('discard');
  body='A\r\nB\n';
  await click('open');await click('edit');
  await $('#input').fill('变更');
  await wait('#size','混合');
  assert(await $('#save').isDisabled());
  await click('back');await click('discard');
  body='old';
  await click('open');await click('edit');
  await $('#input').fill('new');
  corrupt=true;
  await click('save');
  await wait('#message','回读结果不一致');
  assert.equal(await $('#input').inputValue(),'new');

  // The shared harness mounts the first panel. Exercise the floating entry on the same host bridge.
  const prior=calls.length;
  const snippet=async value=>{
    event=value;
    await page.goto('about:blank');
    await page.addScriptTag({path:bridge});
    await page.evaluate(source=>{
      window.webkit={messageHandlers:{workInspectorPanel:{async postMessage(raw){
        if(raw!=='ready')workInspectorPanelReply(JSON.stringify(await window.invoke(JSON.parse(raw))));
      }}}};
      workInspectorPanelMount(source);
    },htmlSource);
  };
  const sample='graph LR\nA-->B\n</textarea><img src=https://example.invalid/x><script>throw 1</script>';
  await snippet(block(sample));
  await wait('#message','所选代码块');
  assert.equal(await $('#code').inputValue(),sample);
  assert.equal(await $('img,iframe,svg,a').count(),0);
  await click('select');
  assert.equal(await $('#code').evaluate(el=>el.selectionEnd-el.selectionStart),sample.length);
  await snippet(diagram('graph-1'));
  await wait('#message','仅提供标识');
  assert.equal(await $('#code').inputValue(),'');
  await $('#code').fill('graph LR');
  await wait('#size','8 字节');
  for(const invalid of [diagram(null),block('字'.repeat(5462)),{...block(sample),slot:'markdown.diagram.actions'}]){
    await snippet(invalid);await wait('#message','未取得');
    assert.equal(await $('#code').inputValue(),'');
  }
  const delayed=new Promise(resolve=>release=resolve);
  const inFlight=new Promise(resolve=>onTake=resolve);
  await snippet(delayed);await inFlight;
  await $('#code').fill('手动输入');
  release(block(sample));
  await page.frames()[1].waitForFunction(()=>pending.size===0);
  assert.equal(await $('#code').inputValue(),'手动输入');
  denyTake=true;
  await snippet(block(sample));await wait('#message','检查授权');
  assert.equal(await $('#code').inputValue(),'');
  await $('#code').fill('手动');await wait('#size','6 字节');
  assert(calls.slice(prior).every(c=>c.action==='take'));
  assert.deepEqual(external,[]);
}).catch(err=>{console.error(err);process.exitCode=1});
