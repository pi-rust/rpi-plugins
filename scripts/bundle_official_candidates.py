"""Verify local TARs against source and assemble a local QA bundle, never a release."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

from build_official_panels import build
from pack import bundle_path, pack
from plugin_dependencies import from_archive


def panel_entries(plugin, component):
    """Check generated entries, including secondary panels built from named templates."""
    entries = []
    for panel in component["panels"]:
        entry = panel["entry"]
        bundle_path(f"panels/{entry}", "panels")
        source = plugin / "src" / ("official.html" if entry == "main.html" else entry)
        output = plugin / "panels" / entry
        if build(source) != output.read_bytes():
            raise ValueError(f"Stale panel {output}")
        entries.append(output)
    if plugin / "panels/main.html" not in entries:
        raise ValueError(f"Missing official panel in {plugin}")
    return entries


def bundle(folder, destination):
    root = Path(__file__).resolve().parents[1]
    entries, rows, checks = [], [], []
    with tempfile.TemporaryDirectory() as tmp:
        for source in sorted(root.glob("plugins/*/src/official.html")):
            plugin = source.parents[1]
            manifest = json.loads((plugin / "plugin.json").read_text())
            name, version = manifest["id"], manifest["version"]
            if name != plugin.name or manifest.get("dependencies"):
                raise ValueError(f"Unexpected manifest for {name}")
            for resource in manifest.get("resources", []):
                if resource["kind"] != "skill" or resource["source"]["type"] != "bundled":
                    raise ValueError(f"Check resource scope of {name}")
            component = json.loads((plugin / "panels/component.json").read_text())
            panel_entries(plugin, component)
            if "background" in manifest and manifest["background"]["activation"] != "project":
                raise ValueError(f"Unexpected worker activation for {name}")
            for action in component["actions"].values():
                if action.get("localOnly") is not True:
                    raise ValueError(f"Check remote access for {name}")
            if not component["actions"] or "receipt" in component["actions"]:
                raise ValueError(f"Unexpected test or permissionless panel in {name}")
            manifest.pop("screenshotCapture", None)
            expected = pack(plugin, manifest, None, Path(tmp), None)["sha256"]
            archive = folder / f"{name}-{version}.tar"
            digest = hashlib.sha256(archive.read_bytes()).hexdigest()
            checksum = archive.with_suffix(".tar.sha256")
            if digest != expected or checksum.read_text().split() != [digest, archive.name]:
                raise ValueError(f"Archive or checksum out of date for {name}")
            declaration = from_archive(archive)
            grants = declaration["panelCapabilities"]
            background = declaration.get("background", {}).get("permissions", [])
            checks.append(f"{digest}  {archive.name}")
            entries.extend([archive, checksum])
            rows.append(f'| {manifest["name"]} | {version} | {manifest["engines"]["work"]} | {archive.name} | {"、".join(grants)} | {"、".join(background) or "无"} |')

    if not rows or set(folder.glob("*.tar*")) != set(entries):
        raise ValueError("The directory must contain exactly one candidate and checksum for each official plugin")
    intro = [
        "# WorkrPi 本地候选包", "",
        "仅供隔离环境验收。尚未通过稳定发行验收，不会自动安装。面板依赖本机 WorkrPi 的交互桥和项目权限。", "",
        "解压后运行 `shasum -a 256 -c SHA256SUMS`，按需在资源目录导入单个 TAR。"
        "逐项核对权限和宿主版本，从本机项目树打开面板。若只显示静态说明，请检查前台窗口、版本及权限。", "",
        "SQLite、Docker、SSH 和托管平台审查另需启用随包全局技能及会话工具。"
        "技能处理的数据可能进入模型，卸载面板后全局资源仍可能保留。"
        "项目测试会执行项目脚本，升级前先等待已发起的任务结束。", "",
        "文件与目录对比、Markdown 预览新增本机文件保存授权。三方合并可替换左侧文件，Markdown 编辑可替换打开的文档。"
        "请先备份文件，在系统提示中核对路径和全部内容。每次最多 8192 字节。", "",
        "API 调试新增项目文件读取。配置包含地址模板和预期值，使用前请核对。样本验证不会发送请求。"
        "升级后请核对会话使用 work-sqlite-read-v2、work-compose-read-v2、work-ssh-check-v2 和 work-forge-read-v2。"
        "全局旧技能仍可能保留。Docker 使用 Colima 时需在面板中手动选择。"
        "仅对已核验的 SSH 主机和获准的测试仓库发送请求。", "",
        "日志跟踪每 3 秒核对一次，最多 20 次。统计草稿不含日志原文。"
        "知识库草稿含原文、路径、行号和文件摘要，发送前请确认允许共享。", "",
        "用 CLI 导入时，面板权限逐项使用 `--grant-panel`，后台权限逐项使用 `--grant-background`。"
        "项目后台脚本为 `background/project.js`，可在面板关闭时运行。升级须重新核对两组权限。"
        "拒绝新增权限后请回读原版本和授权，撤权后确认面板及后台操作均失效。", "",
        "| 插件 | 版本 | WorkrPi | 文件 | 面板权限 | 项目后台权限 |", "| --- | --- | --- | --- | --- | --- |",
    ]
    notes, sums = "\n".join(intro + rows) + "\n", "\n".join(checks) + "\n"
    with ZipFile(destination, "x", compression=ZIP_DEFLATED) as archive:
        archive.writestr("README.md", notes.encode())
        archive.writestr("SHA256SUMS", sums.encode())
        for item in entries:
            archive.write(item, item.name)
    with ZipFile(destination) as result:
        if result.testzip() is not None:
            raise ValueError("Corrupt QA bundle")
    (folder / "README.md").write_text(notes)
    (folder / "SHA256SUMS").write_text(sums)
    print(f"Verified {len(rows)} source-matched archives in {destination}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Output folder from tests/official/suite.py")
    parser.add_argument("zip", type=Path, help="New local candidate ZIP path")
    args = parser.parse_args()
    bundle(args.folder, args.zip)
