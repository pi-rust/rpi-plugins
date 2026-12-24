const panel=require('./panel.cjs');
const assert=require('node:assert/strict');
let sha='a',draft,content='title\nDeploy <script>\nthird\nlast',denied=false;
panel('project-knowledge',async(action,args)=>{
  if(action==='draft'){draft=args.text;return {inserted:true}}
  if(action==='search'){
    assert.equal(args.directory,'docs');
    return {truncated:true,hits:['docs/read.md','../bad.md','other/demo.md','docs/key.js'].map(path=>({path,line:args.mode==='text'?2:null}))};
  }
  assert.equal(args.path,'docs/read.md');
  if(denied)throw Error('denied');
  return {content,sha256:sha.repeat(64)};
},async({$,click,wait,calls})=>{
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
}).catch(err=>{console.error(err);process.exitCode=1});
