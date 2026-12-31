#!/usr/bin/env python3
"""Assemble Work plugin archives from manifests and Cargo build artifacts."""

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import tarfile

from plugin_dependencies import (
    INDEX as DEPENDENCY_INDEX, MAX_ARCHIVE_BYTES, MAX_ENTRIES, MAX_MANIFEST_BYTES, MAX_SCRIPT_BYTES,
    background_entries, check_paths, check_script, compatibility, dependency_index, unique_fields,
)
from release_tags import PLUGIN_ID, plugin_release_tag
from screenshots import INDEX as SCREENSHOTS_INDEX, MAX_INDEX_BYTES as MAX_SCREENSHOTS_INDEX_BYTES, pack_screenshots

ROOT = Path(__file__).resolve().parents[1]
TARGETS = {
    "macos-aarch64",
    "macos-x86_64",
    "linux-aarch64",
    "linux-x86_64",
    "windows-aarch64",
    "windows-x86_64",
}
CATALOG_FIELDS = {"nameEn", "description", "descriptionZh", "descriptionEn"}


def bundle_path(value, directory="resources"):
    path = PurePosixPath(value)
    if (
        path.as_posix() != value
        or len(path.parts) < 2
        or path.parts[0] != directory
        or any(not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9._-]*", part) for part in path.parts)
    ):
        raise ValueError(f"invalid {directory} path: {value}")
    return path


def add_file(files, name, file):
    if not file.is_file() or file.is_symlink():
        raise ValueError(f"missing or invalid payload file: {file}")
    if name in files:
        raise ValueError(f"payload path is declared more than once: {name}")
    files[name] = file


def collect_panels(plugin, manifest, files):
    root = plugin / "panels"
    if root.is_symlink():
        raise ValueError(f"invalid panel directory: {root}")
    if not root.exists():
        return
    descriptor = root / "component.json"
    add_file(files, "panels/component.json", descriptor)
    with descriptor.open("rb") as stream:
        data = stream.read(MAX_MANIFEST_BYTES + 1)
    if len(data) > MAX_MANIFEST_BYTES:
        raise ValueError(f"panel manifest exceeds 64 KiB: {descriptor}")
    component = json.loads(data.decode('utf-8'), object_pairs_hook=unique_fields)
    if (manifest["schemaVersion"] != 2 or component["id"] != manifest["id"]
            or component["version"] != manifest["version"]):
        raise ValueError("panels require the same plugin ID and version and manifest schema v2")
    panels = component["panels"]
    if not isinstance(panels, list) or not 1 <= len(panels) <= 16:
        raise ValueError("panel manifest requires 1–16 panels")
    for entry in sorted({panel["entry"] for panel in panels}):
        name = f"panels/{entry}"
        path = bundle_path(name, "panels")
        file = plugin / path
        if not file.resolve().is_relative_to(root.resolve()):
            raise ValueError(f"panel entry escapes its directory: {name}")
        add_file(files, name, file)
        if not 0 < file.stat().st_size <= 64 * 1024:
            raise ValueError(f"panel entry must contain 1–65536 bytes: {name}")
    return component


def collect_background(plugin, worker, files):
    root = plugin / "background"
    if root.is_symlink() or (root.exists() and not root.is_dir()):
        raise ValueError(f"Invalid background directory: {root}")
    expected = background_entries(worker)
    actual = {entry.relative_to(plugin).as_posix() for entry in root.iterdir()} if root.exists() else set()
    if actual != expected:
        raise ValueError(f"Missing or undeclared background entries: {sorted(expected ^ actual)}")
    for name in expected:
        add_file(files, name, plugin / name)


def collect_payload(plugin, manifest, libraries, local_target):
    files = {}
    for resource in manifest.get("resources", []):
        source = resource["source"]
        match source["type"]:
            case "bundled":
                root = plugin / bundle_path(source["path"])
                entries = sorted(root.rglob("*"))
                if not root.is_dir() or root.is_symlink() or not any(p.is_file() for p in entries):
                    raise ValueError(f"missing or empty bundled resource: {root}")
                for entry in entries:
                    if not entry.is_dir() or entry.is_symlink():
                        name = entry.relative_to(plugin).as_posix()
                        add_file(files, str(bundle_path(name)), entry)
            case "prebuilt":
                targets = source["targets"]
                if not targets or targets.keys() - TARGETS:
                    raise ValueError(f"invalid extension targets: {list(targets)}")
                if local_target:
                    if local_target not in targets:
                        raise ValueError(f"{resource['name']} does not support {local_target}")
                    targets = source["targets"] = {local_target: targets[local_target]}
                for target, name in targets.items():
                    path = bundle_path(name)
                    suffix = {"macos": ".dylib", "linux": ".so", "windows": ".dll"}
                    if path.suffix != suffix[target.split("-", 1)[0]]:
                        raise ValueError(f"wrong native library suffix for {target}: {name}")
                    artifact = libraries / target / path.name
                    add_file(files, name, artifact)
                    if artifact.stat().st_size == 0:
                        raise ValueError(f"empty native library: {artifact}")
            case "global":
                continue
            case other:
                raise ValueError(f"unsupported resource source: {other}")
    return files, collect_panels(plugin, manifest, files)


def pack(plugin, manifest, libraries, output, local_target, *, requirements=None):
    identity = manifest["id"]
    version = manifest["version"]
    if (len(identity) > 64
            or not re.fullmatch(PLUGIN_ID, identity)
            or not re.fullmatch(r"[A-Za-z0-9.+-]+", version)):
        raise ValueError("invalid plugin ID or version")
    if type(manifest["schemaVersion"]) is not int or manifest["schemaVersion"] not in (1, 2):
        raise ValueError("expected plugin schemaVersion 1 or 2")
    if plugin.is_symlink():
        raise ValueError(f"Invalid plugin directory: {plugin}")
    files, panel = collect_payload(plugin, manifest, libraries, local_target)
    declaration = compatibility(manifest, panel)
    collect_background(plugin, declaration.get("background"), files)
    install_manifest = {key: value for key, value in manifest.items() if key not in CATALOG_FIELDS}
    metadata = (json.dumps(install_manifest, ensure_ascii=False, indent=2) + "\n").encode()
    if len(metadata) > MAX_MANIFEST_BYTES or len(files) + 1 > MAX_ENTRIES:
        raise ValueError("plugin exceeds the manifest or TAR entry limit")
    check_paths(files)
    if len(metadata) + sum(file.stat().st_size for file in files.values()) > MAX_ARCHIVE_BYTES:
        raise ValueError("plugin exceeds the 32 MiB archive limit")
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.USTAR_FORMAT) as archive:
        contents = {"plugin.json": metadata}
        for name, file in files.items():
            if name.startswith("background/"):
                with file.open("rb") as stream:
                    contents[name] = stream.read(MAX_SCRIPT_BYTES + 1)
                check_script(name, contents[name])
            else:
                contents[name] = file.read_bytes()
        for name, data in sorted(contents.items()):
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            entry.mode = 0o644
            archive.addfile(entry, io.BytesIO(data))
    data = buffer.getvalue()
    if len(data) > MAX_ARCHIVE_BYTES:
        raise ValueError("ustar output exceeds 32 MiB")
    suffix = f"-{local_target}-local" if local_target else ""
    archive_name = f"{identity}-{version}{suffix}.tar"
    output.mkdir(parents=True, exist_ok=True)
    (output / archive_name).write_bytes(data)
    (output / f"{archive_name}.sha256").write_text(
        f"{hashlib.sha256(data).hexdigest()}  {archive_name}\n", encoding="ascii"
    )
    if requirements is not None:
        requirements.append(declaration)
    print(output / archive_name)
    return {"id": identity, "version": version, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--libraries", type=Path, default=ROOT / "build/native")
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    parser.add_argument("--target", choices=sorted(TARGETS), help="pack one target for local testing")
    parser.add_argument("--release-tag", help="package the plugin and version named by this Git tag")
    args = parser.parse_args()
    identity = version = None
    preview = False
    if args.release_tag:
        if args.target:
            parser.error("a GitHub release requires all targets")
        try:
            identity, version, preview = plugin_release_tag(args.release_tag)
        except ValueError as error:
            parser.error(str(error))
    paths = sorted((ROOT / "plugins").glob("*/plugin.json"))
    if not paths:
        parser.error("no manifests under plugins/")
    manifests = []
    for path in paths:
        try:
            if path.parent.is_symlink() or path.is_symlink() or not path.is_file():
                raise ValueError(f"Invalid plugin manifest: {path}")
            manifest = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)
            if identity is None or manifest["id"] == identity:
                manifests.append((path, manifest))
        except (OSError, KeyError, ValueError) as error:
            parser.error(f"{path.parent.name}: {error}")
    if identity is not None:
        if len(manifests) != 1:
            parser.error(f"release tag must match exactly one plugin ID: {identity}")
        if manifests[0][1].get("version") != version:
            parser.error(f"release tag version does not match the {identity} manifest")
        if args.out.exists() and any(args.out.iterdir()):
            parser.error("release output directory must be empty")
    entries = []
    galleries = []
    requirements = []
    for path, manifest in manifests:
        try:
            capture = manifest.pop("screenshotCapture", None)
            entry = pack(path.parent, manifest, args.libraries, args.out, args.target, requirements=requirements)
            entries.append(entry)
            if not args.target:
                gallery = pack_screenshots(path.parent, entry, capture, args.out, required=bool(args.release_tag and not preview))
                if gallery is not None:
                    galleries.append(gallery)
        except (OSError, KeyError, ValueError) as error:
            parser.error(f"{path.parent.name}: {error}")
    (args.out / DEPENDENCY_INDEX).write_bytes(dependency_index(requirements, args.release_tag))
    if not args.target:
        unique = {entry["id"] for entry in entries}
        if len(unique) != len(entries) or len(entries) > 512:
            parser.error("plugin index has duplicate IDs or too many entries")
        index = {"schemaVersion": 1, "plugins": sorted(entries, key=lambda entry: entry["id"])}
        gallery_index = {"schemaVersion": 1, "plugins": sorted(galleries, key=lambda gallery: gallery["id"])}
        if args.release_tag:
            index["releaseTag"] = gallery_index["releaseTag"] = args.release_tag
        gallery_data = (json.dumps(gallery_index, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        if len(gallery_data) > MAX_SCREENSHOTS_INDEX_BYTES:
            parser.error("plugin screenshot index exceeds the size limit")
        (args.out / SCREENSHOTS_INDEX).write_bytes(gallery_data)
        (args.out / "plugin-index.json").write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
