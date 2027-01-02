# OpenIDEA Workspace

[中文](README.md)

This preview embeds the full [OpenIDEA 0.1.64](https://github.com/l0ng-ai/openidea/releases/tag/v0.1.64) Web IDE in WorkrPi's right inspector. The official Rust server is unmodified. The web build at `99fed337097be4a73edf4b25b7280c8b8c3fc14c` adds `src/workrpi.ts` for editor navigation and Git diffs. See LICENSE, NOTICE and THIRD_PARTY_LICENSES.md.

## Install on Apple silicon macOS

OpenIDEA 0.6.17 supports local projects on Apple silicon Macs running WorkrPi `>=0.1.94, <0.2.0`. Search the stable plugin catalog for `idea-sidebar` or download the full ZIP from the [GitHub release](https://github.com/pi-rust/rpi-plugins/releases/tag/idea-sidebar-v0.6.17). The standalone TAR contains only the entry point. If you installed the same preview version, review the source and choose **Grant and switch to stable** when offered.

1. In the matching desktop build, open **Resource Catalog → Installed → Plugins → Import plugin TAR / ZIP** and select `idea-sidebar-0.6.17-workspace-macos-aarch64.zip` directly. No extraction or script is needed. If your browser already expanded the ZIP, use the two-step procedure below.
2. Review the version, nine grants, file count and size. The installation preview for 0.6.17 shows 12,573 runtime files and 957 MiB of file contents. Confirm installation to recheck the ZIP and verify the runtime. Replacing the ZIP after review stops installation. Existing mismatched files are retained. Upgrading from 0.5.5 keeps the same grants. Use the matching host with idle page suspension. Upgrading from 0.4.9 requires approval of the local recovery grant. Declining the upgrade preserves the prior version. Use trusted projects only.
3. Select **Start workspace**, verify the project, then choose **Keep native tabs** or **Use as project default**. Review OpenIDEA’s project trust prompt. Below 620 px, diffs use a wrapped unified view. Widen the inspector to restore your preferences.
4. A ready default hides Files and Changes while selected and can handle local file links, line numbers and working tree diffs. Restore native tabs to return to coexistence. Preferences select the launch page. Starting a new process requires approval. WorkrPi retains browser tabs, attachments, historical snapshots and unsaved built-in documents. Switching tabs keeps the instance running.
5. Save and stop the workspace before uninstalling. **Also remove this runtime** checks the current plugin’s digest and preserves other versions and project data. Only a locally built development package includes `runtime.py`. With that package, after disabling, revoking or uninstalling via CLI, use `python3 runtime.py --remove` in the original extracted directory for cleanup. `python3 runtime.py` supports offline staging. Use the same `RPI_WORK_CONFIG_DIR` or `RPI_WORK_HOME` as your host if customized.

### Two-step fallback

To import in two steps, extract the market ZIP and import `idea-sidebar-0.6.17.tar` first. Choose OpenIDEA in the project actions or inspector, then **Import runtime folder** and choose `runtime` from the same distribution. Neither path starts the service automatically. TAR exports omit the runtime, so keep the original ZIP.

### Install or update through the release browser

In a matching host with complete workspace downloads, choose a confirmed source and a release. Enable the preview channel explicitly for prereleases. Check the version, source, grants, ZIP digest and runtime size before approval. Launch requires separate confirmation. Save edits and review workspace updates individually. Unpin a version before updating. History rollback requires the original runtime.

When the same workbench retains the previous successful installation from this source, it can reuse verified compressed blocks. Missing blocks or a server ignoring the first range request lead to a full download. Cancellation, withdrawal, platform or digest mismatches keep the previous version intact. Stock WorkrPi 0.1.93 lacks workspace support. Only the matching 0.1.93 development build supports the separately built local ZIP and `-local.tar`.

## 0.6.17 controls and grants

| Control | Host permissions and scope |
|---|---|
| Launch and terminal | `desktop.workspace.launch` grants project edits and program execution. `desktop.workspace.terminal` permits isolated pseudo-terminals. |
| Follow session edits | `desktop.workspace.follow` allows relative file locations and available line numbers from successful edits in the explicitly selected local conversation. |
| Review a turn | `desktop.workspace.review` receives a read-only comparison of the selected file after approval. WorkrPi separately confirms reversals. |
| Local recovery | `desktop.workspace.recovery` lets the host encrypt original and unsaved text for up to four individually approved files. |
| Editor context | `desktop.workspace.context` permits a single metadata response to the foreground conversation after native confirmation. |
| Resume | `desktop.storage.get` and `desktop.storage.set` store local metadata per plugin, node, project and root. The selected, ready workspace is checked about once a second. Only changes are written. |
| Quote | `desktop.insertDraft` appends text only after you quote or drop an item and confirm the native preview. Nothing is sent or executed. |

- **Quote code or a diff** by choosing a conversation in this project, selecting one continuous range, then clicking **Quote selection** above the workspace. The excerpt includes the relative path and line range. A diff also identifies the `left` or `right` document used for those line numbers.
- **Add a review note** by right-clicking inside the selection and choosing **WorkrPi review note…**. With text selected in the source or diff pane, you can also open **Find Action** (⌘+Shift+A in the default macOS keymap), type `workrpi` and choose the action. Enter one or more lines, press ⌘+Enter, keep the selection and click **Quote selection** to preview. Reopen the menu to edit, clear the field and confirm to remove, or cancel to keep the old note. Notes are temporary and tied to the same view, document and selection. During IME composition the input method handles Enter and Escape. Reselecting requires a new note. When the host resets the draft preview on hide or conversation change, the pending dialog closes and temporary notes are cleared. Project files and resume snapshots contain no notes.
- **Quote terminal output** by manually selecting text in the active tab of OpenIDEA’s bottom terminal. Keep focus there and click **Quote selection** to review a failed test or command error. The adapter excludes search highlights, reads only the selection and never falls back to an old editor selection when the terminal has none.
- **Review before appending.** The header, text and note share a 4,096 UTF-8 byte limit. Shorten or reselect text that is too long or contains unsupported control characters. Check for credentials, absolute paths and external instructions in the native prompt. Cancel if needed. Approval appends only to the current draft.
- **Quote diagnostics** includes up to ten errors and warnings for the active file. Only complete entries that fit in 4,096 bytes are included. Cancellation, revocation or switching conversations discards the request and preserves the existing draft.
- **Layout restoration** includes display preferences and up to 16 ordinary relative paths, the active file and line, tool sizes and visibility of common tools. Snapshots are limited to 15 KiB. Terminals, tasks and unsaved text are excluded. Closing immediately may restore the preceding snapshot. Concurrent changes preserve the stored version. Preferences and snapshots may survive uninstall. Server startup allows 20 seconds. A page that keeps loading or reconnecting for 45 seconds falls back to native tabs. Reopen the tab and approve a retry after failure.
- **Appearance** follows WorkrPi’s Simplified Chinese or English setting and dark or light mode. Some upstream terms may still be in English.

## Browse large files on demand

Files classified as binary or very large and routed to the upstream hex viewer open read-only. Scroll or use the keyboard to page through them. Each viewer reads 64 KiB at a time, with at most two concurrent requests and eight decoded pages held in its cache. Fast jumps prioritize the latest visible area. Returning to an evicted page fetches it again. Close and reopen the file after a size change or a read failure. When a disk change notification arrives, the viewer discards cached pages and rereads the visible area, including after same-size edits. Reopen files in ignored directories or after a disconnect or missed notification. These limits do not cover **Open as Text** or other specialized viewers.

## Idle page suspension

On macOS 14 or later, compatible workspaces offer **Sleep when hidden**. This option starts off and applies to the running instance. After at least 45 seconds hidden, the host asks the workspace to check unsaved edits, terminals, runs and debug sessions. If idle, the page leaves the window and WebKit decides when to suspend execution. The main service and language processes keep running. Reopen the same tab to wake it and check save status before switching projects. Permission and service health checks continue while asleep.

A live terminal or task keeps the page mounted until a later check. Keep this option off if the page must keep updating in the background. Save edits or enable encrypted recovery separately. If the service fails while the page sleeps, the host restores native tabs without replaying terminal commands.

## Process tree and editor caches

In a compatible macOS workspace, select **Resource usage** to sample the main service process about every two seconds. CPU uses 100% per core and can exceed 100% across threads. The host also displays cumulative CPU seconds, resident memory, cumulative disk reads and writes when available, and the size of runtime files staged at launch. A separate total includes the service and its live descendants, such as attached language servers, terminals and tools. The host samples at most 64 processes and shows unavailable on a failed ownership check, process loss during sampling or a sample over budget. Shared memory can count twice. CPU seconds and disk totals can decrease as processes exit. This excludes the WebView, project files and cache storage. **Memory alert** cycles through 2, 4 and 8 GiB, then off. A warning appears at the threshold without stopping processes. Choose **Hide usage** to stop sampling. The host does not send these counters to the plugin or conversation.

Right-click source code and select **Release inactive editor views** to discard hidden editor views while retaining documents and undo state. **Limit inactive cache (2 views)** reduces the current instance’s limit from eight views to two. Choose **Restore default cache limit (8 views)** to reset it. After 30 seconds hidden, the page attempts a single release. Showing the page cancels a pending release. The system may delay background timers. This limit governs cached views only. There is no hard memory or CPU cap on the process tree. Services and tasks keep running.

## Separate window and sidebar

On macOS, choose **Separate window** in a compatible workspace to move the current editor out of the inspector. Drag its title bar to another display or resize the window by its edges. Choose **Dock in sidebar** or close the separate window to return. Use **Stop** to end the service. The same page, project and process remain in use. The running instance remembers window placement and fits the window to an available screen after display changes. Switching projects or hiding the workspace dismisses the separate window. Confirmations, review and excerpt controls stay in the owning workbench.

Finish composing text before moving the window. Reparenting the web view briefly suppresses automatic saves caused by losing focus. Keyboard, pointer or text input ends this protection immediately. Explicit saves remain available. Other focus changes can trigger OpenIDEA autosave. Review important edits first.

## Split editors

With the default macOS preset, open a regular file and press `⌘+\` to split right. You can also use **Split Right** or **Split Down** from a tab menu and drag the divider. The editor enforces minimum sizes in narrow windows.

Workspaces with split restoration can remember up to four editor groups, 32 tab positions and 16 distinct regular files. One file may appear in multiple groups. An empty workspace can restore horizontal and vertical splits, the selected file in each group, the active group and pane proportions. Existing files and manual navigation take priority. Oversized layouts fall back to ordinary tabs. Untitled documents, terminals, tasks and diffs are excluded from split restoration.

## Remember display preferences per project

In OpenIDEA Settings, choose **Editor → Font**, **Appearance → Zoom** or **Keymap**, apply your changes and allow the layout to save. Supported values include sizes 6–72, zoom 50%–300%, built-in keyboard presets and JetBrains Mono, Menlo, Monaco, SF Mono, Courier New, Consolas and monospace. The browser substitutes unavailable fonts. With the VS Code macOS preset, press ⌘+= to zoom in. Restoration synchronizes these preferences with the current workspace’s temporary service profile. More specific project settings can take precedence.

With `desktop.storage.get` and `desktop.storage.set`, a workspace can remember font size, zoom, font and keyboard preset IDs in the project layout. Layouts exclude custom keystrokes, tool commands and full settings files. Only supported presets are restored. If two windows edit the same old layout, the first write wins and the other window stops saving its layout.

## Recover files after an unexpected exit

A local workspace may request `desktop.workspace.recovery` separately. It starts off. Each project has four recovery slots. Use **Switch slot** to select a number, then choose **Local recovery…** and confirm the check for that slot. If empty, verify the active path and enable protection. To protect another file, open it and confirm another empty slot. Switching slots closes the preview and leaves other active files protected. The count shows how many slots are active. **Stop recovery** affects the selected slot only.

While visible, the workspace checks each approved UTF-8 file every two seconds. Each file has a 12 KiB JSON limit including its path, original and edits. Hiding the workspace, switching conversations or changing permissions stops all protection. Saving or stopping retains the last verified copy. The next confirmed check of a slot removes a copy at least seven days old. Keep the copy, delete it permanently or approve sending it to the current workspace for preview. Check all slots before upgrading, uninstalling or replacing the project directory.

Wait for **Encrypted copy saved**. Only the last verified version is protected. The last few seconds of edits may be lost. After restarting the same project with the same plugin archive, save any other edits and choose **Local recovery… → Preview copy**. Review the read-only comparison and choose **Recover into copy** to open an untitled document. If the disk changed, **Merge recovery into copy** is also available. Resolve any conflict markers and save separately. Neither option writes the original. Check your saved file before deleting the old copy under **Local recovery…**.

The system keychain and encrypted local database must be available. Hidden paths, symbolic links, suspected credentials, untitled documents and oversized data are excluded. If the original has moved, compare the saved original with the edits and recover into an untitled copy. This leaves the old path absent and disables three-way merging. Preview supports up to 1 MiB on disk. Merging requires disk text within 256 KiB and 8192 lines. Version conflicts and decryption failures stop recovery without a plaintext fallback. Deleting a record removes it from the database. Uninstalling or revoking permissions does not automatically clear historical encrypted data.

## Quote files, locations and test failures

- Drag files from the OpenIDEA project tree to the draft preview target that appears inside the workspace. You can also right-click and select **Quote paths in WorkrPi…**. Each line contains an `@relative/path` reference. The preview accepts up to 16 ordinary project files and excludes file contents.
- With the matching development host, drag files from the sidebar or separate window to the text field in the original workbench conversation. Review the native prompt and choose **Append to draft**. Hidden paths, links, folders and expired drops are rejected. Cancellation, switching conversations and revocation preserve the draft. Keep both windows visible. If no prompt appears, use the in-workspace preview. The cross-window gesture still awaits foreground verification.
- Right-click in a source editor and select **Quote location in WorkrPi…** for the project-relative path and one-based line and column. Use **Quote selection** for actual source text.
- In the Run panel, right-click one failed test and choose **Quote failure in WorkrPi…**. You can also right-click a JUnit XML file in the project tree and choose **Open as test report**. The preview includes the test name, a recognized project location when available, and up to 80 lines marked as failure details within the 4,096 UTF-8 byte limit. Check stack traces and paths for sensitive data.
- Review the temporary preview inside the workspace, click **Quote selection** above it, then check the native confirmation. Escape, clicking outside, switching conversations or hiding the workspace clears the preview. It is excluded from layout storage and never sent automatically.

## Follow Agent edits

Start the workspace in an online local project conversation and select **Follow session edits**. Following starts off even when the permission was granted during installation. The button shows the number of edits or writes in progress. Select **Stop following** to turn it off. Re-enable after switching conversations, hiding the workspace or losing the connection. Restarts do not replay events.

Only a single-file edit or write observed from start to successful completion can open a preview. A validated matching patch can supply the first added line. Otherwise the file opens without a line hint. Reads, failed tools, shell commands, batch patches, hidden paths and symbolic links are skipped. No chat text, tool arguments, call IDs or command output are shared.

Previews leave focus in place. Unsaved buffers, a source selection, a dialog, an active terminal or input field, or manual interaction during the last two seconds suppress a jump. Skipped jumps are dropped. Manual links still work.

## Open a file in a linked worktree

Register the linked Git worktree as its own local project first. In another conversation column of this window, start its workspace and make it the default for that project. Save edits and finish any pending capture or review. In the original column, open an absolute file link to the linked checkout, inspect the read-only preview and choose **Open in worktree column**. The host checks both projects, Git membership and the file through the node, then sends only a relative path and line to the destination. If there is no unique matching instance or verification fails, the preview stays open. This action never creates a worktree, registers a project or starts a service.

The linked checkout and primary project use separate sandboxes, services and layouts. Git metadata under the main repository is outside the linked checkout’s sandbox, so some Git operations may be unavailable. The host verifies the approved project directory at launch and periodically while running. Removing, replacing or redirecting it can stop the service and lose unsaved edits. Save and stop the workspace before moving or removing a worktree.

## Share the active file position

A local workspace can request `desktop.workspace.context` separately. On macOS, a foreground conversation can request `plugins.workspace_context` through Desktop Tools with `{}`. Focus an existing project file. Review the relative path, cursor, selection lines, read-only and unsaved flags in the native prompt and choose **Allow once**. Lines and UTF-16 columns start at 1. No text, other tabs, terminals or drafts are returned. Paths over 512 UTF-8 bytes, hidden files, symlinks, diffs and background conversations are excluded. Cancellation, switching, revocation, timeout or changes during confirmation prevent release. Disable the action separately in Desktop Tools settings.

## Review a file changed in a turn

1. Select an idle, online local conversation. Open one existing project text file and save all edits. Keep the workspace visible. After layout sync, choose **Record next turn…** and verify the relative path in the native prompt. When **Waiting for next turn** appears, open another file and choose **Add current file…**. Approve up to eight files individually. Check the count before sending the task. Choose **Discard all snapshots** to clear pending records.
2. Once the next turn succeeds and the session access refresh completes, the host rereads each approved file with an observed successful write. When **Snapshots ready** appears, expand the latest reply’s changed files, choose **Review in workspace…** and confirm. The host checks the observed call IDs, patches and both complete versions. The right pane shows the verified disk version. The left shows what undoing pending changes would produce. Narrow views use a single pane. Without snapshots the filename still opens the recorded diff.
3. The native toolbar shows the current block and line. **Keep block** accepts an edit already on disk without writing. **Undo block…** shows a summary and restores just that block after confirmation. **Keep remaining** and **Undo remaining…** affect only pending blocks in this file. Review the full changes if the summary shows an ellipsis. Each reversal checks the file digest and reads the result back. Return to the review tab before deciding. Closing leaves earlier writes in place. Keep decisions last for this review only. Finish one file before reviewing another recorded file from the same turn.

Recording also checks other conversation columns in the same window, node, project and working tree for writes to this file. Review pauses during a detected write and resumes on a confirmed failure or cancellation. A successful write stops review of the affected file and identifies the source conversation locally. Check the file again if the source column closes, switches or disconnects before the outcome is known. Completed decisions stay in effect. This check cannot attribute writes from other windows, unopened sessions, terminals or external editors.

Snapshots stay in this window’s memory. Hiding the workspace, changing projects or conversations, losing connectivity or access, or starting a later turn invalidates the capture. Opening the review consumes the snapshots for that review only. Incomplete observations, unexplained changes or an older host with only patch comparisons prevent undo. Matching bytes cannot prove that another program never wrote identical content.

**Empty files and new paths.** The matching host can restore an existing empty file to zero bytes and leave the file in place. Before asking an agent to create a file, select **Watch a new path…**, choose an unused filename in an existing project directory, and confirm the path. No file is created yet. Wait for **Waiting for next turn** before sending the task. The path uses one of the eight slots. The next turn can write the file once and then edit it sequentially. Every operation must have a complete matching patch. A second whole-file write, overlapping operations, edit-only receipts or uncertain path status prevent review. After hiding the workspace, switching conversations, changing permissions or starting a new request, select and confirm the path again.

**Path absent at registration** on the left means the host verified the path was missing. **Empty comparison** indicates empty text and can also appear on older hosts. For paths verified absent at registration, the native controls offer **Keep file** or **Move to backup…**. Check the source and the sibling `<original-name>.review-backup` before confirming. The host verifies the digest, moves the file without overwriting a destination and reads it back. This backup can appear in Git changes. Check both paths if the outcome is unclear. On older hosts without the path picker, use the original diff.

Review one local text file at a time. Limits are 256 KiB and 32,768 lines per side, 32 patches totalling 128 KiB and 2,000 lines, and 128 change blocks. Use the original diff for unavailable workspaces, unsaved buffers, hidden files, symlinks, binary data, incomplete patches, unverifiable creations or deletions, oversized data or conflicts. Review never stages or commits to Git. Re-enable following after review if needed.

## Changes from other programs

Since 0.4.1, explicit saves of ordinary documents use the Rust document service’s external change check. If it detects a conflict with an agent or another writer, the save stops. Saving a dirty file that was moved or deleted will not recreate the original path after detection. Save a copy of edits you want to keep.

- Right-click the original editor with a conflict and choose **Save editor copy…**. Check the source path and new filename, then choose **Create copy**. This saves up to 1 MiB of the current text as `Editor-copy-<random ID>.txt` in the project root using UTF-8 and LF. An existing file with that name stops creation. The editor verifies the bytes after writing and keeps the original edits unsaved. Cancelling or switching editors invalidates a pending confirmation. An interrupted write may leave a file. Check the destination shown in the warning. The copy is a project file, so check Git changes before committing.
- If the file was deleted or moved, choose **Compare with last verified original** from the warning or the source editor context menu. The read-only comparison shows the last verified text on the left and your unsaved edits on the right. Comparison requires a verified original. **Keep an editor copy** opens the current text in a new untitled tab and leaves the original buffer intact. Each text is limited to 1 MiB. Neither action recreates the file or follows the moved path. Save the copy under a new name. Untitled tabs are excluded from layout restoration.
- Choose **Compare versions** in the notification or the source editor context menu. The read-only diff shows a disk snapshot on the left and an editor snapshot on the right. Each side is limited to 1 MiB. The disk file must be readable UTF-8 text. Oversized and binary input is rejected.
- **Reload from disk…** asks before discarding unsaved edits. Cancelling keeps your buffer. The adapter checks document identity, editor contents and disk bytes across confirmation and cancels on further changes. It checks the server snapshot after reloading. Keep the diff open to copy edits back manually.
- Version 0.6.11 extends extra byte checks from 1 MiB to 8 MiB for ordinary UTF-8 files under the workspace path rules. The editor reads up to 1 MiB per request. An inconsistent offset or total length stops the save. Opening or reloading a document keeps a matching original in memory. Explicit saves and autosaves reread the file to catch replacements with unchanged size and modification time. The adapter checks bytes after writing, including the BOM and line endings. A missing baseline or version mismatch stops the save.
- Choose **Merge into copy** to combine unsaved edits, the original and the current disk file in a new untitled tab. Each input is limited to 256 KiB and 8,192 lines. Independent changes merge automatically. Resolve overlapping edits marked `Editor`, `Base` and `Disk`, review the result and save it under a new name. Both originals remain intact. The layout excludes the copy and cannot recover it after a crash.
- Another process can still write between the final check and the server write. Larger files, other encodings and excluded paths rely on the upstream checks. Terminal commands, Save As, separate Git operations and other tools writing directly are outside this protection.

## Offline language services

Services run in an isolated temporary profile. The bundled Node language servers check their direct parent without sending probe signals to other processes. A separate thread monitors parent exit. The internal 0.5.6 build failed long-running diagnostics. Use 0.6.17.

0.6.17 bundles Node.js 24.24.0, TypeScript 6.0.3, typescript-language-server 6.1.0 and Pyright 1.1.414. No global Node or npm installation is needed. Open a `.ts` or `.py` file, wait for OpenIDEA to start its language server, then use **Quote diagnostics** to review type errors. Fixing and saving refreshes the results. Pyright provides static analysis. Running Python code still requires an available interpreter. Project configuration and dependencies can affect diagnostics.

Open an `.html`, `.css` or `.json` file to start its local language service on demand. No network or global installation is required. Hover over an HTML tag for documentation or type `<` for suggestions. Use **Quote diagnostics** to inspect CSS or JSON syntax errors. All three services provide document symbols. CSS and JSON report up to 200 diagnostics per file. The HTML service adds no syntax diagnostics. JSON does not fetch or resolve external schemas. These three services skip analysis of text exceeding 1 MiB in UTF-8.

Open a `.pgsql` or `.psql` file to use offline PostgreSQL 18 syntax checks and keyword completion. In `.sql`, `.ddl` or `.dml` files, opt in with `-- dialect: PostgreSQL` on the first line. Request completion after typing `SEL`, or correct `SELECT * FROM ;` and check the diagnostics. Analysis is limited to 256 KiB of UTF-8 text. The service never executes SQL, connects to a database or reads its schema. Other SQL dialects and psql backslash commands are unsupported.

Open a Kotlin `.kt` file to use OpenIDEA’s fallback `kmp-lsp` 0.28.2. Change `fun main() { val n = }` to `fun main() { val n = 1 }`, save and check that the syntax error clears. The server provides document symbols. Compiler-level Kotlin type checking, Gradle import and debugging are outside this integration. OpenIDEA may prefer other configured Kotlin servers.

Open `main.dart` in a Dart project with `pubspec.yaml` to start the Dart 3.14.5 analysis server. Try `void main() { int n = 'bad'; print(n); }` and use **Quote diagnostics** to review the type error. Replace `'bad'` with `7` and save. The server uses private caches and bundled standard library sources. It adds neither `dart` nor `flutter` to the terminal path. Tests cover a standalone Dart project and Flutter 3.50.4 sources with dependencies already configured. For example, `const Text(7)` requires a string argument. The plugin does not include the Flutter SDK or fetch dependencies. App builds, execution and device debugging remain unverified.

Open a `.java` file in a `java-analyzer.toml` project to start `java-analyzer` 0.3.41 on demand. The service reads standard library data from Temurin 21.0.13.1+2 without a system JDK. For example, save this configuration at the project root and enter `class Main { static boolean amount = "hello".length(); }` in `src/Main.java`. Use **Quote diagnostics** to review the type error. Replace `boolean` with `int`, save and check that the diagnostic clears.

```toml
[[module]]
name = "example"
sources = ["src"]
language_level = 21
```

Temporary settings disable the analyzer’s Gradle execution, Maven CLI import and source downloads by default. Tests cover projects without external dependencies. The package carries the library notices and corresponding OpenJDK source archive. It provides no runnable JVM, javac, build tool or Java debugger. Project and tool settings can affect results. Run compilation tests separately.

For projects with an existing `rust-project.json`, opening a registered `.rs` file starts the official 2026-12-28 `rust-analyzer` on demand. **Quote diagnostics** can show type errors such as `let amount: i32 = true;`. The temporary settings disable check commands on save, build scripts and procedural macros by default. Cargo, rustc and the Rust standard library are not bundled. If the project already contains the library sources, set the top-level `sysroot_src` in `rust-project.json` to the project-relative `library` directory containing `core`, `alloc` and `std`. Tests with Rust 1.101.0 sources verified that `String::len()` returns `usize`. Coverage excludes Cargo-only projects, detached files, full standard library and external dependency analysis, compilation and debugging. Check project loading if diagnostics are missing on first open. An empty list does not establish a successful build.

Opening a `.go` file in a `go.mod` project starts `gopls` 0.25.0 on demand. The package includes Go 1.27.5 standard library sources and tools for offline analysis of pure Go code. Change `var amount int = "bad"` to `var amount int = 7` and save to clear the diagnostic. The service uses private tools and caches with telemetry, module downloads, automatic toolchain downloads and cgo disabled. Missing third-party dependencies remain unavailable. The tools are kept out of the terminal PATH. Delve is not bundled.

The launcher stages executables in the temporary sandbox profile for the running instance. It leaves the system PATH, global tools and project dependencies unchanged. Bundled services and temporary profiles are cleaned up when the workspace closes. Automatic TypeScript type acquisition is disabled. Allow about 957 MiB for runtime files plus space for staging and temporary files. Keep each distribution together for verification and removal. Only use a TAR with its matching `runtime` folder.

## Limits

- The plugin supplies the upstream web app, server descriptor and editor and Git adapters. WorkrPi owns generic project binding, grants, private WebView and process lifetime. A plugin can hide the built-in editor but cannot uninstall it. One local instance per workbench. Remote projects are unsupported.
- Project writes include ordinary configuration and Git data. The sandbox restricts `.rpi`, `.ssh`, `.gnupg`, `.env*` and `.deploy`. The server uses a temporary profile, ephemeral loopback port and private cookie. Terminals get their own pseudo-terminal without inheriting login settings or the service token. Ordinary panels have no new terminal access.
- Verified editor saves, terminal file creation, project tree refresh and C diagnostics with an installed `clangd`. TypeScript and Python diagnostics work offline. Network installs are blocked. macOS denied LLDB attachment to the fixture. Debugging is unverified. Other tools depend on the local environment.
- Save before switching projects, stopping or uninstalling. Common project switches, disable and uninstall actions in the window are blocked on dirty or unknown state. External revocation, failures and CLI uninstall can stop the instance immediately. The ephemeral profile and unprotected buffers are lost on termination. Project files, including `.openidea`, are retained.

## Build

Use Python 3.12+, Node 22, npm, Corepack, pnpm 12.21.0, GitHub CLI and macOS command line tools. Run from the plugin repository root with an empty output directory. The build uses the upstream pnpm lock and the plugin’s `lsp/package-lock.json`. Install scripts are disabled and optional native LSP modules are excluded. Node and Go archives are checked against pinned SHA-256 values. `go_tools.py` builds gopls in a temporary directory using the official module proxy, Go checksum database and a pinned binary digest. Use `--update` only after reviewing the upstream and integration changes to regenerate the bound runtime digest.
```sh
tmp=$(mktemp -d "${TMPDIR%/}/openidea.XXXXXX")
gh api repos/l0ng-ai/openidea/tarball/99fed337097be4a73edf4b25b7280c8b8c3fc14c > "$tmp/source.tgz"
gh release download v0.1.64 -R l0ng-ai/openidea -p openidea-server-macos-aarch64.gz -D "$tmp"
curl -fLsS https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.gz -o "$tmp/node.tgz"
gh release download v0.28.2 -R Hessesian/kmp-lsp -p kmp-lsp-darwin-aarch64.gz -D "$tmp"
curl --proto '=https' -fLsS https://storage.googleapis.com/dart-archive/channels/stable/release/3.14.5/sdk/dartsdk-macos-arm64-release.zip -o "$tmp/dart-sdk.zip"
gh release download v0.3.41 -R l0ng-ai/java-analyzer -p java-analyzer-macos-aarch64.gz -D "$tmp"
gh release download 'jdk-21.0.13.1+2' -R adoptium/temurin21-binaries -p OpenJDK21U-jre_aarch64_mac_hotspot_21.0.13.1_2.tar.gz -p OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz -D "$tmp"
gh release download 2026-12-28 -R rust-lang/rust-analyzer -p rust-analyzer-aarch64-apple-darwin.gz -D "$tmp"
curl -fLsS https://go.dev/dl/go1.27.5.darwin-arm64.tar.gz -o "$tmp/go.tar.gz"
python3 plugins/idea-sidebar/go_tools.py "$tmp/go.tar.gz" "$tmp/gopls"
python3 plugins/idea-sidebar/build_runtime.py --dart-sdk "$tmp/dart-sdk.zip" --kotlin-lsp "$tmp/kmp-lsp-darwin-aarch64.gz" --java-assets "$tmp" --go-sdk "$tmp/go.tar.gz" --gopls "$tmp/gopls" --rust-analyzer "$tmp/rust-analyzer-aarch64-apple-darwin.gz" --node "$tmp/node.tgz" --source "$tmp/source.tgz" --server "$tmp/openidea-server-macos-aarch64.gz" --out dist/idea-sidebar-0.6.17-macos-aarch64
python3 scripts/pack.py --release-tag idea-sidebar-v0.6.17 --out dist/idea-sidebar-0.6.17
python3 scripts/workspace_bundle.py idea-sidebar-v0.6.17 --assets dist/idea-sidebar-0.6.17 --bundle dist/idea-sidebar-0.6.17-macos-aarch64
python3 plugins/idea-sidebar/tests/distribution.py
```
