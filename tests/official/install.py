"""Verify an official panel archive using a locally built WorkrPi CLI and disposable data."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import shutil
import sys
import tarfile
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from plugin_dependencies import from_archive


def grant_flags(grants):
    return [arg for name in grants for arg in
            ("--grant-background" if name.startswith("background.") else "--grant-panel", name)]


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
        if (manifest["id"], manifest["version"]) != (component["id"], component["version"]):
            raise ValueError("Mismatched panel identity")
        declaration = from_archive(archive, missing_index="engines" not in manifest)
        panel = {a["capability"] for a in component["actions"].values()}
        if any(name.startswith("background.") for name in panel):
            raise ValueError("Background permissions cannot be granted as panel actions")
        worker = (declaration or {}).get("background")
        if worker and worker["activation"] != "project":
            raise ValueError("Only official project workers are allowed")
        return manifest, sorted(panel.union(worker["permissions"] if worker else [])), digest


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
            if result.returncode < 0 or bool(result.returncode) != failure:
                raise RuntimeError(result.stderr + result.stdout)
            return result.stdout

        config = Path(env["RPI_WORK_CONFIG_DIR"])
        registry = config / "gpui-plugin-archives-v2.json"

        def read_back(expected=None, approved=(), sha=None):
            listing = run("list")
            rows = [line.split("\t") for line in listing.splitlines() if line.split("\t")[0] == identity]
            store = json.loads(registry.read_text()) if registry.exists() else {"records": []}
            records = store["records"]
            if expected is None:
                if rows or records:
                    raise RuntimeError("Unexpected registration in isolated store")
            else:
                if len(rows) != 1 or rows[0][:3] != [identity, expected["version"], "enabled"] or len(records) != 1:
                    raise RuntimeError("Unexpected plugin listing or registration")
                record = records[0]
                if (record["manifest"]["id"] != identity or record["manifest"]["version"] != expected["version"]
                        or record["enabled"] is not True or record["sha256"] != sha
                        or sorted(record.get("inspector_grants", [])) != sorted(approved)
                        or hashlib.sha256((config / "gpui-plugin-tars" / f"{sha}.tar").read_bytes()).hexdigest() != sha):
                    raise RuntimeError("Unexpected plugin identity, archive or grants")
            return listing, store

        def denied(flags, *expected):
            before = read_back(*expected)
            run("install", archive, *flags, failure=True)
            if read_back(*expected) != before:
                raise RuntimeError("A rejected installation changed the plugin registry")

        read_back()
        panel = [name for name in grants if not name.startswith("background.")]
        background = [name for name in grants if name.startswith("background.")]
        if grants:
            denied([])
        if panel and background:
            denied(grant_flags(panel))
            denied(grant_flags(background))
            for group, wrong in [(panel, "--grant-background"), (background, "--grant-panel")]:
                denied([*grant_flags([name for name in grants if name != group[0]]), wrong, group[0]])
        if args.previous:
            previous = args.previous.resolve()
            old, old_grants, old_digest = inspect(previous)
            if old["id"] != identity or old["version"] == manifest["version"]:
                raise ValueError("Expected two versions of the same plugin")
            old_flags = grant_flags(old_grants)
            run("install", previous, *old_flags)
            read_back(old, old_grants, old_digest)
            if grants:
                denied([], old, old_grants, old_digest)
            if grants != old_grants:
                denied(old_flags, old, old_grants, old_digest)
                print(identity, "preserved previous registration after rejected upgrade")
        run("install", archive, *grant_flags(grants))
        listing, store = read_back(manifest, grants, digest)
        if grants:
            # The CLI has no revoke command. Model Store::revoke_inspector_grants only
            # in this disposable, single-record registry while no host is running.
            store["records"][0].pop("inspector_grants")
            store["revision"] += 1
            temp = registry.with_suffix(".tmp")
            temp.write_text(json.dumps(store))
            temp.replace(registry)
            if read_back(manifest, [], digest) != (listing, store):
                raise RuntimeError("Revoked grants did not persist")
            denied([], manifest, [], digest)
            if panel and background:
                denied(grant_flags(panel), manifest, [], digest)
                denied(grant_flags(background), manifest, [], digest)
            run("install", archive, *grant_flags(grants))
            read_back(manifest, grants, digest)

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
        read_back()
        print(identity, "verified", digest)


if __name__ == "__main__":
    main()
