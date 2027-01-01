#!/usr/bin/env python3
"""Publish a verified plugin snapshot to GitHub and mirror it to RustFS."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlsplit

from plugin_dependencies import INDEX as DEPENDENCY_INDEX, MAX_ARCHIVE_BYTES, dependency_index, from_archive
from release_tags import PLUGIN_ID, is_catalog_tag, plugin_release_tag
import workspace_bundle
from screenshots import (
    INDEX as SCREENSHOTS_INDEX,
    MAX_INDEX_BYTES as MAX_SCREENSHOTS_INDEX_BYTES,
    has_screenshot_count,
    read_png,
    screenshot_name,
    valid_alt,
)

INDEX = "plugin-index.json"
PREFIX = "rpi-plugins/releases"
CREDENTIALS = ("RPI_RUSTFS_ENDPOINT", "RPI_RUSTFS_BUCKET", "RPI_RUSTFS_ACCESS_KEY", "RPI_RUSTFS_SECRET_KEY")
IMMUTABLE = "public,max-age=31536000,immutable"
LATEST = "public,max-age=60,s-maxage=60,must-revalidate"


def run_json(*command):
    return json.loads(subprocess.check_output(command))


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_screenshots(assets, tag, entries, *, allow_empty):
    path = assets / SCREENSHOTS_INDEX
    if path.stat().st_size > MAX_SCREENSHOTS_INDEX_BYTES:
        raise ValueError("Plugin screenshot index exceeds the size limit")
    index = json.loads(path.read_bytes())
    galleries = index["plugins"]
    if (type(index["schemaVersion"]) is not int or index["schemaVersion"] != 1 or index["releaseTag"] != tag
            or not isinstance(galleries, list)
            or (len(galleries) != len(entries) and not (allow_empty and not galleries))):
        raise ValueError("Invalid screenshot index schema, tag or size")
    remaining = {entry["id"]: entry["version"] for entry in entries}
    expected = {SCREENSHOTS_INDEX: digest(path)}
    for gallery in galleries:
        identity, version = gallery["id"], gallery["version"]
        shots = gallery["screenshots"]
        if (not isinstance(identity, str) or identity not in remaining or remaining.pop(identity) != version
                or not has_screenshot_count(shots)):
            raise ValueError(f"Screenshot gallery does not match the plugin index: {identity}")
        for number, shot in enumerate(shots, start=1):
            name = screenshot_name(identity, version, number)
            if shot["file"] != name or not valid_alt(shot.get("alt")):
                raise ValueError(f"Invalid screenshot metadata: {name}")
            checksum = hashlib.sha256(read_png(assets / name)).hexdigest()
            if shot["sha256"] != checksum:
                raise ValueError(f"Plugin screenshot checksum mismatch: {name}")
            expected[name] = checksum
    return expected


def verify_index(assets, tag, *, legacy=False):
    expected_plugin = None if legacy else plugin_release_tag(tag)
    preview = expected_plugin is not None and expected_plugin[2]
    path = assets / INDEX
    if path.stat().st_size > 256 * 1024:
        raise ValueError("Plugin index exceeds the size limit")
    index = json.loads(path.read_bytes())
    entries = index["plugins"]
    if (type(index["schemaVersion"]) is not int or index["schemaVersion"] != 1 or index["releaseTag"] != tag
            or not isinstance(entries, list) or not 1 <= len(entries) <= 512):
        raise ValueError("Invalid plugin index schema, tag or size")
    if expected_plugin is not None and (
        len(entries) != 1 or (entries[0]["id"], entries[0]["version"]) != expected_plugin[:2]
    ):
        raise ValueError("Plugin index must contain only the ID and version named in the release tag")
    expected = {INDEX: digest(path)}
    dependencies = assets / DEPENDENCY_INDEX
    has_index = dependencies.exists()
    requirements = []
    seen = set()
    for entry in entries:
        identity, version = entry["id"], entry["version"]
        if (not re.fullmatch(PLUGIN_ID, identity)
                or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9.+-]+)?", version)
                or len(identity) > 64 or len(version) > 64 or identity in seen):
            raise ValueError("Invalid or duplicate plugin identity")
        seen.add(identity)
        name = f"{identity}-{version}.tar"
        archive = assets / name
        if (archive.is_symlink() or not archive.is_file() or not 0 < entry["size"] <= MAX_ARCHIVE_BYTES
                or archive.stat().st_size != entry["size"]):
            raise ValueError(f"Plugin archive size mismatch: {name}")
        checksum = digest(archive)
        sidecar = f"{name}.sha256"
        if checksum != entry["sha256"] or (assets / sidecar).read_bytes() != f"{checksum}  {name}\n".encode("ascii"):
            raise ValueError(f"Plugin archive checksum mismatch: {name}")
        expected[name] = checksum
        expected[sidecar] = digest(assets / sidecar)
        item = from_archive(archive, missing_index=not has_index)
        if item is not None:
            if (item['id'], item['version']) != (entry['id'], entry['version']):
                raise ValueError('Plugin identity differs from the archive')
            requirements.append(item)
    if has_index:
        if dependencies.read_bytes() != dependency_index(requirements, tag):
            raise ValueError('Plugin dependency index differs from the archives')
        expected[DEPENDENCY_INDEX] = digest(dependencies)
    if not legacy or (assets / SCREENSHOTS_INDEX).exists():
        expected.update(verify_screenshots(assets, tag, entries, allow_empty=preview))
    workspace_index = assets / workspace_bundle.INDEX
    if workspace_index.exists() or workspace_index.is_symlink():
        if legacy or len(requirements) != 1:
            raise ValueError('Expected a single workspace release')
        expected.update(workspace_bundle.verify(assets, tag))
    elif any(assets.glob('*-workspace-*.zip*')):
        raise ValueError('Missing workspace index')
    return expected


def latest(repo):
    releases = run_json("gh", "release", "list", "--repo", repo, "--exclude-drafts", "--exclude-pre-releases",
                        "--json", "isLatest,tagName")
    return next((release["tagName"] for release in releases if release["isLatest"]), None)


def asset_digests(release):
    files = {}
    for asset in release["assets"]:
        name = asset["name"]
        checksum = asset.get("digest") or ""
        if (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._+-]*", name) or name in files
                or asset["state"] != "uploaded" or not re.fullmatch(r"sha256:[a-f0-9]{64}", checksum)):
            raise ValueError("Release contains invalid or unverified assets")
        files[name] = checksum.removeprefix("sha256:")
    return files


def metadata(repo, tag):
    release = run_json("gh", "api", f"repos/{repo}/releases/tags/{tag}")
    if release["tag_name"] != tag or release["draft"] or release["prerelease"]:
        raise ValueError("Expected a published stable plugin release")
    return asset_digests(release)


def find_release(repo, tag):
    # The tag endpoint does not find drafts. Use the same lookup for both states.
    found = subprocess.check_output([
        "gh", "api", "--paginate", f"repos/{repo}/releases?per_page=100",
        "--jq", f".[] | select(.tag_name == {json.dumps(tag)})",
    ]).strip()
    return json.loads(found) if found else None


def publish(repo, tag, directory):
    identity, version, preview = plugin_release_tag(tag)
    assets = verify_index(directory, tag)
    if DEPENDENCY_INDEX not in assets:
        raise ValueError("Missing plugin dependency index")
    workspace = workspace_bundle.INDEX in assets
    if not workspace and 'desktop.workspace.launch' in from_archive(
            directory / f"{identity}-{version}.tar")['panelCapabilities']:
        raise ValueError('Build the complete workspace ZIP and index before publication')
    existing = find_release(repo, tag)
    if existing is not None and existing["prerelease"] != preview:
        raise ValueError(f"Release type does not match the tag: {tag}")
    if existing is not None and not existing["draft"]:
        if asset_digests(existing) != assets:
            raise ValueError(f"Already published with different assets: {tag}. Bump the plugin version.")
        print(f"Verified existing release {tag}")
        return

    archive = f"{identity}-{version}.tar"
    other_tag = tag.removesuffix("-preview") if preview else f"{tag}-preview"
    other = find_release(repo, other_tag)
    if other is not None and not other["draft"] and asset_digests(other).get(archive) != assets[archive]:
        raise ValueError(f"Already published with different bytes: {archive}. Bump the plugin version.")

    if existing is None:
        title = f"{identity} {version}" + (" (preview)" if preview else "")
        package = next(name for name in assets if name.endswith('.zip')) if workspace else archive
        notes = f"Download `{package}` and import it from the WorkrPi plugin catalog."
        if preview:
            notes = f"Preview build. Check the plugin documentation for host requirements.\n\n{notes}"
        subprocess.run(["gh", "release", "create", tag, "--repo", repo, "--verify-tag", "--draft",
                        "--latest=false", "--title", title, "--notes", notes,
                        *(["--prerelease"] if preview else [])], check=True)
    subprocess.run(["gh", "release", "upload", tag, "--repo", repo, "--clobber",
                    *(str(directory / name) for name in assets)], check=True)
    uploaded = find_release(repo, tag)
    if uploaded is None or not uploaded["draft"] or asset_digests(uploaded) != assets:
        raise ValueError("The draft assets differ from the verified plugin release")
    subprocess.run(["gh", "release", "edit", tag, "--repo", repo, "--draft=false", "--latest=false"], check=True)


def checked_url(value, schemes):
    url = urlsplit(value)
    if (url.scheme not in schemes or not url.hostname or url.username is not None
            or any(char.isspace() or char in "\\?#" for char in value)):
        raise ValueError("Invalid RustFS endpoint or CDN base URL")
    return value.rstrip("/")


def mirror_asset(path, key, checksum, immutable, storage, environ, base, readback, bucket):
    destination = ["--bucket", bucket, "--key", key]
    exists = False
    if immutable:
        result = subprocess.run([*storage, "head-object", *destination], env=environ, capture_output=True, text=True)
        if result.returncode == 0:
            old = json.loads(result.stdout)
            metadata = {name.lower(): value for name, value in (old.get("Metadata") or {}).items()}
            size = old.get("ContentLength")
            recorded = str(metadata.get("sha256", "")).strip().lower()
            try:
                same_size = int(size) == path.stat().st_size
            except (TypeError, ValueError):
                same_size = False
            if not same_size or recorded != checksum:
                raise ValueError(
                    f"CDN object differs from published release: {key} "
                    f"(cdn bytes: {size!r}, expected: {path.stat().st_size}, "
                    f"cdn sha256: {recorded or 'missing'}, expected: {checksum})"
                )
            exists = True
        elif not re.search(r"NoSuchKey|\(404\)|status code: 404", result.stderr, re.IGNORECASE):
            raise RuntimeError(f"Unable to inspect RustFS object: {key}")
    if not exists:
        content_type = {".json": "application/json", ".png": "image/png"}.get(path.suffix, "application/octet-stream")
        subprocess.run([*storage, "put-object", *destination, "--body", str(path), "--content-type", content_type,
                        "--cache-control", IMMUTABLE if immutable else LATEST,
                        "--metadata", f"sha256={checksum}"], env=environ, check=True, stdout=subprocess.DEVNULL)
    url = f"{base}/{key}" if immutable else f"{base}/{key}?sha256={checksum}"
    subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https",
                    "--proto-redir", "=https", "--retry", "3", "--retry-all-errors", "--connect-timeout", "10",
                    "--max-time", "120", "--output", str(readback), url], check=True)
    if digest(readback) != checksum:
        raise ValueError(f"CDN checksum mismatch: {key}")
    print(f"Verified {key}", flush=True)


def mirror(repo, tag, require_config):
    legacy = is_catalog_tag(tag)
    if not legacy and plugin_release_tag(tag)[2]:
        raise ValueError("CDN mirroring requires a stable release tag")
    settings = {key: os.environ.get(key, "").strip() for key in CREDENTIALS}
    if not any(settings.values()) and not require_config:
        print("RustFS credentials are unavailable. Skipping the optional CDN mirror.")
        return
    if missing := [key for key, value in settings.items() if not value]:
        raise ValueError("Missing RustFS settings: " + ", ".join(missing))
    base = checked_url(os.environ.get("RPI_CDN_BASE_URL", "https://assets.bigfisharc.cn"), ("https",))
    endpoint = checked_url(settings["RPI_RUSTFS_ENDPOINT"], ("https", "http"))
    environ = dict(os.environ, AWS_ACCESS_KEY_ID=settings["RPI_RUSTFS_ACCESS_KEY"],
                   AWS_SECRET_ACCESS_KEY=settings["RPI_RUSTFS_SECRET_KEY"], AWS_EC2_METADATA_DISABLED="true", AWS_PAGER="")
    storage = ["aws", "--endpoint-url", endpoint, "--region", "us-east-1", "s3api"]
    bucket = settings["RPI_RUSTFS_BUCKET"]
    expected = metadata(repo, tag)
    with tempfile.TemporaryDirectory(prefix="rpi-plugins-release-") as temporary:
        root = Path(temporary)
        assets = root / "assets"
        options = [arg for name in expected for arg in ("--pattern", name)]
        subprocess.run(["gh", "release", "download", tag, "--repo", repo, "--dir", str(assets), *options], check=True)
        if verify_index(assets, tag, legacy=legacy) != expected:
            raise ValueError("Downloaded plugin assets differ from their GitHub digests")
        for name, checksum in expected.items():
            mirror_asset(assets / name, f"{PREFIX}/download/{tag}/{name}", checksum, True,
                         storage, environ, base, root / "readback", bucket)
        if legacy and latest(repo) == tag:
            mirror_asset(assets / INDEX, f"{PREFIX}/latest/download/{INDEX}", expected[INDEX], False,
                         storage, environ, base, root / "readback", bucket)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("publish", "mirror"))
    parser.add_argument("tag")
    parser.add_argument("--assets", type=Path, default=Path("dist"))
    parser.add_argument("--require-config", action="store_true")
    args = parser.parse_args()
    try:
        repo = os.environ["GITHUB_REPOSITORY"]
        if args.action == "publish":
            publish(repo, args.tag, args.assets)
        else:
            mirror(repo, args.tag, args.require_config)
    except (OSError, KeyError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Plugin release failed: {error}\n")


if __name__ == "__main__":
    main()
