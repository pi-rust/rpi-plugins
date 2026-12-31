const panel=require('./panel.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../plugins/project-knowledge');
const manifest=require(path.join(root,'plugin.json'));
const component=require(path.join(root,'panels/component.json'));
const bySlot=slot=>manifest.contributions.find(entry=>entry.slot===slot);
const target=id=>manifest.contributions.find(entry=>entry.id===id);
assert.equal(target('main').scope,'project');
assert.deepEqual(bySlot('composer.context.items').action,{type:'openPanel',target:'main'});
const bookmark=bySlot('conversation.bookmarks'),reference=bySlot('conversation.references');
for(const entry of [bookmark,reference]){
  assert.equal(entry.scope,'session');assert.equal(entry.action.type,'runAction');
  assert.equal(target(entry.action.target).scope,entry.scope);
  assert.equal(entry.action.target,'bookmarks');
}
assert(!Object.values(component.actions).some(a=>a.capability==='desktop.observeChat'));
const picked=(entry,instance)=>({action:entry.id,slot:entry.slot,context:{kind:'outlet',instance,text:'ignored'}});
const workspace={connected:true,local:true,nodeId:null,project:{id:'p'}};
const session={id:'s',projectId:'p'};
let event,blocked,stored=null,hold,release,signal;
function pause(name){hold=name;return new Promise(resolve=>{signal=resolve})}
let sha='a',draft,content='title\nDeploy <script>\nthird\nlast',denied=false;
panel('project-knowledge',async(action,args)=>{
  if(action===blocked)throw Error('denied');
  if(action===hold){hold=null;await new Promise(resolve=>{release=resolve;signal()})}
  if(action==='workspace'||action==='session'){
    assert.deepEqual(args,{subscribe:true});return {field:action,subscribed:true,value:action==='session'?session:workspace};
  }
  if(action==='take'){assert.deepEqual(args,{});return event}
  if(action==='get'||action==='set'){
    assert.deepEqual(JSON.parse(args.key),['kb1',null,'p','s']);
    if(action==='get')return {found:stored!==null,value:stored};
    stored=args.value;return {stored:true};
  }
  if(action==='draft'){draft=args.text;return {inserted:true}}
  if(action==='search'){
    assert.equal(args.directory,'docs');
    return {truncated:true,hits:['docs/read.md','../bad.md','other/demo.md','docs/key.js'].map(path=>({path,line:args.mode==='text'?2:null}))};
  }
  assert.equal(args.path,'docs/read.md');
  if(denied)throw Error('denied');
  return {content,sha256:sha.repeat(64)};
},async({page,$,click,wait,calls})=>{
  await $('#directory').fill('../docs');await click('search');await wait('#message','相对目录');assert(!calls.length);
  await $('#directory').fill('docs');await $('#query').fill('deploy');
  await click('search');await wait('#count','1 条文档匹配 · 结果有截断');
  await $('#hits button').click();await wait('#text','<script>');await click('add');
  assert(await $('#add').isDisabled());await click('check');await wait('#message','一致');
  sha='b';await click('insert');await wait('#message','过期');assert(!draft);
  await $('#items button').click();
  await $('#mode').selectOption('fileName');await $('#query').fill('read');await click('search');
  await $('#hits button').click();await click('add');await click('insert');await wait('#message','已追加');
  assert.deepEqual(JSON.parse(draft.split('\n')[1]),{path:'docs/read.md',from:1,to:2,sha256:'b'.repeat(64),text:'title\nDeploy <script>'});
  await click('clear');assert(await $('#insert').isDisabled());
  draft=null;
  await $('#from').fill('3');assert(await $('#add').isDisabled());
  await $('#from').fill('2');await click('add');
  await $('#question').fill('Which "steps"?');
  sha='c';content='intro\r\n\r\ntitle\r\nDeploy <script>\r\nthird';
  await click('insert');await wait('#proposed','L2–2 → L4–4');
  assert(await $('#insert').isDisabled());assert(!draft);
  sha='d';content+='\nDeploy <script>';
  await click('accept');await wait('#message','再次变化');assert(!draft);
  await click('check');await wait('#proposed','重复片段');assert(await $('#accept').isHidden());
  sha='e';content='Deploy <script> changed';
  await click('check');await wait('#proposed','原文已变');assert(await $('#accept').isHidden());
  denied=true;await click('check');await wait('#proposed','读取权限');assert(await $('#insert').isDisabled());
  denied=false;sha='f';content='first\nsecond\nDeploy <script>\n';
  await click('check');await wait('#proposed','L3–3');await click('accept');await wait('#message','已更新引用');
  assert(!draft);await click('insert');await wait('#message','已追加');
  assert.equal(JSON.parse(draft.split('\n')[1].slice(3)),'Which "steps"?');
  assert.deepEqual(JSON.parse(draft.split('\n')[2]),{path:'docs/read.md',from:3,to:3,sha256:'f'.repeat(64),text:'Deploy <script>'});
  await click('clear');assert.equal(await $('#question').inputValue(),'');
  await click('search');
  content='a'.repeat(3001);await $('#hits button').click();await wait('#text','3000');assert(await $('#add').isDisabled());
  content='text\n-----BEGIN OPENSSH PRIVATE KEY-----';
  await $('#hits button').click();await wait('#message','私钥');assert(await $('#add').isDisabled());

  // The shared harness mounts the project tab. Use its host handler for the session tab too.
  const tab=component.panels.find(p=>p.id==='bookmarks');
  const html=fs.readFileSync(path.join(root,'panels',tab.entry),'utf8');
  assert(Buffer.byteLength(html)<=65536);
  const bridge=path.join(process.env.RPI_WORK||path.resolve(__dirname,'../../../rpi-work'),'apps/work-desktop/src/plugins/panel_bridge.js');
  async function open(input){
    event=input;
    await page.goto('about:blank');
    await page.addScriptTag({path:bridge});
    await page.evaluate(source=>{
      window.webkit={messageHandlers:{workInspectorPanel:{async postMessage(raw){
        if(raw==='ready')return;
        const reply=await window.invoke(JSON.parse(raw));
        window.workInspectorPanelReply(JSON.stringify(reply));
      }}}};
      workInspectorPanelMount(source);
    },html);
  }
  const settled=()=>page.frames().find(f=>f.parentFrame()).waitForFunction(()=>pending.size===0);
  const state=async(field,value)=>page.evaluate(e=>workInspectorPanelEvent(JSON.stringify(e)),{type:'hostState',field,value});
  const mark=picked(bookmark,'user/row-1'),link=picked(reference,'text/answer-1');
  const begin=calls.length;
  draft=null;
  await open(mark);await wait('#title','路径可选');assert.equal(stored,null);
  assert.deepEqual(calls.slice(begin).map(x=>x.action).sort(),['session','take','workspace']);
  await click('save');await wait('#message','已保存');assert.deepEqual(stored,[['user/row-1','']]);
  await click('save');await wait('#message','已有相同');
  await open(link);await wait('#title','必填');
  for(const invalid of ['','../doc.md','/doc.md','.env/secret.md','folder/file.exe']){
    await $('#path').fill(invalid);await click('save');await wait('#message','相对文档');
  }
  await $('#path').fill('docs/read.md');blocked='get';await click('save');await wait('#message','denied');
  blocked='set';await click('save');await wait('#message','denied');assert.equal(stored.length,1);
  blocked=null;await click('save');await wait('#message','已保存');
  assert.deepEqual(stored,[['user/row-1',''],['text/answer-1','docs/read.md']]);
  await open(null);await wait('#message','已有收藏');await click('load');
  await $('#items button').last().click();await wait('#preview','docs/read.md');assert.equal(draft,null);
  await click('insert');await wait('#message','已追加');assert.equal(draft,await $('#preview').textContent());
  assert(!draft.includes('ignored'));await click('remove');await click('cancel');assert.equal(stored.length,2);
  await click('remove');await click('delete');await wait('#message','已移除');assert.deepEqual(stored,[['user/row-1','']]);
  assert(!calls.slice(begin).some(c=>['read','search'].includes(c.action)));
  blocked='take';await open(mark);await wait('#message','denied');assert(await $('#edit').isHidden());
  blocked=null;
  for(const invalid of [picked(bookmark,null),picked(reference,'text/../../x'),{...mark,action:reference.id}]){
    await open(invalid);await wait('#message','缺少有效');assert(await $('#save').isDisabled());
  }
  let started=pause('take');await open(mark);await started;await state('session',{...session,id:'other'});
  await wait('#message','失效');release();await settled();
  assert(await $('#edit').isHidden());
  started=pause('get');await open(link);await wait('#title','必填');await $('#path').fill('doc.md');await click('save');await started;
  await state('workspace',{...workspace,nodeId:'next'});await wait('#message','失效');release();await settled();
  await $('#load:disabled').waitFor();assert.deepEqual(stored,[['user/row-1','']]);
  await open(link);await wait('#title','必填');await $('#path').fill('doc.md');
  stored=[['user/invalid','../doc.md']];await click('save');await wait('#message','格式异常');
  assert.deepEqual(stored,[['user/invalid','../doc.md']]);
  workspace.local=false;await open(mark);await wait('#message','失效');assert(await $('#load').isDisabled());
  workspace.local=true;blocked='session';await open(mark);await wait('#message','denied');assert(await $('#load').isDisabled());
  blocked=null;stored=null;await open(mark);await wait('#title','路径可选');
  started=pause('set');await click('save');await started;await state('session',null);
  await wait('#message','失效');release();await settled();await wait('#message','失效');assert(await $('#edit').isHidden());
}).catch(err=>{console.error(err);process.exitCode=1});
