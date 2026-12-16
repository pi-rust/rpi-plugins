# Token Usage

[中文](README.md) · English

![The WorkrPi Token Usage dashboard shows daily trends, token breakdown, cache activity, and costs](screenshots/token-overview-en.png)

![An expanded session shows tokens, cache activity, request count, and cost](screenshots/token-session-en.png)

![Usage and sessions for demo / Cedar over the last five hours](screenshots/token-filter-en.png)

Screenshots use demo data.

## Installation

Use a WorkrPi desktop build with incremental usage queries and plugin storage. Connected nodes also need incremental query support. Open **Settings → Integrations → Resource Catalog → Plugins** and import `token-usage-1.2.1.tar`. Allow the plugin to read the node list and usage entries and to read, write and delete its own cache. Click the column chart icon on the far-left rail to open the dashboard. Hover over the icon to see **Token 用量（图标栏）**. The dashboard tab keeps the title **Token 用量**.

Click `×` on the Token Usage tab or choose **Close Current Tab** from the right pane’s **⋯** menu. Click the column chart icon to reopen the tab.

You can also install it with a matching CLI.

```sh
rpi-work install token-usage-1.2.1.tar \
  --grant-panel desktop.usageNodes --grant-panel desktop.queryUsageEntries \
  --grant-panel desktop.storage.get --grant-panel desktop.storage.set \
  --grant-panel desktop.storage.delete
```

## Time ranges

The dashboard opens at `1h`. Each range ends when the panel opens or you click Refresh. Times are displayed in local time. Filter by node or model and expand a session to see tokens, cache activity, request count, and cost.

| Range | Duration | Trend interval |
| --- | --- | --- |
| `1h` | 1 hour | 10 minutes |
| `5h` | 5 hours | 1 hour |
| `1d` | 24 hours | 3 hours |
| `7d` | 168 hours | 24 hours |

On first open, the panel reads seven days of usage per node and displays partial totals as data arrives. On subsequent opens it displays cached results while syncing additions, updates and deletions. Trends and filters use the records in memory. Refresh advances the end time and syncs again.

The device cache stores node, session and entry IDs, timestamps, model information, usage, costs and sync metadata. It excludes conversation content. A successful sync prunes expired records. After a node restart or cursor expiry, the previous complete cache stays available until the replacement is complete. Stripes signal gaps and missing fields appear as `—`.
