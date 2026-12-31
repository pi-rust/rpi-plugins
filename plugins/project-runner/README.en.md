# Project Tests

[中文](README.md)

The 0.2.3 candidate requires local WorkrPi `>=0.1.94, <0.2.0`. For WorkrPi 0.1.60–0.1.93, keep the 0.2.1 preview.

Before installing, review the permissions for `desktop.tasks.run`, `desktop.tasks.status`, `desktop.insertDraft`, `desktop.observeWorkspace`, `desktop.storage.get`, `desktop.storage.set` and the new `desktop.setUiItems`. A matching desktop version number alone does not guarantee support.

Open 项目测试 from the project tree. In the bottom panel, choose the staged Git whitespace check, offline Cargo or npm tests, or Python unittest discovery. Review the directory and command in the native confirmation. Only run trusted projects. Scripts have local user privileges and may access the network.

The task center action 查看检查与复测 opens the same bottom panel. Opening it or selecting a past check never starts a command. The task card shows the latest observed status, the first eight characters of the run ID and the exit code when available. If publication fails, use the panel directly.

To keep the card current after closing the panel, review `background.run`, `background.host.tasks.status`, `background.host.observeLifecycle` and `background.host.setUiItems` separately. Earlier panel grants do not cover these permissions. Select Start project background in the installed plugin list and confirm the local project. The script polls the task registry and refreshes on editor saves, Git changes and workspace idle events. Only the registry supplies results. The script never displays or stores logs, runs checks, writes history or edits drafts. Stopping it, revoking access, switching projects, sessions or nodes, or closing the window ends monitoring.

Keep the desktop running. A job has a 180-second deadline. Reopen the panel within 15 minutes of starting to inspect the latest result and the last 4 KiB of each stream. Refresh after an uncertain response before running again. Reopening uses the host job ID to recover its suite if known. Upgrades change the archive digest. Let active runs finish first and check all seven panel permissions and the separate background grants again.

Up to ten summaries per local node and project retain job ID, suite, receipt time, status and exit code. The history excludes logs, draft contents and absolute paths. Selecting a previous check only prepares the command. A completed run is compared with the preceding completed run for that suite. A missing final status stays unknown. History writes are best effort. Avoid concurrent edits from multiple windows. Confirm clearing per project before uninstall if needed. This leaves the host’s short-lived job status intact.

Filter logs, prepare a diagnosis and inspect the editable excerpt for private data. Only approved text is appended to the draft. Review in the conversation before sending. Uninstall through the resource catalog. Closing the panel does not cancel the job.
