const panel=require('./panel.cjs');
const assert=require('node:assert/strict');
let draft;
panel('ssh-manager',async (action,args)=>{
  assert.equal(action,'draft');
  draft=args.text;
  return {inserted:true};
},async ({$,calls,click,wait})=>{
  await $('#preview').filter({hasText:/./}).waitFor();
  assert(await $('#insert').isDisabled());
  await $('#host').fill('-oProxyCommand=abc');
  await $('#user').fill('dev');
  assert(await $('#insert').isDisabled());
  await $('#host').fill('dev.example.org');
  await $('#port').fill('65536');
  assert(await $('#insert').isDisabled());
  await $('#port').fill('2222');
  await $('#check').selectOption('disk');
  const expected={host:'dev.example.org',user:'dev',port:2222,check:'disk'};
  assert.equal(calls.length,0);
  await click('insert');
  await wait('#message','已追加');
  assert(draft.includes('work-ssh-check-v2'));
  assert.deepEqual(JSON.parse(draft.split('\n').at(-1)),expected);
  await $('#host').fill('127.0.0.999');
  assert(await $('#insert').isDisabled());
  await $('#host').fill(expected.host);
  await $('#check').selectOption('service');
  for(const value of ['*','-all.service','a.service; b.service','a b.service']){
    await $('#service').fill(value);
    assert(await $('#insert').isDisabled());
  }
  await $('#service').fill('demo.service');
  await click('insert');await wait('#message','已追加');
  assert.deepEqual(JSON.parse(draft.split('\n').at(-1)),{...expected,check:'service',service:'demo.service'});
}).catch(err=>{console.error(err);process.exitCode=1});
