# Project Knowledge

[中文](README.md) · [Tests](../../tests/official/README.md)

Version 0.2.2 requires WorkrPi `>=0.1.94, <0.2.0`. Open the project panel from the local project tree or Choose context → 选择项目文档 in the composer. Opening it does not search, read files or append a draft.

## Bookmarks and document links

- Use 收藏消息 (Bookmark) or 关联项目文档 (Link document) beside a user or assistant message. The session panel claims the row ID once via `desktop.takeUiAction`. Enter a project-relative document path such as `docs/guide.md` (optional for bookmarks). Review and click 保存收藏 to save. One message can have several distinct links.
- `desktop.observeWorkspace` and `desktop.observeSession` verify the local node, project and session. `desktop.storage.get` and `desktop.storage.set` support viewing, saving and confirmed removal. Bookmarks persist locally across restarts, up to 15 KiB per session. Only IDs and entered paths are stored. The plugin does not request chat text access. Avoid sensitive paths.
- Click 查看收藏 to select a record, preview it and manually append the ID and path to a draft, or confirm removal. Verify the file and its contents separately in project search. A row ID may become obsolete. Reopen after switching sessions. Denying new grants leaves the original project panel available.

## Search and citations

The project panel uses `desktop.files.search`, `desktop.files.read` and `desktop.insertDraft`. Search file names or document text with an optional project-relative directory and a single-line query of up to 256 bytes. No vector index. Document extensions are filtered after the host search (100 hits maximum). Narrow the directory if truncated. Large or unreadable files may be skipped.

Preview a result and adjacent lines or the beginning of a named file. Up to 512 KiB per file, 3000 bytes per excerpt, five references and 4096 bytes per draft. Check sharing permissions. Insertion rechecks SHA-256. Review proposed locations when a source changes. Send manually. Closing clears selections but retains separate drafts. Uninstall via Resources.

Adjust the line range, enter an optional question and check the draft byte count. Relocation requires a unique full-line match within the original file. Confirming rechecks the source. Insert separately after review. Changed, repeated or unreadable passages block insertion. Reselect or check access and retry verification. Both browser engines cover these cases. Desktop project switching is still pending.

## Offline verification

Run `node tests/official/project-knowledge.cjs` from the repository root and repeat with `WEBKIT=1`. The project tab uses the official template. Generate the separate session panel with the [single-panel command](README.md#离线验证).
