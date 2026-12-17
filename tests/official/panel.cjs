const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');
const host = process.env.RPI_WORK || path.resolve(__dirname,'../../../rpi-work');
const bridge = fs.readFileSync(path.join(host,'apps/work-desktop/src/plugins/panel_bridge.js'),'utf8');

module.exports = async function panel(id, handler, test) {
  const root = path.resolve(__dirname,'../../plugins',id);
  const spec = JSON.parse(fs.readFileSync(path.join(root,'panels/component.json')));
  const html = fs.readFileSync(path.join(root,'panels',spec.panels[0].entry),'utf8');
  assert(Buffer.byteLength(html) <= 65536);
  const browser = await (process.env.WEBKIT ? webkit : chromium).launch({
    executablePath: process.env.BROWSER_PATH || undefined
  });
  try {
    const page = await browser.newPage({viewport:{width:380,height:790}});
    page.setDefaultTimeout(5000);
    const errors = [], calls = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.exposeFunction('invoke',async msg => {
      calls.push(msg);
      try {
        assert(Object.hasOwn(spec.actions,msg.action));
        return {id:msg.id,value:await handler(msg.action,msg.arguments)};
      } catch (err) {
        if (err instanceof assert.AssertionError) errors.push(err.message);
        return {id:msg.id,error:err.message};
      }
    });
    async function mount() {
      await page.goto('about:blank');
      await page.setContent('<style>body{margin:0}iframe{display:block;border:none;width:100%;height:100vh}</style><body></body>');
      await page.addScriptTag({content:bridge});
      await page.evaluate(source=>{
        window.webkit = {messageHandlers:{workInspectorPanel:{async postMessage(raw) {
          if (raw === 'ready') return;
          const reply = await window.invoke(JSON.parse(raw));
          window.workInspectorPanelReply(JSON.stringify(reply));
        }}}};
        workInspectorPanelMount(source);
      },html);
    }
    const $ = selector => page.frameLocator('iframe').locator(selector);
    const click = id => $('#'+id).click();
    const wait = (selector, text) => $(selector).filter({hasText:text}).first().waitFor();
    const theme = (mode, values = {}) => page.evaluate(theme => workInspectorPanelTheme(JSON.stringify(theme)), {mode, values});
    const snap = async name => {
      if (process.env.PREVIEW_DIR) await page.screenshot({path:path.join(process.env.PREVIEW_DIR,id+'-'+name+'.png')});
    };
    await mount();
    await test({page,$,click,wait,calls,mount,theme,snap});
    await theme('dark');
    await $('html[data-theme="dark"]').waitFor();
    await page.setViewportSize({width:280,height:600});
    assert(await $('html').evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.deepEqual(errors,[]);
    console.log(id,'passed',calls.length,'requests');
  } finally { await browser.close(); }
};
