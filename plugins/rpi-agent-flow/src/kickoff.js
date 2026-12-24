function starterField(label, control) {
  const wrap = node('label', label);
  wrap.append(control);
  return wrap;
}
function starterPage(c, step) {
  const box = $('kickoff'),
    steps = node('div', '', 'launchStep');
  for (const [i, label] of ['1 需求', '2 团队', '3 核对'].entries()) {
    const el = node('small', label);
    if (i === step) el.setAttribute('aria-current', 'step');
    steps.append(el);
  }
  $('views').hidden = $('editor').hidden = true;
  box.hidden = false;
  box.replaceChildren(
    row(
      node('strong', '项目启动向导'),
      button('退出向导', () => {
        if (c.starting?.changed && !c.starting.exit) {
          c.starting.exit = true;
          message('再点一次退出并放弃未保存输入。已写入的记录会保留。');
          return;
        }
        exitStartup(c);
      }),
    ),
    steps,
  );
  c.starting.exit = false;
  box.oninput = () => {
    c.starting.exit = false;
    c.starting.changed = true;
    message();
  };
  message();
  window.scrollTo(0, 0);
  return box;
}
function exitStartup(c) {
  c.starting = null;
  $('kickoff').hidden = true;
  $('kickoff').replaceChildren();
  $('views').hidden = $('editor').hidden = false;
  message();
  $('startProject').focus();
}
function starterBar(box, back, next, title) {
  const bar = row(
    back ? button('上一步', back) : node('small', title.startsWith('继续') ? '已保留原编号' : '未写入项目'),
    button(title, next, 'primary'),
  );
  bar.classList.add('launchBar');
  box.append(bar);
}
function startRequirement(c) {
  const box = starterPage(c, 0),
    draft = c.starting,
    scene = node('select'),
    text = node('textarea'),
    preview = node('section');
  scene.id = 'startScene';
  text.id = 'startText';
  text.rows = 4;
  text.value = draft.text;
  text.placeholder = '描述希望交付的结果与可检查的验收条件。最多 600 字节。';
  scene.replaceChildren(...projectScenes.map((x) => new Option(x.name, x.id)));
  scene.value = draft.scene;
  scene.onchange = () => {
    if (scene.value !== draft.scene) {
      draft.picks = null;
      draft.name = '';
      draft.scene = scene.value;
    }
    const flow = sceneFor(draft);
    preview.replaceChildren(
      ...flow.steps.map(({ role, deps, task }, i) => {
        const card = node('article');
        card.append(
          row(
            node('strong', `#${i + 1} ${role}`),
            node('small', deps.length ? '等待 ' + deps.join('、') : '独立'),
          ),
          node('p', task),
        );
        return card;
      }),
    );
  };
  scene.onchange();
  text.oninput = () => (draft.text = text.value);
  box.append(
    node('small', '适用于没有项目计划的本机项目。已有任务可在 Bot 规划 → 项目总览关联。'),
    starterField('项目流程', scene),
    starterField('目标与验收条件', text),
    preview,
  );
  starterBar(
    box,
    null,
    () => {
      if (!textOk(text.value.trim()) || bytes(text.value.trim()) > 600)
        return message('请填写 1–600 字节的目标与验收条件。', true);
      draft.text = text.value.trim();
      startRoster(c);
    },
    '选择成员',
  );
}
function startRoster(c) {
  const box = starterPage(c, 1),
    draft = c.starting,
    scene = sceneFor(draft),
    teamName = node('input'),
    grid = node('div', '', 'launchFields');
  teamName.id = 'startTeam';
  teamName.value = draft.name || scene.name + '组';
  const eligible = c.bots.filter((b) => validAbility(b.ability));
  const slots = scene.steps.map(({ role }) => ({ role, tags: tokens(roles[role][1]), tools: 'none' }));
  const { ids, candidates } = matchRoles(eligible, slots, draft.text, { tools: 'read' });
  const options = scene.steps.map(({ role }, i) => {
    const card = node('article'),
      select = node('select'),
      name = node('input'),
      info = node('small');
    select.id = 'startBot' + i;
    name.id = 'startName' + i;
    select.append(new Option('＋ 新建 ' + role, ''), ...c.bots.map((b) => new Option(b.name, b.key)));
    select.value =
      draft.picks?.[i].key ??
      (candidates[i][eligible.findIndex((b) => b.key === ids[i])] > 0 ? ids[i] : '');
    name.value = draft.picks?.[i].name ?? role;
    const wrap = starterField('新成员名称', name);
    select.onchange = () => {
      const b = c.bots.find((x) => x.key === select.value);
      wrap.hidden = !!b;
      info.textContent = b
        ? `${b.ability?.role || '自定义'} · ${modelName(b.model)} · ${permissions[b.tools || 'read']}`
        : `默认模型 · ${draft.scene === 'content' ? '无工具' : '只读'} · ${roles[role][0]}`;
    };
    select.onchange();
    card.append(starterField(`#${i + 1} ${role}${i === 0 ? ' · 发起人' : ''}`, select), wrap, info);
    grid.append(card);
    return { select, name };
  });
  const teams = node('select');
  teams.id = 'startRoster';
  const saved = c.bots.flatMap((b) =>
    (b.teams || []).filter(
      (g) =>
        g.members.length === 3 &&
        new Set(g.members).size === 3 &&
        g.members[0] === b.key &&
        g.members.every((k) => c.bots.some((x) => x.key === k)),
    ),
  );
  teams.append(
    new Option('自行选择或新建', ''),
    ...saved.map((g, i) => new Option(g.name + ' · ' + c.bots.find((b) => b.key === g.members[0]).name, i)),
  );
  teams.onchange = () => {
    if (teams.value === '') return;
    const g = saved[Number(teams.value)];
    teamName.value = g.name;
    options.forEach(({ select }, i) => {
      select.value = g.members[i];
      select.onchange();
    });
  };
  grid.addEventListener('input', () => (teams.value = ''));
  teamName.oninput = () => (teams.value = '');
  function capture() {
    draft.name = teamName.value.trim();
    draft.picks = options.map(({ select, name }) => ({ key: select.value, name: name.value.trim() }));
  }
  box.append(
    node(
      'small',
      '首位成员发起，使用其主对话。可复用发起人排首位的三人团队，或逐项选择不同成员。已有成员的模型、权限和记忆保持不变。',
    ),
    starterField('已有团队', teams),
    starterField('团队名称', teamName),
    grid,
  );
  starterBar(
    box,
    () => {
      capture();
      startRequirement(c);
    },
    () =>
      act(c, async () => {
        capture();
        const members = draft.picks.map((x) => x.key || randomId()),
          owner = c.bots.find((b) => b.key === members[0]);
        const same = owner?.teams?.find(
          (g) => g.name === draft.name && canonical(g.members) === canonical(members),
        );
        const d = {
          project: c.project,
          scene: draft.scene,
          text: draft.text,
          teamName: draft.name,
          team: same?.id || randomId(),
          members,
          names: draft.picks.map((x) => (x.key ? null : x.name)),
          tools: owner?.tools || (owner ? 'read' : draft.scene === 'content' ? 'none' : 'read'),
          id: randomId(),
          time: Date.now(),
        };
        const result = await startupChanges(c, d);
        check(c);
        d.signatures = result.signatures;
        startReview(c, d, result, false);
      }),
    '核对启动内容',
  );
}
function startReview(c, d, result, resume) {
  const box = starterPage(c, 2),
    scene = sceneFor(d),
    card = node('article', '', 'launchCard');
  card.append(row(node('strong', scene.name), node('small', d.teamName)), node('p', d.text, 'body'));
  for (const [i, id] of d.members.entries()) {
    const b = result.bots.find((x) => x.key === id);
    card.append(
      row(
        node('strong', `${i + 1} · ${b.name}`),
        node('small', `${d.names[i] ? '新建' : '已有'} · ${permissions[b.tools || 'read']}`),
      ),
      node('small', `${scene.steps[i].role} · ${modelName(b.model)}`),
    );
  }
  box.append(
    card,
    node('small', '保存项目流程、团队、首阶段待办、长期目标和项目计划。预览默认最多只读。启动需另行确认。'),
    node('p', '工作区跟进任务 → 项目知识复盘 → Bot 收件箱查看报告和归档。'),
  );
  card.append(node('small', `执行计划 ${result.size}/2400 字节 · 第一个里程碑含 3 个岗位`));
  if (resume)
    box.append(node('small', '存在中断的启动记录。继续时使用原编号，仅补齐未完成的保存步骤。', 'error'));
  starterBar(
    box,
    resume ? null : () => startRoster(c),
    () =>
      act(c, async () => {
        try {
          await commitStartup(c, d, resume);
        } catch (e) {
          check(c);
          const saved = await get(c, kickoffKey(c), null);
          check(c);
          if (saved) await showPending(c, saved);
          throw e;
        }
      }),
    resume ? '继续保存并核对' : '确认保存并预览',
  );
}
async function showPending(c, d) {
  try {
    const result = await startupChanges(c, d, true);
    check(c);
    startReview(c, d, result, true);
  } catch (e) {
    check(c);
    starterPage(c, 2).append(node('p', e.message, 'error'));
  }
  const forget = button('放弃继续保存', () => {
    if (forget.textContent !== '确认清除启动标记') {
      forget.textContent = '确认清除启动标记';
      return;
    }
    act(c, async () => {
      await commit(c, kickoffKey(c), d, null, null);
      await load(c.workspace);
    });
  });
  $('kickoff').append(
    node('small', '放弃只清除本次启动标记。已保存的成员、团队和任务保留，请在对应面板核对。'),
    forget,
  );
}
$('startProject').onclick = () => {
  const c = ctx;
  if (c.dirty || $('json').value || $('text').value) return message('请先保存或清空现有工作流草稿。', true);
  act(c, async () => {
    const pending = await get(c, kickoffKey(c), null);
    check(c);
    const plan = pending ? null : await get(c, kickoffPlan(c), null);
    if (plan !== null) return reopenStartup(c, plan);
    check(c);
    c.starting = { scene: projectScenes[0].id, text: '' };
    if (pending) await showPending(c, pending);
    else startRequirement(c);
  });
};
