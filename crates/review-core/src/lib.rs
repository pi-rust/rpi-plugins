/// Returns the review checklist used by the rpi command.
pub const fn checklist() -> &'static str {
    "评审清单\n\
     - 确认用户预期、改动范围和受影响的调用方。\n\
     - 核对边界条件、失败恢复和旧数据兼容。\n\
     - 记录可复现的问题，注明影响和触发条件。\n\
     - 列出应运行的回归测试和预期结果。"
}
