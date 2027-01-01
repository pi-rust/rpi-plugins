// Synthetic host messages against the real OpenIDEA diff and WebKit event loop.
const assert = require('node:assert/strict');
const path = require('node:path');
module.exports = async function review(page) {
  const one='d73b74d8-a74a-430d-b88b-60a629c3ce87';
  const two='9987a359-c1de-407b-8caf-eec8c5f70771';
  const payload={kind:'review',verifiedSnapshots:true,ticket:one,path:'prices.ts',line:2,
    before:'one\nrecorded version\n',after:'one\nverified version\n'};
  const send=detail=>page.evaluate(input=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:input})),detail);
  const active=()=>page.evaluate(()=>window.workrpiReview());
  const ready=ticket=>page.waitForFunction(id=>window.workrpiReview()===id,ticket,{timeout:5000});
  try {
    assert.equal(await active(),null);
    for(const bad of [{verifiedSnapshots:undefined},{verifiedSnapshots:false},{verifiedSnapshots:'true'},{ticket:'untrusted'},{line:-1},{absentBefore:'true'},{absentBefore:true,line:1},{absentBefore:true,before:''},{absentBefore:true,before:'',line:1,after:''},{path:'../another'},{path:'.ssh/key'},{after:'a\0b'},{before:'字'.repeat(90000)}]) {
      await send({...payload,...bad});
    }
    await page.waitForTimeout(150);
    assert.equal(await active(),null);
    const panes=page.locator('.cm-mergeViewEditors .cm-content:visible');
    const empty='e97c42e1-51fd-49ad-8b76-648c3ef2b2f3';
    await send({kind:'file',path:'empty.txt',line:1});
    await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()).active==='empty.txt');
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'ready');
    await send({...payload,ticket:empty,path:'empty.txt',line:1,before:'',after:'first edit\n'});
    await ready(empty);
    await page.getByText('Empty comparison',{exact:true}).first().waitFor({timeout:4000});
    assert.deepEqual(await panes.evaluateAll(els=>els.map(el=>[el.isContentEditable,el.textContent.trim()])),
      [[false,''],[false,'first edit']]);
    await send({kind:'reviewClose',ticket:empty});
    await page.waitForFunction(()=>window.workrpiReview()===null);
    const created='67075abe-042b-4aa9-a48f-cc34de2abac1';
    await send({...payload,ticket:created,path:'planned.txt',absentBefore:true,line:1,before:'',after:'serial edit result\n'});
    await ready(created);
    await page.getByText('Path absent at registration',{exact:true}).first().waitFor({timeout:4000});
    assert.deepEqual(await panes.evaluateAll(els=>els.map(el=>[el.isContentEditable,el.textContent.trim()])),
      [[false,''],[false,'serial edit result']]);
    assert(!await page.evaluate(()=>window.workrpiSnapshot().includes('serial edit result')));
    await send({kind:'reviewClose',ticket:created});
    await page.waitForFunction(()=>window.workrpiReview()===null);
    console.log('Verified separate empty and absent originals, read-only review and stale requests');
    await send(payload);
    await ready(one);
    assert.deepEqual(await panes.evaluateAll(els=>els.map(el=>el.isContentEditable)),[false,false]);
    assert.match(await panes.first().textContent(),/recorded version/);
    assert.match(await panes.last().textContent(),/verified version/);
    const snapshot=await page.evaluate(()=>window.workrpiSnapshot());
    assert(!snapshot.includes(one) && !snapshot.includes('verified version'));
    await send({...payload,ticket:two,after:'one\nnext change\n'});
    await ready(two);
    await send({kind:'reviewClose',ticket:one,stale:true});
    assert.equal(await active(),two);
    const warning=page.getByText('Review closed. Check the file on disk before continuing.',{exact:true});
    assert.equal(await warning.count(),0);
    await page.setViewportSize({width:425,height:720});
    await page.waitForFunction(()=>!!document.querySelector('.cm-content') && !document.querySelector('.cm-mergeViewEditors'));
    await ready(two);
    await send({kind:'file',path:'check.ts',line:1});
    await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()).active==='check.ts');
    assert.equal(await active(),null);
    await send({kind:'reviewClose',ticket:two,stale:true});
    await warning.first().waitFor({timeout:4000});
    await page.waitForFunction(()=>!document.body.innerText.includes('Without pending edits'));
    assert.equal(await active(),null);
    console.log('Reviewed read-only turn diff, layout, stale tickets, wrong tab and close');
  } catch(error) {
    if (process.env.WORKSPACE_QA_OUTPUT) await page.screenshot({path:path.join(process.env.WORKSPACE_QA_OUTPUT,'review-error.png')});
    throw error;
  }
};
