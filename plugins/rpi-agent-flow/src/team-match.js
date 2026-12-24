// Constraints are checked for both the owner and the selected member.
function teamScenes() {
  return [
    ['交付小组', '开发工程师', '测试工程师', '代码评审'],
    ['方案评估', '架构师', '代码评审'],
    ['迭代规划', '项目经理', '架构师', '测试工程师'],
    ['产品验证', '产品经理', '测试工程师'],
    ['测试回归', '测试工程师', '代码评审'],
    ['运营发布', '产品经理', '运营专员', '项目经理'],
  ].map(([name, ...list]) => ({
    name,
    slots: list.map((role) => ({
      role,
      tags: tokens(roles[role][1]),
      tools:
        role === '开发工程师'
          ? 'edit'
          : ['产品经理', '运营专员', '项目经理'].includes(role)
            ? 'none'
            : 'read',
    })),
  }));
}
const labels = states,
  link = (t) => t.name,
  batchOk = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
async function teamSnapshot(c) {
  const load = await sampleLoad(c, () => ctx === c && !c.stale);
  await profiles(c);
  check(c);
  if (c.stale) throw Error('成员配置已更新，请重新读取。');
  load.at = Date.now();
  return load;
}
function loadText(stats) {
  if (!stats) return '负载未核对';
  const text = stats.busy
    ? `已知占用 ${stats.busy} 项`
    : !stats.observed || stats.uncertain
      ? '负载未知'
      : '已核对分工中未见占用';
  return [
    text,
    stats.delivered ? `当前交付 ${stats.delivered}` : '',
    stats.prior ? `参与历史交付 ${stats.prior} 批` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function loadSummary(load) {
  const current = load.evidence.filter((x) => x.workers).length;
  return `当前 ${current} 份 · 历史 ${load.linked - current} 份 · 未知 ${load.unknown} 份`;
}
