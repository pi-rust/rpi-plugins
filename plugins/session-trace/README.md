# 会话调用链

中文 · [English](README.en.md)

打开已有 WorkrPi 会话，点击输入框下方的分支图标。悬停时会显示「调用链」。在「历史」里可以按轮次查看原生消息、模型请求和工具结果，并向前分页。「Langfuse」读取当前会话的 Trace。选中一条 Trace 后，可以展开任意深度的 Observation，查看子 Agent、并行调用、真实耗时、首段等待、状态、输入输出和已记录的用量与费用。调用链和节点均支持分页，节点详情按需读取。长内容以带截断提示的预览显示。

## 从对话定位

- 右键点击用户或助手消息的正文，选择「调用链」打开历史，或选择「定位消息」按稳定行标识选中用户输入或模型请求。
- 右键点击工具卡片标题，选择「工具详情」按调用 ID 和工具名定位，显示点击时的状态、参数与返回预览。可跳到发起请求或本轮摘要。
- 回合结束后，右键点击该回合的消息正文，选择「执行摘要」，可看到点击时宿主提供的调用、失败和文件数量。历史按用户输入分组，另列已加载的模型请求、工具结果和有 Token 记录的请求数。未返回的工具标为未知。历史分组与宿主统计范围可能不同。

定位操作会重新打开面板，并使用单独授权的 `desktop.takeUiAction` 领取一次点击目标。未授权仍可手动打开历史。没有稳定标识、目标不唯一或当前页未包含记录时，请加载更早的记录或手动选择。历史与 Langfuse 读取分别授权。点击定位不会请求 Langfuse、读取项目文件、写入草稿或执行工具。

## 接入 Langfuse Cloud 或自托管 v4

远程 WorkrPi 节点需要 0.1.52 或兼容版本。

在**持有会话的 WorkrPi 节点**的数据目录里创建 `langfuse-read.json`。数据目录可通过 `RPI_WORK_DATA_DIR` 指定。默认路径在 macOS 为 `~/Library/Application Support/rpi-work/node`，Linux 为 `${XDG_DATA_HOME:-$HOME/.local/share}/rpi-work/node`，Windows 通常为 `%LOCALAPPDATA%\rpi-work\node`。

```json
{
  "baseUrl": "https://cloud.langfuse.com",
  "publicKey": "<Langfuse 项目的 Public Key>",
  "secretKey": "<Langfuse 项目的 Secret Key>"
}
```

按实际 Langfuse 数据区域或自托管服务填写 `baseUrl`，使用实例地址即可，例如 `https://us.cloud.langfuse.com`。请求使用 HTTPS，本机测试可用回环 HTTP。将此文件的读取权限限制在运行节点的用户账户内。面板读取时会重新加载配置，密钥由节点用于 Langfuse API 认证。

默认按当前 WorkrPi 会话 ID 匹配 Langfuse 的 `sessionId`。使用 `rpi-langfuse` 的会话会沿用原生会话 ID。已有 Trace 用了另一套会话 ID 时，可以在节点配置里加上 `sessionIds` 映射。

```json
{
  "baseUrl": "https://langfuse.example.com",
  "publicKey": "<Public Key>",
  "secretKey": "<Secret Key>",
  "sessionIds": {
    "<WorkrPi 会话 ID>": "<已有的 Langfuse sessionId>"
  }
}
```

节点先按会话查找 Langfuse 的逻辑根 Observation，再按已验证的 Trace ID 读取所有节点。同一条 Trace 中使用不同会话 ID 的子 Agent 节点也会显示。Trace 需要在相应会话下记录逻辑根。此插件读取已写入 Langfuse 的数据，采集由 `rpi-langfuse` 或已有 OpenTelemetry 导出器完成。Langfuse 自托管 v3 需要升级至支持 Observation v2 的版本后使用远程视图。 [Langfuse Public API](https://langfuse.com/docs/api-and-data-platform/features/public-api)

## 安装

插件 0.2.3 需要 WorkrPi `>=0.1.96, <0.2.0`。旧版桌面端可继续使用 [插件 0.2.0](https://github.com/pi-rust/rpi-plugins/releases/tag/session-trace-v0.2.0)，入口位于输入框工具栏。

在「设置 → 集成 → 资源目录 → 插件」导入，核对会话历史、Langfuse 读取和点击定位权限。也可以在插件包所在目录用 CLI 导入。

```sh
rpi-work install ./session-trace-0.2.3.tar \
  --grant-panel desktop.takeUiAction \
  --grant-panel desktop.readSessionTrace \
  --grant-panel desktop.readLangfuseTrace
```

## 离线验证

在仓库根目录运行 `node tests/session-trace/targets.cjs "$RPI_WORK/apps/work-desktop/src/plugins/panel_bridge.js"`。可加 `BROWSER=webkit`。测试通过宿主沙箱桥使用模拟数据，同时检查 Agent Flow 会话入口，无需 Langfuse 账号。
