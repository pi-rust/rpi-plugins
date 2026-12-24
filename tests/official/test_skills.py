"""No user data, live daemons, credentials or network required."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2] / "plugins"


class Skills(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.bin = Path(directory.name).resolve() / "bin"
        self.bin.mkdir()
        self.root = self.bin.parent / "project"
        self.root.mkdir()

    def invoke(self, plugin, request, success=True):
        script, = (ROOT / plugin / "resources").glob("*/run.py")
        process = subprocess.run([sys.executable, "-I", script], cwd=self.root,
                                 env={"PATH": str(self.bin) + os.pathsep + os.defpath, "HOME": str(self.root)},
                                 input=json.dumps(request), capture_output=True, text=True, timeout=10)
        self.assertEqual(process.returncode, 0 if success else 1, process.stderr)
        if not success:
            self.assertFalse(process.stdout)
            self.assertIn("error", json.loads(process.stderr))
            return json.loads(process.stderr)["error"]
        return json.loads(process.stdout)

    def test_sqlite(self):
        path = self.root / "example.db"
        connection = sqlite3.connect(path)
        connection.execute("CREATE TABLE items (id integer, title text, data blob)")
        connection.executemany("INSERT INTO items VALUES (?,?,?)",
                               [(1, "x" * 600, b"hello"), (2, "hi", b"")])
        connection.commit()
        connection.close()
        before = path.read_bytes()
        basic = {"path": path.name, "mode": "schema"}

        def query(sql, success=True):
            return self.invoke("database-manager", dict(basic, mode="query", limit=1, sql=sql), success)

        self.assertEqual(self.invoke("database-manager", basic)["rows"][0][0], "items")
        result = query("SELECT * FROM items ORDER BY id")
        self.assertTrue(result["truncated"] and result["rows"][0][1]["truncated"])
        self.assertEqual(result["rows"][0][2], {"blobBytes": 5})
        self.assertEqual(query("WITH t AS (SELECT id FROM items) SELECT count(*) FROM t")["rows"], [[2]])
        for sql in ["WITH t AS (SELECT 1) DELETE FROM items", "SELECT load_extension('x')",
                    "SELECT 1; DROP TABLE items", "ATTACH 'other.db' AS o", "SELECT randomblob(50000000)",
                    "SELECT * FROM pragma_table_info('items')", "SELECT 'a'" * 500]:
            query(sql, False)
        (self.root / "link.db").symlink_to(path)
        for name in ["link.db", "../example.db", str(path), "missing.db"]:
            self.invoke("database-manager", dict(basic, path=name), False)
        self.assertEqual(before, path.read_bytes())
        self.assertFalse((self.root / "missing.db").exists())

    def test_sqlite_wal_and_lock(self):
        path = self.root / "active.db"
        req = dict(path=path.name, mode="query", sql="SELECT total FROM orders ORDER BY total", limit=10)
        writer = sqlite3.connect(path, isolation_level=None)
        self.addCleanup(writer.close)
        self.assertEqual(writer.execute("PRAGMA journal_mode=WAL").fetchone(), ("wal",))
        writer.execute("PRAGMA wal_autocheckpoint=0")
        writer.executescript("CREATE TABLE orders(total INTEGER); INSERT INTO orders VALUES(104);"
                             "BEGIN IMMEDIATE; INSERT INTO orders VALUES(109);")
        wal = path.with_name(path.name + "-wal")
        snapshot = (path.read_bytes(), wal.read_bytes())
        self.assertEqual(self.invoke("database-manager", req)["rows"], [[104]])
        self.assertTrue(writer.in_transaction)
        self.assertEqual(snapshot, (path.read_bytes(), wal.read_bytes()))
        writer.commit()
        self.assertEqual(self.invoke("database-manager", req)["rows"], [[104], [109]])
        self.assertEqual(writer.execute("PRAGMA journal_mode=DELETE").fetchone(), ("delete",))
        writer.execute("BEGIN EXCLUSIVE")
        self.assertIn("locked", self.invoke("database-manager", req, False))
        self.assertTrue(writer.in_transaction)
        writer.rollback()
        self.assertEqual(self.invoke("database-manager", req)["rows"], [[104], [109]])

    def test_sqlite_metadata_and_parameters(self):
        path = self.root / "catalog.sqlite"
        conn = sqlite3.connect(path)
        conn.executescript("""
            CREATE TABLE owner(id INTEGER PRIMARY KEY);
            CREATE TABLE orders(id INTEGER PRIMARY KEY, owner INTEGER REFERENCES owner(id), name TEXT);
            CREATE INDEX by_name ON orders(name,owner DESC);
            CREATE VIEW totals AS SELECT count(*) AS n FROM orders;
            INSERT INTO orders VALUES(1,2,'demo'), (2,3,'test');
        """)
        conn.close()
        original = path.read_bytes()

        def request(mode, success=True, **args):
            return self.invoke("database-manager", dict(path=path.name, mode=mode, **args), success)

        details = request("table", table="orders")
        self.assertEqual([row[1] for row in details["fields"]["rows"]], ["id", "owner", "name"])
        self.assertEqual([row[5] for row in details["indexes"]["rows"]], ["name", "owner"])
        self.assertEqual(details["foreignKeys"]["rows"][0][2:5], ["owner", "owner", "id"])
        for table in ["orders' OR 1=1 --", "totals", "missing"]:
            request("table", False, table=table)
        sql = "SELECT id FROM orders WHERE name=?"
        self.assertEqual(request("query", sql=sql, limit=5, params=["demo"])["rows"], [[1]])
        self.assertEqual(request("query", sql=sql, limit=5, params=["demo' OR 1=1 --"])["rows"], [])
        self.assertIn("by_name", str(request("plan", sql=sql, limit=5, params=["demo"])["rows"]))
        for params in [[], [1, 2], [2**62], [{}], [float("inf")]]:
            request("query", False, limit=1, sql=sql, params=params)
        request("plan", False, limit=1, sql="WITH t AS (SELECT 1) DELETE FROM orders")
        expensive = "SELECT count(*) FROM " + ",".join("orders t" + str(n) for n in range(34))
        self.assertIn("interrupted", request("query", False, limit=1, sql=expensive))
        self.assertEqual(path.read_bytes(), original)

    def test_compose(self):
        from http.server import BaseHTTPRequestHandler
        from socketserver import UnixStreamServer
        from threading import Thread

        base = "com.docker.compose."
        labels = {base+"project": "demo", base+"project.working_dir": str(self.root), base+"service": "web"}
        item = {"Labels": labels, "Id": "a"*64, "State": "running", "Status": "Up"}
        detail = {"Id": item["Id"], "Config": {"Tty": False, "Labels": dict(labels)},
                  "State": {"Status": "running", "Health": {"Status": "healthy", "Log": ["hidden"]},
                            "ExitCode": 0, "OOMKilled": False}, "RestartCount": 2}
        responses = {"/version": {"ApiVersion": "1.45"}, "/v1.45/containers/json": [item],
                     "/v1.45/containers/" + item["Id"] + "/json": detail}
        paths = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                paths.append(self.path)
                if "/logs?" in self.path:
                    data = b"first\nAut\x1b[31mhorization: private\nend\n"
                    body = b"\x01\0\0\0" + len(data).to_bytes(4, "big") + data
                else:
                    body = json.dumps(responses[self.path.split("?")[0]]).encode()
                self.send_response(200)
                self.end_headers()
                self.wfile.write(body)

        socket = self.root / ".docker/run/docker.sock"
        socket.parent.mkdir(parents=True)
        server = UnixStreamServer(str(socket), Handler)
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        plugin = "docker-manager"
        status = {"project": "demo", "mode": "status"}
        log = dict(status, mode="logs", service="web", lines=2)
        self.assertEqual(self.invoke(plugin, status)["containers"][0]["state"], "running")
        self.assertEqual(self.invoke(plugin, log)["lines"], ["[filtered]", "end"])
        self.assertTrue(paths[-1].endswith("tail=2&follow=0"))
        health = dict(status, mode="detail", service="web")
        self.assertEqual(self.invoke(plugin, health),
                         dict(service="web", id="a"*12, state="running", health="healthy",
                              exitCode=None, oomKilled=False, restarts=2))
        self.invoke(plugin, dict(log, engine="tcp://bad"), False)
        self.invoke(plugin, dict(log, container="a"), False)
        self.invoke(plugin, dict(log, engine="colima"), False)
        self.invoke(plugin, dict(log, mode="restart"), False)
        self.invoke(plugin, dict(log, lines=101), False)
        responses["/v1.45/containers/json"] = [item, dict(item, Id="b"*64)]
        self.invoke(plugin, log, False)
        self.assertEqual(self.invoke(plugin, dict(log, container="a"*12))["id"], "a"*12)
        detail["Config"]["Labels"][base+"service"] = "other"
        self.invoke(plugin, dict(log, container="a"*12), False)
        self.assertTrue(paths[-1].endswith("/json"))
        detail["Config"]["Labels"][base+"service"] = "web"
        labels[base+"oneoff"] = "True"
        self.assertEqual(self.invoke(plugin, status)["containers"], [])
        labels[base+"oneoff"] = "False"
        labels[base+"project.working_dir"] = "/elsewhere"
        self.assertEqual(self.invoke(plugin, status)["containers"], [])
        self.invoke(plugin, log, False)

    def fake_command(self, name, source):
        path = self.bin / name
        path.write_text(f"#!{sys.executable} -I\nimport sys, json\n" + source)
        path.chmod(0o700)

    def test_ssh(self):
        import shutil
        plugin = "ssh-manager"
        base = {"host": "demo.example.org", "user": "dev", "port": 2222, "check": "disk"}
        self.fake_command("ssh", """from pathlib import Path
Path('args').write_text(json.dumps(sys.argv[1:]))
print("Filesystem Used Available")""")
        self.assertEqual(self.invoke(plugin, base)["lines"], ["Filesystem Used Available"])
        args = json.loads((self.root / "args").read_text())
        self.assertEqual(args[-2:], [base["host"], "df -Pk /"])
        self.assertIn("-oStrictHostKeyChecking=yes", args)
        if shutil.which("ssh"):
            check = subprocess.run(["ssh", "-G", *args], capture_output=True, text=True, check=True)
            for key in ["forwardagent no", "stricthostkeychecking true", "port 2222", "batchmode yes"]:
                self.assertIn(key, check.stdout)
        for change in [dict(port=True), dict(host="-X"), dict(check="id"), dict(user="dev;whoami"),
                       dict(host="127.1"), dict(host="012.0.0.1"),
                       dict(check="service", service="demo.service; uname")]:
            self.invoke(plugin, dict(base, **change), False)
        self.fake_command("ssh", "print('LoadState=loaded\\nActiveState=inactive\\nSubState=dead\\nResult=exit-code')")
        service = dict(base, check="service", service="demo.service")
        self.assertEqual(self.invoke(plugin, service)["status"]["Result"], "exit-code")
        self.fake_command("ssh", "print('ActiveState=active\\nEnvironment=private')")
        self.invoke(plugin, service, False)
        self.fake_command("ssh", "print('Permission denied. token=private',file=sys.stderr);sys.exit(255)")
        self.assertEqual(self.invoke(plugin, service, False), "Public key authentication denied")
        self.fake_command("ssh", "print('x'*4097)")
        self.invoke(plugin, base, False)
        self.fake_command("ssh", "sys.exit(255)")
        self.invoke(plugin, base, False)

    def test_forge(self):
        plugin = "forge-review"
        target = {"platform": "github", "repo": "team/demo", "kind": "change", "number": 12}
        github = """assert sys.argv[1:6]==['api','--hostname','github.com','--method','GET']
path=sys.argv[6]
sha='a'*40
base={'number':12,'title':'Demo','state':'open'}
items={'pulls/12':dict(base,head={'sha':sha,'ref':'demo'},base={'ref':'main'},changed_files=4),
       'commits/'+sha+'/status':{'sha':sha,'state':'pending','total_count':0},
       'commits/'+sha+'/check-runs?per_page=30':{'total_count':41,'check_runs':[
            dict(name='Unit',status='completed',conclusion='failure',head_sha=sha)]},
       'issues/12':base}
print(json.dumps(items[path.removeprefix('repos/team/demo/')]))"""
        self.fake_command("gh", github)
        result = self.invoke(plugin, target)
        self.assertTrue(result["truncated"])
        self.assertEqual(result["checks"][0]["conclusion"], "failure")
        self.assertIsNone(result["commitStatus"])
        self.assertEqual(result["source"], "demo")
        self.assertEqual(result["changed_files"], 4)
        self.assertEqual(result["reportedChecks"], 41)
        self.assertEqual(self.invoke(plugin, dict(target, sha="a"*40))["sha"], "a"*40)
        self.assertIn("differs", self.invoke(plugin, dict(target, sha="b"*40), False))
        self.assertEqual(self.invoke(plugin, dict(target, kind="issue"))["title"], "Demo")
        self.fake_command("gh", github.replace("print(json.dumps(items", """
from pathlib import Path
if path.endswith('/pulls/12'):
    if Path('seen').exists():items['pulls/12']['head']['sha']='c'*40
    Path('seen').touch()
print(json.dumps(items"""))
        self.assertIn("changed during review", self.invoke(plugin, target, False))
        self.fake_command("gh", github.replace("head_sha=sha", "head_sha='d'*40"))
        self.assertIn("Unexpected check runs", self.invoke(plugin, target, False))
        self.fake_command("glab", """assert sys.argv[1:]==['api','--hostname','gitlab.com','--method','GET',
'projects/team%2Fsub%2Fdemo/merge_requests/12']
print(json.dumps(dict(iid=12,title='title',state='opened',sha='b'*40,target_branch='main',
                      head_pipeline=dict(sha='a'*40,status='success'))))""")
        result = self.invoke(plugin, dict(target, platform="gitlab", repo="team/sub/demo"))
        self.assertIsNone(result["pipeline"])
        self.assertEqual(result["pipelineRevision"], "different")
        self.fake_command("glab", """print(json.dumps(dict(iid=12,title='title',state='opened',sha='b'*40,
                      source_branch='demo',target_branch='main',head_pipeline=dict(sha='b'*40,status='pending'))))""")
        self.assertEqual(self.invoke(plugin, dict(target, platform="gitlab", sha="b"*40))["pipeline"], "pending")
        self.fake_command("glab", """print(json.dumps(dict(iid=12,title='title',state='opened',sha='b'*40,
                      source_branch='demo',target_branch='main',head_pipeline=None)))""")
        absent = self.invoke(plugin, dict(target, platform="gitlab"))
        self.assertEqual(absent["pipelineRevision"], "unavailable")
        self.assertIsNone(absent["pipeline"])
        self.fake_command("glab", """from pathlib import Path
branch='changed' if Path('mr').exists() else 'main'
Path('mr').touch()
print(json.dumps(dict(iid=12,title='title',state='opened',sha='b'*40,target_branch=branch)))""")
        self.assertIn("changed during review", self.invoke(plugin, dict(target, platform="gitlab"), False))
        self.fake_command("glab", "sys.exit(1)")
        self.assertIn("Remote check failed", self.invoke(plugin, dict(target, platform="gitlab"), False))
        for change in [dict(repo="team/../demo"), dict(number=-1), dict(platform="other"), dict(kind="post")]:
            self.invoke(plugin, dict(target, **change), False)
        self.fake_command("gh", "print('invalid')")
        self.invoke(plugin, target, False)


if __name__ == "__main__":
    unittest.main()
