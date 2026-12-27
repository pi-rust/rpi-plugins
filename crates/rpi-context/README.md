# rpi-context

供 rpi 原生会话使用的只读采集扩展。Token 用量插件通过 `dependencies` 声明版本范围，通过 `resources` 随包提供预编译库。也可以独立加载该扩展。它不注册模型工具、不修改提示词、不自行联网。

## 生命周期和计量

- 按 SDK 注册实例隔离状态。`BeforeAgentStart` 获取会话标识和转换后的系统提示词计数，`BeforeProviderRequest` 统计实际请求消息并开始计时。
- `MessageUpdate` 只记录首次非空文本、思考或工具调用增量。`AfterProviderResponse` 和 `MessageEnd` 只结算一次，`AgentSettled` 丢弃未结算请求。缺少会话标识时不写文件，缺少用量或计时时对应字段为 `null`。
- 输入用量等于供应商报告的 `input + cacheRead + cacheWrite`。`outputTps` 为输出 Token 除以从请求回调到终止回调的秒数。`ttftMs` 为到首个有效增量的毫秒数，包含本地处理和网络开销。
- `estimatedTokens` 对每个可见文本块按每 4 个 ASCII 字符约 1 Token、其他字符每个约 1 Token 粗估。`read` 和 `read_file` 的返回文本归为文件读取，其他工具结果另计。工具调用计名称与参数。技能、记忆和项目指令优先独立计量，同一段文字只归入一个类别。图片、推理块等未计入分类，见 `skippedBlocks`。超过 16 MiB 的单个事件不解析。

## 分类依据

- `skills` 统计系统提示词中的 `<available_skills>`、用户消息开头的 `<skill name="…" location="…">` 正文和已配对的 `SKILL.md` 读取结果。调用后的附加用户指令仍计入用户消息。
- `memory` 统计 `[OptChat memory]` 提示行、`MEMORY.md` 读取结果和有 OptChat 标记且参数匹配的 `zoom` / `search` 返回内容。只计算进入当前请求的部分。通过调用 ID 和工具名关联结果，未确认来源的搜索结果保留在其他工具结果中。
- `project` 统计 `<project_context>`。`toolDescriptions` 统计系统提示词 `Available tools` 中的简短清单。`toolDefinitions` 需要请求事件提供完整的 `tools` 数组，缺失时为 `null`，空数组才计零。模型生成的调用参数单独计入 `toolCalls`。来源标记用于估算，不构成身份验证。

## 快照

每个会话仅保留一份最近结算的摘要，写入临时文件后原子替换。路径为 `$RPI_CODING_AGENT_DIR/extension-snapshots-v1/<扩展名摘要>/<会话 ID 摘要>.json`。默认根目录为 `~/.rpi/agent`，摘要为 UTF-8 标识的 SHA-256 小写十六进制。清理时删除对应摘要文件即可。扩展停用后不再更新，界面显示采集时间。

请求回调可包含完整消息、凭据等敏感数据。扩展只导出固定的计量字段、模型和供应商标识、时间与失败标记。只应向可信插件授权读取快照。没有旧请求回填或远程节点读取。

## 本地验证

在仓库根目录运行。下例为 macOS，其他平台改用对应动态库后缀。测试使用临时目录、隔离配置和仅监听本机的模拟模型。

```sh
cargo test --locked -p rpi-context
cargo build --release --locked -p rpi-context
python3 tests/token-usage/native.py target/release/librpi_context.dylib --rpc
```
