"""Optional interactive mount diagnostic, isolated test copies only, no distribution output."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from desktop import test

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import pack

SCENARIOS = {
    "rpi-browser": """
      await until(()=>!$('info').disabled && !$('selection').disabled && !$('capture').disabled);
      ensure(!$('guide').hidden && !$('excerpt').value && $('append').disabled,'Expected empty clippings');
    """,
    "project-runner": """
      const result=await call('status',{});
      ensure(result.status==='idle','Expected an empty job registry');
      await until(()=>!$('run').disabled && $('state').textContent==='暂无近期记录');
    """,
    "git-workbench": """
      await until(()=>!busy&&items.some(i=>i.path==='orders.txt'));
      const digests=new Map();
      for(const staged of [true,false]){
        const item=items.find(i=>i.path==='orders.txt'&&i.staged===staged);
        ensure(item,'Missing scope');
        await select(item);
        digests.set(key(item),patch.digest);
        ensure(patch.text.includes(staged?'+second':'+third'),'Unexpected patch');
      }
      await verify(items.filter(i=>i.path==='orders.txt').map(item=>({item,digest:digests.get(key(item))})));
      await history();
      ensure($('commits').textContent.includes('fixture commit'),'Missing history');
    """,
    "prompt-manager": """
      await until(()=>!working&&store&&key);
      const data=newStore();
      data.revision=1;
      ensure((await call('set',{key,value:data})).stored,'Save failed');
      ensure((await read(key)).revision===1,'Read failed');
    """,
    "file-compare": """
      await folders('before','after');
      ensure(changes.some(c=>c.type==='已修改'),'Missing directory change');
      await files('before/total.txt','after/total.txt');
      ensure($('counts').textContent==='新增 1 · 删除 1','Unexpected file diff');
      await compareThree('before/total.txt','after/total.txt','orders.txt');
      ensure(merge.plan.conflicts===1&&merge.content===null,'Missing conflict');
      const selector=$('conflicts').querySelector('select');
      selector.value='right';selector.onchange();
      ensure(merge.content.trim()==='104','Wrong conflict selection');
    """,
    "markdown-preview": """
      await openDoc();
      ensure(headings.length===1&&$('preview').textContent.includes('Sample project'),'No heading');
      writing(true);
      $('input').value='# Demo';
      paint(content());
      ensure($('preview').textContent==='Demo'&&!$('save').disabled,'Live preview unavailable');
      writing(false);
    """,
    "data-toolbox": """
      $('input').value='{"total":104}';$('to').value='YAML';
      processData();
      ensure(!$('result').hidden&&parseYAML($('output').value).total===104,'Invalid round trip');
      extract('/total');
      ensure($('fragment').value==='104','Invalid extraction');
    """,
    "api-client": """
      $('file').value='api-check.json';
      await load();
      $('vars').querySelector('input').value='a/b';
      ensure(url().href==='https://example.org/orders/a%2Fb','Invalid URL');
      $('sample').value='{"total":104,"ok":true}';
      await send(true);
      ensure($('result').dataset.ok==='true'&&report.includes('未执行网络请求'),'Invalid sample');
    """,
    "log-diagnostics": """
      const result=await readText('logs.txt',524288);
      const lines=parse(result.text);
      ensure(lines[0].level==='error'&&lines[1].redact,'Expected redaction');
      ensure(parse('{"level":"warn","msg":"hello"}')[0].level==='warn','Missing JSON level');
    """,
    "project-knowledge": """
      $('directory').value='docs';
      $('query').value='Sample project';
      await search();
      const hit=$('hits').querySelector('button');
      ensure(hit?.textContent.includes('docs/README.md'),'Missing hit');
      await openHit({path:'docs/README.md',line:1},'sample project',hit);
      $('from').value=$('to').value='1';selectRange();
      ensure(active.from===1&&active.to===1,'Missing selection');
      quotes=[active];
      await verify(false);
      ensure($('message').textContent.includes('一致'),'Invalid citation digest');
    """,
}

for plugin, field, value, skill in [
    ("database-manager", "path", "demo.db", "work-sqlite-read-v2"),
    ("docker-manager", "project", "demo", "work-compose-read-v2"),
    ("ssh-manager", "host", "dev.example.org", "work-ssh-check-v2"),
    ("forge-review", "repo", "team/demo", "work-forge-read-v2"),
]:
    SCENARIOS[plugin] = f"""
      if($('user'))$('user').value='dev';
      if($('number'))$('number').value='12';
      $('{field}').value='{value}';
      $('{field}').oninput();
      ensure(!$('insert').disabled&&$('preview').textContent.includes('{skill}'),'Invalid request');
    """

SCENARIOS['ssh-manager'] += """
      $('check').value='service';$('service').value='demo.service';$('service').oninput();
      ensure(!$('insert').disabled&&$('preview').textContent.includes('demo.service'),'Missing service');
"""
SCENARIOS['forge-review'] += """
      $('link').value='https://gitlab.com/team/sub/demo/-/merge_requests/12';$('parse').click();
      $('sha').value='a'.repeat(40);$('sha').oninput();
      ensure(!$('insert').disabled&&$('preview').textContent.includes('team/sub/demo')&&
        $('preview').textContent.includes('a'.repeat(40)),'Missing MR revision');
"""
SCENARIOS['database-manager'] += """
      $('mode').value='plan';$('sql').value='SELECT ?';$('params').value='[104]';$('params').oninput();
      ensure($('preview').textContent.includes('"params":[104]'),'Missing SQL parameters');
"""
SCENARIOS['docker-manager'] += """
      $('mode').value='detail';$('engine').value='colima';$('service').value='web';
      $('container').value='abcdef012345';$('container').oninput();
      ensure($('preview').textContent.includes('abcdef012345'),'Missing replica');
"""


SECONDARY = {
    ("markdown-preview", "snippet"): """
      await until(()=>!pending.size && !!$('code').oninput);
      ensure(!$('code').value && $('select').disabled,'Unexpected snippet');
      $('code').value='graph LR';$('code').oninput();
      ensure(!$('select').disabled && $('size').textContent.includes('8 字节'),'Invalid snippet size');
    """,
    ("project-knowledge", "bookmarks"): """
      await until(()=>!busy && !!scope && !expired);
      ensure(!target && $('edit').hidden && !$('load').disabled && $('save').disabled,
             'Expected session bookmarks without a pending action');
    """,
}


class Probe:
    def __init__(self, selected):
        self.selected = selected
        self.results = {}
        self.expected = set()

    def prepare(self, project):
        def git(*args):
            subprocess.run(["git", "-c", "user.email=fixture@example.invalid", "-c", "user.name=Fixture",
                            "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                           cwd=project, env={"PATH":os.environ["PATH"], "HOME":str(project.parent)},
                           check=True)
        (project / "docs").mkdir()
        shutil.copyfile(project / "README.md", project / "docs/README.md")
        file = project / "orders.txt"
        file.write_text("first\n")
        git("add", "orders.txt")
        git("commit", "-qm", "fixture commit")
        file.write_text("second\n")
        git("add", "orders.txt")
        file.write_text("third\n")
        (project / "logs.txt").write_text("ERROR fixture\nWARN token=example\n")
        (project / "api-check.json").write_text(json.dumps({
            "version": 1, "method": "GET", "url": "https://example.org/orders/{{id}}", "status": 200,
            "checks": [{"pointer": "/total", "expected": 104}, {"pointer": "/ok", "expected": True}]
        }))
        for folder, content in [("before", "99"), ("after", "104")]:
            (project / folder).mkdir()
            (project / folder / "total.txt").write_text(content+"\n")
        (project / "test_example.py").write_text(
            "import unittest\nclass Order(unittest.TestCase):\n    def test_total(self): self.assertEqual(99+5,104)\n")

    def build(self, plugin, archives, spec):
        tmp = archives / "fixtures" / spec["id"]
        shutil.copytree(plugin, tmp)
        if "receipt" in spec["actions"]:
            raise ValueError("Reserved diagnostic action")
        spec["actions"]["receipt"] = {"capability": "desktop.storage.set", "localOnly": True}
        (tmp / "panels/component.json").write_text(json.dumps(spec))
        js = """
<script>
addEventListener('message',async e=>{
  if(e.source!==parent || e.data?.type!=='rpi-component-init' || !port)return;
  const receipt=(phase,extra={})=>call('receipt',{key:RECEIPT_KEY,value:{phase,...extra}});
  const ensure=(ok,reason)=>{if(!ok)throw Error(reason)};
  const until=async check=>{
    for(let i=0;i<100;i++){
      if(check())return;
      await new Promise(r=>setTimeout(r,50));
    }
    throw Error('Missing ready state: '+$('message').textContent);
  };
  try{
    await receipt('mounted');
    SCENARIO
    await receipt('verified');
  }catch(err){await receipt('failed',{reason:String(err.message).slice(0,300)})}
});
</script>"""
        for panel in spec["panels"]:
            identity = spec["id"], panel["id"]
            scenario = SCENARIOS[spec["id"]] if panel["entry"] == "main.html" else SECONDARY[identity]
            self.expected.add(identity)
            entry = tmp / pack.bundle_path("panels/" + panel["entry"], "panels")
            key = json.dumps("qa-result-" + panel["id"])
            entry.write_text(entry.read_text() + js.replace("RECEIPT_KEY", key).replace("SCENARIO", scenario))
        manifest = json.loads((plugin / "plugin.json").read_text())
        manifest.pop("screenshotCapture", None)
        pack.pack(tmp, manifest, None, archives, None)
        return spec

    def after_open(self, root, plugin, panel):
        namespace = hashlib.sha256(plugin.encode()).hexdigest()
        key = hashlib.sha256(("qa-result-" + panel).encode()).hexdigest()

        def wait_for_receipt():
            end = time.monotonic()+12
            result = {"phase": "no receipt"}
            while time.monotonic()<end:
                paths = list(root.rglob(f"plugin-storage-v1/{namespace}/{key}.json"))
                if paths:
                    result = json.loads(paths[0].read_text())
                    if result["phase"] != "mounted":
                        break
                time.sleep(0.2)
            self.results[plugin, panel] = result
            print(plugin, panel, result, flush=True)
            return {}

        return wait_for_receipt

    def verify(self):
        assert self.results and set(self.results) == self.expected, self.results
        assert {plugin for plugin, panel in self.results} == set(self.selected), self.results
        assert all(r["phase"]=="verified" for r in self.results.values()), self.results


if __name__ == "__main__":
    chosen = sys.argv[3:] or list(SCENARIOS)
    assert set(chosen) <= SCENARIOS.keys()
    with tempfile.TemporaryDirectory() as folder:
        test(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve(strict=True), Path(folder),
             probe=Probe(chosen))
