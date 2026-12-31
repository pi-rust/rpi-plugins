"""Exercise instrumented WebKit panels against captured read-only desktop responses."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from desktop import test
from live import Probe, SCENARIOS


# Exact request arguments only. An ordinary panel open has no queued menu action.
OBSERVED = {
    "workspace": {"local": True, "connected": True, "nodeId": None, "project": {"id": "1", "name": "sample"},
                  "projectAction": None, "projectEntry": None},
    "session": {"id": "session-1", "projectId": "1", "title": "sample", "activity": "inactive",
                "archived": False, "runStats": None},
    "tools": {"tools": []},
    "chat": {"messages": []},
}
EMPTY = {
    "desktop.takeUiAction": [({}, None)],
    "desktop.takeSlashCommand": [({}, None)],
    "desktop.tasks.status": [({}, {"status": "idle"})],
    "desktop.sessions.open": [({}, {"handle": "fixture-session"})],
    "desktop.tools.list": [({"handle": "fixture-session"}, {"supported": False, "tools": [], "truncated": False})],
    **{"desktop.observe" + field.capitalize(): [
        ({"subscribe": subscribe}, {"field": field, "subscribed": subscribe, "value": value})
        for subscribe in (True, False)] for field, value in OBSERVED.items()},
}


class Contract(Probe):
    requests = [
        ("git.status", {"offset": 0}),
        ("git.diff", {"path": "orders.txt", "staged": True, "offset": 0}),
        ("git.diff", {"path": "orders.txt", "staged": False, "offset": 0}),
        ("git.history", {"path": "orders.txt"}),
        ("files.search", {"directory": "docs", "mode": "text", "query": "Sample project"}),
        *(("files.list", {"path": folder}) for folder in ["before", "after"]),
        *(("files.read", {"path": path, "offset": 0})
          for path in ["orders.txt", "README.md", "docs/README.md", "before/total.txt", "after/total.txt",
                       "logs.txt", "api-check.json"]),
    ]

    def fixtures(self, repo, directory):
        by_plugin = {}
        pages = []
        for plugin in self.selected:
            folder = repo / "plugins" / plugin
            spec = json.loads((folder / "panels/component.json").read_text())
            self.build(folder, directory, spec)
            pages.extend(directory / "fixtures" / plugin / "panels" / panel["entry"] for panel in spec["panels"])
            actions = by_plugin[plugin] = {}
            for action, rule in spec["actions"].items():
                for args, value in EMPTY.get(rule["capability"], []):
                    actions.setdefault(action, []).append({"arguments": args, "value": value})
                if plugin == "project-runner" and rule["capability"] == "desktop.setUiItems":
                    badge = {"id": "check-state", "component": {"kind": "badge", "label": "暂无近期记录"}}
                    actions[action] = [{"arguments": {"items": [badge]}, "value": {"count": 1}}]
                for (operation, args), result in zip(self.requests, self.results, strict=True):
                    if rule["capability"] == "desktop." + operation:
                        actions.setdefault(action, []).append({"arguments": args, "value": result})
        contract = directory / "contract.json"
        contract.write_text(json.dumps(by_plugin))
        return contract, pages

    def replay(self, repo, directory):
        contract, pages = self.fixtures(repo, directory)
        host = Path(os.getenv("RPI_WORK", repo.parent / "rpi-work")).resolve()
        source = host / "apps/work-desktop/src/plugins"
        binary = directory / "native"
        subprocess.run(["clang", "-fobjc-arc", "-framework", "AppKit", "-framework", "WebKit",
                        "-I", source, repo / "tests/official/native_mac.m", "-o", binary], check=True)
        subprocess.run([binary, source / "panel_bridge.js", "--contract", contract, *pages],
                       check=True, timeout=210)


def verify(cli, desktop, archives):
    capture = Contract(list(SCENARIOS))
    test(cli, desktop, archives, capture=capture)
    with tempfile.TemporaryDirectory() as tmp:
        capture.replay(Path(__file__).resolve().parents[2], Path(tmp))


if __name__ == "__main__":
    verify(*(Path(arg).resolve(strict=True) for arg in sys.argv[1:]))
