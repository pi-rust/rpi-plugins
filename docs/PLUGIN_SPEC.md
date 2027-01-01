# WorkrPi 插件仓库与打包规范

一个插件对应一份未压缩的 POSIX ustar TAR。归档根目录必须有 UTF-8 的 `plugin.json`。同一归档可包含桌面贡献、原生 Package、独立 Skills、预构建 rpi 扩展，也可声明自动安装或复用的全局依赖。

## 源码布局

```text
Cargo.toml                         # workspace 和共享依赖
Cargo.lock                         # CI 使用 --locked
crates/
  review-core/                     # 与宿主无关的 Rust 逻辑
  review-extension/                # 依赖逻辑 crate 的 rpi cdylib
plugins/
  review-workbench/
    plugin.json                    # 插件清单与截图采集配方
    screenshots/                  # 3–10 张发布用 PNG
    resources/
      review-kit/prompts/system.md # 原生 Package 示例
      review-checklist/SKILL.md    # 独立 Skill 示例
scripts/pack.py                     # 按清单组装 TAR 和 SHA-256
```

新增插件时，在 `plugins/` 创建独立目录，提交清单、随包资源、截图配方和 PNG。需要原生代码时，在 `crates/` 添加 `cdylib` crate，通过锁定的 `rpi-plugin-sdk` 注册工具、命令或钩子。可复用逻辑可放入普通 library crate。界面和文本资源可独立发行，无需为它们创建 crate。多个插件可以复用 workspace crate，插件的 ID、版本和清单独立维护。

## 清单契约

| 字段 | 规则 |
| --- | --- |
| `schemaVersion` | 整数 `1` 或 `2`。v2 支持桌面挂载点和原生资源依赖。 |
| `id` | 稳定的插件 ID，例如 `review-workbench`。可使用单段或以点分隔的多段，总长最多 64 字节。每段以小写字母开头，可含小写字母、数字和连字符，段末为字母或数字。 |
| `version`、`name` | SemVer 发行版本和用于展示的非空单行名称。已发行的同 ID、同版本保持 TAR 字节一致。 |
| `engines.work` | 必填。用 Cargo SemVer 声明支持的 WorkrPi 桌面版本。下限须覆盖插件所用的挂载点和面板能力。 |
| `dependencies` | v2 可选，最多 16 项。按 `kind`、`name` 和 `version` 声明全局依赖，可固定 `sha256`。无依赖时省略或使用空数组。 |
| `background` | v2 可选，只包含 `activation` 和 `permissions`。按下表提供后台脚本，单独申请后台权限。 |
| `resources` | 可选，最多 16 项。每项声明 `kind`、`name`、精确 SemVer `version` 和 `source`。同种资源名唯一。 |
| `contributions` | 可选，v1 最多 8 项，v2 最多 32 项。每项有插件内唯一的稳定 `id` 和明确的 `type`。 |
| `screenshotCapture` | 源码清单中的采集配方。稳定发行必填。打包器将其从 TAR 内的安装清单移除。 |
| `nameEn`、`descriptionZh`、`descriptionEn` | 官网用于上架的双语文案。`name` 是中文展示名。打包时移除这些文案字段和可选的 `description`。 |

清单至少声明一项资源、界面贡献、导航图标、v2 原生资源依赖或后台脚本。`resources` 支持以下来源。

| `kind` | `source` | 约定 |
| --- | --- | --- |
| `package` | `{"type":"bundled","path":"resources/…"}` | Package 内含原生 `prompts/`、`skills/` 或 `themes/` 内容。 |
| `skill` | `{"type":"bundled","path":"resources/…"}` | 根目录包含 `SKILL.md`，YAML 的 `name` 与资源名一致，`description` 为非空。 |
| `extension` | `{"type":"prebuilt","targets":{"macos-aarch64":"resources/native/macos-aarch64/libexample.dylib"}}` | 每个键指定桌面平台和架构，值是该平台独立的归档路径。目标机器的构件必须存在。 |
| 任意种类 | `{"type":"global","sha256":"<64 位小写十六进制摘要>"}` | 按种类、名称、版本和 `observed.sha256` 复用本机已安装资源。摘要取自 `rpi package list --scope global`、`rpi skill list --scope global` 或 `rpi extension list --scope global`。 |

`promptTemplate` 使用 `command`、`label`、`text`，在桌面斜杠菜单中填入草稿，`command` 省略 `/`。`settingsPanel` 使用 `title` 和 1–8 个 `{ "label": "…", "text": "…" }` 字段，在插件卡片显示只读内容。扩展的原生命令在 rpi 会话加载后可用，SDK 版本和动态库 ABI 随所支持的 rpi 版本验证。评审示例使用 SDK `0.31.0`，以 rpi `0.35.0` 验证。

v2 的 `ui` 可通过 `sidebar.entries` 在左侧项目导航添加文字入口。支持 `sidebar.rail.actions` 的宿主还可在窗口最左侧图标栏显示 `icon: "clock"`。图标入口使用 `openPanel` 打开同一插件的 `inspector.tabs` 右侧页签，或在支持 `sidebar.tabs` 的 WorkrPi 0.1.72 开发构建中打开独立左栏。组件清单和插件贡献必须使用相同的面板 ID 和挂载点。[定时任务清单](../plugins/job-scheduler/plugin.json)

从 WorkrPi 0.1.94 起，项目级 `project.tree.actions` 的 `openPanel` 可指向同一插件的 `workspace.center.tabs`、`workspace.editor.tabs` 或 `workspace.bottom.panels`。使用这些位置的清单需声明 `engines.work` 为 `>=0.1.94, <0.2.0`。

[文件与目录对比](../plugins/file-compare/plugin.json) 还提供 `scope` 为 `project` 的 `file.tree.menu`。`runAction` 指向面板 `main`，每次选择都会重新挂载面板。[面板动作](../plugins/file-compare/panels/component.json) `takeSelection` 映射到本机 `desktop.takeUiAction`。面板通过现有端口以 `{}` 请求一次，普通打开返回 `null`。收到点击后先核对 `action` 为菜单项 ID、`slot` 为菜单位置，再校验 `context.kind`、项目相对路径 `context.path` 和布尔值 `context.directory`。路径仅供预填，文件读取和保存仍分别受原有权限约束。

在支持此功能的 macOS 14 及以上工作区中，点击「隐藏后休眠」只为当前实例启用。默认关闭。页面隐藏至少 45 秒后，宿主请工作区核对未保存修改、终端、运行与调试状态。只有确认空闲才会把页面从窗口移除并交给 WebKit 调度，系统决定何时暂停执行。主服务和语言进程继续运行。再次打开原页签即可唤醒，核对保存状态后再切换项目。权限复核和进程监控在休眠期间继续。 描述符的 `idleSuspend` 默认为 `false`。工作区异步实现 `window.workrpiIdleReady()`，只有结果为 `true` 且页面仍处于原挂载代次、无新编辑时才可移除视图。

在支持移窗的 macOS 工作区中，点击「独立窗口」把当前编辑器移出右栏。拖动标题栏可换屏，拖动边缘可调整大小。点「移回侧栏」或关闭独立窗口可回到原处。工作区仍在运行，只有「结束」才会停止服务。移窗复用同一网页、项目和进程。当前实例记住窗口位置，显示器变化后把窗口限制在可用屏幕内。切换项目或隐藏工作区时会收起独立窗口。确认、审核和引用入口留在所属工作台中。 运行描述符可显式声明 `separateWindow: true`，缺省关闭。工作区可监听 `workrpi-presentation` 处理切换时短暂失焦。此项不改变普通面板和 `workspace.window` 的挂载规则。

支持分屏恢复的工作区可记住最多四个编辑组、32 个标签位置和 16 个不同的普通文件。同一个文件可在多组显示。空白工作区启动时恢复左右或上下分屏、各组选中的文件、活动组及分屏比例。已有文件或手动导航优先。超限时仅保留普通标签布局，临时文档、终端、任务和差异页不作为分屏恢复。 可选 `split.groups` 仅以整数索引引用 `files`，后续组的 `anchor` 必须指向更早的组。

工作区可在已授权的项目布局中保存字号、缩放比例、字体与快捷键预设标识。需要 `desktop.storage.get` 和 `desktop.storage.set`。布局不包含自定义按键序列、工具命令或完整设置文件。重新启动时只恢复支持的预设。多个窗口同时修改同一份旧布局时，先写入的版本保留，发生冲突的窗口停止保存布局。 可选 `display` 中的 `size` 限 6–72，`zoom` 限 50–300，`font` 与 `keymap` 标识最多 40 位小写字母、数字或短横线。

本机工作区可单独申请 `desktop.workspace.recovery`，默认关闭。由宿主提供四个独立的加密恢复位置。每个位置都需用户确认普通 UTF-8 文件的路径，原文、未保存编辑和路径合计最多 12 KiB JSON。工作区可见时每两秒检查，保存或停止后保留最新核验副本。隐藏、导航、切换项目或撤权均停止保护。下次确认检查该位置时清除已满七天的副本。恢复时由用户决定保留、删除或预览。原路径确实缺失时，`recovery` 事件可带 `missing: true`，工作区只对照备份数据并恢复到未命名副本。禁止重建旧路径、将文件正文写入布局、借用其他面板的存储权限。

使用 `desktop.insertDraft` 的独立工作区可支持拖动文件至所属会话的输入框。宿主确认应用内手势、所属窗口和输入区位置，2.5 秒内最多拉取一次 `window.workrpiDroppedPaths?.()`。返回值为最多 16 个项目相对路径的 JSON 数组字符串，最长 4096 UTF-8 字节，过期或不可用时返回 `null`。确认前后宿主分别核对授权和路径。拒绝隐藏路径、目录、链接和迟到响应。原生确认只追加路径，不能发送会话或自动执行操作。

独立工作区使用 `inspector.tabs` 的项目级单面板和 `desktop.workspace.launch`。需要交互伪终端时另申请 `desktop.workspace.terminal`。`desktop.workspace.follow` 限本机工作区，经授权并手动开启后，只接收当前会话成功写入的相对文件路径和可用行号。切换会话或隐藏工作区后停止。可选 `desktop.workspace.review` 配合已授权的布局活动路径，允许用户为下一轮逐个确认最多八个文件，分别记录前后快照，每份文本上限 256 KiB。配套宿主也可在同一额度内原生预登记项目已有目录中的缺失路径。仅在下一轮有一次成功写入、后续编辑均按顺序完成、所有回执和补丁与结束版本都核对通过时，才可确认移动到不覆盖同名文件的备份。工作区不能发起移动或指定备份位置。只读对照中的可选 `absentBefore` 由宿主记录决定，缺少该字段时不得从空白原文推断路径缺失。已记录的现有空文件按摘要恢复零字节。每次确认后查看一个文件的只读对照，其他记录继续保留。宿主核实两个版本和完整补丁才发送 `verifiedSnapshots: true`。缺少核验时只查看原始差异，恢复操作由宿主复核并确认。同项目其他分栏写入时只暂停相应文件的审核。写入成功或结果不明时，宿主可投递带 `stale: true` 的 `reviewClose` 关闭指定票据，不提供来源身份。可选 `desktop.workspace.context` 仅允许前台会话通过 `plugins.workspace_context` 经原生逐次确认查询当前文件相对路径、光标、选区行号和状态，拒绝传递正文。可选 `desktop.insertDraft` 用于用户确认引用，`desktop.storage.get` 和 `desktop.storage.set` 必须成对声明以恢复布局。所有动作都要求 `localOnly: true`，不向脚本提供宿主命令调用方法。旧版启动授权不授予终端权限。工作树链接只能导航到已单独登记、启动和授权的目标工作区。宿主验证真实目录身份与关联，禁止把相邻工作树加入当前项目沙箱。宿主验证配套运行包并单独向用户确认项目访问。普通面板的网络和体积限制保持不变。使用该能力的常规包需声明 `>=0.1.94, <0.2.0` 并配套支持该能力的宿主。配套 macOS 桌面支持一次导入包含小型入口 TAR 和运行包的本地 ZIP。本机归档检查期间 `resources.status` 的 `pending` 为真，`form_open` 表示正在等待确认。安装前核对 TAR 与两个摘要声明，确认后仅解出 `runtime/`，校验成功才登记插件。普通 TAR 路径保持兼容，构建和校验见 [OpenIDEA 工作区](../plugins/idea-sidebar/README.md)。

可在插件目录加入 `panels/component.json`。它的 ID 和版本与插件清单一致，`panels[].entry` 指向 `panels/` 下的 HTML，单个入口上限 64 KiB。打包器收录组件清单和声明的 HTML。会调用宿主能力的面板需要支持交互桥和对应能力的 WorkrPi。[定时任务宿主接入](../plugins/job-scheduler/HOST_INTEGRATION.md)

TAR 上限 32 MiB，最多 512 条记录，清单上限 64 KiB。本仓库打包器从声明的资源、面板和后台脚本收集归档内容。路径使用可移植的 ASCII 文件名，禁止链接、特殊条目、大小写冲突、`..`、GNU/PAX 扩展头及拼接归档。完整字段和路径限制以 WorkrPi 的解析器为准。

## 后台脚本与授权

以[项目测试](../plugins/project-runner/plugin.json)为例，`plugin.json` 中的 `background` 声明如下。

```json
{
  "activation": "project",
  "permissions": [
    "background.run",
    "background.host.setUiItems",
    "background.host.tasks.status",
    "background.host.observeLifecycle"
  ]
}
```

| `activation` | `background.host.*` | 插件目录和 TAR 中必须提供的文件 |
| --- | --- | --- |
| `project` | 至少一项 | `background/project.js` |
| `startup` 或 `onDemand` | 无 | `background/main.js` |
| `startup` 或 `onDemand` | 至少一项 | `background/main.js` 和 `background/project.js` |

每个脚本必须是非空白 UTF-8 普通文件，不含 NUL，最多 256 KiB。`background/` 只放表中对应的入口。缺少、重复或多出的文件以及符号链接都会导致校验失败。未声明 `background` 时不可附带后台脚本。

`permissions` 必须含 `background.run`，共最多 32 项且不可重复。`project` 只能再申请宿主允许的 `background.host.*`。设备脚本可另申请后台钩子、工具、服务、事件或 `background.connect.<其他插件 ID>`。拦截和变换钩子还需 `background.hooks.observe`。双脚本包中的 `background.host.*` 只供项目脚本使用。

项目脚本按宿主 `work-plugin-api/src/background.rs` 的白名单逐项申请，不能从面板授权推导。浏览器操作、`desktop.takeUiAction`、`desktop.capabilities.get` 和 `desktop.sessions.open` 等不能转为后台权限。`runWorker` 点击需 `background.host.receiveUiAction`。`background.host.tools.call` 需非空 `limits.directTools`，凭据操作需非空 `limits.domains`。面板不能声明 `background.*`。安装时单独核对每项后台权限，命令行使用重复的 `--grant-background`，面板仍用 `--grant-panel`。升级时旧授权不会自动扩展。

## 依赖与宿主兼容性

在 `plugin.json` 中集中维护版本和依赖。以下示例取自 [Token 用量](../plugins/token-usage/plugin.json)。

```json
{
  "schemaVersion": 2,
  "id": "token-usage",
  "version": "2.0.0",
  "engines": { "work": ">=0.1.89, <0.2.0" },
  "dependencies": [
    { "kind": "extension", "name": "rpi-context", "version": "^0.2.0" }
  ]
}
```

`scripts/pack.py` 会生成 `plugin-dependencies.json`，包含清单格式版本 `schemaVersion`、各插件的 ID、版本、`engines`、`dependencies`、原生资源版本和面板所需的 `panelCapabilities`。有后台脚本的插件另含 `background` 对象，记录 `activation` 和按名称排序的 `permissions`。无后台的条目省略该字段。宿主还会在解析归档时核验实际支持的面板能力。标签构建还包含 `releaseTag`。发布时逐包回读 TAR，核对脚本和权限索引。带后台脚本的包必须提供依赖索引，早期没有依赖索引的无后台包仍可镜像。旧版 `plugin-index.json` 格式保持不变，安装时以经过校验的 TAR 内清单为准。

支持自动安装的 WorkrPi 在用户确认后复用兼容的全局资源，按需从官方目录下载缺失的 `extension` 和 `package`。单个 `skill` 可随包提供，或用 `bundle` 指定官方集合，例如 `{"kind":"skill","name":"rpi-release","bundle":"rpi-skills-rpi","version":"^0.1"}`。未指定集合的外部技能须已全局安装。旧版 WorkrPi 需手动安装外部依赖。

宿主版本或能力不匹配时禁止安装。依赖版本冲突、摘要不符、官方目录无兼容版本或下载失败时，不覆盖已有资源，不注册插件。安装不会自动启用会话资源。添加 `bundle` 等新字段时，须将 `engines.work` 下限设为支持该字段的宿主发行版本。

## 截图配方与采集

每个插件提交 **3–10 张面向发布页的宣传图**。AI 和维护者从 `plugins/<插件目录>/plugin.json` 的 `screenshotCapture` 字段读取采集配方，将成品 PNG 保存到同一插件的 `screenshots/` 目录。

### 宣传图标准

- **封面**放在第一张，选能直接看出插件用途的真实画面，例如带有演示数据的功能面板或完成一次操作后的结果。缩到约 320 像素宽时，仍应能辨认主要功能和视觉焦点。
- **功能图**每张展示一个场景，优先覆盖入口、关键操作和结果。选择能读懂操作的画面，保留必要的导航或上下文。实际工作流使用终端时，可以展示真实命令和输出。
- **版式**优先使用 16:9 横图，推荐导出为 1920 × 1080。保持同组图片的主题、缩放和留白一致。裁切后应保留关键控件和结果，必要时可使用留白适配画布。文字在原尺寸下应清晰可读。
- **画面**使用实际运行的插件和可公开的示例数据。裁掉无关窗口、通知和调试信息。可以添加简短标题或标注，避免遮挡关键内容。界面、数据和结果以实际采集画面为准。

### 采集步骤

`screenshotCapture.setup` 按顺序写安装后需要完成的准备工作，包括测试项目、演示数据和要启用的原生资源。`screenshotCapture.screenshots` 的每个条目包含 `file`、`alt`、`steps` 和 `expect`。`file` 是 `screenshots/` 中的唯一文件名，使用小写字母、数字和连字符。`alt` 用一行说明画面，最多 200 字符。`steps` 写明从已完成 `setup` 的状态出发，要点击的入口、输入的值和等待条件。`expect` 写明截图前必须看到的文字、界面或结果。单张 PNG 上限 5 MiB。

可直接参考仓库内的采集配方。[评审工作台](../plugins/review-workbench/plugin.json) · [定时任务](../plugins/job-scheduler/plugin.json) · [Agent 群聊](../plugins/agent-group-chat/plugin.json)

1. 在兼容的 WorkrPi 桌面中导入此版本的本地 TAR。按配方的 `setup` 准备独立测试项目，只使用可公开的演示数据。首次还没有 PNG 时，可按下文用 `--target` 生成本地 TAR。
2. 从 `setup` 完成后的状态执行每张图的 `steps`。等实际画面符合 `expect` 后，用桌面自动化工具截取目标窗口。在插件目录下创建 `screenshots/`。macOS 上已通过桌面工具获取窗口 ID 时，在仓库根目录使用以下命令直接保存。将 `work_window_id` 设为目标窗口 ID，`plugin_dir` 设为 `plugins/` 下的插件目录名，`shot_file` 设为当前条目的 `file`。也可按 `Shift+Cmd+4`、空格，再点击目标窗口，将 PNG 移到指定路径。

   ```sh
   screencapture -x -o -l "$work_window_id" "plugins/$plugin_dir/screenshots/$shot_file"
   ```
3. 按宣传图标准裁切并导出 PNG。逐张打开成品，确认内容符合 `expect`，关键文字清晰，画面只含可公开的内容。再以约 320 像素宽预览封面，检查功能焦点是否清楚。缺少桌面、截图权限或目标画面时，记录具体缺项，等实际画面可见后再提交对应 PNG。
4. 提交清单和 PNG。常规构建校验已填写的配方，允许先提交配方，补齐图片后再发布。已有 `screenshots/` 的插件须提供配方声明的全部图片。稳定发行只校验标签指定的插件，要求它提供配方和合格的 3–10 张图。构建校验图片数量和 PNG 文件，视觉质量按宣传图标准验收。

## GitHub 构建

推送到 `main`、提交 PR 或手动触发时，Actions 在 macOS、Linux 和 Windows 的 ARM64 与 x86_64 原生运行器上构建 workspace。各 `cdylib` 需输出在 Cargo 的 `release/` 根目录。macOS 库使用 `.dylib`，Linux 使用 `.so`，Windows 使用 `.dll`。打包器从 `build/native/<平台>-<架构>/<库文件名>` 读取构件，按清单中的 `targets` 路径写入 TAR。

分支和 PR 构建在六个平台全部通过后打包，每个清单生成一个 `<id>-<version>.tar` 和对应 `.sha256`。这些包和已有截图一起进入 Actions 的 `rpi-work-plugins` 构建产物，供官网发现和测试。

## 独立插件发行和 CDN 镜像

推送 `<插件 ID>-v<清单版本>` 标签发布单个插件的稳定版，例如 `agent-group-chat-v0.3.2`。用 `<插件 ID>-v<清单版本>-preview` 发布预览版。标签里的 ID 和版本必须与同一提交中的一个 `plugin.json` 一致。构建产物和 GitHub Release 各包含该插件的一份多平台 TAR、`.sha256`、安装索引、截图索引和已提供的 PNG。稳定版要求截图齐全，预览版允许先发布安装包。发布前校验资产的 SHA-256，并与 GitHub 草稿中的文件逐一核对。归档有改动时递增插件清单版本。

独立发行的下载路径为 `/releases/download/<tag>/<id>-<version>.tar`。已有安装客户端继续使用 `/releases/latest/download/plugin-index.json` 中的旧版目录。独立 Release 不更新该入口。稳定版资产在配置 RustFS 后自动镜像到对应标签的版本路径，并通过 HTTPS 回读校验。提供 `RPI_RUSTFS_ENDPOINT`、`RPI_RUSTFS_BUCKET`、`RPI_RUSTFS_ACCESS_KEY`、`RPI_RUSTFS_SECRET_KEY` 后可从 `main` 手动触发工作流，填写 `cdn_release_tag` 补传已发布的稳定版本。`RPI_CDN_BASE_URL` 可覆盖公开 CDN 入口。

### 独立工作区完整包

`plugin-index.json` 保持 v1 TAR 格式。单插件版本目录另含 `plugin-workspaces.json`、`<id>-<version>-workspace-<platform>.zip` 及同名 `.sha256`。索引的 `schemaVersion` 为 1，`releaseTag` 必须匹配当前标签。当前每个工作区 TAR 绑定一个平台。`workspaces` 中的一条记录包含 `platform`、`file`、`sha256`、`size`、`tarSha256`、`runtimeSha256`、`runtimeFiles`、`runtimeBytes`。文件名由版本和平台确定，不能指定外部 URL。ZIP 内必须包含与发行目录逐字节相同的常规 TAR。`-local.tar` 只用于配套开发宿主。

运行包可在记录中附加 `blocks`。各项是 ZIP 文件中的 `[起始字节, 字节数, 压缩字节的 SHA-256]`，依次递增且互不重叠。单块 1 到 4,194,304 字节，最多 96 块，整个清单上限 16 KiB。打包器从至少 1 MiB 的压缩文件内容开始分块，跳过 ZIP 头部。无分块时仍能整包安装。宿主仅从同一来源、同一插件且已经成功登记的临时下载中复用命中数据。分块复核后仍须校验完整 ZIP、内层 TAR 和解压运行包。服务端忽略首个 Range 请求时可接收完整响应。部分响应须精确匹配请求范围和总大小。自定义 HTTPS 目录不得重定向。官方发行资产仅允许一次到 GitHub 指定资产域的 HTTPS 跳转。

在仓库根目录生成普通预览 TAR 后，用下列命令在同一版本目录添加完整包，随后独立复核。使用未含同名资产的目录。命令不上传、发布或安装。

```sh
python3 tests/test_workspace_bundle.py
python3 scripts/workspace_bundle.py idea-sidebar-v0.6.17-preview --assets dist/idea-sidebar-0.6.17-preview --bundle dist/idea-sidebar-0.6.17-macos-aarch64
python3 scripts/workspace_bundle.py idea-sidebar-v0.6.17-preview --assets dist/idea-sidebar-0.6.17-preview
```

构建器检查路径与大小、大小写碰撞、运行摘要、TAR 和清单绑定，写入后从 ZIP 回读，拒绝覆盖旧产物。发布前再次核验，缺少完整包时拒绝发布独立工作区。历史普通目录仍可核对。OpenIDEA 标签在 Apple 芯片运行器上使用 `plugins/idea-sidebar/build_market.sh`。预览和稳定标签仍分别适用原有截图规则。

### 公开截图目录

先从安装目录 `plugin-index.json` 读取 `releaseTag`。使用同一来源的版本目录取得 `plugin-screenshots.json`，按插件 `id` 和 `version` 找对应条目，再把每张图的 `file` 拼到该版本目录。GitHub 和 CDN 使用相同的相对路径。

| 来源 | 版本目录 |
| --- | --- |
| GitHub | `https://github.com/pi-rust/rpi-plugins/releases/download/<releaseTag>/` |
| CDN | `https://assets.bigfisharc.cn/rpi-plugins/releases/download/<releaseTag>/` |

例如标签 `review-workbench-v0.1.2` 的第一张 CDN 截图地址为 `https://assets.bigfisharc.cn/rpi-plugins/releases/download/review-workbench-v0.1.2/review-workbench-0.1.2-screenshot-01.png`。CDN 以 `image/png` 提供图片。历史发行没有截图目录时，调用方仍可使用安装目录。

截图目录包含 `schemaVersion`（整数 `1`）、对应发行的 `releaseTag`，以及 `plugins` 数组。每项包含 `id`、`version` 和按显示顺序排列的 `screenshots`。截图条目包含 `file`（`<id>-<version>-screenshot-<两位序号>.png`，从 `01` 开始）、`alt`（替代文本）和 `sha256`（PNG 字节的小写十六进制 SHA-256）。采集步骤存放在源码清单的 `screenshotCapture` 字段。

## 本地构建和导入

以下命令在 Apple Silicon macOS 构建当前示例。其他平台替换 Cargo target、平台键和库名。

```sh
cargo build --release --locked --workspace --target aarch64-apple-darwin
mkdir -p build/native/macos-aarch64
cp target/aarch64-apple-darwin/release/*.dylib build/native/macos-aarch64/
python3 scripts/pack.py --target macos-aarch64
```

单平台包的文件名以 `-local.tar` 结尾，仅用于测试。桌面按插件 ID、版本和实际 TAR 摘要判断是否是同一发行件，测试单平台包与正式多平台包时请使用隔离的测试数据。完整包省略 `--target`。

## 安装和升级

桌面先预览并由用户确认，再经本机节点安装和回读原生全局资源，随后写入桌面注册。只包含界面贡献的插件可直接注册。停用或移除桌面插件后，原生资源仍可被其他项目和会话选用。升级插件时递增清单的 `version`。若改变了同名原生资源，先通过 rpi 原生资源管理器处理已有版本和引用，或为新版采用新资源名。若插件继续使用原有资源，可携带相同内容或使用精确的全局引用。
