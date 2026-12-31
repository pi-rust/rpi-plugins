# rpi-agent-flow

中文 · [English](README.en.md)

在 WorkrPi 中把一个目标拆成多个任务，让独立 Agent 并行检查项目，再由后续任务汇总报告。可以先审阅计划，也可以手动设置分工和依赖。

![并行任务的交付与时间线](screenshots/timeline.png)

## 会话入口 · 0.2.53

当前基础和增强构建都要求 WorkrPi `>=0.1.94, <0.2.0`。单独授权 `desktop.takeUiAction` 后，以下操作会重新打开「任务与记录」，领取一次点击目标。先保存未完成的面板编辑。未授权时仍可手动打开面板。历史由 `desktop.readSessionTrace` 读取，会话活动来自 `desktop.observeSession`。

- **子任务树** 按工具名与调用 ID 定位。`agent_flow` 回执展开依赖关系、分工状态和报告。其他委派工具显示已记录的参数与结果预览。
- **核对目标** 在目标通知下打开本会话已记录的目标工具回执。通知行没有可关联的目标 ID，当前目标状态以原通知为准。
- **审阅计划** 显示所选计划调用的参数及结果。调用成功、`plan` 是完整文本并符合大小限制时，可点「载入只读复核编排」。只更新面板里的本地编排，已有改动需确认覆盖。另行点击写入草稿并发送后才会请求执行。

缺少目标时可加载更早记录。点击「全部记录」返回普通列表。定位不会写入或发送草稿、执行工具或访问项目文件。基础和增强版共用 `src/flow.html` 和 `panel_script.py` 的静态脚本压缩。在仓库根目录运行 `node tests/session-trace/targets.cjs "$RPI_WORK/apps/work-desktop/src/plugins/panel_bridge.js"`，末尾可加增强版解包目录。可用 `BROWSER=webkit` 切换测试浏览器。

## 项目 Bots · 本地开发版

**完整版 0.55.1 · 本地开发**　打开「Bot 收件箱 → 团队求助与回传」检查公开提问，选择成员协助，再把核对过的答复带回原 Worker。成员会话支持按计划执行只读团队任务、取消和查询原回执。包内附原生 `agent_flow` 扩展，保留独立 Git 工作树、Mess 和原生审批。需支持完整接口的增强宿主。详见[操作和构建说明](REVIEW-0.55.md)。

**增强预览 0.52.1** 选中项目，点窗口最左侧的分支图标「Bot 协作中心」。普通会话侧栏默认不显示 Bot 快捷行。其他功能可以从右栏项目面板页签进入。需要旧入口时，在「设置 → 集成 → 插件管理 → rpi-agent-flow → Bot 导航」打开「在会话侧栏显示 Bot 快捷入口并启用独立巡检标签」。详见[导航与团队调度](PREVIEW.md#导航与团队调度)。

**首次启动项目**　打开「Bot 工作流 → 编排 → 项目启动向导」。选软件研发、产品迭代、代码审查或内容运营，写下目标与验收条件，选择或新建三位成员。确认保存后直接检查首阶段的执行预览。点击「请求原生确认并启动」前不会派发。已有项目计划请到「Bot 规划 → 项目总览」维护。详见[项目启动向导](PREVIEW.md#项目启动向导)。

**后续阶段**　向导项目复盘后新增里程碑，若提示「计划待补齐」，打开「Bot 规划 → 项目总览 → 编辑目标与依赖」，点「关联阶段 2」，核对前置并保存。已交付的阶段保留，补齐前暂停归档。详见[阶段关联与恢复](PREVIEW.md#阶段关联与恢复)和[与 Orca 的差距及验证记录](REVIEW-0.51.md)。

**任务转派**　打开「Bot 收件箱 → 新建协作 → 转派原任务」，选择原待办和一位接管成员。接管后原待办锁定，接管成员可另外起草协助请求，或在派发之前退回。公开报告齐全后由接管成员核对并回传摘要，再由来源成员确认。项目计划保留原任务关联。详见[任务转派与交付](PREVIEW.md#任务转派与交付)和[0.52.0 评审](REVIEW-0.52.md)。

打开「Bot 工作台 → 团队」，选择组队场景和发起人，输入任务关键词。点「核对团队运行」比较当前占用、历史参与和未知记录，展开「成员能力矩阵」检查工具与技能偏好。点「按场景组队」核对推荐名单和空缺，保存后仍需单独确认派发。「Bot 工作区 → 团队」可查看共享成员及未完成交接。详见[组织关系与场景组队](PREVIEW.md#组织关系与场景组队)。

在「协作中心 → 需处理」查看项目首页。点「项目顺序」追查前置与下游任务，展开「负责人待办」按成员处理审批、阻塞和交接。点「待交接」查看双方和答复路径，点成员查看分工、来源批次和已选知识。详见[项目首页与任务流转](PREVIEW.md#项目首页与任务流转)。

打开「Bot 规划 → 项目总览」，点「编辑目标与依赖」。选择多个对话的待办或里程碑，勾选前置交付并保存。总览显示各批次进度、待核对风险、团队工作日志和项目决策。可以手动开启 1、3 或 6 次只读检查。依赖用于提示，不拦截其他面板派发。详见[跨团队项目计划](PREVIEW.md#跨团队项目计划)。

在「Bot 规划」或工作台跟踪长期目标后，打开「项目知识 → 团队复盘」，选择负责人和来源对话。核对各岗位反馈，按需选取团队能力和已审核的 OptChat 摘录。设置复盘轮数与检查次数，点「授权检查与复盘」。也可在交付后直接手写复盘。确认下一阶段只会增加一条待办，实际派发需另行确认。详见[团队复盘与下一阶段](PREVIEW.md#团队复盘与下一阶段)。

要跟进卡住的任务，打开「Bot 收件箱 → 项目报告 → 负责人跟进」。按来源负责人筛选，点击任务查看受阻原因、前置交付及交接答复。从任务卡片打开原生审批会话，或点「起草协作」向上游请求协助。核对后手动发送到项目收件箱。详见[负责人跟进与交接](PREVIEW.md#负责人跟进与交接)。

展开「依赖图」，选中任务查看哪些上游交付仍在阻塞它，点「定位所选任务」查看依据。打开「Bot 收件箱 → 项目报告」，按风险或审批筛选任务，查看时间线和团队负载。在「周报」点「全选文本」后按 ⌘C 或 Ctrl+C 复制。全部交付后可预览并确认归档，原计划保留。详见[项目报告与归档](PREVIEW.md#项目报告与归档)。

在「协作中心」选择「团队」，点击成员，再点「分配任务」。核对接收对话和工具范围后点击「加入待办」。也可从顶部「＋ 新建任务」开始。保存后自动显示对应对话的目标。未关联其他记录的普通待办可在「任务详情」里编辑。加入队列不会执行任务。详见[统一工作区](PREVIEW.md#新建与分配任务)。

在「新建任务」或「编辑待办」选择普通、高或紧急优先级，可选填本地截止时间。「需处理 → 逾期」会在工作区打开期间随刷新更新。团队卡片展示已核实分工的交付进度，点击任务可查看当前交付报告。详见[任务排期和交付](PREVIEW.md#任务排期和交付)。

在「Bot 工作区」按审批、答复、异常、逾期、交接或核对筛选。点「任务详情」，在「依赖图」和「执行时间」中点选步骤即可定位对应分工。点「成员详情」查看角色、状态、发起目标和来源对话。面板宽度达到 860 像素后，左侧显示视图和项目成员，中间是列表，选中记录后右侧展开详情。点「收起导航」给内容腾出空间。窄栏使用顶部导航和逐级返回。详见[工作区导航](PREVIEW.md#工作区导航)。

切换或新建待办后，工作流会把各步骤的写权限重置为只读或无工具。协作中心按实际负责的分工筛选审批和答复，点击筛选标签可单独移除条件。跨面板定位可主动取消。详见[筛选与权限](PREVIEW.md#筛选与权限)。

1. 在支持项目菜单的桌面中，右键单击左侧项目名，选择「新建对话」下方的「新建 Bot」。也可在项目行的「⋯」菜单中选择。添加本机项目时仍可直接打开创建表单。已有成员从「Bots」面板管理。旧宿主可从「Bots」面板内创建。欢迎页和输入框均不显示新建按钮。
2. 输入名称、职责和可选的长期说明，或使用代码审查、测试设计、文档维护模板。点击「创建 Bot」只保存配置，每个项目最多 8 个 Bot。长期说明会随任务写入草稿，请勿填写密钥。
3. 日常版 0.2.54 选择 Bot，填写本次任务，点「写入任务草稿」，在当前对话核对后发送。`agent_flow` 默认只读，沿用当前会话的模型及审批规则。
4. 通用接口版 0.3.11 和[增强预览版 0.52.1](PREVIEW.md) 可选本机模型和工具范围，点击「打开专属对话」并确认，核对草稿后发送。可从项目下的 `Bot · 名称` 对话继续。删除角色不会删除会话。
5. 启用侧栏快捷入口后，打开「Bots」可在侧栏列出成员。可为同一成员保存最多五个专题，各有独立对话。增强版可从主页将任务派发到独立 Git 工作树，并选择追加只读复核。待审批和待答复的事项会排在任务输入区之前。
6. 在会话的「任务与记录」页签编排并行任务、查看进度和重派。各面板都会跟随桌面主题实时换色，切换 Bot 也会在当前面板内保留各自尚未写入对话的任务。
7. 展开「长期记忆」，填写已确认的项目约定并保存。每个 Bot 最多 1200 字节，各专题共享。点「载入上一版」可预览旧内容，再点「保存记忆」才会恢复。清空并保存仍保留上一版。普通任务与自由分工会附上记忆，团队分工需逐项选择。请勿保存密钥。兼容临时版不提供此功能。
8. 增强版选定具体模型后，可用「AI 拆分任务」生成分工。核对每项的角色、任务、工具和前序依赖，再申请派发。批次结束后可以把汇总写入该 Bot 的主对话草稿。详见[规划与汇总](PREVIEW.md#ai-拆分与批次汇总)。
9. 在增强版主页查看同一 Bot 其他专题的进度和待办，点击专题名切换。「前往原地重试」会打开来源对话，再打开「任务与记录」即可定位成员。确认后才会重试。AI 计划可追加一位无工具复核者，等待所有上游任务成功后检查报告。
10. 在增强版 Worker 区点「＋ 团队」，按顺序保存 2–8 位项目 Bot。可按职责手动分工，或让 AI 按名单拆分。成员沿用各自模型，工具范围受发起人和成员双方限制。详见[保存协作团队](PREVIEW.md#保存协作团队)。
11. 在已完成的 Worker 下点「AI 提炼记忆」，删减报告片段后确认调用。勾选候选条目追加到发起人的记忆草稿，核对并保存后生效。
12. 增强版团队可以保存已有 Mess 房间 UUID。在分工中选择「定向求助」，让后续成员遇到疑问时向已交付成员提问。派发后点「前往团队通信」并打开「任务与记录」，核对后连接。双方均无工具时可按批次授权 1–3 轮公开问答，随时撤销。详见[复用 Mess 群组与定向求助](PREVIEW.md#复用-mess-群组与定向求助)。
13. 在增强版填写任务后点「＋ 加入目标队列」。重启后回到原 Bot、专题和工具范围即可继续分工。点「关联对话并核对批次」可核对已派发记录。回执不明时先核对历史，队列不会自动重发。详见[目标队列与重启恢复](PREVIEW.md#目标队列与重启恢复)。
14. 队列当前批次可点「前往协调者」，打开来源对话的「任务与记录」，确认开启最多 3 轮无工具复核。可查看未完成项、暂停后续复核、编辑答复或把建议复制为独立目标草稿。后续执行仍需确认。详见[从队列跟进复核与后续工作](PREVIEW.md#从队列跟进复核与后续工作)。
15. 在增强版打开「Bot 工作台 → 巡检」，按固定间隔或指定时刻检查 Git 文件状态、分支变化，或设置普通提醒。条件满足时生成待办并请求工作台提醒。仅在巡检面板或工作台的「巡检」页打开时运行，重开合并补查一次。详见[巡检与提醒](PREVIEW.md#bot-巡检与提醒)。
16. 从项目面板打开「Bot 工作台」，查看成员、团队、目标队列、进度、待处理事项、长期记忆和巡检。可直接新增待办。在「进度」中确认关联对话后，可打开对应 Worker 查看审批。详见[工作台使用说明](PREVIEW.md#bot-工作台)。
17. 在「Bot 工作台 → 目标」选一条队列记录，点「跟踪长期目标」。填写最终验收条件，在「长期目标」页授权 1–3 轮复盘。全部交付后，工作台请求原生确认并生成下一阶段分工建议。编辑、确认后仅加入待办。离开页面暂停授权，详见[长期目标与里程碑](PREVIEW.md#长期目标与里程碑)。
18. 在「Bot 工作台 → 能力」用角色模板创建或编辑成员，设置模型、工具上限和能力标签。待办的「匹配协作团队」可按角色和双方工具范围推荐成员。Skill、Package 和推理等级仅记录意向，当前宿主无法在专属对话或 Worker 自动绑定。详见[角色与团队模板](PREVIEW.md#角色与团队模板)。
19. 在「Bot 收件箱」转交任务、请求协助或提交复核。也可以在工作台目标卡片上点「在收件箱协作」，再到收件箱载入目标。接收人可分别答复或加入自己的队列。发送只登记在本机项目内，真实房间通信需在来源批次中单独确认。详见[收件箱与交接](PREVIEW.md#bot-收件箱与交接)。
20. 在「Bot 工作区」按成员、团队、目标和专题查看任务、协作时间线与成员负载。点「查看与关联」核对进度来源。审批和答复回到原生会话处理，详见[项目看板](PREVIEW.md#bot-工作区与协作时间线)。
21. 先在插件设置「Bot 导航」打开「在会话中显示记忆摘录标签」。在本机来源会话的「记忆摘录」中选取已有 OptChat `search`、`zoom` 结果或已交付 Worker 报告，编辑后提交。在「项目知识」审核、发布和管理版本。为队列待办勾选知识后，在「Bots」核对并派发。详见[共享知识与 OptChat](PREVIEW.md#项目共享知识与-optchat)。
22. 在本机项目打开「Bot 工作流」，载入模板并调整步骤、前置依赖和并发上限。在「核对与运行」选择待办、团队及本次权限，核对计划后请求原生确认。在「执行记录」看进度或核对中断的回执。详见[工作流与模板交换](PREVIEW.md#bot-工作流)。
23. 打开「Bot 工作流 → 自动协作」选择发起对话并检查一次。先看负责人、团队负载和分工建议。完整交付后可直接起草下游任务，也可单独确认一次无工具 AI 复盘。核对后再转交至项目收件箱或提交知识候选。详见[自动协作](PREVIEW.md#自动协作)。
24. 在「Bot 规划」选择对话，手动编排或请求模型拟定最多 6 个阶段，为每阶段选择工作流。确认后首阶段进入队列。交付后对照复盘建议与原计划，确认下一阶段。详情见[阶段计划与交付复盘](PREVIEW.md#bot-规划)。
25. 在「Bot 工作区 → 协作中心」查看需处理事项、执行中的 Worker、目标、成员、团队、规划、知识和消息。点「定位此目标」后，在两分钟内打开或重读「Bot 规划」「Bot 工作流」或「项目知识」。交接记录点「定位收件箱」。详见[团队协作中心](PREVIEW.md#团队协作中心)。

![浅色主题下创建 Bot](preview/bot-create.png) ![深色主题下创建 Bot](preview/bot-dark.png)

![给项目 Bot 分配任务](preview/bot-task.png)

`desktop.observeWorkspace` 提供当前项目与节点，`desktop.storage.get` 和 `desktop.storage.set` 在本机按节点和项目存储配置。未加入队列的任务草稿在关闭面板后清空。需要临时配置时可通过 `pack_panel.py --compat` 构建 0.2.55，该包不请求持久存储权限，关闭面板会清空 Bot。仅面板包的普通任务编排需已有 `agent_flow` 工具。

### 项目会话接口版

`python3 plugins/rpi-agent-flow/pack_panel.py --project` 生成 0.3.11 面板包，需要支持新接口的 WorkrPi 和安装器。公开的 0.1.59 尚未提供这些接口。插件以 `project.create.actions`、`project.row.menu` 声明入口，使用 `desktop.setProjectEntries`、`desktop.listProjectModels` 和 `desktop.openProjectSession`。角色、模板和任务提示词由插件维护。该包可以在默认构建运行，独立工作树和 Mess 编排仍属于可选预览版。只使用草稿的本机开发版可用不带参数的打包命令生成 0.2.54 草稿版。

## 已发布版本

以下两个历史发行包仍使用旧入口，尚未包含本地开发版的项目 Bots。

- [稳定版 0.2.13](https://github.com/pi-rust/rpi-plugins/releases/tag/rpi-agent-flow-v0.2.13) 适用于公开版 WorkrPi 0.1.59。提供任务草稿、并行执行、结果对比和重派。所有子任务共享当前项目目录。
- [增强宿主预览 0.13.2](https://github.com/pi-rust/rpi-plugins/releases/tag/rpi-agent-flow-v0.13.2-preview) 需要带有 Agent Flow 原生接口的桌面和安装器。独立工作树、分流图标、Mess 团队和 Git 验收的要求见[预览指南](PREVIEW.md)。公开版 0.1.59 请安装稳定版。

## 安装稳定版

下载 `rpi-agent-flow-0.2.13.tar` 及其 `.sha256`，核对摘要后在 WorkrPi 的「设置 → 集成 → 资源目录 → 插件」中导入 TAR。也可在本机节点空闲且已退出时从下载目录执行以下命令。

```sh
rpi-work install ./rpi-agent-flow-0.2.13.tar \
  --grant-panel desktop.insertDraft \
  --grant-panel desktop.readSessionTrace \
  --grant-panel desktop.observeSession
```

面板可以写入当前对话草稿、读取当前会话记录和观察会话活动。原生扩展安装到本机 rpi 全局资源目录。请使用支持 `IndependentRun` 的 rpi，已验证版本为 1.2.0。打开本机 RPI 新会话并确认已加载 `rpi-agent-flow-extension-0-1-0`。已有旧扩展提供 `agent_flow` 时，避免在同一会话重复加载。卸载插件可执行 `rpi-work remove rpi-agent-flow`，保留的全局扩展可在资源管理中单独移除。

## 使用

在开发版打开会话右侧「任务与记录」，或在已发布的稳定版从输入区打开 **rpi-agent-flow**，选择「载入示例」并填写目标。面板只写入草稿，核对后发送才会调用模型。以下截图使用公开演示数据与本机回环模拟模型。

![编辑角色、任务和依赖](screenshots/plan.png)

### 从目标到交付

- **直接委派**。填写目标、执行方式和并发上限，在「按团队目标自动拆分」中点击「交给协调者 · 写入执行草稿」。发送后，主 Agent 负责拆分、执行和汇总。此入口不使用下方手动分工。
- **先审阅计划**。点击「仅拆分 · 写入规划草稿」，发送后主 Agent 调用 `agent_flow` 的 `plan` 操作。到「协作与记录」选择计划，点「载入编排」，调整后按分工写入执行草稿。
- **核对交付**。协调者收件箱优先显示需要处理的任务，成功报告按完成时间排列。点击成员或时间条，查看分工、回合数、依赖和交付摘要。选择「对比另一项」可在宽面板里并排核对，在窄面板里上下对照。「写入反馈草稿」只会带上选中项的分工与摘要，交给主 Agent 复核。
- **重派**。「重派未完成项」只载入失败和阻塞的任务，重新计算依赖编号。成功的上游不会再次执行，其摘要会附到对应任务里。也可从详情「只重派此项」。重派会开新任务，请先核对已落盘的修改和摘要是否完整。只有发送草稿且主 Agent 调用 `run` 后才会执行。

### 调度与权限

- 每次 1–8 项任务，并发上限 1–6，默认 3。依赖编号从 1 开始，只允许依赖前序任务。每个空位可以立即接手已就绪的任务。前置失败会阻塞下游，其他分支继续运行。
- 草稿模式的每个子任务通过 `IndependentRun` 使用单独的内存会话，沿用父会话模型和审批规则，不复制父对话。每项最多 12 回合、600 秒，会产生模型用量。达到上限、空报告或以 `BLOCKED:` 开头的报告视为失败。成功表示收到了完成报告，仍需核对验收证据。
- 默认只给子任务 `read` 工具。工作区模式继承父会话的活动工具，所有成员共享项目目录。角色名不限制文件访问。写入任务要分清文件范围，涉及同一文件时设置依赖。已落盘的改动不会随取消回滚。
- 计划 JSON 上限 2400 UTF-8 字节。每份上游报告最多传入 2400 字节，工具结果每份最多保留 6000 字节。受桌面历史预览限制，面板仅展示摘要。会话状态与任务状态分开显示，实时子任务更新在工具卡片内，时间线在结果写入后可见。
- 未发送的面板编辑仅保留在当前页面。切换会话或关闭页面前可先写入会话草稿。执行记录来自会话历史，面板不另建记录库。

![并排检查成员报告](screenshots/compare.png)

## 开发验证

增强版由 `pack_panel.py` 按面板组合共享文件。`src/roles.js` 提供工作台和工作流共用的角色规则，`src/templates.js` 和 `src/recommend.js` 负责工作流模板与推荐，`src/long-shared.js` 提供规划与工作台的公共函数。`src/facts.js` 和 `src/reports.js` 统一知识写入及报告筛选，`src/fingerprint.js` 用于记录变更核对。`src/panel-nav.css` 提供看板、收件箱、项目知识和工作流的导航样式。修改这些文件后应使用 `--enhanced` 的解包目录运行受影响的面板测试。

编辑 `src/flow.html` 和 `src/bots.html`，使用 esbuild 0.25.12 生成 `panels/flow.html` 和 `panels/bots.html`。构建脚本读取 `ESBUILD` 环境变量，默认使用 PATH 中的 `esbuild`。增强版打包时将 `src/project-panel.js` 中的存储、主题和通信逻辑嵌入巡检、收件箱、看板与两个知识面板。`src/extract.html` 与 `src/knowledge.html` 共用 `src/knowledge.js`，增强版 Bots 和工作流共用 `src/knowledge-dispatch.js` 的版本核对逻辑。`src/workflow.html`、`src/board.html` 和 `src/inbox.html` 共享 `src/collaboration.js` 的交接与队列校验。`pack_panel.py --enhanced` 将 `src/desk.html`、`src/long.js` 和 `src/abilities.js` 与巡检面板组合，用同一版本的 esbuild 压缩工作台样式和脚本，生成 `panels/desk.html`。生成文件随插件保存，安装不需要 Node.js 或 esbuild。面板脚本和样式被打包为同一个入口，超过 64 KiB 时构建失败。发布前可用 `--check` 核对源码与入口。

```sh
python3 plugins/rpi-agent-flow/build_panel.py
python3 plugins/rpi-agent-flow/build_panel.py --check
```

在仓库根目录运行以下命令。宿主测试使用临时配置和回环地址上的模拟模型，不需要外部模型凭据。面板测试需要可由 Node.js 加载的 Playwright、Chromium 和同级 `rpi-work` 源码。

```sh
cargo test --locked -p rpi-agent-flow
cargo clippy --locked -p rpi-agent-flow --all-targets -- -D warnings
cargo build --locked --release -p rpi-agent-flow
scratch=$(mktemp -d "${TMPDIR%/}/rpi-agent-flow.XXXXXX")
python3 plugins/rpi-agent-flow/tests/host.py target/release/librpi_agent_flow.dylib > "$scratch/result.txt"
node plugins/rpi-agent-flow/tests/bots.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js
node plugins/rpi-agent-flow/tests/panel.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$scratch/result.txt"
```

完整发行包按[仓库打包说明](../../docs/PLUGIN_SPEC.md)构建。`pack_panel.py` 用于已经有 `agent_flow` 工具的本机测试，生成的仅面板归档不包含原生扩展。

### 看板、工作台、收件箱与巡检回归

`tests/board.cjs` 会调用 `tests/center.cjs` 和 `tests/workspace.cjs`，验证协作中心及 `src/workspace.js`、`src/activity.js`、`src/workspace.css` 的待处理分类、依赖连线、执行时间、列表与详情切换、空状态、失效记录、重新读取和项目隔离。`src/center.js` 使用看板已有的批次、目标、交接和成员数据。`src/team-focus.js` 在看板、规划、工作流、收件箱和项目知识面板之间校验短时定位。测试覆盖多种 Worker 状态、团队归属、返回筛选、跨页选取知识、超时、写入失败和记录变化。

`tests/desk.cjs` 检查工作台聚合、关联授权、审批定位、过期回执、主题切换和目标入队，并调用 `tests/long.cjs` 验证轮次限制、暂停、报告变化、重开恢复和回执丢失。`tests/abilities.cjs` 同时验证角色、资源清单、团队匹配和实际 Bots 面板的分工参数。可将 `RPI_TEST_LIST` 指向含 `demo` 技能的项目清单 JSON。工作台与 `tests/watch.cjs` 都需要解包后的增强预览归档。测试通过真实面板桥、模拟本机存储和可控时钟检查定时触发、Git 分页、补查、暂停、去重、项目切换和目标队列交接。

```sh
node plugins/rpi-agent-flow/tests/knowledge.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$UNPACKED_PREVIEW"
node plugins/rpi-agent-flow/tests/board.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$UNPACKED_PREVIEW"
node plugins/rpi-agent-flow/tests/inbox.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$UNPACKED_PREVIEW"
node plugins/rpi-agent-flow/tests/desk.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$UNPACKED_PREVIEW"
node plugins/rpi-agent-flow/tests/watch.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$UNPACKED_PREVIEW"
```


可选的原生记忆回归使用临时工作目录、隔离的 Agent 配置和回环模拟模型。`OPTCHAT_LIBRARY` 指向已有可信 OptChat 动态库，测试不会安装扩展。未设置 `OPTCHAT_FIXTURE` 时面板测试使用内置示例。

```sh
python3 plugins/rpi-agent-flow/tests/optchat.py "$OPTCHAT_LIBRARY" > "$scratch/optchat.json"
OPTCHAT_FIXTURE="$scratch/optchat.json" node plugins/rpi-agent-flow/tests/knowledge.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$UNPACKED_PREVIEW"
```

### 工作流回归

`tests/dispatch.cjs` 覆盖仅有领域标签、负载未知、最近团队记录、历史交付、替补、权限限制、负载变化和项目切换。`tests/workflow.cjs` 使用模拟桌面测试模板编辑、待办间的写权限隔离、后台刷新迟到、成员权限、审批和回执恢复，并调用 `tests/automation.cjs` 验证 `src/automation.js` 的限次检查、暂停、迟到回执、推荐与知识候选。设置 `BOARD_NATIVE_LOG` 可复用原生回环测试输出中的 `Team` 批次。`tests/watch.cjs` 还会让 Bots 和工作流读取同一份巡检待办。`tests/roadmap.cjs` 由同一工作流测试加载，覆盖手动规划、模型草稿、知识失效、固定模板版本、入队回执和复盘后的人工接管。`src/roadmap.html` 与工作台共用 `src/long.js`。设置 `SHOTS` 后会输出演示截图和真实导出模板 `workflow.json`。可选的 `tests/workflow.py` 复用可信 `rpi-extension` 源码中的原生测试夹具，在临时项目和回环模型下检查 `workflow` 的创建、检查、只读预览和状态回读。请将变量指向本机已验证的源码和动态库。

```sh
SHOTS="$scratch" node plugins/rpi-agent-flow/tests/workflow.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$UNPACKED_PREVIEW"
python3 plugins/rpi-agent-flow/tests/workflow.py "$RPI_EXTENSION_ROOT" "$(command -v rpi)" "$WORKFLOW_LIBRARY" "$AGENT_FLOW_LIBRARY" "$scratch/workflow.json"
```


`tests/hub.cjs` 由 `tests/center.cjs` 加载，覆盖 `src/hub.js` 的团队导航、跨专题分配、编辑冲突、存储失败、项目切换和主题切换。有关按需打开原生标签的约束，见[通用插件面板导航需求](HOST_INTEGRATION.md)。

`src/routes.js` 维护工作区内的视图和成员入口。`tests/routes.cjs` 通过 `tests/board.cjs` 验证临界宽度、滚动、焦点和项目切换。在插件目录执行 `python3 tests/styles.py`，使用 Node 和 esbuild 0.25.12 核对静态样式的还原结果。`pack_panel.py` 给十个增强面板加入 `src/panel-ui.css` 并对样式做字典去重，打包时核对解码内容并检查最终文档是否超过 64 KiB。

`src/schedule.js` 处理工作区的排期、交付进度和报告读取。`tests/schedule.cjs` 由看板回归加载，覆盖时间推进、编辑与清除、回执待核对、团队归属、交付重试和复盘定位。`tests/workflow.cjs` 验证取消与派发后排期保留在项目队列中。


### 0.42.0 工作区回归

工作区按职责拆分为 `src/snapshot.js`（读取与刷新）、`src/tasks.js`（任务与时间线）、`src/board-cards.js`（卡片与原生操作）、`src/board-view.js`（筛选和列表）和 `src/board.css`。`src/board.html` 保留面板入口和事件绑定。0.48.0 已移除工作区的内部字段重命名。

`tests/audit.cjs` 由看板回归加载。使用同一项目的模拟存储复现定位冲突、同一尝试内的报告更新、知识回包乱序和编辑时的刷新失败。执行 `node tests/panel-ui.cjs <解包目录>` 可核对十个面板的卡片、表单、焦点、禁用状态和深浅主题下的主按钮悬停。详见[本轮评审](REVIEW-0.42.md)。


### 0.43.0 团队交付回归

`src/followup.js` 负责复盘和交接草稿，复用 `src/dispatch.js` 的负载采样、`src/collaboration.js` 的项目收件箱及 `src/facts.js` 的待审核知识。`tests/workflow.cjs` 加载 `tests/followup.cjs`，验证推荐变化、暂停、模型预算、异常判断、知识失效、并发冲突和实际收件箱面板接收。见[负责人复盘与交接](PREVIEW.md#负责人复盘与交接)。


### 0.44.0 跨团队项目回归

`src/portfolio-data.js` 复用 `src/long.js` 的校验和交付判断，关联来源对话、原队列、历史、团队名单及交接记录。`src/portfolio.js` 管理前置依赖、决策草稿和只读检查。`tests/workflow.cjs` 加载 `tests/portfolio.cjs`，覆盖两个团队、三个来源、多前置依赖、里程碑历史证据、风险暂停、过期回执、项目切换及重新挂载。


### 0.45.0 项目报告回归

规划和收件箱共用 `src/project-graph.js`、`src/portfolio-data.js` 及从长期目标中拆出的 `src/milestone.js`。`tests/workflow.cjs` 通过 `tests/portfolio.cjs` 加载 `tests/project-reports.cjs`，验证多层阻塞路径、任务定位、无效时间区间、团队名单变化、跨年周报、文本全选、归档前证据变化、并发写入和项目切换。截图来自模拟数据。

### 0.46.0 负责人跟进回归

`src/project-lead.js` 在项目报告中复用现有任务、分工、项目收件箱与原生 Worker 定位。`tests/project-lead.cjs` 验证影响范围去重、按负责人筛选、失效会话、上游求助、下游交接、答复定位、主题切换、写入冲突和项目隔离。

### 0.47.0 团队复盘回归

项目知识、Bot 规划与工作台通过 `src/long-core.js` 共用交付复核、模型回执和里程碑入队逻辑。`src/team-cycle.js` 管理本页授权、能力和知识选取。`tests/workflow.cjs` 加载 `tests/team-cycle.cjs`，验证两轮复盘、检查上限、阻塞、人工接管、失效知识、Worker 替换、迟到回复、丢失回执和跨页采纳。演示数据使用模拟模型和测试存储。

### 0.48.0 统一工作区回归

`src/project-model.js` 共用规划、报告及工作区的目标校验、交付证据和依赖判定。`src/home-data.js` 从已有看板快照整理项目状态。`src/home.js`、`src/member-records.js` 和 `src/transfer.js` 分别负责首页、成员记录和流转路径。`tests/board.cjs` 通过 `tests/center.cjs` 加载 `tests/home.cjs`，验证列表范围、前后置定位、知识失效、交接路径、旧回执和跨项目迟到响应。

`panel_script.py` 对工作区和规划页的 esbuild 输出做确定性压缩。两个面板在沙箱内同步还原各自的静态脚本，解码器只读取构建时生成的字面量。无需网络和 `eval`。在插件目录执行 `python3 tests/panel-script.py` 核对原脚本与解码内容逐字节一致，执行 `python3 tests/styles.py` 核对 CSS。打包时继续检查每份最终 HTML 的 64 KiB 限制。

### 0.49.0 团队管理回归

工作台与工作流共用 `src/team-load.js` 核对回执。`src/team-match.js` 比较整组岗位分配，`src/organization.js` 展示场景建议、成员能力和当前团队运行情况。`tests/desk.cjs` 加载 `tests/organization.cjs`，覆盖八人分配、权限不足、替补、历史参与、同名项目模板、保存前负载变化和跨项目迟到响应。`tests/home.cjs` 检查共享成员导航。`python3 tests/panel-script.py` 验证工作区、规划、工作台和工作流四个增强面板脚本均可逐字节还原。

### 0.50.0 项目启动回归

`src/kickoff.js` 管理需求、团队和确认三步交互，`src/kickoff-model.js` 负责四种场景、预检、中断恢复与首阶段定位。`src/roster-fit.js` 与工作台共用岗位匹配。`tests/workflow.cjs` 加载 `tests/kickoff.cjs`，使用模拟项目验证首次保存、重开、原生请求边界、交付、人工复盘和归档。详见[整合评审与验收记录](REVIEW-0.50.md)。
