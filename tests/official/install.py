"""Verify an official panel archive using a locally built WorkrPi CLI and disposable data."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import shutil
import tarfile
import tempfile


def inspect(archive):
    digest = Path(str(archive) + ".sha256").read_text().split()[0]
    if hashlib.sha256(archive.read_bytes()).hexdigest() != digest:
        raise ValueError("Wrong SHA-256")
    with tarfile.open(archive, "r:") as tar:
        manifest = json.load(tar.extractfile("plugin.json"))
        component = json.load(tar.extractfile("panels/component.json"))
        for resource in manifest.get("resources", []):
            if resource["kind"] != "skill" or resource["source"]["type"] != "bundled":
                raise ValueError("Use only official panels and bundled skills")
        if manifest.get("dependencies"):
            raise ValueError("Global dependencies are not allowed")
        grants = sorted({a["capability"] for a in component["actions"].values()})
        return manifest, grants, digest


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cli", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--previous", type=Path, help="Test upgrade from a trusted older local panel TAR")
    args = parser.parse_args()
    archive = args.archive.resolve()
    manifest, grants, digest = inspect(archive)
    identity = manifest["id"]
    with tempfile.TemporaryDirectory() as root:
        env = dict(PATH=os.environ["PATH"], HOME=root, RPI_WORK_CONFIG_DIR=root + "/config", RPI_WORK_DATA_DIR=root + "/data",
                   XDG_CONFIG_HOME=root, XDG_DATA_HOME=root)
        env.update(RPI_WORK_HOME=root + "/work", RPI_CODING_AGENT_DIR=root + "/agent",
                   RPI_NODE_EASYTIER="0", RPI_DISABLE_UPDATE_CHECK="1", RPI_OFFLINE="1",
                   RPI_WORK_PROJECTS_ROOT=root, USERPROFILE=root, TMPDIR=root)
        if shutil.which("rpi"):
            env["RPI_WORK_RPI_BIN"] = shutil.which("rpi")

        def run(*argv, failure=False):
            result = subprocess.run([args.cli.resolve(), *argv], cwd=root, env=env,
                                    capture_output=True, text=True, timeout=60)
            if bool(result.returncode) != failure:
                raise RuntimeError(result.stderr + result.stdout)
            return result.stdout

        if identity in run("list"):
            raise RuntimeError("Test store not empty")
        if grants:
            run("install", archive, failure=True)
            if identity in run("list"):
                raise RuntimeError("Installed without permissions")
        if args.previous:
            previous = args.previous.resolve()
            old, old_grants, _ = inspect(previous)
            if old["id"] != identity or old["version"] == manifest["version"]:
                raise ValueError("Expected two versions of the same plugin")
            old_flags = [x for g in old_grants for x in ("--grant-panel", g)]
            run("install", previous, *old_flags)
            before = run("list")
            if identity not in before or old["version"] not in before:
                raise RuntimeError("Previous panel not installed")
            if set(grants) - set(old_grants):
                run("install", archive, *old_flags, failure=True)
                if run("list") != before:
                    raise RuntimeError("An unauthorized upgrade changed the plugin registration")
                print(identity, "preserved previous registration after rejected upgrade")
        run("install", archive, *(x for g in grants for x in ("--grant-panel", g)))
        listing = run("list")
        if identity not in listing or manifest["version"] not in listing:
            raise RuntimeError("Plugin did not persist")
        def check_skill(archive, resource):
            with tarfile.open(archive, "r:") as tar:
                expected = tar.extractfile(resource["source"]["path"] + "/run.py").read()
                instructions = tar.extractfile(resource["source"]["path"] + "/SKILL.md").read()
            registry = subprocess.run([env["RPI_WORK_RPI_BIN"], "skill", "list", "--scope", "global"],
                                      cwd=root, env=env, capture_output=True, text=True, check=True, timeout=60)
            match, = [item for item in json.loads(registry.stdout)["data"]["resources"]
                      if item["name"] == resource["name"] and item["installed"]]
            directory = Path(match["path"]).resolve(strict=True)
            if (not directory.is_relative_to(Path(root).resolve()) or match["version"] != resource["version"]
                    or (directory / "SKILL.md").read_bytes() != instructions or (directory / "run.py").read_bytes() != expected):
                raise RuntimeError("Missing installed skill entry point")
        for resource in manifest.get("resources", []):
            check_skill(archive, resource)
        if args.previous:
            for resource in old.get("resources", []):
                if resource["name"] not in {r["name"] for r in manifest.get("resources", [])}:
                    check_skill(previous, resource)
                    print(identity, "preserved previous global skill", resource["name"])
        run("remove", identity)
        for resource in manifest.get("resources", []):
            check_skill(archive, resource)
        if identity in run("list"):
            raise RuntimeError("Plugin still installed")
        print(identity, "verified", digest)


if __name__ == "__main__":
    main()
