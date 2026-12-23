# rpidive 控制面板

`rpidive` 是一个项目作用域的 WorkrPi 通用控制面板。它提供侧栏入口和检查器 WebView，用于查看当前节点提供的 Provider、节点状态、临时会话和观察结果。

## 当前范围

- Provider 列表由节点能力 `node.rpidive.providers.list` 提供，插件不内置 Provider 名称。
- 状态由 `node.rpidive.status` 提供。
- 会话使用 `node.rpidive.session.create` 和 `node.rpidive.session.stop`。
- 面板使用 `node.rpidive.observe` 查看结果，使用 `node.rpidive.events.subscribe` 请求事件订阅。
- 操作预览使用 `node.rpidive.act`，始终发送 `dryRun: true`。
- 所有组件动作均声明 `localOnly: true`。

面板不会硬编码具体产品或 Provider。节点未提供能力时，面板会把宿主返回的错误显示在状态区，方便检查节点连接和授权。

## Provider 适配

Provider 适配配置放在插件项目的 `providers/` 目录。当前提供 DeskDive 的 MCP 工具映射示例，见 `providers/deskdive.json`。节点只实现通用 MCP Provider，不写死 DeskDive、Freefall 或其他产品名称。

启用本机 DeskDive 时，在启动 WorkrPi 前配置以下环境变量，Provider 的命令和工具映射以 `providers/deskdive.json` 为准：

```text
RPI_RPIDIVE_PROVIDER_ID=deskdive
RPI_RPIDIVE_PROVIDER_NAME=DeskDive
RPI_RPIDIVE_PROVIDER_COMMAND=deskdive
RPI_RPIDIVE_CREATE_TOOL=session_resume
RPI_RPIDIVE_STATUS_TOOL=session_status
RPI_RPIDIVE_OBSERVE_TOOL=desktop_observe
RPI_RPIDIVE_ACT_TOOL=desktop_act
RPI_RPIDIVE_STOP_TOOL=session_stop
```

其他后端只需要提供同样的 MCP 工具映射，不需要修改 GUI 面板或 WorkrPi 宿主。

## 安全默认值

面板默认只提供 dry-run 观察和操作预览。目标与参数由当前节点的 Provider 定义，发送前应核对返回内容和项目范围。
