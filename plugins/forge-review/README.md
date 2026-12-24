# 托管平台审查

[English](README.en.md) · [回归与验收](../../tests/official/README.md)

0.2.0 候选版。在本机项目中安装 TAR，核对面板唯一权限 `desktop.insertDraft` 及随包技能 `work-forge-read-v2`。从项目树打开「托管平台审查」，填写参数、检查预览并写入会话草稿。核对项目、目标和数据范围后手动发送。面板不执行命令，结果在会话中查看。关闭面板清空表单，已写入的草稿和会话记录独立保留。

在 POSIX 系统使用已登录的 `gh`（github.com）或 `glab`（gitlab.com）。手动输入仓库路径与编号，支持 GitLab 子组。Issue 仅取标题与状态。PR 查询头提交的综合提交状态与最多 30 条检查，MR 展示与当前提交匹配的流水线。缺少状态不能判定通过。单次 CLI 请求限 20 秒和 1 MiB，缺少访问权或 CI 读取失败时停止。只用 GET，不发送评审或更改远端。

技能需要 Python 3.11+、可信本机项目及会话的 read 和 bash 授权。脚本从项目根目录运行。发送的参数和执行结果可能交给模型，只使用已授权且允许共享的数据。操作失败先核对依赖、权限及目标，避免重复发送。面板仅对本机项目开放。技能为全局安装，其他项目也可能发现它。停用或移除面板后，仍需在资源目录核对保留的技能。

可粘贴标准 HTTPS 链接后点「解析并替换表单」，去掉查询参数和片段。解析会清除上个目标的 SHA。PR / MR 可指定完整的 40 或 64 位头提交 SHA。读取前后核对分支和提交，期间发生变化时停止。检查截断时同时报告可见条数与总数。流水线版本不符或不可见时保留未知状态。当前使用离线响应测试，真实仓库的授权和限流仍待联调。

响应字段参考[GitHub PR](https://docs.github.com/en/rest/pulls/pulls) · [Check runs](https://docs.github.com/en/rest/checks/runs) · [Commit statuses](https://docs.github.com/en/rest/commits/statuses) · [GitLab MR](https://docs.gitlab.com/api/merge_requests/)

从 0.1.0 升级后，旧技能 `work-forge-read` 可能仍在全局目录。请确认草稿指向 `work-forge-read-v2`。
