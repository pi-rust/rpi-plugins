"""Verify official panel registration and selection with the host's local RPC test fixture."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile

from install import grant_flags, inspect


def test(cli, desktop, archives, *, probe=None, capture=None, candidates=None):
    repo = Path(__file__).resolve().parents[2]
    host = Path(os.environ.get("RPI_WORK", repo.parent / "rpi-work"))
    fixture = runpy.run_path(str(host / "tests/e2e/desktop-tools.py"))
    version = fixture["tomllib"].loads((host / "apps/work-desktop/Cargo.toml").read_text())["package"]["version"]
    with tempfile.TemporaryDirectory(prefix="panels-") as folder, ExitStack() as stack:
        root = Path(folder).resolve()
        agent, project, config, temp = (root / name for name in ("agent", "project", "config", "tmp"))
        for path in (agent, project, config, temp):
            path.mkdir()
        (project / ".rpi/extensions").mkdir(parents=True)
        (project / "README.md").write_text("# Sample project\n")
        subprocess.run(["git", "init", "-q"], cwd=project, check=True)
        if probe or capture:
            (probe or capture).prepare(project)
        server = fixture["browser_fixture"](stack)
        server.project = project
        provider = {"api": "openai-completions", "apiKey": "fixture",
                    "baseUrl": f"http://127.0.0.1:{server.server_port}/v1",
                    "models": [{"id": "test", "name": "test", "contextWindow": 131072, "maxTokens": 512}]}
        (agent / "models.json").write_text(json.dumps({"providers": {"fixture": provider}}))
        (agent / "settings.json").write_text(json.dumps({"defaultProvider": "fixture", "defaultModel": "test"}))
        (config / "changelog-seen").mkdir()
        (config / "changelog-seen" / version).touch()
        (config / "gpui-host.json").write_text('{"enabled":false}')
        (config / "settings.json").write_text('{"automaticUpdates":false,"showUpdateNotices":false}')
        env = dict(PATH=os.environ["PATH"], HOME=str(root), USERPROFILE=str(root),
                   RPI_WORK_HOME=str(root / "work"), RPI_WORK_CONFIG_DIR=str(config),
                   RPI_WORK_DATA_DIR=str(root / "data"), RPI_CODING_AGENT_DIR=str(agent),
                   RPI_WORK_PROJECTS_ROOT=str(root), RPI_WORK_RPI_BIN=shutil.which("rpi"),
                   TMPDIR=str(temp), TEMP=str(temp), TMP=str(temp), RPI_NODE_EASYTIER="0",
                   RPI_DISABLE_UPDATE_CHECK="1", RPI_OFFLINE="1", NO_PROXY="127.0.0.1,localhost")
        grants, versions = {}, {}
        panels = {src.parents[1] for src in repo.glob("plugins/*/src/official.html")}
        if not probe and any(archives.glob("job-scheduler-*.tar")):
            panels.add(repo / "plugins/job-scheduler")
        if candidates:
            candidates.prepare(root, env)
            panels = candidates.panels
        targets = []
        for directory in sorted(panels):
            spec = json.loads((directory / "panels/component.json").read_text())
            plugin = spec["id"]
            if probe:
                if plugin not in probe.selected:
                    continue
                spec = probe.build(directory, archives, spec)
            tar = archives / (plugin + "-" + spec["version"] + ".tar")
            if not candidates and not tar.exists() and os.environ.get("PARTIAL_PANELS") == "1":
                print("Skipped missing archive", plugin)
                continue
            if candidates:
                tar, manifest, approved = candidates.inspect(plugin)
            else:
                manifest, approved, _ = inspect(tar)
            if (manifest["id"], manifest["version"]) != (plugin, spec["version"]):
                raise ValueError(f"Unexpected candidate for {plugin}")
            versions[plugin] = spec["version"]
            source = json.loads((directory / "plugin.json").read_text())
            panel = {action["capability"] for action in spec["actions"].values()}
            grants[plugin] = sorted(panel.union(source.get("background", {}).get("permissions", [])))
            assert approved == grants[plugin], plugin
            targets.extend((plugin, entry["id"]) for entry in spec["panels"])
            subprocess.run([cli, "install", tar, *grant_flags(approved)],
                           env=env, cwd=root, check=True, timeout=90)
        assert grants and targets
        server.session = fixture["seed"](str(desktop), env, project, root)
        window = subprocess.Popen([desktop], env=env, cwd=project)
        stack.callback(fixture["stop"], window)

        def extension():
            assert window.poll() is None
            return next((p for p in temp.glob("rpiw-*/libdesktop_tools.*")
                         if (p.parent / "desktop-tools/inbox").is_dir()), None)

        library = fixture["until"](extension)
        server.calls = [("sessions.info", {})] if probe else []
        if capture:
            server.calls.extend(capture.requests)
        for plugin, panel in targets:
            arguments = probe.after_open(root, plugin, panel) if probe else {}
            server.calls.extend([("plugins.permissions", {"id": plugin}),
                                 ("plugins.open_panel", {"plugin": plugin, "panel": panel}),
                                 ("plugins.panels", arguments)])
        server.seen = []
        server.failure = None
        caller = subprocess.Popen(
            [desktop, "--mode", "rpc", "--session-id", server.session, "--session-dir", str(root / "test"),
             "--provider", "fixture", "--model", "test"],
            env={**env, "RPI_WORK_DESKTOP_AGENT_LIBRARY": str(library)}, cwd=project,
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, text=True)
        stack.callback(fixture["stop"], caller)
        stack.callback(caller.stdin.close)
        caller.stdin.write(json.dumps({"type": "prompt", "message": "Verify local project panels."}) + "\n")
        caller.stdin.flush()

        def completed():
            assert server.failure is None, server.failure
            assert window.poll() is None and caller.poll() is None
            return len(server.seen) > len(server.calls)

        fixture["until"](completed, 150 if not probe else 300)
        if capture:
            count = len(capture.requests)
            capture.results = server.seen[1:count+1]
            server.seen = server.seen[count:]
        if probe:
            probe.verify()
            server.seen.pop(0)
        for i, (plugin, panel) in enumerate(targets):
            permissions, opened, state = server.seen[1+i*3:4+i*3]
            assert permissions["id"] == plugin and permissions["version"] == versions[plugin], permissions
            assert permissions["enabled"] and sorted(permissions["grants"]) == grants[plugin], permissions
            assert opened["status"] == "open_requested", opened
            assert opened["plugin"] == plugin and opened["panel"] == panel, opened
            assert any(p["plugin"] == plugin and p["panel"] == panel and p["selected"]
                       for p in state["panels"]), state
            print("Verified grants and panel selection", plugin, panel)


if __name__ == "__main__":
    test(*(Path(arg).resolve(strict=True) for arg in sys.argv[1:]))
