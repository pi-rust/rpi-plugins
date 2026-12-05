"""Git tag formats used by plugin releases and the legacy catalog mirror."""

import re

PLUGIN_ID = r"[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z](?:[a-z0-9-]*[a-z0-9])?)*"
STABLE_VERSION = r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}"


def plugin_release_tag(tag):
    match = re.fullmatch(rf"(?P<id>{PLUGIN_ID})-v(?P<version>{STABLE_VERSION})(?P<preview>-preview)?", tag)
    if not match or len(match["id"]) > 64 or len(match["version"]) > 64:
        raise ValueError("Expected <plugin-id>-vMAJOR.MINOR.PATCH or <plugin-id>-vMAJOR.MINOR.PATCH-preview")
    return match["id"], match["version"], bool(match["preview"])


def is_catalog_tag(tag):
    return re.fullmatch(rf"v{STABLE_VERSION}", tag) is not None
