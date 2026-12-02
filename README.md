# rpi-plugins

RpiWork 桌面插件源码仓库。每个 `plugins/<name>/` 目录定义一个独立发行的插件。Rust 代码使用同一个 Cargo workspace，扩展入口和可复用逻辑分布在各自的 crate。

## 安装评审工作台

使用带插件命令的 RpiWork CLI 安装发行包：

```sh
rpi-work install pi-rust.review-workbench
rpi-work update pi-rust.review-workbench
rpi-work remove pi-rust.review-workbench
```

添加 `--source cdn` 可使用官方 CDN 镜像。安装原生资源需要本机已安装 rpi，且同一数据目录当前可由 CLI 获取。也可以在桌面直接导入构建产物：

1. 打开最近一次成功的 [Build desktop plugins](https://github.com/pi-rust/rpi-plugins/actions/workflows/build.yml)，下载 `rpi-work-plugins` 构建产物并解开 GitHub 的外层 ZIP。
2. 在支持插件 TAR 导入的 RpiWork 桌面打开「设置 → 集成 → 资源目录 → 插件」，选择 `pi-rust.review-workbench-0.1.0.tar`。核对预览中的 SHA-256 和随附的 `.sha256` 文件后确认安装。安装需要本机 rpi 节点就绪。
3. 在会话输入框选择 `/review-plan`。在本机项目的资源配置中还可选择评审 Package、Skill 和扩展。会话加载扩展后，`/review-checklist` 会显示一份代码评审清单。

安装将原生资源写入本机 rpi 全局目录。插件自身的界面贡献在桌面设备上生效。移除桌面注册后仍可在资源配置中选择已经安装的全局资源。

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
