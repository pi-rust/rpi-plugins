"""Run both browser engines and verify candidate archives with a local WorkrPi CLI."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "tests/official"
sys.path.insert(0, str(ROOT / "scripts"))
from bundle_official_candidates import panel_entries


def run(*args, **env):
    subprocess.run(args, env={**os.environ, **env}, cwd=ROOT, check=True, timeout=240)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cli", type=Path)
    parser.add_argument("--out", type=Path, required=True, help="Empty or new output directory")
    parser.add_argument("--mac", action="store_true", help="Also test native macOS WebKit mounting")
    parser.add_argument("--desktop", type=Path, help="Run the isolated desktop RPC test")
    args = parser.parse_args()
    cli = args.cli.resolve(strict=True)
    destination = args.out.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    if any(destination.iterdir()):
        parser.error("Expected an empty output directory")
    host = Path(os.getenv("RPI_WORK", ROOT.parent / "rpi-work")).resolve(strict=True)
    os.environ["RPI_WORK"] = str(host)
    os.environ.setdefault("NODE_PATH", str(host / "tools/node_modules"))
    os.environ.pop("WEBKIT", None)
    os.environ.pop("PARTIAL_PANELS", None)
    sources = sorted(ROOT.glob("plugins/*/src/official.html"))
    if not sources:
        raise ValueError("No official panels found")
    python = sys.executable
    run(python, "scripts/build_official_panels.py", "--check")
    run(python, HERE / "test_skills.py", "-v")
    run("node", HERE / "merge.cjs")
    run("node", "--test", HERE / "task-background.cjs")
    pages = []
    for source in sources:
        plugin = source.parents[1]
        component = json.loads((plugin / "panels/component.json").read_text())
        pages.extend(panel_entries(plugin, component))
    with tempfile.TemporaryDirectory() as folder:
        scratch = Path(folder)
        if args.mac:
            native = scratch / "native"
            directory = host / "apps/work-desktop/src/plugins"
            run("clang", "-fobjc-arc", "-framework", "AppKit", "-framework", "WebKit",
                "-I", directory, HERE / "native_mac.m", "-o", native)
            run(native, directory / "panel_bridge.js", *pages,
                ROOT / "plugins/job-scheduler/panels/scheduler.html")
        for src in sources:
            plugin = src.parents[1]
            manifest = json.loads((plugin / "plugin.json").read_text())
            name, version = manifest["id"], manifest["version"]
            if plugin.name != name or not all((plugin / doc).is_file() for doc in ["README.md", "README.en.md"]):
                raise ValueError(f"Incomplete plugin {plugin}")
            test = HERE / (name + ".cjs")
            run("node", test)
            run("node", test, WEBKIT="1")
            run(python, "scripts/pack.py", "--release-tag", f"{name}-v{version}-preview", "--out", scratch / name)
            archive = scratch / name / f"{name}-{version}.tar"
            run(python, HERE / "install.py", cli, archive)
            for path in [archive, Path(str(archive) + ".sha256")]:
                shutil.copyfile(path, destination / path.name)
        if args.desktop:
            run(python, HERE / "desktop.py", cli, args.desktop.resolve(strict=True), destination)
    print(f"Verified {len(sources)} candidate packages in {destination}")


if __name__ == "__main__":
    main()
