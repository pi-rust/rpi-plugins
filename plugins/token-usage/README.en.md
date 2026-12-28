# Token Usage

[中文](README.md) · English

![The WorkrPi Token Usage dashboard shows daily trends, token breakdown, cache activity, and costs](screenshots/token-overview-en.png)

![An expanded session shows tokens, cache activity, request count, and cost](screenshots/token-session-en.png)

![Usage and sessions for demo / Cedar over the last five hours](screenshots/token-filter-en.png)

Screenshots use demo data.

## Installation

Token Usage 2.0 requires WorkrPi 0.1.89 or a compatible newer version and the global extension `rpi-context ^0.2.0`. WorkrPi builds with automatic dependency installation reuse a verified compatible extension or install the missing official release when you approve the plugin. On older builds, install the extension globally before importing `token-usage-2.0.0.tar`.

Enable `rpi-context` in each target session. In **本机采集设置** select request history and context analysis independently, then save. Both default to off. The choices take effect next turn for local sessions sharing this agent directory. Disabling capture leaves existing records intact. The TUI and Langfuse clients are optional.

Click `×` on the Token Usage tab or choose **Close Current Tab** from the right pane’s **⋯** menu. Click the column chart icon to reopen the tab. Turn on **实时** to sync on current session completion or context changes. Bursts coalesce. Refresh manually for other background sessions.

You can also install it with a matching CLI.

```sh
rpi-work install token-usage-2.0.0.tar \
  --grant-panel desktop.usageNodes --grant-panel desktop.queryUsageEntries \
  --grant-panel desktop.storage.get --grant-panel desktop.storage.set \
  --grant-panel desktop.storage.delete --grant-panel desktop.observeSession \
  --grant-panel desktop.observeContext --grant-panel desktop.readExtensionSnapshot \
  --grant-panel desktop.readToolDefinitionUsage \
  --grant-panel desktop.readExtensionHistory --grant-panel desktop.setExtensionCollection
```

## Sources

- **本机采集** reads captured requests through a local time index in pages of up to 128 records. The panel prefers this source when available. Changes are read by revision. TPS and TTFT use medians of recorded samples. This view works without an active session.
- **原生历史** uses the native ledger for earlier requests, uncaptured sessions and remote nodes. It can require checks across multiple sessions. Missing timings display as `—`.

Sources are separate. The index records requests at capture time and does not mirror later transcript deletions or backfill earlier timings. Inserts prune history older than 90 days by default.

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

Returning to the same tab restores the previous end time, filters, range, view and live mode without restarting the history scan. Closing the tab releases this temporary state. Each node yields after 32 pages or once a completed page crosses the four-second budget. Use **继续加载** to continue the same window. An oversized temporary result may only restore a preview. Use **刷新** to start a new window.

## Current session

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
