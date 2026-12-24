# Token Usage

[中文](README.md) · English

![The WorkrPi Token Usage dashboard shows daily trends, token breakdown, cache activity, and costs](screenshots/token-overview-en.png)

![An expanded session shows tokens, cache activity, request count, and cost](screenshots/token-session-en.png)

![Usage and sessions for demo / Cedar over the last five hours](screenshots/token-filter-en.png)

Screenshots use demo data.

## Installation

Use a WorkrPi desktop build with incremental usage queries and plugin storage. Connected nodes also need incremental query support. Open **Settings → Integrations → Resource Catalog → Plugins** and import `token-usage-1.5.0.tar`. Allow the plugin to read the node list, usage entries and current session runtime metrics and to read, write and delete its own cache. Click the column chart icon on the far-left rail to open the dashboard. Hover over the icon to see **Token 用量（图标栏）**. The dashboard tab keeps the title **Token 用量**.

Click `×` on the Token Usage tab or choose **Close Current Tab** from the right pane’s **⋯** menu. Click the column chart icon to reopen the tab. Turn on **实时** to sync the current range every 5 seconds with the incremental cursor. A new query is skipped while another sync is running.

You can also install it with a matching CLI.

```sh
rpi-work install token-usage-1.5.0.tar \
  --grant-panel desktop.usageNodes --grant-panel desktop.queryUsageEntries \
  --grant-panel desktop.storage.get --grant-panel desktop.storage.set \
  --grant-panel desktop.storage.delete --grant-panel desktop.observeSession
```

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

## Context

Select **上下文** (Context) to see one card per provider and model, ordered by request count. The view shares the overview’s time, node and model filters. Switching views runs no additional queries.

- Input size includes ordinary input, cache reads and cache writes. Typical input is the median. The cache hit rate divides total cache reads by total input.
- Starting size is the median of the first inputs observed in each session during the selected range. Growth is the median signed change between consecutive requests for the same node, session and model. Missing input fields break a pair.
- The heuristic score combines cache hits (35), starting size (25), growth (20) and stability (20). Expand the scoring rules for thresholds. The score shows `—` for partial coverage, missing input fields, zero total input or fewer than three valid pairs.
- Model cards and expanded sessions show RPM calculated from the first and last recorded request. TPS requires output duration and TTFT requires first-token timing. The current node API has neither field, so both show `—` instead of an estimated speed.

Each model card also includes **Session input composition**. Expand a session to see a stacked bar for ordinary input, cache reads and cache writes, followed by the timestamp, token parts and change from the previous request. The view uses usage records only. The API does not expose model context limits, prompt text or content categories such as system prompts and tool results, so those categories are not inferred.
