# rpi-agent-flow

中文 · [English](README.en.md)

在 WorkrPi 中把一个目标拆成多个任务，让独立 Agent 并行检查项目，再由后续任务汇总报告。可以先审阅计划，也可以手动设置分工和依赖。

![并行任务的交付与时间线](screenshots/timeline.png)

## 选择版本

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

在会话输入区点击 **rpi-agent-flow**，选择「载入示例」并填写目标。面板只写入草稿，核对后发送才会调用模型。以下截图使用公开演示数据与本机回环模拟模型。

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

编辑 `src/flow.html`，使用 esbuild 0.25.12 生成 `panels/flow.html`。构建脚本读取 `ESBUILD` 环境变量，默认使用 PATH 中的 `esbuild`。生成文件随插件保存，安装不需要 Node.js 或 esbuild。面板脚本和样式被打包为同一个入口，超过 64 KiB 时构建失败。发布前可用 `--check` 核对源码与入口。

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
node plugins/rpi-agent-flow/tests/panel.cjs ../rpi-work/apps/work-desktop/src/plugins/panel_bridge.js "$scratch/result.txt"
```

完整发行包按[仓库打包说明](../../docs/PLUGIN_SPEC.md)构建。`pack_panel.py` 用于已经有 `agent_flow` 工具的本机测试，生成的仅面板归档不包含原生扩展。
