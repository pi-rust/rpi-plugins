# Project Knowledge

[中文](README.md) · [Tests](../../tests/official/README.md)

0.2.0 candidate. Install with `desktop.files.search`, `desktop.files.read` and `desktop.insertDraft`. Open from the local project tree. Search file names or document text with an optional project-relative directory and a single-line query of up to 256 bytes. No vector index. Document extensions are filtered after the host search (100 hits maximum). Narrow the directory if truncated. Large or unreadable files may be skipped.

Preview a result and adjacent lines or the beginning of a named file. Up to 512 KiB per file, 3000 bytes per excerpt, five references and 4096 bytes per draft. Check sharing permissions. Insertion rechecks SHA-256. Review proposed locations when a source changes. Send manually. Closing clears selections but retains separate drafts. Uninstall via Resources.

Adjust the line range, enter an optional question and check the draft byte count. Relocation requires a unique full-line match within the original file. Confirming rechecks the source. Insert separately after review. Changed, repeated or unreadable passages block insertion. Reselect or check access and retry verification. Both browser engines cover these cases. Desktop project switching is still pending.
