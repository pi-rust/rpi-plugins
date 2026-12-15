# 0.2.1 预览版验证

本次发布包含 `git-workbench`、`prompt-manager` 和 `data-toolbox`。每项都有独立的 TAR 和 SHA-256。面板源码在各插件的 `src/official.html`，随包提供生成后的 `panels/main.html`。开发依赖仅用于构建与测试。

验证环境为 macOS arm64、WorkrPi 0.1.61 桌面版和从同一版本标签构建的 CLI。三项通过 Chromium 和 WebKit 交互测试、原生 WebKit 挂载、拒绝未授权安装、从本地 0.2.0 候选包升级、卸载、桌面授权与面板选择检查。浏览器测试使用宿主的消息桥和模拟响应。另在原生 WebKit 中回放了临时项目的 Git 响应，项目上下文和存储使用测试数据。

测试机器锁屏期间无法激活独立桌面窗口，未收到前台交互回执。仍需在活动窗口中验证从项目树打开面板、关闭重开、切换项目、撤销授权和下面的业务操作。其他操作系统尚未做桌面交互验证。

- **Git 变更审查**　在同一文件暂存一行后再改一行，分别查看差异和历史。标记已读后再次编辑文件，检查过期条目会阻止写入草稿。
- **提示词管理**　保存含变量的模板，编辑后恢复上一版。重启后检查收藏和版本，填写变量并确认只有手动操作才会追加草稿。
- **JSON / YAML 工具箱**　将 `{"items":[{"total":104}]}` 转为 YAML，再提取 `/items/0/total`，确认结果为 `104`。输入重复键后应清空旧结果并提示错误。

## 复测

在仓库根目录使用 Python 3.11+、Node.js 22、WorkrPi v0.1.61 源码和对应 CLI。将 `RPI_WORK` 设置为宿主源码路径，在宿主 `tools` 下安装锁定的 Node 依赖和 Playwright 浏览器。以下命令使用空的临时目录。

```sh
set -eu
export NODE_PATH="$RPI_WORK/tools/node_modules"
cli="$RPI_WORK/target/debug/rpi-work"
npm ci --ignore-scripts --prefix scripts/panel/vendor
python3 scripts/build_official_panels.py --check
out=$(mktemp -d "${TMPDIR%/}/work-panels.XXXXXX")
for plugin in data-toolbox git-workbench prompt-manager; do
  node "tests/official/$plugin.cjs"
  WEBKIT=1 node "tests/official/$plugin.cjs"
  python3 scripts/pack.py --release-tag "$plugin-v0.2.1-preview" --out "$out/$plugin"
  python3 tests/official/install.py "$cli" "$out/$plugin/$plugin-0.2.1.tar"
done
```
