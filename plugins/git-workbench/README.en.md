# Git Change Review

[中文](README.md)

[Download 0.2.1 preview](https://github.com/pi-rust/rpi-plugins/releases/download/git-workbench-v0.2.1-preview/git-workbench-0.2.1.tar) for local projects on WorkrPi 0.1.x starting at 0.1.61. Import the TAR from the installed plugins tab in the resource catalog.

Grant Git status, diff, file history and draft insertion on import. Open Git 变更审查 from the project tree. Staged and unstaged changes are separate rows. Load additional files before filtering by path. Only host-visible changes are shown.

Read all patch pages before marking a scope as reviewed. Use the built-in Git view for large or unreadable changes. Refresh after external edits. Marks are temporary and reset on refresh. The panel rechecks the patch digest before appending an editable review request to your conversation. No patch is attached by default. Review the draft before sending. The panel cannot stage, commit or push. Remove it through the resource catalog.

Filter reviewed scopes by path or staging area and request commit grouping suggestions for up to 12 matching entries. Confirm the draft before sending it to the agent. The panel rechecks the branch name, paths, status, scope and digest of each entry before insertion. A stale entry stops the entire request. Git reads are separate operations. Check the commit yourself when HEAD is detached or a branch name is reused. Drafts are limited to 4096 UTF-8 bytes.
