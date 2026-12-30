# SQLite Inspector

[中文](README.md) · [Tests](../../tests/official/README.md)

The 0.2.2 candidate requires local WorkrPi `>=0.1.94, <0.2.0`. For WorkrPi 0.1.60–0.1.93, keep the 0.2.1 preview.

Install the TAR in local WorkrPi, review `desktop.insertDraft` and bundled skill `work-sqlite-read-v2`. Open SQLite Explorer from the project tree. In the center workspace tab, review the target, prepare the draft and send it manually. The panel cannot run commands. Results appear in the conversation. Closing clears the form but leaves drafts and history intact.

Enter an existing project-relative `.sqlite`, `.sqlite3` or `.db` file. Inspect table and view definitions. Select an ordinary table by exact name to inspect fields, indexes and foreign keys. Run one SELECT or WITH statement or request its query plan. Supply up to 32 positional ? parameters as a JSON array of simple values. The plan describes index selection without returning records.

The new skill is work-sqlite-read-v2. Upgrades leave the old work-sqlite-read resource in place.

 SQLite only. Use a sanitized copy. SQLite may access shared memory on active WAL databases. Read-only connection, no links, attachments, extensions or writes. Up to 100 rows, 64 columns, 512 characters per string, binary lengths only, roughly 24 KB total, 3 second progress deadline.

Use Python 3.11+ with approved read and bash tools at the trusted project root. Inputs and outputs may reach the model. Only use data approved for sharing. Check dependencies, permissions and targets before retrying. The skill is installed globally and may be visible to other projects. Review retained skills in Resources after disabling or removing the panel.
