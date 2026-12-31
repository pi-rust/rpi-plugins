# Markdown Preview

[中文](README.md)

Version 0.2.2 requires a local project and WorkrPi `>=0.1.94, <0.2.0`. Import the TAR from the resource catalog and review the existing grants for name search, text reads, draft insertion and local file saving. The additional local grant `desktop.takeUiAction` delivers a single action. You can still open Markdown Preview manually from the project tree if you decline it.

- From the host Markdown preview or editor preview menu, prefill a validated project-relative path. Check it and click Read to load the saved file. Unsaved editor changes are excluded.
- Open a chat code block as a plain text copy of up to 16 KiB in the floating panel. Select all to copy manually. The Mermaid diagram action delivers only an identifier. Paste source to inspect line and byte counts. The panel does not render diagrams, execute or save code, or load external resources. Closing it discards the copy.

Enter a saved Markdown file path or search by partial file name. Navigate headings, inspect source and prepare a question about a section. Review the draft before sending.

Preview up to 128 KiB, or edit with live preview. Copy the selected static HTML into a separate file to export. The panel preserves consistent LF or CRLF endings. Mixed or CR-only endings and results over 8192 bytes are preview and copy only.

Saving replaces the entire original file after a digest check and native confirmation. Make a backup. A blank result empties the file. Close it in the host editor first. The panel rereads the saved content. Copy your edits and verify the on-disk version if confirmation fails or times out. Unsaved edits are lost on panel close.

Raw HTML, image targets and links remain inert text. No network or embedded content is loaded. The panel embeds the Marked 16.4.2 lexer and its MIT license. Remove through the resource catalog.

Both templates use `build` from `scripts/build_official_panels.py`. The main entry comes from `src/official.html`. After editing `src/snippet.html` or its shared modules, regenerate the floating panel separately from the repository root.

```sh
python3 -c 'import sys,pathlib;sys.path.insert(0,"scripts");import build_official_panels as b;p=pathlib.Path("plugins/markdown-preview");(p/"panels/snippet.html").write_bytes(b.build(p/"src/snippet.html"))'
```
