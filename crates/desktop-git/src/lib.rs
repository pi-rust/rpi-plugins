#![forbid(unsafe_code)]

desktop_ports_core::native_port!(
    Git,
    "work-git",
    "从当前项目 Git 仓库读取分支、改动统计及最近提交。"
);
