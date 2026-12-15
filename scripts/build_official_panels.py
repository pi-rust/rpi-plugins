"""Inline the local panel client and theme, keeping install archives self-contained."""
import argparse
from pathlib import Path

shared = Path(__file__).resolve().parent / "panel"
plugins = shared.parents[1] / "plugins"


def build(source):
    html = source.read_text(encoding="utf-8")
    for name in ("theme.css", "client.js"):
        marker = f"/* include {name} */"
        if html.count(marker) != 1:
            raise ValueError(f"{source}: expected exactly one {marker}")
        html = html.replace(marker, (shared / name).read_text(encoding="utf-8"))
    for name in ("files.js", "save.js", "merge.js", "strict-json.js", "local-request.js"):
        marker = f"/* include {name} */"
        if marker in html:
            html = html.replace(marker, (shared / name).read_text(encoding="utf-8").rstrip())
    for package, bundle, license_file in (
        ("marked", "lib/marked.umd.js", "LICENSE.md"),
        ("js-yaml", "dist/js-yaml.min.js", "LICENSE"),
    ):
        marker = f"/* include {package} */"
        if marker not in html:
            continue
        root = shared / "vendor" / "node_modules" / package
        if not root.exists():
            raise SystemExit("Run npm ci --ignore-scripts --prefix scripts/panel/vendor")
        license_text = (root / license_file).read_text(encoding="utf-8")
        content = (root / bundle).read_text(encoding="utf-8").split("//# sourceMappingURL=")[0]
        if "*/" in license_text or "</script" in (license_text + content).lower():
            raise ValueError(f"Unsafe inline module: {package}")
        html = html.replace(marker, f"/*! {license_text} */\n{content}\n")
    if len(html.encode()) > 65536:
        raise ValueError(f"{source}: panel exceeds 64 KiB")
    return html.encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for source in sorted(plugins.glob("*/src/official.html")):
        output = source.parents[1] / "panels" / "main.html"
        data = build(source)
        if args.check:
            if not output.exists() or output.read_bytes() != data:
                raise SystemExit(f"Stale panel: {output}")
        elif not output.exists() or output.read_bytes() != data:
            output.write_bytes(data)


if __name__ == "__main__":
    main()
