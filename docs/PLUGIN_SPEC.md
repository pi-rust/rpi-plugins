# RpiWork 插件仓库与打包规范 v1

一个插件对应一份未压缩的 POSIX ustar TAR。归档根目录必须有 UTF-8 的 `plugin.json`。同一归档可包含桌面贡献、原生 Package、独立 Skills、预构建 rpi 扩展，也可引用已经安装的全局资源。

## 源码布局

```text
Cargo.toml                         # workspace 和共享依赖
Cargo.lock                         # CI 使用 --locked
crates/
  review-core/                     # 与宿主无关的 Rust 逻辑
  review-extension/                # 依赖逻辑 crate 的 rpi cdylib
plugins/
  review-workbench/
    plugin.json                    # 插件发行版本和资源清单
    resources/
      review-kit/prompts/system.md # 原生 Package 示例
      review-checklist/SKILL.md    # 独立 Skill 示例
scripts/pack.py                     # 按清单组装 TAR 和 SHA-256
```

新增插件时，在 `plugins/` 创建独立目录，提交清单和随包资源。需要原生代码时，在 `crates/` 添加 `cdylib` crate，通过锁定的 `rpi-plugin-sdk` 注册工具、命令或钩子。可复用逻辑可放入普通 library crate。界面和文本资源可独立发行，无需为它们创建 crate。多个插件可以复用 workspace crate，插件的 ID、版本和清单独立维护。

## 清单契约

| 字段 | 规则 |
| --- | --- |
| `schemaVersion` | 整数 `1`。 |
| `id` | 稳定的发行者命名空间 ID，例如 `pi-rust.review-workbench`。至少两段、用点分隔，总长最多 64 字节。每段以小写字母开头，可含数字和连字符，段末为字母或数字。 |
| `version`、`name` | SemVer 发行版本和用于展示的非空单行名称。已发行的同 ID、同版本保持 TAR 字节一致。 |
| `engines.work` | 桌面版本范围，使用 Cargo SemVer 语法。范围应涵盖实际验证的 Work 版本。 |
| `resources` | 可选，最多 16 项。每项声明 `kind`、`name`、精确 SemVer `version` 和 `source`。同种资源名唯一。 |
| `contributions` | 可选，最多 8 项。每项有插件内唯一的稳定 `id` 和明确的 `type`。 |

`resources` 和 `contributions` 至少有一个非空。`resources` 支持以下来源。

| `kind` | `source` | 约定 |
| --- | --- | --- |
| `package` | `{"type":"bundled","path":"resources/…"}` | Package 内含原生 `prompts/`、`skills/` 或 `themes/` 内容。 |
| `skill` | `{"type":"bundled","path":"resources/…"}` | 根目录包含 `SKILL.md`，YAML 的 `name` 与资源名一致，`description` 为非空。 |
| `extension` | `{"type":"prebuilt","targets":{"macos-aarch64":"resources/native/macos-aarch64/libexample.dylib"}}` | 每个键指定桌面平台和架构，值是该平台独立的归档路径。目标机器的构件必须存在。 |
| 任意种类 | `{"type":"global","sha256":"<64 位小写十六进制摘要>"}` | 按种类、名称、版本和 `observed.sha256` 复用本机已安装资源。摘要取自 `rpi package list --scope global`、`rpi skill list --scope global` 或 `rpi extension list --scope global`。 |

`promptTemplate` 使用 `command`、`label`、`text`，在桌面斜杠菜单中填入草稿，`command` 省略 `/`。`settingsPanel` 使用 `title` 和 1–8 个 `{ "label": "…", "text": "…" }` 字段，在插件卡片显示只读内容。扩展的原生命令在 rpi 会话加载后可用，SDK 版本和动态库 ABI 随所支持的 rpi 版本验证。评审示例使用 SDK `0.31.0`，以 rpi `0.35.0` 验证。

TAR 上限 32 MiB，最多 512 条记录，清单上限 64 KiB。除清单外，每个文件必须由一项资源声明。路径使用可移植的 ASCII 文件名，禁止链接、特殊条目、大小写冲突、`..`、GNU/PAX 扩展头及拼接归档。完整字段和路径限制以 RpiWork 的解析器为准。

## GitHub 构建

推送到 `main`、提交 PR 或手动触发时，Actions 在 macOS、Linux 和 Windows 的 ARM64 与 x86_64 原生运行器上构建 workspace。各 `cdylib` 需输出在 Cargo 的 `release/` 根目录。macOS 库使用 `.dylib`，Linux 使用 `.so`，Windows 使用 `.dll`。打包器从 `build/native/<平台>-<架构>/<库文件名>` 读取构件，按清单中的 `targets` 路径写入 TAR。

汇总任务只在所有构建成功后打包，每个清单生成一个 `<id>-<version>.tar` 和对应 `.sha256`。从 Actions 的 `rpi-work-plugins` 构建产物中取出 `.tar` 导入桌面。动态库和 GitHub 的外层 ZIP 属于构建产物的组成部分，桌面选择的文件是里面的 `.tar`。

## 发行 CLI 目录和 CDN 镜像

推送稳定 `vMAJOR.MINOR.PATCH` tag 触发六平台构建及发行。tag 标识整个目录快照，每个插件仍有各自的清单版本。发布流程校验 TAR、SHA-256 文件和 `plugin-index.json`，核对 GitHub 草稿资产后发布。同一插件版本的 TAR 发行字节固定，已有版本的内容发生变化时递增对应插件版本。

官方 GitHub 和 CDN 都以 `/releases/latest/download/plugin-index.json` 提供当前目录。目录中的 `releaseTag` 将下载锁定到 `/releases/download/<tag>/<id>-<version>.tar`。镜像先上传版本路径并进行 HTTPS SHA-256 回读，只有 GitHub 当前最新稳定版才更新 `latest` 目录。提供 `RPI_RUSTFS_ENDPOINT`、`RPI_RUSTFS_BUCKET`、`RPI_RUSTFS_ACCESS_KEY`、`RPI_RUSTFS_SECRET_KEY` 后才会运行自动镜像，`RPI_CDN_BASE_URL` 可覆盖公开 CDN 入口。可从 `main` 手动触发工作流并填 `cdn_release_tag`，为已发布的版本补传镜像。

## 本地构建和导入

以下命令在 Apple Silicon macOS 构建当前示例。其他平台替换 Cargo target、平台键和库名。

```sh
cargo build --release --locked --workspace --target aarch64-apple-darwin
mkdir -p build/native/macos-aarch64
cp target/aarch64-apple-darwin/release/libreview_extension.dylib build/native/macos-aarch64/
python3 scripts/pack.py --target macos-aarch64
```

单平台包的文件名以 `-local.tar` 结尾，仅用于测试。桌面按插件 ID、版本和实际 TAR 摘要判断是否是同一发行件，测试单平台包与正式多平台包时请使用隔离的测试数据。完整包省略 `--target`。

## 安装和升级

桌面先预览并由用户确认，再经本机节点安装和回读原生全局资源，随后写入桌面注册。只包含界面贡献的插件可直接注册。停用或移除桌面插件后，原生资源仍可被其他项目和会话选用。升级插件时递增清单的 `version`。若改变了同名原生资源，先通过 rpi 原生资源管理器处理已有版本和引用，或为新版采用新资源名。若插件继续使用原有资源，可携带相同内容或使用精确的全局引用。
