// Optional real OpenSSH client test. No account, daemon, key or network outside the fixture.
const {Server, utils}=require('ssh2');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync,spawn}=require('node:child_process');
const {once}=require('node:events');

async function main(){
  const sandbox=fs.mkdtempSync(path.join(os.tmpdir(),'ssh-panel-'));
  const temporary=(file)=>path.join(sandbox,file);
  const project=temporary('project');
  fs.mkdirSync(project);
  const key=name=>{
    const file=temporary(name);
    execFileSync('ssh-keygen',['-q','-t','ed25519','-N','','-f',file]);
    return fs.readFileSync(file);
  };
  const host=key('host'),user=utils.parseKey(key('user'));
  const commands=[];
  const service='systemctl show --no-pager --property=LoadState,ActiveState,SubState,Result -- demo.service';
  let behavior='ok';
  const server=new Server({hostKeys:[host]},client=>{
    client.on('error',()=>{});
    client.on('authentication',ctx=>{
      if(behavior!=='denied' && ctx.username==='dev' && ctx.method==='publickey' &&
         user.getPublicSSH().equals(ctx.key.data) && (!ctx.signature||user.verify(ctx.blob,ctx.signature)===true))ctx.accept();
      else ctx.reject();
    });
    client.on('ready',()=>client.on('session',accept=>accept().on('exec',(accept,reject,info)=>{
      commands.push(info.command);
      if(!['uname -sr',service].includes(info.command))return reject();
      const stream=accept();
      if(behavior==='disconnect'){client.end();return}
      stream.write(info.command===service?'LoadState=loaded\nResult=success\nActiveState=active\nSubState=running\n':'DemoOS 1.0\n');
      stream.exit(0);stream.end();
    })));
  });
  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const port=server.address().port;
    const wrapper=temporary('ssh');
    fs.writeFileSync(wrapper,'#!/bin/sh\nexec /usr/bin/ssh -oUserKnownHostsFile="$HOME/known" -oGlobalKnownHostsFile=/dev/null -oIdentitiesOnly=yes -oIdentityAgent=none -i "$HOME/user" "$@"\n',{mode:0o700});
    async function invoke(name,code,check='system'){
      fs.writeFileSync(temporary('known'),'[127.0.0.1]:'+port+' '+fs.readFileSync(temporary(name+'.pub'),'utf8'));
      const script=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../../plugins/ssh-manager/resources/work-ssh-check-v2/run.py');
      const child=spawn('python3',['-I',script],{cwd:project,env:{HOME:sandbox,PATH:sandbox+':'+process.env.PATH},timeout:25000});
      let out='',err='';
      child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);
      child.stdin.end(JSON.stringify({host:'127.0.0.1',user:'dev',check,port,...(check==='service'?{service:'demo.service'}:{})}));
      const [status]=await once(child,'close');
      assert.equal(status,code,err);
      if(code===0){
        if(check==='service')assert.deepEqual(JSON.parse(out).status,{LoadState:'loaded',Result:'success',ActiveState:'active',SubState:'running'});
        else assert.deepEqual(JSON.parse(out).lines,['DemoOS 1.0']);
      }else{
        assert(!out&&JSON.parse(err).error);
        return JSON.parse(err).error;
      }
    }
    await invoke('host',0);
    await invoke('host',0,'service');
    assert.match(await invoke('user',1),/Host key/);
    behavior='denied';
    assert.match(await invoke('host',1),/authentication denied/);
    assert.deepEqual(commands,['uname -sr',service]);
    behavior='disconnect';
    assert.match(await invoke('host',1),/disconnected|failed/);
    assert.deepEqual(commands,['uname -sr',service,'uname -sr']);
    console.log('OpenSSH loopback verified system, service, changed host key, denied authentication and disconnect.');
  } finally {
    server.close();
    fs.rmSync(sandbox,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
