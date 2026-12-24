# Log Diagnostics

[中文](README.md) · [Tests](../../tests/official/README.md)

0.2.0 candidate. Grant `desktop.files.read` and `desktop.insertDraft`. Open the project action, enter a relative path and read a snapshot (UTF-8, 512 KiB, 50,000 lines). Only use sanitized logs. Common secret lines are hidden and private key markers block display. Filter by severity and literal text. Context includes adjacent lines, with 500 characters displayed per line. Severity uses recognized JSON level, severity or levelname values, then keywords. Counts refer to lines.

Save a baseline and reload after a rerun. Compare counts using identical filters. The file digest is verified before drafting. Only aggregate counts are inserted for manual review. Clear or close to forget the baseline. Drafts persist separately. Uninstall in Resources.

Start tracking manually for up to 20 digest checks at three-second intervals. Unchanged files skip subsequent pages. Appended lines are counted only when all previous lines match, none were hidden and the snapshot ended in a newline. Shorter logs may indicate rotation. Hiding stops tracking. Read failures clear the baseline and snapshot. Both browser engines cover append, shortening and denied reads. Live rotation testing remains pending.
