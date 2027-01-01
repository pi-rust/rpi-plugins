# OpenIDEA service and desktop verification

[中文](PLATFORMS.md) · [Delivery checklist](ROADMAP.md)

The current installable preview requires Apple silicon and a matching WorkrPi build. Tests use the [official OpenIDEA v0.1.64 release](https://github.com/l0ng-ai/openidea/releases/tag/v0.1.64), with digests pinned in [server_assets.py](server_assets.py). Unsupported desktop platforms continue to reject workspace launches.

| Platform | Evidence | Still required |
| --- | --- | --- |
| macOS ARM64 | Official service, WKWebView, local install and uninstall, WebKit editing and regression tests | Continuous foreground confirmations, physical displays, input methods, distribution signing and notarization |
| Linux ARM64 | Verified ELF, ARM64 container service, Mac WebKit editing, real PTY and in-container readback | Linux desktop installation, WebKitGTK mounting, process isolation and toolchains |
| Linux x64 | Verified ELF, x64 service in an ARM64 container, Mac WebKit editing, real PTY and in-container readback | Native x64 and Linux desktop workflows |
| Windows ARM64 and x64 | Archive integrity, PE32+ headers and machine types | Service startup, WebView2, restricted processes, installation and upgrades on both architectures |
| Intel Mac | Excluded at the user’s request | No pass claimed |

## Offline checks

Download the four original `openidea-server-{linux,windows}-{aarch64,x86_64}.gz` files from the official release to a separate directory. Set `ASSETS` to that directory and `BUNDLE` to the extracted Apple silicon bundle built from the current sources. Run the following commands at the repository root.

```sh
python3 plugins/idea-sidebar/tests/test_server_assets.py
python3 plugins/idea-sidebar/server_assets.py "$ASSETS"
python3 plugins/idea-sidebar/tests/linux_service.py "$ASSETS" "$BUNDLE" --target linux-aarch64
python3 plugins/idea-sidebar/tests/linux_service.py "$ASSETS" "$BUNDLE" --target linux-x86_64
```

The Linux tests require a local Docker daemon, a cached `python:3.12-slim` image, support for executing the requested architecture and Playwright WebKit from the matching `rpi-work` checkout. Use `--image` for an existing local image digest. No image is pulled. The unprivileged container has a read-only root, bounded temporary storage, no external networking, no host mounts and all capabilities dropped. Only verified server and Web assets are staged. The project is created inside the container. A loopback listener connects the browser to this single service over Docker standard streams. Tests cover unauthorized request denial, HttpOnly cookie isolation, editing and Ctrl+S, rejection of out-of-scope navigation, disk readback and shutdown. Both architectures also use an unprivileged test UID and GID of 65532 for a real PTY. Tests create a file, check the service token environment variable is empty, quote a manual terminal selection, confirm a live terminal blocks suspension and close the session. In 0.6.13 a second test disables autosave in the disposable profile, edits a second file and renames it with `mv` in the PTY. Ctrl+S stops and a read-only comparison shows the last verified text and unsaved edits. The original path remains absent and the moved bytes are intact. The default container policy denies additional user and network namespaces. The browser sandbox and system restrictions remain in place. This container is a test fixture only.

## Two independent workspace services

On Apple silicon, set `BUNDLE` to the extracted 0.6.16 local ZIP directory. Run both checks from the repository root.

```sh
python3 plugins/idea-sidebar/tests/mac.py "$BUNDLE" --web --two-services
python3 plugins/idea-sidebar/tests/mac.py "$BUNDLE" --web --two-services --worktree
```

Each check uses two sandboxes, temporary profiles, loopback ports and WebKit browser contexts. Each service rejects the other service’s cookie. Both editors hold different unsaved edits before saving in sequence. In the shared checkout the second editor shows both versions in a read-only comparison, leaving the first save on disk. In linked Git worktrees the two files with the same relative path save independently. The fixture reads back both files and checks each service for leftover processes. Native confirmations across two physical windows and two-agent interactions still require separate testing.

Remove `--web` from both commands to mount two WKWebViews in separate AppKit windows. Their website data stores must be distinct. The fixture simulates editing and focus loss, reads the actual document states and checks teardown. Both windows were occluded during the Apple silicon run. Physical foreground interaction remains unverified.

## Market preview with the 0.1.94 host

Set `RPI_WORK` to the matching host checkout. Pass the paths of the built CLI and desktop executable. The isolated fixture verifies the market assets and the copied ZIP, installs the entry TAR in a temporary profile and requests local ZIP review. It leaves the runtime uninstalled. A packaged desktop application must match the source version so that the fixture prepares the correct launch state. The run used a locally signed debug build from `51f4ebdd` and a loopback HTTPS server for separate download tests. Public release binaries and online distribution still require verification.

```sh
python3 plugins/idea-sidebar/tests/registration.py dist/idea-sidebar-0.6.17-preview --market-preview --cli "$CLI" --desktop "$DESKTOP"
```

## TypeScript child process memory

On Apple silicon with 0.6.15, use the default ⌘+Shift+A to find `Language Servers`. Filter for `typescript-language-server`, select the server and expand **Startup**. On the **Global** tab, add `"maxTsServerMemory": 512` to the **Initialization options** object. Preserve other fields. If empty, enter `{"maxTsServerMemory":512}`. Changing startup settings restarts the affected language service. **Global** refers to this workspace’s temporary profile. Avoid **This project** to keep project settings unchanged.

The test value of 512 MiB limits the V8 old generation heap of each `tsserver`. Large projects may need a higher value. Monitor total resident memory, other language services, terminals and disk usage separately. A fresh service profile restores the default. Run `python3 plugins/idea-sidebar/tests/mac.py "$BUNDLE" --web --ts-memory --restart` to verify input validation, cancellation, saving, process flags, diagnostics and restart behavior.

## Sandbox limits for candidate debuggers

Two runs on Apple silicon used Node.js from 0.6.4 and the separate test inputs below. js-debug listened on loopback, but the sandboxed client received `EPERM`. debugpy initialized DAP over standard streams. Its launch request timed out waiting for a launcher connection. An independent Python loopback probe also returned `EPERM`. The target did not execute. The test verified process group cleanup. Breakpoints, stepping and variable inspection remain unverified. The bundle excludes these debuggers and standalone Python. Network permissions are unchanged.

Use Python 3.12+ and put the original archives under the names below in a separate `DEBUG_ASSETS` directory. Set `BUNDLE` to the extracted local 0.6.4 package. The test verifies pinned digests and executable signatures before running in a temporary directory. Both Microsoft adapters use the MIT license. Standalone Python still requires third-party license and redistribution review.

- [Microsoft vscode-js-debug v1.151.0](https://github.com/microsoft/vscode-js-debug/releases/tag/v1.151.0) `js-debug-dap-v1.151.0.tar.gz` → `js.tar.gz`
- [Microsoft debugpy 1.8.23](https://pypi.org/project/debugpy/1.8.23/) `debugpy-1.8.23-py2.py3-none-any.whl`
- [Astral python-build-standalone 20261215](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215) `cpython-3.13.18+20261215-aarch64-apple-darwin-install_only_stripped.tar.gz` → `python.tgz`

```sh
python3 plugins/idea-sidebar/tests/debug_sandbox.py "$DEBUG_ASSETS" "$BUNDLE"
```

## Remaining device checks

For each architecture, install the corresponding host and plugin and verify rejection of mismatched engines, platforms and digests. After native approval, check the project root, terminal permissions and file scope. Check stale requests and process cleanup on conversation and project changes, revocation, uninstall and failure. Remote verification must also cover node-side file operations, processes, authorization and disconnects. Never fall back to a same-named local project.
