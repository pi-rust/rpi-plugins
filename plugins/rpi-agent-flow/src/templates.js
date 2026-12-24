const builtins = [
  [
    'delivery',
    '交付与复核',
    [
      ['需求分析', '梳理验收标准和边界，标明待确认事项。'],
      ['实现方案', '依据需求给出最小实施方案、变更范围与验证步骤。', [1]],
      ['测试设计', '依据需求给出正常与异常用例以及预期结果。', [1]],
      ['交付复核', '逐项对照验收标准和上游报告，列出证据和遗留风险。', [2, 3]],
    ],
  ],
  [
    'audit',
    '并行审查',
    [
      ['代码审查', '检查边界条件和回归风险，附证据。'],
      ['文档审查', '核对使用说明、示例和已知限制。'],
      ['汇总', '合并两份报告，按影响排序，说明未验证项。', [1, 2]],
    ],
  ],
  [
    'verify',
    '实现与验收',
    [
      ['实现', '按目标完成改动并报告验证证据。只读时只给方案。'],
      ['验收', '依据上游报告指出遗漏与未通过项，不假定能看到上游文件。', [1]],
    ],
  ],
].map(([id, title, list]) =>
  template(
    id,
    title,
    1,
    Math.min(2, list.length),
    list.map(([role, task, deps = []]) => ({ role, task, deps })),
  ),
);
const titleOk = (s) => textOk(s) && bytes(s) <= 48 && !/[\r\n\t]/.test(s);
const modelName = (m) => (m ? m.provider + ' / ' + m.id : '默认模型');
const policies = ['none', 'read', 'edit'];
function template(id, title, version, parallel, tasks) {
  return {
    schemaVersion: 1,
    id: 'agent-flow/' + id,
    version,
    definition: {
      description: title,
      steps: [
        {
          id: 'preview',
          tool: 'agent_flow',
          arguments: { action: 'plan', mode: 'read', goal: { $input: '/goal' }, parallel, tasks },
        },
      ],
    },
  };
}
function decode(v) {
  const bad = () => {
    throw Error('仅接受本面板格式的只读计划模板。请检查名称、角色、并发与前置依赖。');
  };
  const id = v?.id?.split?.('/')[1],
    title = v?.definition?.description,
    plan = v?.definition?.steps?.[0]?.arguments;
  if (
    typeof id !== 'string' ||
    !/^([a-z][a-z0-9-]{0,63})$/.test(id) ||
    !titleOk(title) ||
    !Number.isSafeInteger(v.version) ||
    v.version < 1 ||
    v.version > 4294967295 ||
    !Array.isArray(plan?.tasks) ||
    !plan.tasks.length ||
    plan.tasks.length > 8 ||
    !Number.isInteger(plan.parallel) ||
    plan.parallel < 1 ||
    plan.parallel > Math.min(6, plan.tasks.length)
  )
    bad();
  const tasks = plan.tasks.map((t, i) => {
    if (
      !titleOk(t?.role) ||
      !textOk(t.task) ||
      !Array.isArray(t.deps) ||
      new Set(t.deps).size !== t.deps.length ||
      !t.deps.every((n) => Number.isInteger(n) && n > 0 && n <= i)
    )
      bad();
    return { role: t.role, task: t.task, deps: t.deps };
  });
  if (canonical(v) !== canonical(template(id, title, v.version, plan.parallel, tasks))) bad();
  if (bytes(JSON.stringify({ ...plan, goal: '目标' })) > 2400)
    throw Error('模板超出 2400 字节，请精简步骤。');
  return { title, id, version: v.version, parallel: plan.parallel, tasks };
}
async function templates(c, key=c.key) {
  const data = await get(c, key, []);
  check(c);
  if (
    !Array.isArray(data) ||
    data.length > 8 ||
    new Set(data.map((v) => v.id)).size !== data.length ||
    data.some((v) => builtins.some((b) => b.id === v.id))
  )
    throw Error('模板数据异常，请核对项目。');
  data.forEach(decode);
  return data;
}
