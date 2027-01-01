# OpenIDEA 服务与桌面验证

[English](PLATFORMS.en.md) · [1.0 交付清单](ROADMAP.md)

当前可安装的本地预览适用于 Apple 芯片 Mac 和配套 WorkrPi。平台检查使用 [OpenIDEA v0.1.64 官方发行件](https://github.com/l0ng-ai/openidea/releases/tag/v0.1.64)。校验值固定在 [server_assets.py](server_assets.py)。接入其他桌面前继续拒绝在不受支持的平台启动。

| 平台 | 已取得的证据 | 缺少的证据 |
| --- | --- | --- |
| macOS ARM64 | 官方服务、原生 WKWebView、本地安装和卸载、WebKit 编辑与回归 | 前台连续确认、物理双屏和输入法，正式签名与公证 |
| Linux ARM64 | 官方 ELF 校验、ARM64 容器服务、Mac WebKit 编辑、真实 PTY 和容器内回读 | Linux 桌面安装、实际 WebKitGTK 挂载、进程隔离和工具链 |
| Linux x64 | 官方 ELF 校验、ARM64 容器中运行 x64 服务、Mac WebKit 编辑、真实 PTY 和容器内回读 | 原生 x64 与 Linux 桌面全流程 |
| Windows ARM64、x64 | 官方压缩包完整性、PE32+ 与机器类型 | 两种 Windows 环境的服务启动、WebView2、受限进程、安装和升级 |
| Intel Mac | 按用户要求免验 | 不列入通过项 |

## 离线复测

从官方发行页下载 `openidea-server-{linux,windows}-{aarch64,x86_64}.gz` 四份原件，放在同一个独立目录。设置 `ASSETS` 为该目录，`BUNDLE` 为按当前源码生成的 Apple 芯片 Mac 运行包解压目录。在仓库根目录执行以下命令。

```sh
python3 plugins/idea-sidebar/tests/test_server_assets.py
python3 plugins/idea-sidebar/server_assets.py "$ASSETS"
python3 plugins/idea-sidebar/tests/linux_service.py "$ASSETS" "$BUNDLE" --target linux-aarch64
python3 plugins/idea-sidebar/tests/linux_service.py "$ASSETS" "$BUNDLE" --target linux-x86_64
```

Linux 测试需要本机 Docker、已缓存的 `python:3.12-slim`、可执行对应架构的环境和配套 `rpi-work` 的 Playwright WebKit。可用 `--image` 指定本机已有镜像摘要。测试不拉取镜像。容器无外部网络、无宿主目录挂载、无额外系统能力，以非特权用户在限额临时目录运行。只传入校验过的服务和 Web 资源，临时项目在容器中创建。宿主浏览器经回环和容器标准流访问该单一服务。测试验证未授权请求被拒绝、临时 Cookie 不可由页面读取、编辑与 Ctrl+S 保存、路径越界拒绝、容器内回读及退出。另以非特权测试身份 `65532:65532` 在真实 PTY 中创建文件、核对服务令牌环境变量为空、手选终端文字、确认活动终端阻止休眠并关闭终端。0.6.13 在隔离配置关闭自动保存，另开一份有未保存编辑的文件，在 PTY 中用 `mv` 改名。验证 Ctrl+S 被拒绝，只读差异显示核对过的原文与未保存版本，旧路径未重建且新路径字节未变。默认安全策略拒绝创建额外用户和网络命名空间，未放开限制或关闭浏览器沙箱。勿将容器作为生产工作区启动方式。

## 两个独立的工作区服务

在 Apple 芯片 Mac 上，将 `BUNDLE` 指向 0.6.16 的本地 ZIP 解压目录。从仓库根目录运行下列两项检查。

```sh
python3 plugins/idea-sidebar/tests/mac.py "$BUNDLE" --web --two-services
python3 plugins/idea-sidebar/tests/mac.py "$BUNDLE" --web --two-services --worktree
```

每项都启动两个独立沙箱、临时配置、回环端口和 WebKit 浏览器上下文。服务相互拒绝对方的 Cookie。两个编辑器先同时保留不同的未保存文字，再依次保存。共享项目时，后保存的编辑器可只读对照两份内容，先保存的内容留在磁盘。使用 Git 关联工作树时，同名文件分别保存，两侧从磁盘回读。结束后分别检查两个服务的进程。此测试不覆盖两个物理窗口中的原生确认或双 Agent 操作。

两条命令去掉 `--web` 即可分别用两个 AppKit 窗口挂载 WKWebView。夹具要求两个视图使用独立的网站数据存储，模拟编辑与失焦，读取实际文档状态并检查销毁。Apple 芯片 Mac 验收时两窗均被系统遮挡，物理前台交互尚未验证。

## 在 0.1.94 宿主验证市场包

将 `RPI_WORK` 指向配套宿主源码，传入编译好的 CLI 与桌面可执行文件路径。隔离夹具核对市场资产和复制后的 ZIP，将入口 TAR 安装到临时配置，再请求本地 ZIP 信任预览，运行包保持未安装。应用包需与源码版本一致，确保启动状态正确。本轮用 `51f4ebdd` 的本机签名调试构建，下载测试另用回环 HTTPS 服务。公开发行二进制与线上发行源仍待验证。

```sh
python3 plugins/idea-sidebar/tests/registration.py dist/idea-sidebar-0.6.17-preview --market-preview --cli "$CLI" --desktop "$DESKTOP"
```

## TypeScript 子进程内存设置

在 Apple 芯片 Mac 的 0.6.15 运行包中，按默认 ⌘+Shift+A 查找 `Language Servers`，筛选 `typescript-language-server`，选中该服务并展开 `Startup`。在 `Global` 页的 `Initialization options` 对象里添加 `"maxTsServerMemory": 512`，确认前保留已有的其他字段。配置为空时可填 `{"maxTsServerMemory":512}`。启动设置变更会重启相应的语言服务。这里的 `Global` 指当前隔离工作区的临时配置。不要选择写入项目的 `This project`。

`512` 为测试值，单位 MiB。它限制每个 `tsserver` 的 V8 旧生代堆。大型工程可能需要更高的值。总常驻内存、其他语言服务、终端和磁盘用量需另行监测。关闭服务再以新配置启动后恢复默认。用 `python3 plugins/idea-sidebar/tests/mac.py "$BUNDLE" --web --ts-memory --restart` 复测，检查输入格式、取消、保存、实际进程启动参数、类型诊断和重启后的状态。

## 调试器候选的沙箱限制

0.6.4 运行包的 Node.js 配合下列独立测试输入，在 Apple 芯片 Mac 上连续两次验证。js-debug 能监听回环地址，沙箱内客户端连接返回 `EPERM`。debugpy 通过标准流完成 DAP 初始化，发出启动请求后等待启动器连接超时。独立 Python 回环测试也返回 `EPERM`。目标程序没有执行，测试完成后核对进程组退出。仅证明当前拒绝路径，未验收断点、单步或变量检查。调试器和独立 Python 均未装进运行包，未扩大网络权限。

使用 Python 3.12+，将下列原始归档按表中名称放在独立的 `DEBUG_ASSETS` 目录，`BUNDLE` 指向解压的 0.6.4 本地包。测试先比对锁定摘要和可执行文件签名，然后只在临时目录运行。两种微软调试器使用 MIT 许可。独立 Python 的第三方许可和分发检查仍待完成。

- [Microsoft vscode-js-debug v1.151.0](https://github.com/microsoft/vscode-js-debug/releases/tag/v1.151.0) `js-debug-dap-v1.151.0.tar.gz` → `js.tar.gz`
- [Microsoft debugpy 1.8.23](https://pypi.org/project/debugpy/1.8.23/) `debugpy-1.8.23-py2.py3-none-any.whl`
- [Astral python-build-standalone 20261215](https://github.com/astral-sh/python-build-standalone/releases/tag/20261215) `cpython-3.13.18+20261215-aarch64-apple-darwin-install_only_stripped.tar.gz` → `python.tgz`

```sh
python3 plugins/idea-sidebar/tests/debug_sandbox.py "$DEBUG_ASSETS" "$BUNDLE"
```

## 后续实机验收

每种架构分别安装配套宿主与插件，检查最低版本、平台和摘要不匹配时拒绝启动。通过原生授权后核对项目根、终端和文件范围，切换会话与项目、撤权、卸载及异常退出时检查旧调用和子进程。远程场景还需在节点端验证文件、进程、授权和断线失效。禁止把本机同名项目作为回退目标。
