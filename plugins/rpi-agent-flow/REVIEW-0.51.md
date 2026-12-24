# 0.51.0 项目协作差距与回归记录

截至 2026-12-16，本次查询取得的 Orca 最新提交为 [63278f94](https://github.com/stablyai/orca/tree/63278f94de303fb6de5d62b208251ccac1d4ee96)。用完整 Git 树的对象编号核对了 10 个源码文件和 3 个文档文件。下文分别标明代码与指南能证实的行为。没有启动 Orca 客户端、连接云账号或实测其重启恢复。

本地对照 WorkrPi `fa7cc90f` 隔离副本、扩展工作区 `2122bf5` 和 0.50.0 增强包。优先处理会改变执行成员、丢掉用户选项或导致归档失真的问题。保留 `rpi-agent-flow`、`agent_flow` 和 `FLOW/1`，不增加权限、常驻进程或宿主改动。

## 已修复

| 优先级与复现 | 0.51.0 行为及证据 |
|---|---|
| P1　首阶段三份报告完成，人工复盘后再加入一条里程碑。旧包仍显示 100% 已交付和零项需核对，归档只检查计划中已有的链接 | [项目判定](src/project-model.js) 用同来源的首阶段编号、正文指纹和启动标记识别向导项目。工作区、规划、收件箱和周报提示首个漏项，已交付记录仍保留，负责人跟进和需核对计入该项。出现缺口时暂停检查并禁止新归档，提交前再次读取。[跨页回归](tests/kickoff.cjs) 覆盖打开归档预览后另一个窗口推进阶段的情况。 |
| P1　手动关联当前批次或恢复待办时，旧代码按编号和正文重建记录，丢失指定流程、团队、知识、优先级和截止时间 | [增强版队列处理](src/knowledge-dispatch.js) 保留原字段并移除待确认标记。关联批次保留已执行流程，恢复待办清除本次执行记录，保留计划模板。两条路径都需要人工确认。[回归](tests/queue.cjs) 核对恢复后的完整对象及启动次数。 |
| P1　重开向导会检查团队，普通执行页和自动协作建议却可能回到发起人或另选团队 | [执行页](src/workflow.html)、[启动校验](src/kickoff-model.js) 和[建议列表](src/automation.js) 共用首阶段名单。首阶段在工作流核对，预览和启动复查项目、来源、长期目标、队列和顺序。当前批次团队回执缺失或冲突时停止认定交付。检查失败不自动派发。 |
| P2　补阶段需要从多个来源重新选待办并手工寻找前置 | 在[计划编辑器](src/portfolio.js)点「关联阶段 N」，把原任务加到草稿并预选上一阶段。可修改依赖或取消。保存前重查队列和阶段。保留手选项目的范围，未自动扩展计划，也未重写已有归档。 |

## 仍有的产品差距

| 优先级 | Orca 证据 | 当前边界与下一步 |
|---|---|---|
| P1　身份与持续对话 | [Bot 指南](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/docs/site/content/docs/bots/index.mdx#L23-L60) 描述 Home Chat、忙时跟进或排队，以及部分本地会话跨重启运行。[上下文实现](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/src/main/bots/bot-turn-context.ts#L93-L137) 记录规则和记忆版本 | 本项目按 Bot、专题和工具范围复用本机对话，职责随用户确认的草稿进入。Worker 另有会话和工作树。工作流明确展示实际模型、工具和任务。`data/project_session.rs` 的 `ProjectSession` 和资源验证限制请求字段。需要宿主提供可审阅的会话资源绑定、排队与恢复状态，才能承诺每轮持续应用职责。 |
| P1　主动协作与定时运行 | [群组交接](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/src/main/bots/bot-group-mention-handoffs.ts#L74-L125) 检查成员会话、停止序号、已发消息及重放。[自动化](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/src/main/bots/bot-group-automation-run.ts#L34-L69) 复核成员和暂停状态 | 本地交接由接收人确认入队，Mess 支持受限问答。当前 Rust 宿主未检出 `node.scheduler.*` 提供方，[调度插件记录](../job-scheduler/HOST_INTEGRATION.md) 的旧节点探测也未通过。现有检查只在授权页面可见时运行。后台需通用调度、暂停和撤销能力，插件保留次数、去重和人工接管规则。 |
| P1　转派与待处理 | [转派菜单](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/src/renderer/src/components/bots/items/BotItemAssigneeMenu.tsx#L46-L78) 处理归属与跟随，[指南](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/docs/site/content/docs/bots/index.mdx#L70-L78) 描述保留评论和状态。[Needs you](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/src/renderer/src/components/bots/BotNeedsYouSection.tsx#L1-L4) 优先展示审批 | 负责人跟进能定位原生审批、答复和依赖。跨来源交接形成独立待办。下一步可在插件内补双向转派历史与原任务归属显示。跨记录更新还需要条件写入或事务，当前不自动改派。 |
| P2　记忆与目标 | [记忆整理](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/src/main/bots/bot-memory-tidy-up-runner.ts#L104-L146) 结合定时、空闲和唤醒状态 | OptChat 主动选摘、人工审核、显式引用及过期检查已有闭环。后续优先展示引用版本变化与撤回影响。夜间整理依赖通用调度和会话授权。保持私有记忆隔离。 |
| P2　工作区与连接器 | [项目上下文](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/src/main/bots/bot-project-session-context.ts#L217-L273)、[连接器指南](https://github.com/stablyai/orca/blob/63278f94de303fb6de5d62b208251ccac1d4ee96/docs/site/content/docs/bots/connectors.mdx#L24-L45) 和[在线安全说明](https://orca.dev/docs/bots/security) 描述项目绑定、外部授权和服务边界 | 单一左栏入口保留。`UiAction::OpenPanel` 解析到 `InspectorTabs`，当前面板桥未暴露直接切页或会话移交动作。仍需用户打开目标标签，通用需求见[导航提案](HOST_INTEGRATION.md)。外部通信沿用已授权的宿主和连接器。 |

## 扩展复用与验证范围

- 本地加载夹具验证 OptChat 0.1.5 的 `search` 和 `zoom`，以及 `agent_flow` 的并行与依赖。临时构建 `rpi-workflow` 0.1.1 验证模板导出、检查、预览及状态，临时 `rpi-mess` 0.1.5 服务验证 A2A、去重、预算、循环保护和撤销。没有向真实团队发送消息。
- 全局目录可见的最高文件版本为 goal 0.2.7、orchestrator 0.1.17、subagents 0.1.19。对照源码分别是 0.2.8、0.1.21、0.1.21。文件存在不能证明项目会话已加载。它们分别服务会话目标、子进程任务图和 `IndependentRun` 内存子会话，不提供已授权的桌面后台调度。保留现有工作树及原生审批路径。
- Rust 插件 5 项、工作流 13 项、桌面筛选 34 项通过。桌面默认跳过 9 项，另跑 7 项本机回环和 1 项临时 Mess。隔离 GPUI 验证单一入口、8/9/9/10 标签组合和普通会话草稿。Chromium 运行十个面板，离屏 WKWebView 在 310 与 950 像素核对工作流、规划和收件箱。模拟数据不含用户会话。系统未授权辅助功能及录屏，未做真实窗口逐步点击验收。
- 只有 Bots、工作流、工作区、规划、收件箱五个面板变化。收件箱复用现有静态脚本压缩，五份压缩脚本验证逐字节还原。最大面板 64,838 字节。三个旧变体字节不变，逐一省略 16 项权限均被安装器拒绝。
- 仍无跨窗口原子事务。不能从已丢失的旧字段推断团队，也不能把历史参与当成个人贡献。项目依赖只作提示，交付与最终验收分开。检查和归档都以读取时的证据为准。
