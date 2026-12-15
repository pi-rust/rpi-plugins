# Prompt Library

[中文](README.md)

[Download 0.2.1 preview](https://github.com/pi-rust/rpi-plugins/releases/download/prompt-manager-v0.2.1-preview/prompt-manager-0.2.1.tar) for local projects on WorkrPi 0.1.x starting at 0.1.61. Import the TAR from the installed plugins tab in the resource catalog.

Open 提示词管理 in the project tree. Create a prompt such as “Review {{module}} and propose {{count}} tests”. Fill the variables and inspect the preview before inserting it into a draft. Only you send the message.

Search, favorite or edit templates. Restoring a revision creates a new version. Only the latest three versions are retained. Deletion removes all revisions. Unsaved edits and variable values are discarded on project switch or close. Remove stored templates before uninstalling if necessary.

The local library is limited to 15 KiB per project. Template bodies and final drafts each have a 4096-byte limit. Avoid secrets and concurrent edits in multiple windows. The library is checked before saving or inserting a draft, and read back after each save. On a conflict, load the latest library and keep the unsaved title and body as a new copy. Confirm its name and save it manually. History and favorites stay with the original. The host cannot compare revisions and write atomically.
