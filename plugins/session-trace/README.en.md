# Session Trace

[中文](README.md) · English

Open an existing conversation and click the branch icon below the composer. **历史** groups recorded requests and tool results by user input. Load earlier pages as needed. **Langfuse** shows the current session’s traces, nested observations, parallel calls, timings, first output, errors and recorded usage and cost. Both lists support pagination. Observation details load on selection. Long previews indicate truncation.

## Navigate from a conversation

- Right-click the text of a user or assistant message. **调用链** opens the history. **定位消息** selects the user input or model request by its stable row identifier.
- Right-click a tool card header and select **工具详情** to locate the call by ID and name. Inspect its status at click time, arguments and result preview. Jump to the initiating request or turn summary.
- Right-click a message in a completed turn and choose **执行摘要** to see the host’s snapshot of calls, failures and files. The history view separately counts loaded model requests and tool results, marks unknown outcomes and indicates how many requests recorded token totals. Host turn boundaries can differ from the user messages that group history.

Context actions reopen the panel. A separate `desktop.takeUiAction` grant lets the panel claim the click once. Manual browsing remains available without this grant. If the row has no stable ID, the match is ambiguous or the record is outside the loaded page, load earlier history or select a row manually. Navigation does not access Langfuse, read project files, insert drafts or run tools. History and Langfuse have separate read grants.

## Connect to Langfuse Cloud or self-hosted v4

Remote nodes need WorkrPi 0.1.52 or a compatible version for Langfuse. Create `langfuse-read.json` in the data directory of the node holding the session. `RPI_WORK_DATA_DIR` overrides the default. Typical locations are `~/Library/Application Support/rpi-work/node` on macOS, `${XDG_DATA_HOME:-$HOME/.local/share}/rpi-work/node` on Linux and `%LOCALAPPDATA%\rpi-work\node` on Windows.

```json
{
  "baseUrl": "https://cloud.langfuse.com",
  "publicKey": "<Langfuse project public key>",
  "secretKey": "<Langfuse project secret key>"
}
```

Use the HTTPS URL for your region or instance, for example `https://us.cloud.langfuse.com`. Loopback HTTP is supported for local tests. Limit access to the account running the node. The node reloads this file on reads and uses the keys to authenticate to the [Langfuse Public API](https://langfuse.com/docs/api-and-data-platform/features/public-api).

The default `sessionId` is the WorkrPi session ID. `rpi-langfuse` uses the native session ID. To use an existing Langfuse session with another ID, add `"sessionIds": {"<WorkrPi session ID>": "<Langfuse sessionId>"}` to the configuration object.

The node first finds logical root observations in the selected session. It then loads observations by verified trace ID, including child agents with other session IDs. A logical root must be present in the selected session. Use `rpi-langfuse` or an existing OpenTelemetry exporter to collect traces. Self-hosted v3 deployments need an upgrade that supports Observations v2.

## Install and test

Version 0.2.3 requires WorkrPi `>=0.1.96, <0.2.0`. Older desktops can use [0.2.0](https://github.com/pi-rust/rpi-plugins/releases/tag/session-trace-v0.2.0) from the composer toolbar. Import the archive in **Settings → Integrations → Resource catalog → Plugins** and review the grants. The equivalent CLI command is below.

```sh
rpi-work install ./session-trace-0.2.3.tar \
  --grant-panel desktop.takeUiAction \
  --grant-panel desktop.readSessionTrace \
  --grant-panel desktop.readLangfuseTrace
```

From the repository root, run `node tests/session-trace/targets.cjs "$RPI_WORK/apps/work-desktop/src/plugins/panel_bridge.js"` with Playwright. Set `BROWSER=webkit` for WebKit. The test covers both Session Trace and Agent Flow using the sandbox bridge and offline fixtures.
