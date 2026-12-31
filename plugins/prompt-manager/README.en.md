# Prompt Library

[中文](README.md)

Version 0.2.2 requires a local project and WorkrPi `>=0.1.94, <0.2.0`. Import the TAR from the installed plugins tab in the resource catalog. The existing four grants cover workspace observation, local storage reads and writes, and appending to the current draft.

Open the library from the project tree, composer context list or input menu. Review these two additional local grants separately on upgrade. Manual use from the project tree remains available if you decline them.

- `desktop.takeUiAction` delivers a single action. Right-click a draft selection of up to 4096 UTF-8 bytes to prefill a new template. Review and save it manually. The quick picker opens favorites. Selecting a global search result opens a preview by ID. Pick again if the result expired. Search terms stay in the host.
- `desktop.setUiItems` lets the panel publish up to 64 favorite names for the current project to host search. Titles are shortened to fit 120 UTF-8 bytes. Keep sensitive information out of titles. Bodies, prior versions and variable values are excluded. Closing the panel or switching projects invalidates the previous results.

Open 提示词管理 in the project tree. Create a prompt such as “Review {{module}} and propose {{count}} tests”. Fill the variables and inspect the preview before inserting it into a draft. Only you send the message.

Search, favorite or edit templates. Restoring a revision creates a new version. Only the latest three versions are retained. Deletion removes all revisions. Unsaved edits and variable values are discarded on project switch or close. Remove stored templates before uninstalling if necessary.

The local library is limited to 15 KiB per project. Template bodies and final drafts each have a 4096-byte limit. Avoid secrets and concurrent edits in multiple windows. The library is checked before saving or inserting a draft, and read back after each save. On a conflict, load the latest library and keep the unsaved title and body as a new copy. Confirm its name and save it manually. History and favorites stay with the original. The host cannot compare revisions and write atomically.
