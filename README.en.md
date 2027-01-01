# rpi-plugins

[中文](README.md) · English

Source repository for WorkrPi desktop plugins. Each directory under `plugins/<name>/` defines a separately released plugin. The Rust code shares a Cargo workspace, with native extension entry points and reusable logic organized into crates.

[WorkrPi plugin roadmap (Chinese)](docs/ROADMAP.md) · [Milestones and acceptance checklist (Chinese)](docs/ROADMAP_TASKS.md)

[Delivery checklist (Chinese)](docs/OFFICIAL_PLUGINS.md) · [Project Tests](plugins/project-runner/README.en.md) · [Git Change Review](plugins/git-workbench/README.en.md) · [Prompt Library](plugins/prompt-manager/README.en.md) · [OpenIDEA Workspace](plugins/idea-sidebar/README.en.md)

[File Compare](plugins/file-compare/README.en.md) · [Markdown Preview](plugins/markdown-preview/README.en.md) · [JSON / YAML Toolkit](plugins/data-toolbox/README.en.md) · [Requirement Polisher](plugins/requirement-polisher/README.en.md)

[Twelve integration candidates and permissions (Chinese)](docs/OFFICIAL_PLUGINS.md) · [rpi-browser 0.5.0](plugins/rpi-browser/README.en.md)

## Plugin showcase

### Agent Flow

[Plan parallel tasks, inspect dependencies and compare deliveries](plugins/rpi-agent-flow/README.en.md)

### Agent Group Chat

[![Three Agents share their views on a community book club in WorkrPi](plugins/agent-group-chat/promo/agent-group-chat-en.png)](plugins/agent-group-chat/README.en.md)

[See how to mention a member and install the plugin](plugins/agent-group-chat/README.en.md)

### Token Usage

[![The WorkrPi Token Usage dashboard shows trends, cache hits, costs, and session totals](plugins/token-usage/screenshots/token-overview-en.png)](plugins/token-usage/README.en.md)

[See the session breakdown and installation guide](plugins/token-usage/README.en.md)

## Scheduled tasks

`job-scheduler` 0.2.9 · WorkrPi `>=0.1.94, <0.2.0` The node confirms outcomes. A separately authorized project worker can continue monitoring after the panel closes. [Scheduled Tasks guide](plugins/job-scheduler/README.en.md)

The foreground rpi scheduler can run local commands and prompts on a cron schedule, at fixed intervals, or at a specified time. [Scheduler guide](crates/rpi-cron/README.en.md)

[![rpi-cron runs git-status successfully and records its exit code and Git status output](crates/rpi-cron/promo/cron-run-en.png)](crates/rpi-cron/README.en.md)

## Review Workbench

Review Workbench provides a review plan template and a native checklist. Build a local package to try the current source. [Review Workbench](plugins/review-workbench/README.en.md)

## Development

- [Plugin and packaging specification](docs/PLUGIN_SPEC.md)
- [Review Workbench manifest](plugins/review-workbench/plugin.json)
- [GitHub build workflow](.github/workflows/build.yml)

Use Rust 1.88 or newer and Python 3.10 or newer.

```sh
cargo test --locked --workspace
cargo build --locked --release --workspace
```

[MIT license](LICENSE)
