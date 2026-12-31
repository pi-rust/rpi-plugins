const panel=require('./panel.cjs');
const assert=require('node:assert/strict');
const first='@@ -1 +1 @@\n-old\n+新';
let digest='a'.repeat(64), draft, repo=true, branch='main', stagedDigest, staged=true;
const path='src/<img>.js';
let started, pendingDiff, selection=null, status='M', pageOne, pageTwo, historyId='abcd123456', historyReply, denyStatus=false;
panel('git-workbench',(action,args)=>{
  if(action==='takeSelection'){
    assert.deepEqual(args,{});
    if(selection instanceof Error)throw selection;
    return selection;
  }
  if (action==='status') {
    if(denyStatus)throw Error('permission revoked');
    return {isRepository:repo,branch,files:args.offset?
      pageTwo??[{path:'file.txt',staged:false,unstaged:true,status:'A'}]:
      pageOne??[{path,staged,unstaged:true,status}],nextOffset:args.offset?null:1};
  }
  if (action==='history') {
    if(historyReply instanceof Error)throw historyReply;
    return historyReply??{entries:[{commit:{id:historyId,author:'A',date:'2026-12-10',subject:'<script>sample</script>'}}],truncated:true};
  }
  if (action==='diff') {
    assert.equal(args.path,path);
    if(pendingDiff){started();return pendingDiff}
    if (args.offset) assert.equal(args.offset,Buffer.byteLength(first));
    return {sha256:args.staged&&stagedDigest||digest,content:args.offset?'内容\n':first,nextOffset:args.offset?null:Buffer.byteLength(first)};
  }
  assert.equal(action,'draft');
  draft=args.text;
  return {inserted:true};
},async ({$,click,wait,snap,mount,calls,page})=>{
  await wait('#total','0 / 2');
  await click('more');
  await wait('#total','0 / 3');
  await $('#scope').selectOption('work');
  assert.equal(await $('#list button').count(),2);
  await $('#query').fill('src/');
  await $('#list button').click();
  await wait('#summary','未暂存');
  assert(await $('#mark').isDisabled());
  digest='b'.repeat(64);
  await click('next');
  await wait('#message','已变化');
  assert.equal(await $('#patch').textContent(),'');
  await $('#list button').click();
  await click('next');
  await wait('#patch','新内容');
  await wait('#summary','+1  −1');
  await click('mark');
  await wait('#total','1 / 3');
  await click('history');
  await wait('#commits','abcd1234');
  assert.equal(await $('#commits script,#list img').count(),0);
  await snap('history');
  await click('review');
  digest='c'.repeat(64);
  await click('insert');
  await wait('#feedback','已变化');
  assert.equal(draft,undefined);
  await click('cancel');
  await wait('#total','0 / 3');
  await $('#scope').selectOption('index');
  await $('#list button').click();
  await click('next');
  await click('review');
  await click('insert');
  await wait('#message','已追加');
  assert(draft.includes('已暂存')&&draft.includes(digest));
  assert(!draft.includes('新内容'));
  await click('mark');
  await wait('#total','1 / 3');
  await $('#scope').selectOption('work');
  assert(await $('#group').isHidden());
  await $('#list button').click();
  await click('next');
  await click('mark');
  await wait('#total','2 / 3');
  await click('group');
  assert(!(await $('#text').inputValue()).includes('范围 已暂存'));
  await click('cancel');
  await $('#scope').selectOption('all');
  await wait('#group','已读 2 项');
  await click('group');
  await click('insert');
  await wait('#message','已追加');
  assert(draft.includes('范围 已暂存') && draft.includes('范围 未暂存') && draft.includes('按变更目的分组'));
  assert(!draft.includes('新内容'));
  draft=undefined;
  await click('group');
  stagedDigest='d'.repeat(64);
  await click('insert');
  await wait('#feedback','文件已变化');
  await wait('#total','1 / 3');
  assert(await $('#insert').isDisabled());
  assert.equal(draft,undefined);
  await click('cancel');
  await click('group');
  branch='other';
  await click('insert');
  await wait('#feedback','分支或仓库已切换');
  assert.equal(draft,undefined);
  await click('cancel');
  assert(await $('#changes').isHidden());
  await click('refresh');
  await wait('#branch','other');
  await $('#scope').selectOption('index');
  await $('#list button').click();
  await click('next');
  await click('review');
  staged=false;
  await click('insert');
  await wait('#feedback','范围或状态已变化');
  assert.equal(draft,undefined);
  await click('cancel');
  repo=false;
  await click('refresh');
  await wait('#message','Git 项目');
  assert(await $('#inspection').isHidden());

  const action=(action,slot,instance)=>({action,slot,context:{kind:'outlet',instance}});
  const commit=id=>action('locate-commit','git.history.actions',id);
  const locateBranch=name=>action('locate-branch','git.branch.actions',name);
  const conflict=file=>action('locate-conflict','git.conflict.actions',file);
  const settled=()=>page.frames().find(f=>f.parentFrame()).waitForFunction(()=>!busy&&pending.size===0);
  async function open(event){
    selection=event;
    const before=calls.length;
    await mount();await $('#changes').waitFor();await settled();
    assert.deepEqual(calls.slice(before).map(c=>c.action).sort(),['status','takeSelection']);
  }
  repo=true;branch='feature/topic';staged=false;
  const sha='ab'.repeat(20);
  for(const event of [Error('permission denied'),{...commit(sha),action:'other'},
      {...commit(sha),slot:'git.branch.actions'},{...conflict(path),context:{kind:'file',path}},
      ...['HEAD','abcdef1','b'.repeat(39),'g'.repeat(40),sha+' ',sha+'^',null,[sha]].map(commit),
      ...['/src','~/file','a/../b','a/./b','a//b','.env','src\\x','x\u0000y','a'.repeat(1025)].map(conflict),
      ...['../other','refs//main','bad..name','feature/.hidden','topic.lock','-arg','HEAD@{1}','main\n'].map(locateBranch)]){
    await open(event);assert(await $('#location').isHidden());assert.equal(await $('#query').inputValue(),'');
  }
  await open(locateBranch(branch));await wait('#destination','已定位当前分支');
  assert.equal(await $('#branch').getAttribute('aria-current'),'true');
  branch='other';await click('refresh');await wait('#destination','不符');
  assert.equal(await $('#branch').getAttribute('aria-current'),null);
  await click('dismiss');assert(await $('#location').isHidden());

  let release;
  selection=new Promise(resolve=>{release=resolve});
  await mount();await $('#changes').waitFor();await $('#query').fill('manual');
  release(conflict(path));await settled();assert.equal(await $('#query').inputValue(),'manual');
  assert(await $('#location').isHidden());
  await open(commit(sha.toUpperCase()));await wait('#destination',sha);
  const count=calls.length;
  for(const bad of ['../unsafe','/root/file','a//b','C:/file','.git/config','~/secret']){
    await $('#file').fill(bad);await click('find');await wait('#message','相对路径');
  }
  assert.equal(calls.length,count);
  await $('#file').fill('src/file.txt');historyId=sha.slice(0,8);
  await click('find');await wait('#matches','未找到');
  assert.deepEqual(calls.findLast(c=>c.action==='history').arguments,{path:'src/file.txt'});
  historyId=sha;await click('find');await wait('#matches article[aria-current]',sha);
  assert.equal(await $('#matches script').count(),0);
  await $('#list button').click();await click('history');await wait('#commits article[aria-current]',sha);
  await open(commit('b'.repeat(64)));historyId='b'.repeat(64);
  await $('#file').fill('file.txt');await click('find');await wait('#matches','已定位');
  historyReply=Error('permission revoked');await click('find');await wait('#message','permission revoked');
  assert.equal(await $('#matches').textContent(),'');
  historyReply=new Promise(resolve=>{release=resolve});
  await click('find');await $('#find:disabled').waitFor();branch='moved';
  release({entries:[{commit:{id:historyId,subject:'late',author:'test',date:'date'}}],truncated:false});
  await wait('#message','分支或仓库已切换');assert.equal(await $('#matches').textContent(),'');
  historyReply=null;

  pageOne=[{path:path+'.other',status:'UU',staged:false,unstaged:true}];
  pageTwo=[{path,status:'AU',staged:false,unstaged:true}];
  await open(conflict(path));await wait('#destination','加载更多');
  assert.equal(await $('#list button').count(),0);assert.equal(await $('#scope').inputValue(),'conflict');
  await click('more');await wait('#destination','冲突文件');assert.equal(await $('#list button').count(),1);
  await wait('#list button','冲突 · AU');
  const before=calls.filter(c=>c.action==='diff').length;
  pageTwo[0].status='M';await $('#list button').click();await wait('#message','状态已变化');
  assert.equal(calls.filter(c=>c.action==='diff').length,before);
  await click('refresh');await click('more');await wait('#destination','没有匹配');
  await click('dismiss');assert.equal(await $('#list button').count(),2);
  pageOne=pageTwo=undefined;status='UU';
  await open(conflict(path));
  const requested=new Promise(resolve=>{started=resolve});
  pendingDiff=new Promise(resolve=>{release=resolve});
  await $('#list button').click();await requested;
  status='M';release({content:'late conflict',sha256:digest,nextOffset:null});pendingDiff=null;
  await wait('#message','状态已变化');assert.equal(await $('#patch').textContent(),'');
  assert(await $('#review').isDisabled());
  status='UU';await open(conflict(path));await $('#list button').click();await click('next');await click('review');
  status='M';await click('insert');await wait('#feedback','状态已变化');
  assert.equal(draft,undefined);assert(await $('#insert').isDisabled());await click('cancel');
  denyStatus=true;await click('refresh');await wait('#message','permission revoked');
  assert(await $('#location').isHidden());assert(await $('#changes').isHidden());
  denyStatus=false;pageOne=[{path,originalPath:'../secret',status:'R',staged:true,unstaged:false}];
  await click('refresh');await wait('#message','路径或分支无效');assert(await $('#changes').isHidden());
}).catch(err=>{console.error(err);process.exitCode=1});
