# 项目知识库

[English](README.en.md) · [回归测试](../../tests/official/README.md)

0.2.2 适用于 WorkrPi `>=0.1.94, <0.2.0`。安装时核对本机权限。可从项目树或会话输入区「选择上下文 → 选择项目文档」打开同一个项目面板。打开入口不会自动检索、读文件或写入草稿。

## 收藏消息与关联文档

- 点击用户或助手消息旁的「收藏消息」或「关联项目文档」。会话面板通过 `desktop.takeUiAction` 领取一次消息行标识。前者可留空路径，后者需要手动填写项目相对文档路径，例如 `docs/guide.md`。核对后点击「保存收藏」。同一消息可关联多个不同路径。
- `desktop.observeWorkspace`、`desktop.observeSession` 用于核对本机节点、项目和会话。`desktop.storage.get` 和 `desktop.storage.set` 用于读取、保存和确认移除。每个会话的收藏最多 15 KiB，保存在本机，重启后仍可查看。插件只保存标识和填写的路径，不申请读取聊天正文的权限。不要填写敏感信息。
- 点击「查看收藏」，选择记录后可预览并手动追加标识和路径到草稿，也可确认移除。路径只作线索，文件是否存在及原文需要在项目面板重新检索核对。消息行标识不能保证永久定位。切换会话后重新打开。拒绝新权限不影响原项目面板。

## 检索与引用

项目面板使用 `desktop.files.search`、`desktop.files.read` 和 `desktop.insertDraft`，按需检索，不建立向量索引。

1. 输入项目相对目录或留空。按正文或文件名检索单行关键词（最多 256 字节）。宿主先搜索目录下可见文件，面板筛选 Markdown、MDX、TXT、RST 或 AsciiDoc。宿主结果上限 100 条，遇到截断请缩小目录。宿主也会跳过体积过大或不可读的文件。
2. 点击命中行，查看前后各一行。按文件名搜索时预览文件开头。面板读取上限 512 KiB，单个片段最多 3000 字节。选择最多五条引用，草稿总量限 4096 字节。
3. 查看完整引用和文件摘要，检查是否允许分享。写入前自动复核 SHA-256，发生变化时先核对新位置。核对草稿后手动发送，发送前若源文有变化请重新生成。关闭面板清空选择，草稿独立保留。可从资源目录卸载。

可调整起止行，添加问题后核对草稿字节数。检查到原文移动时，只有完整行内容在同一文件中唯一匹配才会提供新位置。核对后更新会再次检查文件，仍需另点「写入草稿」。原文已改、重复或无法读取时停止，请重选或恢复授权后重新核对。双浏览器已覆盖上述情况，仍需验证桌面跨项目切换。

## 离线验证

在仓库根目录运行 `node tests/official/project-knowledge.cjs`，加 `WEBKIT=1` 复测。项目面板沿用官方模板，会话面板单独生成。

```sh
python3 -B -c 'import sys,pathlib;sys.path.insert(0,"scripts");import build_official_panels as b;p=pathlib.Path("plugins/project-knowledge");(p/"panels/bookmarks.html").write_bytes(b.build(p/"src/bookmarks.html"))'
```
