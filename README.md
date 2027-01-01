# rpi-plugins

中文 · [English](README.en.md)

WorkrPi 桌面插件源码仓库。每个 `plugins/<name>/` 目录定义一个独立发行的插件。Rust 代码使用同一个 Cargo workspace，扩展入口和可复用逻辑分布在各自的 crate。

[WorkrPi 插件路线图](docs/ROADMAP.md) · [分阶段任务与验收清单](docs/ROADMAP_TASKS.md)

[官方插件交付清单](docs/OFFICIAL_PLUGINS.md) · [项目测试](plugins/project-runner/README.md) · [Git 变更审查](plugins/git-workbench/README.md) · [提示词管理](plugins/prompt-manager/README.md) · [OpenIDEA 工作区](plugins/idea-sidebar/README.md)

[文件与目录对比](plugins/file-compare/README.md) · [Markdown 预览](plugins/markdown-preview/README.md) · [JSON / YAML 工具箱](plugins/data-toolbox/README.md) · [需求润色](plugins/requirement-polisher/README.md)

[第五轮 12 款插件升级与权限](docs/OFFICIAL_PLUGINS.md) · [rpi-browser 0.5.0](plugins/rpi-browser/README.md)

## 插件展示

### Agent Flow

[编排并行任务、查看依赖和对比交付报告](plugins/rpi-agent-flow/README.md)

### Agent 群聊

[![同一个问题，三个视角。WorkrPi 中三位 Agent 对社区读书会的实际回复](plugins/agent-group-chat/promo/agent-group-chat.png)](plugins/agent-group-chat/README.md)

[查看点名讨论和安装说明](plugins/agent-group-chat/README.md)

### Token 用量

[![WorkrPi 的 Token 用量面板显示用量趋势、缓存、费用和会话明细](plugins/token-usage/screenshots/token-overview.png)](plugins/token-usage/README.md)

[查看会话明细和安装说明](plugins/token-usage/README.md)

## 定时任务

`job-scheduler` 0.2.9 · WorkrPi `>=0.1.94, <0.2.0`。本机计划任务的执行结果由节点确认。项目后台另行授权，关闭面板后可继续监控。 [定时任务使用说明](plugins/job-scheduler/README.md)

前台 rpi 调度器可按 Cron、固定间隔或指定时间执行本地命令和提示词。[调度器使用说明](crates/rpi-cron/README.md)

[![rpi-cron 运行 git-status 任务成功，输出中保留退出码与 Git 文件状态](crates/rpi-cron/promo/cron-run.png)](crates/rpi-cron/README.md)

## 评审工作台

评审工作台提供评审计划模板和原生清单，当前仓库版本可通过本地打包安装。[评审工作台](plugins/review-workbench/README.md)

## 开发

- [插件仓库与打包规范](docs/PLUGIN_SPEC.md)
- [评审工作台清单](plugins/review-workbench/plugin.json)
- [GitHub 构建流程](.github/workflows/build.yml)

使用 Rust 1.88 或更新版本和 Python 3.10 或更新版本。

```sh
cargo test --locked --workspace
cargo build --locked --release --workspace
```

[MIT 许可证](LICENSE)
