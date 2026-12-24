"""Run one trusted fixture query via the installed Skill and a loopback model."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shlex
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading

SKILLS = {"database-manager": "work-sqlite-read-v2", "docker-manager": "work-compose-read-v2",
          "ssh-manager": "work-ssh-check-v2", "forge-review": "work-forge-read-v2"}
QUERY = {"path": "demo.sqlite", "mode": "query", "sql": "SELECT total FROM orders WHERE total > ?",
         "params": [100], "limit": 10}


class Model(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        messages = body["messages"]
        outputs = [str(msg["content"]) for msg in messages if msg["role"] == "tool"]
        index = len(self.server.requests)
        self.server.requests.append(body)
        skill = self.server.skill
        text = "fixture-done"
        if index == 0:
            advertised = str([m for m in messages if m["role"] == "system"])
            self.server.discovery = {k: v in advertised for k, v in SKILLS.items()}
            action = ("read", {"path": str(skill / "SKILL.md")})
        elif index == 1 and outputs and "run.py" in outputs[-1]:
            # Fixed trusted fixture. Neither tools nor command are derived from model input.
            command = shlex.join([sys.executable, "-I", str(skill / "run.py")])
            action = ("bash", {"command": command + " <<'REQUEST'\n" + json.dumps(QUERY) + "\nREQUEST"})
        else:
            self.server.outputs = outputs
            action = None
        if action:
            delta = {"role": "assistant", "tool_calls": [{"index": 0, "id": f"op_{index}", "type": "function",
                     "function": {"name": action[0], "arguments": json.dumps(action[1])}}]}
        else:
            delta = {"role": "assistant", "content": text}
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for data, reason in [(delta, None), ({}, "tool_calls" if action else "stop")]:
            chunk = {"id": "fixture", "object": "chat.completion.chunk", "model": "test",
                     "choices": [{"index": 0, "delta": data, "finish_reason": reason}]}
            self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
        self.wfile.write(b"data: [DONE]\n\n")


def verify(cli, archives, *, compose=False, ssh=False):
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Model) as server:
        root = Path(tmp).resolve()
        agent, project = root / "agent", root / "project"
        agent.mkdir()
        project.mkdir()
        env = dict(PATH=os.environ["PATH"], HOME=str(root), RPI_WORK_CONFIG_DIR=str(root / "config"),
                   RPI_WORK_DATA_DIR=str(root / "data"), RPI_WORK_HOME=str(root / "work"),
                   RPI_CODING_AGENT_DIR=str(agent), RPI_NODE_EASYTIER="0", RPI_DISABLE_UPDATE_CHECK="1",
                   RPI_OFFLINE="1", RPI_WORK_PROJECTS_ROOT=str(root), RPI_WORK_RPI_BIN=shutil.which("rpi"),
                   USERPROFILE=str(root), TMPDIR=str(root), NO_PROXY="127.0.0.1,localhost")
        for plugin in SKILLS:
            manifest = Path(__file__).resolve().parents[2] / "plugins" / plugin / "plugin.json"
            version = json.loads(manifest.read_text())["version"]
            subprocess.run([cli, "install", archives / f"{plugin}-{version}.tar", "--grant-panel", "desktop.insertDraft"],
                           env=env, cwd=root, check=True, timeout=60)
        server.skill = agent / "skills/work-sqlite-read-v2"
        assert (server.skill / "run.py").is_file()
        server.requests, server.outputs, server.discovery = [], [], {}
        provider = {"api": "openai-completions", "apiKey": "fixture",
                    "baseUrl": f"http://127.0.0.1:{server.server_port}/v1",
                    "models": [{"id": "test", "name": "test", "contextWindow": 131072, "maxTokens": 512}]}
        (agent / "models.json").write_text(json.dumps({"providers": {"fixture": provider}}))
        db = sqlite3.connect(project / "demo.sqlite", isolation_level=None)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            assert db.execute("PRAGMA journal_mode=WAL").fetchone() == ("wal",)
            db.executescript("CREATE TABLE orders (total INTEGER); INSERT INTO orders VALUES (104), (17);"
                             "BEGIN IMMEDIATE; INSERT INTO orders VALUES (109);")
            cmd = [env["RPI_WORK_RPI_BIN"], "--no-session", "--offline", "--provider", "fixture",
                   "--model", "test", "-p", "Use the installed SQLite skill for this test. " + json.dumps(QUERY)]
            result = subprocess.run(cmd, cwd=project, env=env, capture_output=True, text=True, timeout=90)
            assert result.returncode == 0, result.stderr[:500]
            assert len(server.discovery) == 4 and all(server.discovery.values()), server.discovery
            assert len(server.outputs) == 2 and db.in_transaction
            assert json.loads(server.outputs[-1]) == {"columns": ["total"], "rows": [[104]], "truncated": False}
            assert "fixture-done" in result.stdout
            print("Verified four advertised skills and a real read/bash SQLite query during a WAL write")
        finally:
            db.close()
            server.shutdown()
        if ssh:
            script = (agent / "skills" / SKILLS["ssh-manager"] / "run.py").resolve(strict=True)
            source = Path(__file__).resolve().parents[2] / "plugins/ssh-manager/resources" / SKILLS["ssh-manager"]
            assert script.is_relative_to(root) and script.read_bytes() == (source / "run.py").read_bytes()
            subprocess.run(["node", Path(__file__).resolve().with_name("ssh_loopback.cjs"), script],
                           check=True, timeout=90)
        if compose:
            from compose_host import verify as verify_compose
            script = (agent / "skills" / SKILLS["docker-manager"] / "run.py").resolve(strict=True)
            source = Path(__file__).resolve().parents[2] / "plugins/docker-manager/resources" / SKILLS["docker-manager"]
            assert script.is_relative_to(root) and script.read_bytes() == (source / "run.py").read_bytes()
            with tempfile.TemporaryDirectory(prefix="workrpi-compose-", dir="/tmp") as demo:
                verify_compose(Path(demo).resolve(), script)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("archives", type=Path)
    parser.add_argument("--compose", action="store_true", help="Run a disposable Compose project on local Colima")
    parser.add_argument("--ssh", action="store_true", help="Check the installed SSH skill via a loopback ssh2 server")
    args = parser.parse_args()
    verify(args.cli.resolve(strict=True), args.archives.resolve(strict=True), compose=args.compose, ssh=args.ssh)
