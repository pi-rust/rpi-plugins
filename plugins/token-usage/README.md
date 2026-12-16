# Token 用量

中文 · [English](README.en.md)

![WorkrPi 的 Token 用量总览显示每日趋势、Token 构成、缓存和费用](screenshots/token-overview.png)

![展开一条会话，查看 Token、缓存、请求数和费用明细](screenshots/token-session.png)

![最近 5 小时内 demo / Cedar 的用量和会话](screenshots/token-filter.png)

以上截图使用演示数据。

## 安装

需要支持增量用量查询和插件存储的 WorkrPi 桌面端及支持增量查询的节点。通过「设置 → 集成 → 资源目录 → 插件」导入 `token-usage-1.2.1.tar`，确认读取节点、增量用量以及读写和删除插件缓存的权限。点击窗口最左侧图标栏中的柱状图图标即可打开面板。悬停时会显示「Token 用量（图标栏）」。

点击「Token 用量」标签上的 `×` 关闭标签，也可以在右栏「⋯」菜单中选择「关闭当前标签」。点击左侧柱状图图标即可重新打开。

也可以使用与桌面版本匹配的 CLI 安装。

```sh
rpi-work install token-usage-1.2.1.tar \
  --grant-panel desktop.usageNodes --grant-panel desktop.queryUsageEntries \
  --grant-panel desktop.storage.get --grant-panel desktop.storage.set \
  --grant-panel desktop.storage.delete
```

## 统计范围

打开面板时默认查看 `1h`。所有时段以打开面板或点击「刷新」的时刻为截止时间，按本地时间显示。可以按节点和模型筛选，展开会话查看 Token、缓存、请求和费用。

| 时间范围 | 统计时长 | 趋势柱宽 |
| --- | --- | --- |
| `1h` | 1 小时 | 10 分钟 |
| `5h` | 5 小时 | 1 小时 |
| `1d` | 24 小时 | 3 小时 |
| `7d` | 168 小时 | 24 小时 |

首次打开时，面板按节点同步近七天的记录，先显示可用的部分统计。重新打开时先显示本机缓存，再用游标同步新增、修改和删除的记录。趋势自动计算，切换时间、节点或模型时直接使用已加载的数据。点击「刷新」可更新截止时间并重新同步。

插件仅缓存节点标识、会话及记录 ID、时间、模型、用量、费用和同步所需信息，不保存对话正文。成功同步时清理过期数据。节点重启或游标过期后重新读取，未完成或有缺口的结果不会覆盖上次完整缓存。斜纹表示覆盖不完整，缺失字段显示 `—`。
