const assert=require('node:assert/strict');
const panel=require('./panel.cjs');
let draft;
panel('data-toolbox',(action,args)=>{
  assert.equal(action,'draft');
  draft=args.text;return {inserted:true};
},async ({$,wait,click,calls,snap})=>{
  async function convert(from,to,text,valid=true){
    await $('#from').selectOption(from);await $('#to').selectOption(to);
    await $('#input').fill(text);
    assert(await $('#result').isHidden());
    await click('process');
    const msg=await $('#message').textContent();
    assert.equal(await $('#result').isVisible(),valid,text+' '+msg);
    return $('#output').inputValue();
  }
  const input='{"title":"<img>","a/b~":[true,null,"abc","2",3.25],"x":{"q":false}}';
  const yaml=await convert('JSON','YAML',input);
  assert.deepEqual(JSON.parse(await convert('YAML','JSON',yaml)),JSON.parse(input));
  await $('summary').click();
  await wait('#tree','/a~1b~0/0');
  assert.equal(await $('#tree img').count(),0);
  await $('#tree button').filter({hasText:'/a~1b~0/1'}).click();
  assert.equal(await $('#fragment').inputValue(),'null');
  await $('#pointer').fill('/a~1b~0/01');
  assert(await $('#fragment').isHidden());
  await click('extract');
  await wait('#info','路径不存在');
  await $('#pointer').fill('/a~1b~0/0');
  await click('extract');
  assert.equal(await $('#fragment').inputValue(),'true');
  await $('#pointer').fill('/a~b');
  await click('extract');
  await wait('#info','~0');
  await $('#pointer').fill('');
  await click('extract');
  assert.deepEqual(JSON.parse(await $('#fragment').inputValue()),JSON.parse(input));
  await snap('tree');
  await convert('JSON','JSON','{"__proto__":{"":42},"😀":false}');
  assert.equal(await $('#fragment').inputValue(),'');
  await $('#pointer').fill('/__proto__/');await click('extract');
  assert.equal(await $('#fragment').inputValue(),'42');
  await $('#pointer').fill('/constructor');await click('extract');
  await wait('#info','路径不存在');
  await convert('JSON','JSON','{"x":"\\ud800"}',false);
  for(const s of ['{"x":1,"x":2}','{"a":1,"\\u0061":3}','{"v":9007199254740993}','0.1234567890123456789','-0','1e999','1e-500','['] ){
    assert.equal(await convert('JSON','YAML',s,false),'');
  }
  for(const s of ['a: 1\na: 2','a: &x [1]\nb: *x','a: .inf','abc: 9007199254740993','a: 0.1234567890123456789','5: a','---\na\n---\nb','!custom key','[1, 2]: foo']){
    assert.equal(await convert('YAML','JSON',s,false),'');
  }
  for(const s of ['[1: 2]','{a, 1, b}','{1}','id: 00123','[a: b]','x: 01.2'])
    assert.equal(await convert('YAML','JSON',s,false),'');
  assert.deepEqual(JSON.parse(await convert('YAML','JSON','id: "00123"\na:\nlist: [{key: true}]')),
    {id:'00123',a:null,list:[{key:true}]});
  for(const s of ['x: 12\ny: [true, nope]','- a: 1\n  b: false','n: 2.5e-7','[1, true, null, "a"]','x:\n  k: 1','x: # note\n  2']){
    await convert('YAML','JSON',s);
  }
  await convert('JSON','紧凑 JSON',input);
  assert.equal(calls.length,0);
  await click('prepare');
  await click('insert');
  await wait('#message','已追加');
  assert(!draft.includes('<img>'));
  await click('clear');
  assert.equal(await $('#output').inputValue(),'');
}).catch(err=>{console.error(err);process.exitCode=1});
