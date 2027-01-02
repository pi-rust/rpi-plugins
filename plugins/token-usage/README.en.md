# Token Usage

[中文](README.md) · English

![The WorkrPi Token Usage dashboard shows daily trends, token breakdown, cache activity, and costs](screenshots/token-overview-en.png)

![An expanded session shows tokens, cache activity, request count, and cost](screenshots/token-session-en.png)

![Usage and sessions for demo / Cedar over the last five hours](screenshots/token-filter-en.png)

Screenshots use demo data.

## Installation

Token Usage 2.1.4 requires WorkrPi `>=0.1.94, <0.2.0` and the global extension `rpi-context ^0.2.0`. WorkrPi builds with automatic dependency installation reuse a verified compatible extension or install the missing official release when you approve the plugin. On compatible builds without automatic installation, install the extension globally before importing `token-usage-2.1.4.tar`.

Enable `rpi-context` in each target session. Open **设置** (Settings) in the top right of the panel. On the separate settings page, select request history and context analysis independently, then save. Both default to off. The choices take effect next turn for local sessions sharing this agent directory. Disabling capture leaves existing records intact. Use **返回统计** or press Escape to return to your previous view and discard unsaved changes. The TUI and Langfuse clients are optional.

Click `×` on the Token Usage tab or choose **Close Current Tab** from the right pane’s **⋯** menu. Click the column chart icon to reopen the tab. Turn on **实时** for live updates. Bursts coalesce. Refresh manually to query all connected nodes.

You can also install it with a matching CLI.

```sh
rpi-work install token-usage-2.1.4.tar \
  --grant-panel desktop.listUiGroups --grant-panel desktop.patchUiItems \
  --grant-panel desktop.clearUiItems \
  --grant-panel desktop.usageNodes --grant-panel desktop.queryUsageEntries \
  --grant-panel desktop.storage.get --grant-panel desktop.storage.set \
  --grant-panel desktop.storage.delete --grant-panel desktop.observeSession \
  --grant-panel desktop.observeContext --grant-panel desktop.readExtensionSnapshot \
  --grant-panel desktop.readToolDefinitionUsage \
  --grant-panel desktop.readExtensionHistory --grant-panel desktop.setExtensionCollection
```

## Usage totals

The panel presents a single view across nodes. When history capture is on, it prefers the local `rpi-context` time index and reads updates by revision. The label “本机仅含已采集请求” indicates that local totals include captured requests only. Earlier requests and sessions without the extension can be missing. Deleting a session leaves its captured records intact. New inserts prune records older than 90 days by default.

If history capture is off, the initial index query fails or the window has no captured rows, the panel reads the local node’s session history where available. Remote nodes use their own history. Node queries may check multiple sessions. Missing timings display as `—`. The two feeds lack shared request identifiers, so each local window uses a single feed to prevent double counting.

Live updates keep the previous results visible, skip unchanged lists and retain open session details. The current session’s treemap updates independently when a new snapshot arrives.

## Session context menu, project groups and dashboard

Right-click a session in the sidebar to see its recorded cost. After sync, the menu shows the selected range and amount, such as “费用 · 1h $0.02”. If the cost is unavailable, the menu offers “查看 Token 用量” (View Token Usage). Clicking the item selects that session and opens the usage panel. The sidebar list stays free of cost badges.

Open the panel and let it sync, or click **刷新** after restoring the tab. The workspace welcome page shows local tokens and recorded USD costs alongside a bar chart using the intervals below. The cards cover all local models in the selected time range, regardless of the panel’s node and model filters. Turn on **实时** to update them with each live sync. **采集** identifies results limited to requests captured by the extension.

- `desktop.listUiGroups` reads visible local group and session IDs. The panel updates menu amounts only for visible sessions in the current local project. Each group sums tokens and costs for its visible local members. Remote sessions with matching IDs are excluded.
- `desktop.patchUiItems` updates the metric and changed items in batches. The panel uses `desktop.clearUiItems` when you switch projects, items disappear or a write fails. If cleanup fails, updates pause. Restore access and click **刷新** to retry. Grant each permission separately. Panel queries still work if you decline. Updates stop when the panel closes.
- The panel publishes up to 256 items in batches of up to 32 items and 15 KiB. The metric and chart take priority, then groups and sessions alternate. Local and group totals include all matching sessions, even those beyond the display limit.
- Missing records, truncated lists or incomplete coverage suppress the affected statistics. With incomplete coverage, the panel labels the recorded amount **已统计 Token**. Missing costs appear as `—` in totals and leave the default session menu entry in place. The chart requires complete token counts.

## Time ranges

The dashboard opens at `1h`. Each range ends when the panel opens or you click Refresh. Times are displayed in local time. Filter by node or model and expand a session to see tokens, cache activity, request count, and cost.

| Range | Duration | Trend interval |
| --- | --- | --- |
| `1h` | 1 hour | 10 minutes |
| `5h` | 5 hours | 1 hour |
| `1d` | 24 hours | 3 hours |
| `7d` | 168 hours | 24 hours |

On first open, the panel syncs the selected range per node and defaults to the last hour. It displays cached results on later opens, then syncs additions, updates and deletions. Trends and filters use the records already loaded. Choosing a wider range fetches older history on demand. Refresh advances the end time and syncs again.

If the seven-day sync hits a node read limit, the panel retries the last hour with a fresh cursor. A successful retry updates `1h`. Longer ranges retain available history and mark gaps. The panel preserves any complete seven-day cache. With no records in the selected range, the panel shows `—` for incomplete coverage and `0` for complete coverage.

The device cache stores node, session and entry IDs, timestamps, model information, usage, costs and sync metadata. It excludes conversation content. A successful sync prunes expired records. After a node restart or cursor expiry, the previous complete cache stays available until the replacement is complete. Stripes signal gaps and missing fields appear as `—`.

Returning to the same tab restores the previous end time, filters, range, view and live mode without restarting the history scan. Closing the tab releases this temporary state. On open and live updates, native history yields after four pages per node or one second. A page may check older sessions without returning any matching requests. Manual scans and local index queries yield after 32 pages or four seconds. Time limits are checked after each page. Use **继续加载** to continue the same window. An oversized temporary result may only restore a preview. Use **刷新** to start a new window.

## Current session

Both views use local session titles observed in this tab. Names remain in temporary tab storage and are never shared between nodes. Historical records only provide IDs. For unknown UUIDs the panel shows a timestamp and short identifier. Hover over the label for the full ID.

The context window shows current usage alongside the latest captured request’s prompt cache hit rate. A treemap sizes categories by estimated tokens, with exact estimates in the legend. Enable context analysis and complete a request to see the chart. The extension supplies category totals without individual tool names or conversation turns.

The top card follows the selected session independently of historical filters. WorkrPi supplies window usage, capacity and the compaction threshold. `≈` marks estimates. Local sessions can also show the latest request captured by `rpi-context`. The extension separates system instructions, skills, memory, project instructions, tool descriptions, calls, file reads, other results and conversation text. Tool definitions enter the request chart only when supplied. The separate current catalog estimate requires complete local schemas. Tool schemas, images and other hidden content may cause differences from provider usage. TTFT measures dispatch to the first nonempty text, thinking or tool call delta. End-to-end TPS divides output tokens by the full duration including waiting. Latest snapshots and optional history exclude raw content, headers and credentials.

## Historical context

Select **上下文** (Context) to see one card per provider and model, ordered by request count. The view shares the overview’s time, node and model filters. Switching views reuses historical rows. The context card can separately request a local tool catalog summary.

- Input size includes ordinary input, cache reads and cache writes. Typical input is the median. The cache hit rate divides total cache reads by total input.
- Starting size is the median of the first inputs observed in each session during the selected range. Growth is the median signed change between consecutive requests for the same node, session and model. Missing input fields break a pair.
- The heuristic score combines cache hits (35), starting size (25), growth (20) and stability (20). Expand the scoring rules for thresholds. The score shows `—` for partial coverage, missing input fields, zero total input or fewer than three valid pairs.
- Model cards and expanded sessions show RPM calculated from the first and last recorded request. TPS requires output duration and TTFT requires first-token timing. The native ledger has neither field, so both show `—` instead of an estimated speed.

Each model card also includes **Session input composition**. Expand a session to see a stacked bar for ordinary input, cache reads and cache writes, followed by the timestamp, token parts and change from the previous request. Historical rows use recorded usage only. They never inherit the latest snapshot from the current session.

## Development

Edit `src/usage.html` and run `python3 plugins/token-usage/build_panel.py` with esbuild 0.25.12. Set `ESBUILD` to override its path. Use `--check` to verify the packaged document.
