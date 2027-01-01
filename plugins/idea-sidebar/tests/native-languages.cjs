const assert = require('node:assert/strict');

module.exports = async (page, waitForServer, language) => {
  const cases = {
    flutter: {name:'dart', file:'lib/title.dart', marker:'buildTitle', line:2, error:['int','String'],
      fixed:"Widget buildTitle() => const Text('seven');"},
    dart: {name:'dart', file:'main.dart', marker:'int n', line:1, error:['String','int'],
      fixed:'void main() { int n = 7; print(n); }'},
    go: {name:'gopls', file:'main.go', marker:'var amount', line:3, error:['int','string'],
      fixed:'func main() { var amount int = 7; fmt.Println(amount) }'},
    rust_std: {name:'rust-analyzer', file:'main.rs', marker:'let amount', line:1, error:['u32','usize'],
      fixed:'fn main() { let amount: usize = String::from("sample").len(); let _ = amount; }'},
    rust: {name:'rust-analyzer', file:'main.rs', marker:'let amount', line:1, error:['i32','bool'],
      fixed:'fn main() { let amount: i32 = 7; let _ = amount; }'},
    java: {name:'java-analyzer', file:'src/Main.java', marker:'boolean amount', line:1, error:['int','boolean'],
      fixed:'class Main { static int amount = "hello".length(); }'},
    kotlin: {name:'kmp-lsp', file:'Main.kt', marker:'val n', line:1, error:['unexpected','='],
      fixed:'fun main() { val n = 1 }'},
  };
  const {name, file, marker, line, error, fixed} = cases[language];
  const servers = () => page.evaluate(async name => (await window.__TAURI_INTERNALS__.invoke('lsp_servers'))
    .filter(s => s.name === name).map(s => [s.status, s.pid]), name);
  assert.deepEqual(await servers(), []);
  await page.evaluate(file => window.dispatchEvent(new CustomEvent('workrpi-open', {
    detail:{kind:'file', path:file, line:1}
  })),file);
  const editor = page.locator('.cm-content[contenteditable=true]:visible').filter({hasText:marker}).first();
  await editor.waitFor();
  const pid = await waitForServer(name);
  console.log(name,'started on demand');
  await page.waitForFunction(({file, line, error}) => {
    const issue = window.workrpiExcerpt('diagnostics');
    return issue?.startsWith(file+' · ') && issue.includes(`L${line} error:`) && error.every(word=>issue.includes(word));
  }, {file,line,error}, {timeout:30000});
  await page.waitForTimeout(6500);
  // Dart can publish the target diagnostic while it is still indexing the
  // framework. Require the very same process throughout, including after idle.
  if (language==='flutter') {
    const deadline=Date.now()+30000;
    let state=await servers();
    while (state[0]?.[0]==='busy' && Date.now()<deadline) {
      assert.deepEqual(state,[['busy',pid]]);
      await page.waitForTimeout(250);
      state=await servers();
    }
    assert.deepEqual(state,[['ready',pid]]);
    const issue=await page.evaluate(()=>window.workrpiExcerpt('diagnostics'));
    assert(issue?.startsWith(file+' · ') && issue.includes(`L${line} error:`) && error.every(word=>issue.includes(word)));
    console.log('Flutter project indexed by the original Dart process with the widget diagnostic intact');
  }
  assert.deepEqual(await servers(), [['ready', pid]]);
  await editor.evaluate((el, {line, fixed}) => {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el.querySelectorAll('.cm-line')[line-1]);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (!document.execCommand('insertText', false, fixed)) {
      throw Error('Editor correction rejected');
    }
  }, {line,fixed});
  await page.waitForFunction(() => window.workrpiWorkspace()==='dirty');
  await page.keyboard.press('Meta+s');
  await page.waitForFunction(file => window.workrpiWorkspace()==='ready' &&
    JSON.parse(window.workrpiSnapshot())?.active===file && window.workrpiExcerpt('diagnostics')===null,file);
  await page.waitForTimeout(1200);
  assert.deepEqual(await servers(), [['ready', pid]]);
  assert.equal(await page.evaluate(() => window.workrpiExcerpt('diagnostics')), null);
  console.log(name, language==='kotlin'?'syntax error':'type error', 'quoted and cleared after saving the corrected document');
};
