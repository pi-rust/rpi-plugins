# 定时任务插件的 WorkrPi 宿主接入

`job-scheduler` 0.2.4 预览版在 WorkrPi 0.1.72 开发构建上使用 `sidebar.tabs`。当前宿主已提供 `node.jobs.*`，面板运行所需的宿主修复将在 WorkrPi 0.1.81 或更新版本中提供。点击左侧时钟打开独立的任务栏，会话和右侧页签的选择保持不变。0.2.3 继续使用右侧 `inspector.tabs`。插件面板使用 WorkrPi Component Bundle 的 `MessageChannel` 协议。实际新建、编辑、暂停、恢复、试跑、删除及查看运行结果还需要本机节点接入 `node.jobs.*`。正式发行的最低版本以完成下列宿主接入和桌面验收的版本为准。

## 已核对的宿主版本

- 2026-12-15 再用 0.1.59 开发构建的隔离 LocalWorkspace 复测。对照操作 `node.sharing.read` 成功，以下六个调度操作均返回 `unsupported by node components`。同级工作区基准为 `6e5dd61c`，有本地变更，Rust 源码中未检出 `node.jobs.` 的实现。原生 WebKit 挂载时收到面板首次请求，未运行定时任务。

- 2026-12-14 在 macOS arm64 复核本机 WorkrPi 0.1.59 开发源码。用桌面原生 panel_mac.m 和 panel_bridge.js 挂载 0.2.2，握手成功并收到一次初始调用。另用同构建的 work-client 创建隔离 LocalWorkspace，注册临时项目和宿主 HTTP 组件，`node.sharing.read` 成功，六项 `node.jobs.*` 分别返回 `unsupported by node components`。在宿主源码中也没有找到这六项的提供方。未执行后台任务，仍维持界面预览。该结论只针对本次本地构建与组件集。

- 验证 0.2.0 时，本地 `main` 的 `7144cc7` 已合并 `47d5d2f` 的交互面板实现，桌面源码仍声明 `0.1.37`，低于当前 TAR 的最低版本要求。临时地将测试包最低版本设为 `0.1.37` 后，解析器识别了侧栏入口和面板，真实注册器拒绝无授权的导入，并在六项授权均确认后保存和重新加载了面板。macOS 的原生 WebKit 桥通过了请求往返、握手超时和插件面板首个 `list-jobs` 请求的验证。
- 远端 `main` 与 `v0.1.38` 标签指向 `f947218`。该提交的真实归档解析器拒绝 0.2.0 预览 TAR 的 `panels/` 内容。
- 用 `7144cc7` 启动隔离的真实本机节点并注册演示项目。`node.sharing.read` 调用成功，下表六项 `node.jobs.*` 调用均返回 `unsupported by node components`。后台任务的桌面端到端验收待节点接入后执行。

## 宿主工作项

1. **发布包含交互面板和最左侧图标栏挂载点的宿主。** 保留 `47d5d2f` 已有的归档授权和隔离挂载。该实现支持 macOS。其他平台需要交互面板渲染和消息桥。发布插件前，把最低版本改为实际包含交互桥与调度能力、并完成桌面验收的 WorkrPi 版本。
2. **通过可信上下文绑定项目。** 交互桥当前只把能力名和参数传给节点。增加从已校验的 `Surface` 提取本机节点和项目 ID 的路径，并随内部调用上下文传给调度能力。节点再次校验项目仍已注册。请求参数不含项目 ID、根路径或调用者信息。项目切换、文档重载、插件停用时沿用交互桥的挂载撤销规则。
3. **注册任务能力。** 在本机节点的组件宿主注册下表能力，并给 `job-scheduler` 的面板提供已授权的调用路径。`localOnly` 由桌面和节点同时执行。节点按当前项目解析存储、工作目录及 RPI 执行上下文。浏览读取配置时无需模型。Agent 提示词运行使用该项目可用的模型和现有工具权限。
4. **把调度生命周期接进节点。** 复用 `crates/rpi-cron` 的规则解析、任务执行和状态持久化，由本机节点持有唯一的调度实例。项目已注册且节点就绪时按计划运行，保存、暂停、恢复和删除后及时重算计划。关闭面板后节点继续调度，节点退出时完成运行清理，重启时从持久化数据恢复。现有内核启动时只加载一次配置，宿主接入需补热更新。若沿用现有 CLI 配置与状态目录，CLI 进程和节点须共用独占锁，避免同一计划执行两次。
5. **验收桌面主题同步。** 0.2.3 消费交互桥发送的当前色板及明暗模式。旧宿主提供不了主题消息时，面板按 WebKit 的 `prefers-color-scheme` 选择默认配色。桌面验收时，在系统保持浅色的情况下将 WorkrPi 强制切到深色，再切换一套自定义主题，确认已打开的面板随之更新并保留表单内容。
6. **跑桌面验收并补发截图。** 用兼容桌面导入 TAR，完成当前清单的截图配方，再走稳定发行。原 `0.1.0` 图展示的是说明页和终端流程。

## 面板能力契约

响应通过现有桥返回 `value`，失败返回用户可读的 `error`。声明和调用名对应 [component.json](panels/component.json)。每次参数最多 16 KiB，响应最多 64 KiB。列表适当分页，输出裁到有效 UTF-8 并标记截断。

| 能力 | 参数 `arguments` | 成功的 `value` |
| --- | --- | --- |
| `node.jobs.list` | `{ cursor? }` | `{ revision, jobs: JobSummary[], nextCursor: string \| null }` |
| `node.jobs.get` | `{ id }` | `{ revision, job: Job, nextAt: string \| null, lastRun: Run \| null }` |
| `node.jobs.create` | `{ id?, revision, requestId, title, schedule, action }` | `{ id, revision }` |
| `node.jobs.enable` | `{ id, revision, requestId, enabled }` | `{ id, revision }` |
| `node.jobs.run` | `{ id, revision, requestId }` | `{ id, runId }` |
| `node.jobs.delete` | `{ id, revision, requestId }` | `{ id, revision }` |

- `revision` 是项目配置的不透明字符串。读配置与其版本须一致。写入前校验版本，在同一事务中持久化并更新版本。调度运行状态单独写入，运行完成不增加配置版本。版本冲突时明确提示刷新。列表页使用绑定到版本的游标，建议每页最多 40 项。
- `requestId` 是面板为每次写操作生成的 32 位十六进制字符串。对同一项目和 ID 的相同请求返回原结果，重复 ID 对应不同操作或参数时报冲突。尤其要保证重复试跑请求只产生一个运行。面板超时后要求用户刷新核对结果。
- `JobSummary` 提供 `{ id, title, enabled, schedule, nextAt }`。`Job` 提供 `{ id, title, enabled, schedule, action }`。`id` 是稳定的任务标识，支持现有的 ASCII 字母、数字、下划线和连字符，不区分大小写判定重复。创建时由宿主分配 ID 并默认启用，更新针对原 ID。`title` 取去首尾空白后的 1–120 个字符。既有配置没有标题时回退到 ID。保存标题的方式需保留已部署 CLI 的配置兼容性，例如使用单独的节点任务元数据。
- `schedule` 是 `{ type: "every", seconds }`、`{ type: "at", time }` 或 `{ type: "cron", expression, offset }`。`seconds` 为正的 `u32`，`time` 为 RFC 3339 绝对时间，Cron 使用五段表达式及 `±HH:MM` 固定 UTC 偏移。`nextAt` 为 RFC 3339，已暂停或单次任务已完成时为 `null`。当触发规则更新时，按新规则重算并注意已消耗的单次触发记录。
- `action` 是 `{ type: "prompt", text }` 或 `{ type: "command", argv }`。可选 `cwd` 是已存在的绝对工作目录。命令任务留空时使用当前项目目录，填写后使用指定目录。Agent 任务留空时每次创建一次性临时工作目录，运行结束后删除临时会话、项目登记和目录，避免影响当前会话；填写 `cwd` 时使用该目录并在结束后删除临时会话。参数数组保留空参数、空格及参数边界。编辑名称、计划或同类型任务内容时保留原配置里的 `enabled`、`catchUp`、`timeoutSeconds` 及已有的提示词 `tools`、`model`。已导入任务如超出桥的传输限制，节点给出明确错误。
- `Run` 提供 `{ id, status, startedAt?, finishedAt?, exitCode?, stdout?, stderr?, error?, outputTruncated? }`。支持 `queued`、`running`、`succeeded`、`failed`、`timed_out`、`cancelled`、`interrupted`。`run` 接受后立即返回，并在 `get` 中可见排队或运行状态。暂停只影响定时触发，已暂停任务仍可手动试跑。单次试跑不消耗自动触发时间。同一任务已有排队或运行时禁止重复执行，运行中删除返回可读冲突。

## 另一会话可以直接验证

- 开箱流程走「设置 → 集成 → 资源目录 → 插件 → 导入 TAR」，授权后选择本机项目。点击最左侧的时钟图标，页面应为空列表并可新建，无需初始化配置或启动进程。
- 在页面创建命令任务，分别验证自动触发、立即运行、暂停、恢复、修改计划及删除。创建 Agent 提示词任务，验证节点选用已配置的模型，未配置时运行结果给出可读错误。
- 切换两个本机项目验证数据隔离，确认远程项目和撤权后的面板无法读写本机任务。并发修改时旧版本提交应得到冲突，重复的 `run` 请求应共用同一运行 ID。
- 关闭面板后观察自动运行。重启节点，确认任务、暂停状态和最近一次运行仍然可见，已触发的单次任务没有重跑。
