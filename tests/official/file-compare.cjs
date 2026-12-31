const panel=require('./panel.cjs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const contents={
  'old/config':'# 路径\nline=1\nend\n','new/config':'# 路径\nline=2\nend\n',
  'old/only':'left','new/extra':'right','old/nested/same':'equal','new/nested/same':'equal',
  'old/data.bin':null,'new/data.bin':null,'old/.env':null,'new/.env':null
};
let draft, race=false, denied=false, over=false;
const sha=text=>createHash('sha256').update(text).digest('hex');
let selection=null, pendingRead, readDenied=false;
panel('file-compare',(action,args)=>{
  if(action==='takeSelection'){
    assert.deepEqual(args,{});
    if(selection instanceof Error)throw selection;
    return selection;
  }
  const {path,offset}=args;
  if(action==='draft') {draft=args.text; return {inserted:true}}
  assert(!path.includes('.env'));
  if(action==='list') {
    if(over)return {path,entries:Array.from({length:301},(_,i)=>({name:'f'+i,path:path+'/f'+i,kind:'file'})),pagination:{complete:true}};
    const nested=path.includes('/');
    const names=nested?['same']:args.cursor?['data.bin','.env','nested']:['config',path==='old'?'only':'extra'];
    return {path,entries:names.map(name=>({name,path:path+'/'+name,kind:name==='nested'?'directory':'file'})),
      pagination:nested||args.cursor?{complete:true}:{complete:false,nextCursor:'c'}};
  }
  if(action==='save'){
    assert.equal(path,'old/ours');
    assert.equal(args.expectedSha256,sha(contents[path]));
    if(denied)throw Error('用户拒绝');
    contents[path]=args.content;
    return {saved:true,sha256:sha(args.content)};
  }
  assert.equal(action,'read');
  if(readDenied)throw Error('permission revoked');
  if(pendingRead)return pendingRead;
  const text=contents[path];
  if(text==null)throw Error('unavailable');
  const cut=path.endsWith('config')&&!offset;
  return {content:cut?text.slice(0,5):Buffer.from(text).subarray(offset).toString(),
    nextOffset:cut?Buffer.byteLength(text.slice(0,5)):null,
    sha256:createHash('sha256').update(text+(race&&offset?'x':'')).digest('hex')};
},async ({page,$,wait,click,snap,calls,mount})=>{
  let mounts=0;
  async function ready(left='', mode='file',snapshotMode=false){
    await $(snapshotMode?'#compareCurrent:enabled':'#compare:enabled').waitFor();
    const frame=page.frames().find(f=>f.parentFrame());
    await frame.waitForFunction(()=>pending.size===0);
    assert.equal(await $('#left').inputValue(),left);
    assert.equal(await $('#right').inputValue(),'');
    assert.equal(await $('#mode').inputValue(),mode);
    assert.equal(calls.length,++mounts);
    assert.equal(calls.at(-1).action,'takeSelection');
  }
  await ready();
  const file={action:'compare-left',slot:'file.tree.menu',context:{kind:'file',path:'old/config',directory:false}};
  selection=file;
  await mount();await ready('old/config');
  selection={...file,context:{...file.context,path:'old',directory:true}};
  await mount();await ready('old','dir');
  for(selection of [{...file,action:'other'},{...file,slot:'other'},
      ...[{kind:'other'},{directory:'false'},{path:'../bad'},{path:'/absolute'},{path:'.env'}]
        .map(change=>({...file,context:{...file.context,...change}}))]){
    await mount();await ready();
  }
  let reply;
  selection=new Promise(resolve=>{reply=resolve});
  await mount();await $('#compare:enabled').waitFor();
  await $('#left').fill('manual');reply(file);await ready('manual');
  selection=Error('permission revoked');
  await mount();await ready();
  await $('#left').fill('../bad');await $('#right').fill('new/config');
  await click('compare');
  await wait('#message','相对路径');
  assert.equal(calls.length,mounts);
  await $('#left').fill('old/config');
  race=true;await click('compare');
  await wait('#message','已变化');
  assert(await $('#result').isHidden());
  race=false;
  await $('#mode').selectOption('dir');
  await $('#left').fill('old');await $('#right').fill('new');
  await click('compare');
  await wait('#stats','差异 3 · 相同 1 · 未检查 2');
  await $('#tree button').click();
  await wait('#counts','新增 1 · 删除 1');
  await wait('.line.plus','line=2');
  await snap('lines');
  await click('prepare');
  await click('insert');
  await wait('#message','已追加');
  assert(draft.includes('old/config')&&!draft.includes('line=2'));
  await click('prepare');
  contents['new/config']='# 路径\nline=1\nend';
  await click('insert');
  await wait('#message','已更改');
  await click('cancel');
  await $('#tree button').click();
  await wait('#lines','无行尾换行');
  await click('swap');
  assert(await $('#result').isHidden());
  assert.equal(await $('#left').inputValue(),'new');
  over=true;
  await click('compare');
  await wait('#message','300 项');
  assert(await $('#folders').isHidden());
  await $('#mode').selectOption('merge');
  await $('#left').fill('old/ours');
  await $('#right').fill('new/theirs');
  await $('#base').fill('base/common');
  contents['base/common']='top\nbase\nkeep\nend\n';
  contents['old/ours']='top\nleft\nkeep\nend\n';
  contents['new/theirs']='top\nright\nkeep\ntail\n';
  await click('compare');
  await wait('#mergeSummary','待选 1');
  assert(await $('#resolution').isHidden());
  await $('#conflicts select').selectOption('left');
  assert.equal(await $('#merged').inputValue(),'top\nleft\nkeep\ntail\n');
  await snap('merge');
  const before=contents['base/common'];
  contents['base/common']='new version';
  await click('save');
  await wait('#message','磁盘文件已变化');
  assert.equal(calls.filter(c=>c.action==='save').length,0);
  contents['base/common']=before;
  denied=true;
  await click('save');
  await wait('#message','用户拒绝');
  assert.equal(contents['old/ours'],'top\nleft\nkeep\nend\n');
  denied=false;
  await click('save');
  await wait('#message','已保存并回读');
  assert.equal(contents['old/ours'],'top\nleft\nkeep\ntail\n');
  assert(await $('#merge').isHidden());
  contents['base/common']=contents['old/ours'];
  contents['new/theirs']='词'.repeat(3000);
  await click('compare');
  await wait('#target','超过保存上限');
  assert(await $('#save').isDisabled());

  const snapshot={slot:'conversation.tool.snapshot.actions',action:'compare-snapshot',
    context:{kind:'toolSnapshot',path:'old/config',text:'<img>历史\n',truncated:false}};
  const tab={slot:'editor.tab.menu',action:'compare-tab',context:{kind:'editor',path:'old/config'}};
  const search={slot:'file.search.result.actions',action:'compare-search',context:{kind:'outlet',instance:'old/config'}};
  const tool={...search,slot:'conversation.tool.file.actions',action:'compare-tool-file'};
  mounts=calls.length;
  for(selection of [tab,search,tool]){
    await mount();await ready('old/config');assert(await $('#snapshot').isHidden());
  }
  for(selection of [{...tab,context:file.context},{...tool,action:search.action},
      {...search,context:{kind:'outlet',instance:'~/file'}},{...tool,context:{kind:'outlet',instance:'foo/../file'}},
      {...snapshot,context:tool.context},{...snapshot,slot:tool.slot},{...snapshot,action:tool.action},
      ...[{kind:'outlet'},{text:null},{text:'汉'.repeat(5462)},{truncated:1},{path:'.git/config'},
        {path:'../config'},{path:'/etc/file'},{path:'src\\file'},{path:'C:/file'},{path:'a\u0085b'}]
        .map(change=>({...snapshot,context:{...snapshot.context,...change}}))]){
    await mount();await ready();assert(await $('#snapshot').isHidden());
  }
  selection=new Promise(resolve=>{reply=resolve});
  await mount();await $('#compare:enabled').waitFor();
  await $('#right').fill('manual');reply(snapshot);
  await page.frames().find(f=>f.parentFrame()).waitForFunction(()=>pending.size===0);
  assert(await $('#snapshot').isHidden());assert.equal(await $('#right').inputValue(),'manual');
  assert.equal(calls.length,++mounts);
  selection=snapshot;
  await mount();await ready('','file',true);
  await wait('#snapshotText','<img>历史');
  assert.equal(await $('#snapshot img').count(),0);
  assert(await $('#mode').isHidden());assert(await $('#save').isDisabled());
  readDenied=true;
  await click('compareCurrent');await wait('#message','permission revoked');
  assert(await $('#result').isHidden());await wait('#snapshotText','历史');
  readDenied=false;
  pendingRead=new Promise(resolve=>{reply=resolve});
  await click('compareCurrent');await click('stop');
  reply({content:'late',sha256:sha('late'),nextOffset:null});pendingRead=null;
  await wait('#message','读取已停止');assert(await $('#result').isHidden());
  await click('compareCurrent');await wait('.line.minus','历史');await wait('#lines','line=1');
  assert(await $('#prepare').isHidden());assert(await $('#save').isHidden());
  assert(calls.slice(mounts).every(c=>c.action==='read'&&c.arguments.path==='old/config'));
  await click('discard');assert(await $('#snapshot').isHidden());assert(await $('#result').isHidden());
  assert.equal(await $('#snapshotText').textContent(),'');assert(await $('#mode').isVisible());
  mounts=calls.length;
  selection={...snapshot,context:{...snapshot.context,text:'a'.repeat(16384),truncated:true}};
  await mount();await ready('','file',true);await wait('#snapshotInfo','已截断');
  await click('compareCurrent');await wait('#counts','仅比较可见片段');
  mounts=calls.length;
  selection={...snapshot,context:{...snapshot.context,text:''}};
  await mount();await ready('','file',true);await wait('#snapshotInfo','0 字节');
  await click('compareCurrent');await wait('#counts','新增 3 · 删除 0');
}).catch(err=>{console.error(err);process.exitCode=1});
