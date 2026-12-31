# File Compare

[中文](README.md)

Version 0.2.3 requires local WorkrPi `>=0.1.94, <0.2.0`. For WorkrPi 0.1.60–0.1.93, keep the 0.2.1 preview. As in 0.2.2, menu actions require a separate local `desktop.takeUiAction` grant. File listing, text reads, draft insertion and saving have separate grants.

Open 文件与目录对比 from the project tree to enter paths manually. Choose 设为左侧对比路径 from the file tree, an editor tab context menu, a file search result or a tool file in a conversation to prefill the left project-relative path. Selecting a folder in the file tree enables folder mode. Click 开始对比 to read the saved files. Unsaved editor changes are excluded.

Each menu click reopens the panel and clears unsaved panel inputs. The panel takes the action once and never saves files or inserts drafts automatically. Manual input remains available if the target is invalid or access is denied. Late replies cannot overwrite manual input.

## Tool snapshots

When historical text is available, select 对比工具快照与当前文件 on the tool record. The left side contains the read-only text supplied with that click, up to 16 KiB. Click 读取当前已保存文件并对比 to read the saved file at the same path on the right. If access is denied or the file is gone, the snapshot remains visible without a comparison. For truncated snapshots the panel compares only the available fragment with the current file. Extra lines on the right may have existed earlier. Snapshots cannot be merged, saved or inserted into drafts. Click 退出快照 to clear the snapshot and return to manual comparison.

## Files and folders

Enter two project-relative paths with no leading or trailing slash. Compare saved UTF-8 files up to 256 KiB per side, or scan two folders with up to 300 entries each. Large edits are shown as separate blocks.

Matching text files are compared by full host digest. Unsupported or unreadable items remain unchecked. Results cover host-visible files only. Repeat after external changes. Review drafts contain paths and digests by default. File and directory comparisons are read-only. Remove the plugin through the resource catalog.

For a three-way merge, back up your work first. Enter the common ancestor, left destination and right source as three distinct paths. Swapping sides changes the destination. Choose the ancestor, left or right version of each conflicting block, then check the entire result. Large edits use coarse blocks. The panel allows up to 100 conflicts and 256 KiB per input.

Saving replaces the left file only. A blank result empties it. The panel rechecks all three digests and requests native approval for up to 8192 bytes. Only the destination digest is checked at write time. Close the destination in the host editor first. Check the saved version on disk after any uncertain outcome. Use the system copy shortcut for larger results. Run tests after merging.
