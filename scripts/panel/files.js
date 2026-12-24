function validPath(path) {
  return typeof path==='string' && bytes(path)<=4096 && !/[\\:\u0000-\u001f\u007f]/.test(path) &&
    path.split('/').every(name=>name && !/[. ]$/.test(name) &&
      !/^(?:\.git|\.rpi|\.deploy|node_modules|target)$|^\.env/i.test(name));
}
async function textPage(path,offset=0) {
  if(!validPath(path)) throw Error('请填写允许访问的项目相对路径。');
  const r=await call('read',{path,offset});
  if (typeof r?.content!=='string'||!/^[a-f0-9]{64}$/i.test(r.sha256)||
      (r.nextOffset!=null&&(!r.content||r.nextOffset!==offset+bytes(r.content)))) throw Error('文件分页异常，请重新读取。');
  return r;
}
async function readText(path,limit,check=()=>{}) {
  let offset=0, text='',digest;
  do {
    check();
    const page=await textPage(path,offset);
    check();
    if(digest && digest!==page.sha256) throw Error('文件在读取过程中已变化。');
    if(offset+bytes(page.content)>limit) throw Error('文件超过 '+limit/1024+' KiB 的预览上限。');
    digest=page.sha256;
    text+=page.content;
    offset=page.nextOffset;
  } while(offset!=null);
  return {path,text,digest};
}
async function directory(path,check=()=>{}) {
  if(path && !validPath(path)) throw Error('目录路径不可用。');
  const prefix=path?path+'/':'', entries=[], seen=new Set();
  let cursor;
  do {
    check();
    const page=await call('list',{path,cursor});
    check();
    if(page?.path!==path||!Array.isArray(page.entries)) throw Error('目录响应异常。');
    for(const entry of page.entries) {
      if(!entry.name||entry.name.includes('/')||entry.path!==prefix+entry.name) throw Error('目录已变化。');
      entries.push(entry);
      if(entries.length>1000) throw Error('单个目录超过 1000 项，请选择更小的范围。');
    }
    cursor=page.pagination?.nextCursor;
    if((page.pagination?.complete===false&&!cursor)||seen.has(cursor)||seen.size>=50) throw Error('目录分页不完整，请刷新。');
    seen.add(cursor);
  } while(cursor);
  return entries;
}
