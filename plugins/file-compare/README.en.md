# File Compare

[中文](README.md)

The 0.2.2 candidate requires local WorkrPi `>=0.1.94, <0.2.0`. For WorkrPi 0.1.60–0.1.93, keep the 0.2.1 preview. Review the new local `desktop.takeUiAction` permission alongside file listing, text reads, draft insertion and local file saving.

Open 文件与目录对比 from the project tree to enter paths manually in an editor tab. Alternatively, right-click a file or folder in the file tree and choose 设为左侧对比路径. Each click reopens the panel and clears unsaved panel inputs. The panel requests the selection once, fills the left path and selects file or folder mode. If the selection is unavailable or permission is revoked, enter paths manually. The menu action never saves files or inserts a draft. File reads start when you click 开始对比.

Enter two project-relative paths with no leading or trailing slash. Compare saved UTF-8 files up to 256 KiB per side, or scan two folders with up to 300 entries each. Large edits are shown as separate blocks.

Matching text files are compared by full host digest. Unsupported or unreadable items remain unchecked. Results cover host-visible files only. Repeat after external changes. Review drafts contain paths and digests by default. File and directory comparisons are read-only. Remove the plugin through the resource catalog.

For a three-way merge, back up your work first. Enter the common ancestor, left destination and right source as three distinct paths. Swapping sides changes the destination. Choose the ancestor, left or right version of each conflicting block, then check the entire result. Large edits use coarse blocks. The panel allows up to 100 conflicts and 256 KiB per input.

Saving replaces the left file only. A blank result empties it. The panel rechecks all three digests and requests native approval for up to 8192 bytes. Only the destination digest is checked at write time. Close the destination in the host editor first. Check the saved version on disk after any uncertain outcome. Use the system copy shortcut for larger results. Run tests after merging.
