# Git Change Review

[中文](README.md)

Version 0.2.2 requires local WorkrPi `>=0.1.94, <0.2.0`. Keep the 0.2.1 preview for WorkrPi 0.1.61–0.1.93. Import the TAR from the installed plugins tab in the resource catalog. In addition to Git status, diff, file history and draft insertion, the new local `desktop.takeUiAction` grant lets the panel receive the clicked target. The panel cannot resolve conflicts or switch branches.

## Locate a Git target

Each action reopens the panel, clearing temporary marks and uninserted panel drafts. The panel requests the target once and loads Git status as usual. If permission is denied, the target is invalid or you have already started interacting, manual review remains available. Reading a diff or file history and appending a draft require explicit clicks.

- Select 定位历史提交 to see the full commit ID. Enter a project-relative path and click 核对文件历史 or open 文件历史 for a change. The panel highlights exact matches for 40 or 64 hexadecimal digits. The host only provides file history. Check Git if the returned history is incomplete or does not include the commit.
- Select 核对当前分支 to compare the clicked branch name with the current Git status. A mismatch is shown explicitly.
- Select 定位冲突文件 to match the exact path against active conflicts. Load more files if needed. Clicking a row rechecks its conflict status before reading the diff. Click 取消定位 to restore the list or select 仅冲突 to filter manually.

## Reviews and drafts

Open Git 变更审查 from the project tree. Staged and unstaged changes are separate rows. Load additional files before filtering by path. Only host-visible changes are shown.

Read all patch pages before marking a scope as reviewed. Use the built-in Git view for large or unreadable changes. Refresh after external edits. Marks are temporary and reset on refresh. The panel rechecks the patch digest before appending an editable review request to your conversation. No patch is attached by default. Review the draft before sending. The panel cannot stage, commit or push. Remove it through the resource catalog.

Filter reviewed scopes by path or staging area and request commit grouping suggestions for up to 12 matching entries. Confirm the draft before sending it to the agent. The panel rechecks the branch name, paths, status, scope and digest of each entry before insertion. A stale entry stops the entire request. Git reads are separate operations. Check the commit yourself when HEAD is detached or a branch name is reused. Drafts are limited to 4096 UTF-8 bytes.
