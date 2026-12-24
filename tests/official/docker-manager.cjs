const panel=require('./panel.cjs');
const assert=require('node:assert/strict');
let draft;
panel('docker-manager',async (action,args)=>{
  assert.equal(action,'draft');
  draft=args.text;
  return {inserted:true};
},async ({$,calls,click,wait})=>{
  await $('#preview').filter({hasText:/./}).waitFor();
  assert(await $('#insert').isDisabled());
  await $('#project').fill('demo');await wait('#preview','status');
  await $('#mode').selectOption('logs');
  await $('#service').fill('web; ls');
  assert(await $('#insert').isDisabled());
  await $('#service').fill('web');
  const expected={project:'demo',service:'web',mode:'logs',lines:20};
  assert.equal(calls.length,0);
  await click('insert');
  await wait('#message','已追加');
  assert(draft.includes('work-compose-read-v2'));
  assert.deepEqual(JSON.parse(draft.split('\n').at(-1)),expected);
  await $('#engine').selectOption('colima');
  await $('#container').fill('bad');
  assert(await $('#insert').isDisabled());
  await $('#container').fill('abcdef012345');
  await $('#mode').selectOption('detail');
  assert(await $('#logs').isHidden());
  await click('insert');
  await wait('#message','已追加');
  assert.deepEqual(JSON.parse(draft.split('\n').at(-1)),{project:'demo',service:'web',
    mode:'detail',engine:'colima',container:'abcdef012345'});
  await $('#mode').selectOption('status');
  await wait('#preview','status');
  assert(!/container|abcdef/.test(await $('#preview').textContent()));
}).catch(err=>{console.error(err);process.exitCode=1});
