// Profile preferences never become extra session parameters. ProjectSession
// accepts a model and a tool policy, and rejects additional resources.
const roles = {
  架构师: ['分析模块边界、依赖与迁移风险，给出可验证的设计。', '架构,设计,依赖'],
  开发工程师: ['实现最小改动，说明影响范围与验证步骤。', '开发,实现,修复'],
  测试工程师: ['从需求提取边界条件、失败场景和回归用例。', '测试,回归,边界'],
  代码评审: ['审查变更，按风险列出证据、位置和修复建议。', '评审,审查,风险'],
  产品经理: ['梳理用户需求、使用场景和验收条件。', '产品,需求,用户'],
  运营专员: ['整理发布计划、公告、用户反馈和复盘要点。', '运营,发布,反馈'],
  项目经理: ['拆分交付里程碑，明确负责人、依赖与验收条件。', '规划,协调,验收'],
};
const capTools = ['none', 'read', 'edit'];
const teamLimit = 5;
const capTitle = (v) =>
  typeof v === 'string' && v.trim() && bytes(v) <= 48 && !/[\x00-\x1f\x7f-\x9f]/.test(v);
const resourceName = (v) => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(v);
const tokens = (v) => [...new Set(v.split(/[,，\s]+/).filter(Boolean))];
const ability = (b) => b.ability || {};
const slotOf = (b) => ({
  role: ability(b).role || '',
  tags: ability(b).tags || [],
  tools: b.tools || 'read',
});
function validAbility(a) {
  return (
    a === undefined ||
    !!(
      a &&
      (!a.role || Object.hasOwn(roles, a.role)) &&
      Array.isArray(a.tags) &&
      a.tags.length <= 8 &&
      a.tags.every(capTitle) &&
      Array.isArray(a.skills) &&
      a.skills.length <= 6 &&
      a.skills.every(resourceName) &&
      (!a.pack || resourceName(a.pack)) &&
      ['project', 'global'].includes(a.scope) &&
      ['', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(a.thinking)
    )
  );
}
// Saved workflow teams use this same matrix, keeping their fixed member order.
function roleScores(bots, slots, task, owner) {
  return slots.map((slot) =>
    bots.map((b) => {
      const available = slotOf(b),
        needs = capTools.indexOf(slot.tools);
      if (Math.min(capTools.indexOf(available.tools), capTools.indexOf(owner.tools || 'read')) < needs)
        return -1;
      let score = slot.role && slot.role === available.role ? 100 : 0;
      const desc = (b.name + ' ' + b.purpose + ' ' + available.tags.join(' ')).toLowerCase();
      if (slot.role && desc.includes(slot.role)) score += 30;
      for (const tag of slot.tags) if (desc.includes(tag.toLowerCase())) score += 10;
      // Domain overlap can refine a match but cannot establish job competence.
      if (score)
        for (const tag of available.tags) if (task.toLowerCase().includes(tag.toLowerCase())) score += 3;
      return score;
    }),
  );
}
