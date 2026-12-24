// Only replace an existing file observed through this panel. The host owns final approval.
async function confirmSave(target,content,dependencies=[]) {
  if(!validPath(target.path)||content.includes('\0')||bytes(content)>8192)
    throw Error('仅能保存 8192 字节以内的项目文本。');
  if(content===target.text) throw Error('内容未变化。');
  for(const f of [...dependencies,target]){
    if((await textPage(f.path)).sha256!==f.digest)
      throw Error('磁盘文件已变化，未写入。请保留编辑内容并重新读取 '+f.path+'。');
  }
  let result;
  try{
    result=await call('save',{path:target.path,expectedSha256:target.digest,content},90000);
    if(result?.saved!==true||!result.sha256)throw Error('宿主未确认保存。');
    const saved=await readText(target.path,8192);
    if(saved.digest!==result.sha256||saved.text!==content)throw Error('回读结果不一致。');
    return saved;
  }catch(e){
    throw Error('未能确认保存结果，请核对磁盘内容后再操作。'+e.message);
  }
}
