function recommend(item, templates) {
  const text = item.text.toLowerCase();
  const hints = [
    ['audit', /审查|评审|审计|检查|review|audit/],
    ['verify', /修复|实现|修正|验收|fix|implement/],
    ['delivery', /交付|发布|需求|release|deliver/],
  ];
  for (const v of templates) {
    if (text.includes(v.definition.description.toLowerCase())) return [v, '目标包含项目模板名'];
  }
  for (const [id, pattern] of hints) {
    const hit = text.match(pattern);
    if (hit) return [builtins.find((v) => v.id === 'agent-flow/' + id), '目标匹配「' + hit[0] + '」'];
  }
  return ['change', 'dirty', 'branch'].includes(item.watch)
    ? [builtins[1], 'Git 巡检优先审查']
    : [builtins[0], '通用交付流程'];
}
