// A project starts with one tracked milestone. Its worker DAG is a regular
// workflow template and can be reviewed or exported with the existing editor.
const projectScenes = [
  [
    'dev',
    '软件研发',
    [
      ['开发工程师', '提出实现方案与改动清单。有写入授权时实现并说明改动。', []],
      ['测试工程师', '按验收条件设计边界和回归用例，列出验证方法。', []],
      ['代码评审', '对照前两份报告检查实现和测试缺口，区分已验证和待验证项。', [1, 2]],
    ],
  ],
  [
    'product',
    '产品迭代',
    [
      ['产品经理', '梳理用户场景、优先级和可验证的验收条件。', []],
      ['架构师', '根据需求分析技术影响和交付风险。', [1]],
      ['测试工程师', '对照需求和技术方案给出验收用例、边界和未决事项。', [1, 2]],
    ],
  ],
  [
    'review',
    '代码审查',
    [
      ['代码评审', '检查正确性、回归和错误处理，标注证据与位置。', []],
      ['测试工程师', '独立核对边界条件、测试覆盖和可复现步骤。', []],
      ['项目经理', '按影响汇总两份报告，列出修复顺序和验收条件。', [1, 2]],
    ],
  ],
  [
    'content',
    '内容运营',
    [
      ['运营专员', '按受众和目标起草内容及发布安排，不对外发布。', []],
      ['产品经理', '核对事实、受众需求和表述边界，列出待确认信息。', [1]],
      ['项目经理', '整理交付稿、人工审核清单与效果复盘指标，不发送消息。', [1, 2]],
    ],
  ],
].map(([id, name, steps]) => ({
  id,
  name,
  steps: steps.map(([role, task, deps]) => ({ role, task, deps })),
}));
const kickoffKey = (c) => c.project.replace('bots.v1', 'kickoff.v1');
const kickoffPlan = (c) => c.project.replace('bots.v1', 'portfolio.v1');
const sceneFor = (d) => projectScenes.find((x) => x.id === d.scene);
function kickoffTemplate(d) {
  const scene = sceneFor(d);
  return template(
    'start-' + scene.id,
    scene.name + ' · 启动流程',
    1,
    scene.steps[1].deps.length ? 1 : 2,
    scene.steps,
  );
}
function starterBot(d, i) {
  const role = sceneFor(d).steps[i].role,
    [purpose, tags] = roles[role];
  return {
    key: d.members[i],
    name: d.names[i],
    purpose,
    tools: d.scene === 'content' ? 'none' : 'read',
    ability: { role, tags: tokens(tags), skills: [], scope: 'project', thinking: '' },
  };
}
function validateStart(c, d) {
  if (
    d?.project !== c.project ||
    !sceneFor(d) ||
    !textOk(d.text) ||
    bytes(d.text) > 600 ||
    !capTitle(d.teamName) ||
    !idOk(d.team) ||
    !idOk(d.id) ||
    !timeOk(d.time) ||
    !Array.isArray(d.members) ||
    d.members.length !== 3 ||
    !d.members.every(idOk) ||
    new Set(d.members).size !== 3 ||
    !Array.isArray(d.names) ||
    d.names.length !== 3 ||
    !d.names.every((x) => x === null || capTitle(x)) ||
    !policies.includes(d.tools)
  )
    throw Error('启动记录异常，请核对项目数据。');
}
// Only append missing records. A journal stores the intended IDs and hashes,
// never a copy of existing profiles, knowledge, reports or execution grants.
async function startupChanges(c, d, resume = false) {
  validateStart(c, d);
  const scope = { key: d.members[0], topic: '', tools: d.tools },
    source = link(scope);
  const profilesNow = await get(c, c.project, []),
    bots = [...profilesNow];
  for (const [i, key] of d.members.entries()) {
    const found = bots.find((b) => b.key === key);
    if (found) continue;
    if (!d.names[i]) throw Error('成员已移除，请重新核对。');
    const bot = starterBot(d, i);
    if (bots.some((x) => x.name.toLowerCase() === bot.name.toLowerCase()))
      throw Error('成员名称重复，请修改或选用已有成员。');
    bots.push(bot);
  }
  if (bots.length > 8) throw Error('项目最多 8 位成员，请复用已有成员。');
  const index = bots.findIndex((b) => b.key === d.members[0]),
    owner = bots[index],
    groups = owner.teams || [];
  if ((owner.tools || 'read') !== d.tools) throw Error('发起人工具范围已变化。');
  const team = groups.find((g) => g.id === d.team);
  if (team) {
    if (team.name !== d.teamName || canonical(team.members) !== canonical(d.members))
      throw Error('原团队已变化。');
  } else {
    if (groups.length >= teamLimit || groups.some((g) => g.name.toLowerCase() === d.teamName.toLowerCase()))
      throw Error('请核对团队名称和数量，最多 5 个且不能重名。');
    bots[index] = { ...owner, teams: [...groups, { id: d.team, name: d.teamName, members: d.members }] };
  }
  const saved = await templates(c),
    v = kickoffTemplate(d),
    same = saved.find((x) => x.id === v.id);
  if (same && canonical(same) !== canonical(v)) throw Error('同编号的启动流程已编辑，请使用已有工作流。');
  if (
    !same &&
    (saved.length >= 8 || saved.some((x) => x.definition.description === v.definition.description))
  )
    throw Error('工作流模板已满或同名，请先整理。');
  const route = { id: v.id, version: 1, title: v.definition.description };
  const qKey = queue(scope),
    q = await readQueue(c, scope),
    item = { id: d.id, text: d.text, route, starter: { team: d.team, roster: revisionOf(d.members) } };
  const list = d.members.map((id) => bots.find((b) => b.key === id));
  const { size } = executionPlan(
    { bot: owner, tools: d.tools },
    v,
    item,
    '',
    list,
    list.map((b) => (b.tools === 'none' || d.tools === 'none' ? 'none' : 'read')),
    true,
  );
  const found = q?.items.find((i) => i.id === d.id);
  if (found && canonical(found) !== canonical(item)) throw Error('首阶段状态已变化，请先核对执行记录。');
  if (!found && (q?.items.length >= 12 || q?.items.some((i) => i.text === d.text && !i.batch)))
    throw Error('已有相同待办或队列已满。');
  const longKey = 'flow.long.v1:' + source,
    tracking = await get(c, longKey, null),
    plan = await get(c, kickoffPlan(c), null);
  const milestone = { project: c.project, source, objective: d.text, steps: [item], calls: 0 };
  const portfolio = {
    project: c.project,
    objective: d.text,
    updated: d.time,
    links: [{ source, id: d.id, rev: fingerprint(d.text), deps: [] }],
    notes: [],
  };
  if (plan !== null && (!resume || canonical(plan) !== canonical(portfolio)))
    throw Error('已有项目计划，请在 Bot 规划 → 项目总览维护。');
  if (tracking !== null && (!resume || canonical(tracking) !== canonical(milestone)))
    throw Error('该发起人的主对话已有长期目标，请换发起人或在 Bot 规划核对。');
  const changes = [
    [c.project, profilesNow, bots, []],
    [c.key, saved, same ? saved : [...saved, v], []],
    [qKey, q, found ? q : { project: c.project, items: [...(q?.items || []), item] }, null],
    [longKey, tracking, milestone, null],
    [kickoffPlan(c), plan, portfolio, null],
  ];
  if (changes.some(([, before, after]) => bytes(JSON.stringify(after)) > 15360))
    throw Error('存储容量不足，请先整理已有记录。');
  if (!resume && canonical(profilesNow.filter((b) => b.key)) !== canonical(c.bots))
    throw Error('成员已变化，请重新读取。');
  const signatures = changes.map(([key, before, after]) => [
    revisionOf([key, before]),
    revisionOf([key, after]),
  ]);
  if (
    resume &&
    (!Array.isArray(d.signatures) ||
      signatures.some(([a, b], i) => !d.signatures[i]?.includes(a) || d.signatures[i][1] !== b))
  )
    throw Error('记录已变化，请核对已保存部分。');
  return { changes, signatures, bots, source, size };
}
async function commitStartup(c, d, resume) {
  const key = kickoffKey(c),
    { changes, source } = await startupChanges(c, d, true);
  if (!resume) await commit(c, key, null, d, null);
  for (const [path, before, after, empty] of changes) {
    if (canonical(await get(c, key, null)) !== canonical(d)) throw Error('另一窗口已更改启动记录。');
    if (canonical(before) !== canonical(after)) await commit(c, path, before, after, empty);
  }
  const final = await startupChanges(c, d, true);
  if (final.changes.some(([, a, b]) => canonical(a) !== canonical(b)))
    throw Error('保存结果不完整，请核对。');
  try {
    await commit(c, key, d, null, null);
  } catch (e) {
    // A lost acknowledgement on the final clear is safe only after full readback.
    if ((await get(c, key, null)) !== null) throw e;
  }
  check(c);
  await load(c.workspace, { ...d, source });
}
async function selectStartup(c, d) {
  const v = c.templates.find((v) => canonical(v) === canonical(kickoffTemplate(d)));
  if (!v) throw Error('模板已变化。');
  $('scope').value = d.source;
  selectTemplate(c, v);
  await tab(c, 'execute');
  check(c);
  queueOptions(c, d.id);
  $('team').value = d.team;
  if (
    !team(c) ||
    canonical(team(c).members) !== canonical(d.members) ||
    selectedGoal(c)?.id !== d.id ||
    selectedGoal(c).text !== d.text
  )
    throw Error('目标或团队已变化。');
  assign(c);
  if (!startupTeam(currentScope(c), selectedGoal(c))) throw Error('原分工已变化。');
  const p = await get(c, kickoffPlan(c), null);
  check(c);
  if (
    p?.project !== c.project ||
    p.links?.length !== 1 ||
    p.links[0].source !== d.source ||
    p.links[0].id !== d.id ||
    p.links[0].rev !== fingerprint(d.text)
  )
    throw Error('项目关联已变化。');
  await preview(c);
  check(c);
  message('已载入首阶段。请核对实际工具与模型，再请求原生确认。');
}

function startupTeam(t, item) {
  return t?.bot.teams?.find(
    (g) => g.id === item.starter?.team && revisionOf(g.members) === item.starter.roster,
  );
}
// Recheck this even when the task was picked outside the wizard. Both
// the original queue and its independently stored first step name the team.
async function startupRevision(c, t, item) {
  const source = link(t), group = startupTeam(t, item);
  if (!group || group !== team(c)) throw Error('首阶段团队名单已变化，请先核对原团队。');
  const p = await get(c, kickoffPlan(c), null);
  const refs = Array.isArray(p?.links) && p.links.filter((r) => r?.source === source && r.id === item.id);
  if (p?.project !== c.project || refs.length !== 1 || refs[0].batch || refs[0].rev !== fingerprint(item.text))
    throw Error('项目计划已变化，请在 Bot 规划核对首阶段。');
  const tracking = await get(c, 'flow.long.v1:' + source, null), step = tracking?.steps?.[0];
  if (tracking?.project !== c.project || tracking.source !== source || tracking.closed || tracking.batch ||
      tracking.steps?.length !== 1 || step?.id !== item.id || step.text !== item.text ||
      canonical(step.starter) !== canonical(item.starter))
    throw Error('首阶段跟踪记录已变化，请核对长期目标。');
  return revisionOf([p, tracking]);
}
// Reopen only a single matching startup goal. An active or uncertain receipt
// leads to the monitor, never to another launch.
async function reopenStartup(c, plan) {
  const ref = Array.isArray(plan.links) && plan.links.length === 1 && plan.links[0];
  const t = c.scopes.find((t) => link(t) === ref?.source);
  if (!t || plan.project !== c.project) throw Error('已有项目计划，请到 Bot 规划 → 项目总览维护。');
  await profiles(c);
  const q = await readQueue(c, t),
    item = q?.items.find((i) => i.id === ref.id);
  if (
    !item?.starter ||
    fingerprint(item.text) !== ref.rev ||
    (ref.batch && item.batch !== ref.batch) ||
    canonical(await get(c, kickoffPlan(c), null)) !== canonical(plan)
  )
    throw Error('已有项目计划，请到 Bot 规划核对关联。');
  check(c);
  $('scope').value = ref.source;
  if (item.ticket || item.batch) {
    await tab(c, 'monitor');
    check(c);
    return message('已有项目计划，已打开来源执行记录。请核对回执，勿重复启动。');
  }
  const scene = projectScenes.find((x) => kickoffTemplate({ scene: x.id }).id === item.route?.id);
  const g = startupTeam(t, item);
  if (!scene || !g) throw Error('已有项目计划，原模板或名单已变化，请在 Bot 规划核对。');
  await selectStartup(c, {
    scene: scene.id,
    team: g.id,
    members: g.members,
    source: ref.source,
    id: ref.id,
    text: item.text,
  });
}
