function capField(parent, label, id, options, value = '') {
  const wrap = node('label', label),
    field = node(options ? 'select' : 'input');
  field.id = id;
  if (options) for (const opt of options) field.add(new Option(...(Array.isArray(opt) ? opt : [opt, opt])));
  field.value = value;
  wrap.append(field);
  parent.append(wrap);
  return field;
}
function capPanel(title) {
  const card = node('article');
  card.append(node('strong', title));
  return card;
}
// Validate against an explicitly provided, scope-specific rpi resource list.
// Retain neither the pasted JSON nor paths or diagnostics from the catalog.
function catalog(text) {
  if (bytes(text) > 262144) throw Error('清单超过 256 KiB。');
  const v = JSON.parse(text),
    data = v?.data;
  if (
    v?.version !== 1 ||
    v.operation !== 'list' ||
    v.success !== true ||
    !['project', 'global'].includes(v.scope) ||
    !Array.isArray(data?.resources) ||
    data.diagnostics?.length ||
    v.truncated ||
    data.truncated ||
    v.kind
  )
    throw Error('需要完整的原生资源清单。');
  const index = new Map();
  for (const r of data.resources) {
    if (r?.scope !== v.scope || !r.name) throw Error('清单范围异常。');
    const id = r.kind + ':' + r.name;
    index.set(
      id,
      index.has(id)
        ? '重名待核对'
        : !r.installed
          ? '未安装'
          : r.recordedDigest && r.observed?.sha256 !== r.recordedDigest
            ? '摘要异常'
            : '清单已登记',
    );
  }
  return [v.scope, index];
}
function showCapabilities(c) {
  const root = $('capView'),
    resume = c.resume,
    goal = c.matchGoal;
  c.resume = c.matchGoal = null;
  const select = capField(
    root,
    '配置对象',
    'capBot',
    [...c.bots.map((b) => [b.name, b.key]), ['＋ 从模板创建', '']],
    resume?.key ?? goal?.owner ?? c.bots[0]?.key,
  );
  const form = node('section');
  root.append(form);
  form.oninput = () => notice();
  const inventories = {};
  function edit() {
    const b = c.bots.find((x) => x.key === select.value),
      prefs = ability(b || {});
    form.replaceChildren();
    const setup = capPanel(b ? '角色与能力' : '新建角色');
    form.append(setup);
    const role = capField(
      setup,
      '角色模板',
      'capRole',
      [['自定义', ''], ...Object.keys(roles)],
      prefs.role,
    );
    const name = capField(setup, '成员名称', 'capName', null, b?.name);
    const purpose = node('textarea');
    purpose.id = 'capPurpose';
    purpose.rows = 3;
    purpose.placeholder = '职责与验收要求';
    purpose.value = b?.purpose || '';
    purpose.setAttribute('aria-label', '职责');
    setup.append(purpose);
    const tags = capField(setup, '能力标签 · 逗号分隔', 'capTags', null, prefs.tags?.join('，'));
    role.onchange = () => {
      if (!b && (!name.value || Object.hasOwn(roles, name.value))) name.value = role.value;
    };
    setup.insertBefore(
      button(
        '填入模板职责与标签',
        () => {
          if (!role.value) return;
          if (!b && !name.value) name.value = role.value;
          [purpose.value, tags.value] = roles[role.value];
        },
        'plain',
      ),
      name.parentElement,
    );
    const tools = capField(
      setup,
      '工具上限',
      'capTools',
      capTools.map((t) => [access[t], t]),
      b?.tools || 'read',
    );
    const model = capField(setup, '模型', 'capModel', [['沿用默认模型', '']]);
    const status = node('small');
    const addModel = (m) => {
      if (
        ![m?.provider, m?.id].every(
          (v) => typeof v === 'string' && v.trim() && bytes(v) <= 192 && !/[\x00-\x1f\x7f-\x9f]/.test(v),
        )
      )
        throw Error('模型信息异常。');
      const value = JSON.stringify({ provider: m.provider, id: m.id });
      if (![...model.options].some((o) => o.value === value))
        model.add(new Option(m.provider + ' / ' + m.id, value));
      return value;
    };
    if (b?.model) model.value = addModel(b.model);
    function modelState() {
      status.textContent = !model.value
        ? '默认模型由会话决定'
        : !c.modelList
          ? '尚未核对模型'
          : c.modelList.has(model.value)
            ? '本机列表可选'
            : c.shortList
              ? '部分列表未找到'
              : '本机列表缺失';
    }
    model.onchange = modelState;
    modelState();
    function list() {
      for (const m of c.models || []) addModel(m);
      modelState();
    }
    list();
    setup.append(
      line(
        status,
        button('读取本机模型', () =>
          operate(c, async () => {
            const result = await call('models');
            check(c);
            if (!model.isConnected) return;
            c.models = result.models;
            c.shortList = result.truncated;
            c.modelList = new Set(c.models.map(addModel));
            list();
          }),
        ),
      ),
      node('small', '工具范围变化会切换专属对话和队列。模板不会提高权限。'),
    );
    const extra = node('details');
    extra.open = !!(prefs.skills?.length || prefs.pack || prefs.thinking);
    const fields = node('section');
    extra.append(node('summary', 'Skill、Package 与推理偏好'), fields);
    form.append(extra);
    fields.append(node('small', '仅记录意向，当前宿主不绑定这些资源或推理等级。核对清单不代表已加载。'));
    const scope = capField(
      fields,
      '资源范围',
      'capScope',
      [
        ['当前项目', 'project'],
        ['全局', 'global'],
      ],
      prefs.scope || 'project',
    );
    const skills = capField(fields, 'Skill 名称 · 最多 6 个', 'capSkills', null, prefs.skills?.join(', '));
    const pack = capField(fields, '主 Package 名称', 'capPackage', null, prefs.pack);
    const thinking = capField(
      fields,
      '期望推理等级',
      'capThinking',
      [['未指定', ''], 'off', 'minimal', 'low', 'medium', 'high', 'xhigh'],
      prefs.thinking,
    );
    const checks = node('section'),
      paste = node('textarea');
    paste.id = 'capList';
    paste.placeholder = '粘贴当前范围的 rpi resource list 输出';
    const cmd = node('small');
    function inspect() {
      checks.replaceChildren();
      cmd.textContent = `rpi resource list --scope ${scope.value}`;
      const index = inventories[scope.value];
      for (const id of [
        ...tokens(skills.value)
          .slice(0, 6)
          .map((x) => 'skill:' + x),
        ...(pack.value.trim() ? ['package:' + pack.value.trim()] : []),
      ]) {
        const state = index ? index.get(id) || '清单缺失' : '未核对';
        checks.append(
          line(
            node('span', id),
            node('small', state, state === '清单已登记' ? 'on' : index ? 'error' : ''),
          ),
        );
      }
      if (skills.value.trim() && tools.value === 'none')
        checks.append(node('small', '无工具范围不含 read，无法通过 read 读取技能。', 'error'));
    }
    scope.onchange = tools.onchange = skills.oninput = pack.oninput = inspect;
    fields.append(
      checks,
      cmd,
      paste,
      button('核对资源清单', () => {
        delete inventories[scope.value];
        try {
          const [selected, index] = catalog(paste.value);
          if (selected !== scope.value) throw Error();
          inventories[selected] = index;
          notice('本页临时核对，不保存清单。');
        } catch {
          notice('无法核对，请使用对应范围的完整 JSON 清单。', true);
        }
        paste.value = '';
        inspect();
      }),
    );
    inspect();
    form.append(
      button(
        b ? '保存能力配置' : '创建 Bot',
        () =>
          operate(c, async () => {
            const profile = {
              role: role.value,
              tags: tokens(tags.value),
              scope: scope.value,
              skills: tokens(skills.value),
              pack: pack.value.trim(),
              thinking: thinking.value,
            };
            const next = {
              ...b,
              key: b?.key || randomId(),
              name: name.value.trim(),
              purpose: purpose.value.trim(),
              tools: tools.value,
              ability: profile,
            };
            if (
              !capTitle(next.name) ||
              !next.purpose ||
              bytes(next.purpose) > 1200 ||
              profile.tags.length > 8 ||
              !profile.tags.every(capTitle)
            )
              throw Error('请核对名称、职责与标签。最多 8 个标签，每个 48 字节。');
            if (
              profile.skills.length > 6 ||
              !profile.skills.every(resourceName) ||
              (profile.pack && !resourceName(profile.pack))
            )
              throw Error('请填写有效的资源名称，不要填写路径。');
            if (model.value) next.model = JSON.parse(model.value);
            else delete next.model;
            if (!validAbility(profile)) throw Error('能力配置异常。');
            await writeBot(c, next, !!b);
          }),
        'primary',
      ),
    );
    if (b) teamBuilder(c, b, form, goal?.owner === b.key ? goal : null);
  }
  select.onchange = () => {
    notice();
    edit();
  };
  edit();
  if (resume) notice('已保存。请在 Bots 核对并使用。');
}
async function writeBot(c, next, existing) {
  const raw = await get(c, c.project, []);
  check(c);
  if (
    canonical(raw.filter((b) => b.key)) !== canonical(c.bots) ||
    existing !== raw.some((b) => b.key === next.key)
  )
    throw Error('成员已变化，请重新读取。');
  if (raw.some((b) => b.key !== next.key && b.name.toLowerCase() === next.name.toLowerCase()))
    throw Error('已有同名 Bot。');
  const all = existing ? raw.map((b) => (b.key === next.key ? next : b)) : [...raw, next];
  if (all.length > 8) throw Error('每个项目最多 8 位成员。');
  await commit(c, c.project, raw, all, []);
  check(c);
  await load(c.workspace, { key: next.key });
}
function teamBuilder(c, owner, form, request) {
  const goal = request?.text;
  const box = node('details'),
    content = node('section');
  box.append(node('summary', '团队模板与能力匹配'), content);
  form.append(box);
  const key = c.project.replace('bots.v1', 'crew.v1');
  if (goal || request?.scene) {
    box.open = true;
    form.prepend(box);
  }
  const builtins = teamScenes();
  let saved;
  box.ontoggle = () => {
    if (!box.open || saved || !box.isConnected) return;
    operate(c, async () => {
      saved = await get(c, key, []);
      check(c);
      if (!box.isConnected) return;
      if (
        !Array.isArray(saved) ||
        saved.length > 8 ||
        !saved.every(
          (x) =>
            capTitle(x?.name) &&
            Array.isArray(x.slots) &&
            x.slots.length >= 2 &&
            x.slots.length <= 8 &&
            x.slots.every(
              (t) =>
                capTools.includes(t?.tools) &&
                (!t.role || Object.hasOwn(roles, t.role)) &&
                Array.isArray(t.tags) &&
                t.tags.length <= 8 &&
                t.tags.every(capTitle),
            ),
        )
      )
        throw Error('团队模板异常。');
      draw();
    });
  };
  function draw() {
    content.replaceChildren();
    content.append(
      node('small', `使用已保存的配置。发起人 ${owner.name} · 工具上限 ${access[owner.tools || 'read']}。`),
    );
    const groups = owner.teams || [];
    if (groups.length) {
      const copy = capPanel('从已有团队保存模板');
      const origin = capField(
        copy,
        '来源团队',
        'capOrigin',
        groups.map((g) => [g.name, g.id]),
        groups[0].id,
      );
      const title = capField(copy, '模板名称', 'capTitle', null, groups[0].name);
      origin.onchange = () => (title.value = groups.find((g) => g.id === origin.value).name);
      copy.append(
        node('small', '按顺序保存角色、标签和工具要求。不会复制成员身份、记忆、模型或房间。'),
        button('保存项目模板', () =>
          operate(c, async () => {
            const name = title.value.trim(),
              g = groups.find((g) => g.id === origin.value);
            if (
              !capTitle(name) ||
              saved.length >= 8 ||
              [...builtins, ...saved].some((x) => x.name === name)
            )
              throw Error('核对模板名，最多 8 份且不能重名。');
            const slots = g.members.map((id) => {
              const b = c.bots.find((b) => b.key === id);
              if (!b) throw Error('请先修复缺失成员。');
              return slotOf(b);
            });
            const next = [...saved, { name, slots }];
            await commit(c, key, saved, next, []);
            check(c);
            saved = next;
            draw();
            notice('已保存团队模板。');
          }),
        ),
      );
      content.append(copy);
    }
    // Older project templates may share a name with a newly introduced scene.
    const all = [
      ...saved.map((t) => ({
        ...t,
        value: builtins.some((b) => b.name === t.name) ? '\x01' + t.name : t.name,
      })),
      ...builtins.map((t) => ({ ...t, value: t.name })),
    ];
    const template = capField(
      content,
      '选择模板',
      'capTemplate',
      all.map((x) => [x.name === x.value ? x.name : x.name + ' · 项目模板', x.value]),
      request?.scene || all[0].value,
    );
    const input = capField(content, '任务关键词 · 可选', 'capTask', null, goal || '');
    const preview = node('section');
    const remove = button(
      '删除模板',
      () =>
        operate(c, async () => {
          if (remove.textContent === '删除模板') {
            remove.textContent = '确认删除模板';
            return;
          }
          const selected = all.find((t) => t.value === template.value);
          if (!selected || all.indexOf(selected) >= saved.length) return;
          const next = saved.filter((g) => g.name !== selected.name);
          await commit(c, key, saved, next, []);
          check(c);
          saved = next;
          draw();
          notice('已删除模板，已有团队不变。');
        }),
      'plain',
    );
    function reset() {
      preview.replaceChildren();
      remove.hidden = template.selectedIndex >= saved.length;
      remove.textContent = '删除模板';
    }
    template.onchange = input.oninput = reset;
    const matchButton = button('按能力匹配', () => suggest());
    const loadButton = button('结合负载推荐', () =>
      operate(c, async () => {
        const stamp = canonical([template.value, input.value]);
        const load = await teamSnapshot(c);
        if (!preview.isConnected || stamp !== canonical([template.value, input.value]))
          throw Error('选项已变化，请重新推荐。');
        suggest(load);
      }),
    );
    function suggest(load) {
      reset();
      const { slots, name } = all.find((x) => x.value === template.value);
      const { ids, candidates } = matchRoles(c.bots, slots, input.value.trim(), owner, load);
      const coverage = node('strong');
      preview.append(coverage);
      function updateCoverage() {
        const picks = choices.map((x) => x.value);
        const matched = picks.filter(
          (id, i) =>
            id && picks.indexOf(id) === i && candidates[i][c.bots.findIndex((b) => b.key === id)] > 0,
        ).length;
        coverage.textContent = `能力匹配 ${matched}/${slots.length} · 待补位 ${slots.length - new Set(picks.filter(Boolean)).size}`;
      }
      if (load)
        preview.append(
          node(
            'small',
            `${loadSummary(load)}。优先覆盖岗位，再比较占用、未知、能力和历史参与。保存前会重新核对。`,
          ),
        );
      const choices = [];
      slots.forEach((slot, i) => {
        const row = capPanel(`#${i + 1} ${slot.role || '自定义'} · ${access[slot.tools]}`);
        row.append(node('small', slot.tags.join(' · ')));
        const options = c.bots.flatMap((b, k) => (candidates[i][k] < 0 ? [] : [[b.name, b.key]]));
        const pick = capField(row, '成员', 'slot' + i, [['待补位', ''], ...options], ids[i]);
        choices.push(pick);
        const info = node('small');
        row.append(info);
        pick.onchange = () => {
          updateCoverage();
          notice();
          const k = c.bots.findIndex((b) => b.key === pick.value),
            b = c.bots[k];
          info.className = '';
          if (!b) {
            info.textContent = '缺少符合权限的可用成员，请核对双方工具上限。';
            info.className = 'error';
            return;
          }
          const a = ability(b);
          info.textContent = [
            a.role || '自定义',
            ...(a.tags || []),
            access[b.tools || 'read'],
            b.model ? b.model.id : '默认模型',
          ].join(' · ');
          if (load) info.textContent += ' · ' + loadText(load.byBot.get(b.key));
          if (!candidates[i][k]) info.textContent += ' · 仅权限符合，请确认职责';
          if (a.pack || a.skills?.length || a.thinking) info.textContent += ' · 资源与推理偏好未绑定';
        };
        pick.onchange();
        preview.append(row);
      });
      const title = capField(preview, '新团队名称', 'capTeam', null, name);
      preview.append(
        node('small', '请在 Bots 选择新团队，再核对实际工具和分工。'),
        button(
          '保存为协作团队',
          () =>
            operate(c, async () => {
              const members = choices.map((x) => x.value),
                name = title.value.trim();
              if (
                !capTitle(name) ||
                groups.length >= teamLimit ||
                groups.some((g) => g.name.toLowerCase() === name.toLowerCase())
              )
                throw Error('核对团队名称和数量，最多 5 个且不能重名。');
              if (
                new Set(members).size !== members.length ||
                members.some((id, i) => !(candidates[i][c.bots.findIndex((b) => b.key === id)] >= 0))
              )
                throw Error('请补齐成员并避免重复。');
              if (load) {
                const fresh = await teamSnapshot(c);
                if (canonical(fresh.evidence) !== canonical(load.evidence))
                  throw Error('团队负载已变化，请重新推荐。');
              }
              if (
                !preview.isConnected ||
                !title.isConnected ||
                name !== title.value.trim() ||
                canonical(members) !== canonical(choices.map((x) => x.value))
              )
                throw Error('分工已变化，请重新核对。');
              if (canonical(await get(c, key, [])) !== canonical(saved))
                throw Error('模板已变化，请重新读取。');
              await writeBot(c, { ...owner, teams: [...groups, { id: randomId(), name, members }] }, true);
            }),
          'primary',
        ),
      );
    }
    content.append(line(remove, matchButton, loadButton), preview);
    reset();
    if (goal || request?.scene) suggest(request?.load);
  }
}
