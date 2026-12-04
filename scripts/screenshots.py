"""Read screenshot recipes and validate PNG release assets."""

import hashlib
import re
import struct
import zlib

INDEX = "plugin-screenshots.json"
MAX_INDEX_BYTES = 4 * 1024 * 1024
MAX_PNG_BYTES = 5 * 1024 * 1024
PNG_HEADER = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"


def has_screenshot_count(items):
    return isinstance(items, list) and 3 <= len(items) <= 10


def screenshot_name(identity, version, number):
    return f"{identity}-{version}-screenshot-{number:02}.png"


def valid_alt(text):
    return isinstance(text, str) and bool(text.strip()) and len(text) <= 200 and text.splitlines() == [text]


def has_instructions(items):
    return isinstance(items, list) and bool(items) and all(isinstance(item, str) and item.strip() for item in items)


def read_png(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"missing screenshot PNG: {path}")
    with path.open("rb") as stream:
        data = stream.read(MAX_PNG_BYTES + 1)
    if not 33 <= len(data) <= MAX_PNG_BYTES or not data.startswith(PNG_HEADER):
        raise ValueError(f"expected a PNG of at most 5 MiB: {path}")
    width, height = struct.unpack_from(">II", data, len(PNG_HEADER))
    if not width or not height or not valid_png_chunks(data):
        raise ValueError(f"invalid screenshot PNG: {path}")
    return data


def valid_png_chunks(data):
    view = memoryview(data)
    offset = 8  # Skip the PNG signature.
    has_image_data = False
    while offset + 12 <= len(view):
        size, kind = struct.unpack_from(">I4s", view, offset)
        end = offset + 8 + size
        if end + 4 > len(view) or zlib.crc32(view[offset + 4:end]) != struct.unpack_from(">I", view, end)[0]:
            return False
        offset = end + 4
        if kind == b"IDAT" and size:
            has_image_data = True
        if kind == b"IEND":
            return size == 0 and offset == len(view) and has_image_data
    return False


def pack_screenshots(plugin, entry, capture, output, required):
    source = plugin / "screenshots"
    has_source = source.exists() or source.is_symlink()
    if capture is None:
        if required or has_source:
            raise ValueError("missing screenshotCapture in plugin.json")
        return None
    if not isinstance(capture, dict) or not has_instructions(capture.get("setup")):
        raise ValueError("screenshotCapture requires setup instructions")
    shots = capture.get("screenshots")
    if not has_screenshot_count(shots):
        raise ValueError("screenshotCapture requires 3–10 screenshots")

    seen = set()
    for number, shot in enumerate(shots, start=1):
        if not isinstance(shot, dict):
            raise ValueError(f"invalid screenshot recipe at position {number}")
        file = shot.get("file")
        if (not isinstance(file, str) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*\.png", file)
                or file in seen or not valid_alt(shot.get("alt")) or not has_instructions(shot.get("steps"))
                or not isinstance(shot.get("expect"), str) or not shot["expect"].strip()):
            raise ValueError(f"invalid or duplicate screenshot recipe at position {number}: {file}")
        seen.add(file)

    if not required and not has_source:
        return None
    if source.is_symlink() or not source.is_dir():
        raise ValueError("screenshots/ must be a directory containing the declared PNGs")

    identity, version = entry["id"], entry["version"]
    gallery = []
    for number, shot in enumerate(shots, start=1):
        data = read_png(source / shot["file"])
        asset = screenshot_name(identity, version, number)
        (output / asset).write_bytes(data)
        gallery.append({"file": asset, "alt": shot["alt"], "sha256": hashlib.sha256(data).hexdigest()})
    return {"id": identity, "version": version, "screenshots": gallery}
