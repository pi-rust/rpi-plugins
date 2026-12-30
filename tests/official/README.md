# 官方插件回归

在仓库根目录运行。使用 Python 3.11+、Node、同级 rpi-work 源码和对应构建的 CLI。当前全量安装需使用 WorkrPi `>=0.1.94, <0.2.0`。桌面回归还需要宿主的测试依赖、可执行的 rpi 和本机桌面会话。通过 RPI_WORK 指定其他宿主源码目录。仅测试可信的本地构建。

## 全量检查

```sh
export RPI_WORK="$PWD/../rpi-work"
export NODE_PATH="$RPI_WORK/tools/node_modules"
npm ci --prefix scripts/panel/vendor --ignore-scripts
"$RPI_WORK/tools/node_modules/.bin/playwright" install chromium webkit
python3 scripts/build_official_panels.py
python3 scripts/build_official_panels.py --check
(cd "$RPI_WORK" && cargo build --locked --bin rpi-work)
(cd "$RPI_WORK/apps/work-desktop" && cargo build --locked --bin work-desktop)
out=$(mktemp -d)
python3 tests/official/suite.py "$RPI_WORK/target/debug/rpi-work" --out "$out" \
  --mac --desktop "$RPI_WORK/apps/work-desktop/target/debug/work-desktop"
```

- 每项源码为 `plugins/<id>/src/official.html`，共享模块在 `scripts/panel`。生成的 `panels/main.html` 随插件提交。只检查含上述源码的插件。
- 输出目录必须为空。每个插件先用 Chromium、WebKit 加载真实桌面消息桥、模拟原生返回，检查交互、异常、深色主题与窄栏。PREVIEW_DIR 可保存部分浏览器画面供排查，不能作为发行截图。
- 用打包器生成单项预览 TAR 和校验文件，隔离 CLI 的用户、数据与资源目录。验证授权、安装、列表、技能脚本和移除。CLI 移除插件会保留全局资源。临时目录测试结束后整体销毁。
- `--mac` 用本机 clang 直接编译宿主 panel_mac.m，检查原生挂载、握手、初始请求和销毁，包含定时任务面板。非 macOS 省略该开关。
- `--desktop` 使用宿主的测试服务器与临时项目，启动独立桌面窗口，核对每个插件实际授权与所选面板。依赖宿主具备 plugins.permissions、plugins.open_panel 和 plugins.panels。没有桌面环境时可省略，需单列补测。

## 单项复现

```sh
node tests/official/merge.cjs
node tests/official/project-runner.cjs
WEBKIT=1 node tests/official/project-runner.cjs
python3 tests/official/test_skills.py -v
out=$(mktemp -d)
python3 scripts/pack.py --release-tag project-runner-v0.2.2-preview --out "$out"
python3 tests/official/install.py "$RPI_WORK/target/debug/rpi-work" "$out/project-runner-0.2.2.tar"
```

如有可信的上一版候选包，可在单项安装命令后追加 `--previous /path/to/project-runner-0.1.0.tar`。保留各自同名的 `.tar.sha256`。额外授权缺失时检查旧版登记仍在，随后按新版清单授权、升级、核对版本并卸载。若随包技能改名，还会逐字节核对新旧 SKILL.md 和脚本。

技能测试仅访问临时 SQLite、Unix 套接字模拟引擎、本机 SSH 配置展开与替身 CLI，不连接外部目标。桌面项目操作集成测试可在 rpi-work/apps/work-desktop 执行 `cargo test --locked --bin work-desktop data::plugin_project::tests`。

[交付清单](../../docs/OFFICIAL_PLUGINS.md)列出剩余验收。稳定发行还须在目标桌面完成真实操作、切换项目、关闭重开、拒绝授权、失效授权和卸载，按各自截图配方核对可公开的真实画面。

在同一宿主目录执行 `cargo test --offline --locked --bin work-desktop data::plugin_project::network::tests` 检查公网地址规则。实际公网请求另用获准的无敏感数据接口和前台原生确认验收。API 配置复现步骤见[插件说明](../../plugins/api-client/README.md)。

## 工作区入口验收

运行 `python3 tests/test_plugin_dependencies.py` 校验清单。运行 `node tests/official/file-compare.cjs` 和 `WEBKIT=1 node tests/official/file-compare.cjs` 检查每次挂载只取一次上下文。确认授权被拒或路径非法时仍可手动比较，迟到的回包不会覆盖用户输入。

在匹配版本的本机测试项目，从项目树分别打开 SQLite 查询、文件与目录对比、项目测试，核对中央工作区、编辑器页签与底部面板。右键选择文件、目录各一次，核对左侧路径与模式、右侧为空、无自动读取或写入。普通打开时应能手动填写。升级文件对比时用 `--previous` 检查仅沿用旧授权会被拒绝并保留旧版登记。

## 文件保存验收

`merge.cjs` 直接使用面板内联的同一份行比较和三方合并算法。全量检查覆盖左右互换、单方和双方修改、重叠删除、同点插入及大范围变更。两种浏览器用测试替身校验申请写入的路径、原摘要和内容，以及拒绝、外部变更和回读异常。宿主 Rust 测试单独验证真实本机项目的保存结果。

前台人工验收请用临时项目。为基准、左、右分别写入三份同名文件的不同版本，选取冲突后取消原生提示，确认三个文件均未变动。再次保存并确认仅左侧变化。Markdown 修改后在其他编辑器中先保存不同内容，确认面板拒绝覆盖。重新读取后测试正常保存、拒绝、切换项目和撤权。核对系统提示中的目标文件和全文，记录目标平台、版本和磁盘结果。

## 可选的 SSH 回环联调

在 macOS 上使用临时 Ed25519 密钥、独立 known_hosts 文件和回环端口。OpenSSH 客户端只访问测试服务。服务端仅返回示例文本，不执行命令。验证系统和单服务查询、错误指纹、拒绝认证及命令期间断连。测试依赖不进入安装包。第二条测试命令另需已生成的四个技能包和 RPI，会核对安装目录内脚本与源码一致后运行。

```sh
deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund ssh2@1.17.0
NODE_PATH="$deps/node_modules" node tests/official/ssh_loopback.cjs
NODE_PATH="$deps/node_modules" python3 tests/official/session.py "$RPI_WORK/target/debug/rpi-work" "$out" --ssh
```

## 宿主任务和真实会话

```sh
python3 tests/official/runner_host.py
python3 tests/official/session.py "$RPI_WORK/target/debug/rpi-work" "$out"
```

第一条从指定源码复制未改动的 project_task.rs 与 jobs.rs 到临时 Rust 工程，离线编译并在临时项目执行四套固定命令。需要 Rust 2024、缓存好的依赖、Git、npm 和 Python。测试不会调用原生确认框。

第二条只对本仓库生成的可信包运行。它安装四个技能，启动本地回环模型替身，用真实 RPI 读取已安装的 SKILL.md 并从临时项目调用 SQLite 脚本。预先写入 104 和 17，同时保持 WAL 中 109 的写事务尚未提交。模型替身只请求固定的参数化查询，检查返回 104，排除 17 和 109。另用 `test_skills.py` 核对提交后可读、独占锁等待失败和释放后恢复。测试目录随执行结束清理，不向外部模型发送数据。独立运行此项时把 `$out` 替换为含四个 TAR 的目录。

## 可选的真实 Docker 验收

在已有 Colima default 的 Linux arm64 引擎上运行。需要 docker、docker-compose、clang 和 ld.lld。该验收会在引擎中导入一份本地生成的微型测试镜像，创建随机命名的临时 Compose 项目，包含两个 worker 副本和一个 TTY 容器。仅输出三行固定值，使用只读根文件系统，禁用网络、卷、外部拉取和额外能力。测试会清理本次镜像与容器，并检查清理结果。如进程意外中断，请按打印的随机项目名核对残留。

```sh
python3 tests/official/session.py "$RPI_WORK/target/debug/rpi-work" "$out" --compose
```

先执行真实 RPI 参数绑定查询，再直接用隔离目录内已安装的 Docker 技能脚本核对 Compose 标签、跨目录隔离、多副本、健康状态、退出码和两种日志格式。仅复查脚本时可单独执行 `python3 tests/official/compose_host.py`，也会创建临时容器。默认全量测试仅使用模拟引擎。

## 比对桌面返回值与原生面板

先完成全量检查，保留同一份源码与输出目录。在 macOS 上运行下列命令。

```sh
cli="$RPI_WORK/target/debug/rpi-work"
desktop="$RPI_WORK/apps/work-desktop/target/debug/work-desktop"
python3 tests/official/contract.py "$cli" "$desktop" "$out"
python3 tests/official/live.py "$cli" "$desktop" project-runner
```

第一条测试创建有部分暂存变更的 Git 仓库和示例文件。真实桌面返回 14 份 Git 与文件查询结果，再用宿主原生 WebKit 组件加载 13 个面板的临时副本，按参数匹配并回放这些结果。工作区、存储、空闲任务使用测试数据。包含基准文件上的三方冲突选择、Markdown 实时编辑和 JSON Pointer 提取。不会触发文件替换。四个带技能的面板仅检查请求预览。API 从真实文件响应加载配置，检查 URL 拼装和离线样本断言。未操作正式会话，也不向外部系统发送请求。

第二条测试需使临时 WorkrPi 窗口处于前台，并保持目标页签或面板可见。末尾可指定一个或多个插件 ID。仅给临时副本增加本地存储回执，未收到回执或场景失败时以非零退出。请结合前台界面诊断，无法仅凭缺少回执判断失败原因。此测试不能替代手动确认、重启、撤权和完整业务验收。

## 汇总候选包

```sh
python3 scripts/bundle_official_candidates.py "$out" "$out/../$(basename "$out")-candidates.zip"
(cd "$out" && shasum -a 256 -c SHA256SUMS)
```

选择尚不存在的 ZIP 路径。打包器按当前源码重新构建比对 TAR 和校验文件，检查权限、资源声明和目录中是否有多余包，写入安装说明和总校验表。不要使用诊断副本制作候选包。
