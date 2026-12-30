"""Exercise instrumented WebKit panels against captured read-only desktop responses."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from desktop import test
from live import Probe, SCENARIOS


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

    def replay(self, repo, directory):
        by_plugin = {}
        pages = []
        for plugin in self.selected:
            folder = repo / "plugins" / plugin
            spec = json.loads((folder / "panels/component.json").read_text())
            self.build(folder, directory, spec)
            pages.append(directory / "fixtures" / plugin / "panels/main.html")
            actions = by_plugin[plugin] = {}
            for action, rule in spec["actions"].items():
                for (operation, args), result in zip(self.requests, self.results, strict=True):
                    if rule["capability"] == "desktop." + operation:
                        actions.setdefault(action, []).append({"arguments": args, "value": result})
        # A project-tree open has no pending file menu action.
        by_plugin["file-compare"]["takeSelection"] = [{"arguments": {}, "value": None}]
        # RPC only exposes project files and Git. Use deterministic state for the other panels.
        by_plugin["project-runner"]["status"] = [{"arguments": {}, "value": {"status": "idle"}}]
        workspace = {"local": True, "connected": True, "nodeId": "local", "project": {"id": "1", "name": "sample"}}
        for name in ["project-runner", "prompt-manager"]:
            by_plugin[name]["workspace"] = [{"arguments": {"subscribe": True}, "value": {"value": workspace}}]
        contract = directory / "contract.json"
        contract.write_text(json.dumps(by_plugin))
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
