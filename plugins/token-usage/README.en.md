# Token Usage

[中文](README.md) · English

![The WorkrPi Token Usage dashboard shows daily trends, token breakdown, cache activity, and costs](screenshots/token-overview-en.png)

![An expanded session shows tokens, cache activity, request count, and cost](screenshots/token-session-en.png)

![Usage and sessions for demo / Cedar over the last five hours](screenshots/token-filter-en.png)

Screenshots use demo data.

## Installation

Use a WorkrPi build with `chartColumn` and closable plugin tabs. Open **Settings → Integrations → Resource Catalog → Plugins** and import `token-usage-1.1.3.tar`. Confirm read access to the node list and usage history. Click the column chart icon on the far-left rail to open the dashboard. Hover over the icon to see the plugin name.

Click `×` on the Token Usage tab or choose **Close Current Tab** from the right pane’s **⋯** menu. Click the column chart icon to reopen the tab.

You can also install it with a CLI that supports `chartColumn`.

```sh
rpi-work install token-usage-1.1.3.tar \
  --grant-panel desktop.usageNodes --grant-panel desktop.queryUsage
```

## Time ranges

The dashboard opens at `1h`. Each range ends when the panel opens or you click Refresh. Times are displayed in local time. Filter by node or model and expand a session to see tokens, cache activity, request count, and cost.

| Range | Duration | Trend interval |
| --- | --- | --- |
| `1h` | 1 hour | 10 minutes |
| `5h` | 5 hours | 1 hour |
| `1d` | 24 hours | 3 hours |
| `7d` | 168 hours | 24 hours |

A spinner shows the current node and elapsed time. The panel displays partial totals as each node responds. Refresh keeps the previous results visible until new data arrives. The panel flags gaps in coverage and displays missing fields as `—`.

Switching filters reuses queries for the same node and interval. Trends request only missing or truncated intervals. Stop loading skips subsequent queries and lets the current request finish. When a complete report has no usage, the panel skips queries for intervals within that range.

Refresh clears the cache and requests the node list and selected range again. The cache lasts only as long as the panel instance.
