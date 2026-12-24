// A member is a project role. Binding only designates an approved destination
// for this panel mount. Host handles and events never enter the mail ledger.
const memberDraftKey = (s) => 'member:' + link(s);
const memberId = (v) => typeof v === 'string' && /^[\w.:-]{1,128}$/.test(v);
const memberCursor = (v) => Number.isSafeInteger(v) && v >= 0;
const activityNames = { inactive: '空闲', running: '运行中', awaitingApproval: '等待审批', unknown: '待核对' };
const currentMember = (c) => c.scopes.find((s) => link(s) === $('memberScope').value);
const liveMember = (c, b) => c === ctx && c.members.get(link(b.scope)) === b;
// Native activity may be absent even for a verified, idle RPI session.
// The host checks the live main operation again after native approval.
const canPrompt = (s) => s?.runId === null && (s.activity === 'inactive' || s.activity === null);
const memberStatus = (b) => !b ? '未关联' : b.stale ? '待刷新' :
  b.state?.activity === 'awaitingApproval' ? '等待审批' : b.state?.runId ? '运行中' :
    b.state?.activity === null ? '未见主运行' : activityNames[b.state?.activity] || '待核对';
function assertMember(c, b) {
  if (!liveMember(c, b)) throw Error('关联已失效，请重新核对。');
}
function memberPolicy(t, resources) {
  if (!resources || resources.readiness !== 'verified' || resources.executable !== true ||
      resources.truncated !== false || !Array.isArray(resources.tools)) return false;
  const allow = { none: [], read: ['read'], edit: ['read', 'edit', 'write'] }[t.tools];
  return resources.tools.every((tool) => allow.includes(tool));
}
function clearMembers(c) {
  if (c?.members) {
    port.removeEventListener('message', c.memberListener);
    for (const b of c.members.values()) {
      // session-cleanup
      unsubscribeMember(b).catch(() => {});
    }
    c.members.clear();
  }
  $('memberSessions').open = false;
  $('memberDraft').value = '';
  for (const id of ['memberScope','memberTitle','memberPolicy','memberRoster','memberEvents','memberHint',
    'memberResources','memberTools','memberOrigin','memberCount','memberState']) $(id).replaceChildren();
}
function initMembers(c) {
  c.members = new Map();
  c.contexts = new Map();
  c.uncertain = new Set();
  c.navigation = 0;
  c.memberListener = ({ data }) => {
    if (ctx !== c || data?.type !== 'hostState') return;
    // session-event
    if (data.field === 'session' && c.selected !== undefined && c.selected !== (data.value?.id ?? null)) {
      c.navigation++;
      c.selected = data.value?.id ?? null;
      // session-navigate
      c.members.clear(); // The host revokes all live handles on navigation.
      paintMembers(c);
      if ($('memberSessions').open) message('已切换会话，请重新关联。已提交的消息可能仍在运行。', true);
    } else if (data.field === 'sessionEvent') {
      const value = data.value;
      for (const b of c.members.values()) {
        if (b.handle !== value?.handle) continue;
        if (b.early) {
          if (b.early.length < 16) b.early.push(value);
          else b.overflow = true;
        } else consumeMember(c, b, value);
      }
    }
  };
  port.addEventListener('message', c.memberListener);
  $('memberSessions').hidden = !c.scopes.length;

}
function syncMember(c) {
  if (!c.members || !c.scopes.length) return;
  const topics = c.scopes.filter((s) => s.key === $('mailBot').value);
  const selected = c.nextTopic || $('memberScope').value;
  c.nextTopic = '';
  $('memberTopics').hidden = topics.length <= 1;
  $('memberScope').replaceChildren(...topics.map((t) => new Option(t.title, link(t))));
  if (topics.some((s) => link(s) === selected)) $('memberScope').value = selected;
  const t = currentMember(c);
  $('memberDraft').value = c.drafts.get(memberDraftKey(t)) || '';
  paintMembers(c);
}
function chooseMember(c, t) {
  c.nextTopic = link(t);
  $('mailBot').value = t.key;
  switchBox(c, c.box);
}
function paintMembers(c) {
  if (ctx !== c) return;
  const t = currentMember(c);
  if (!t) return;
  const b = c.members.get(link(t)), resources = b?.resources;
  const waiting = [...c.members.values()].filter((x) => !x.stale && x.state?.activity === 'awaitingApproval').length;
  $('memberCount').textContent = c.members.size ? `· 已关联 ${c.members.size}/8` + (waiting ? ` · ${waiting} 待审批` : '') : '';
  $('memberRoster').hidden = c.members.size < 2;
  $('memberRoster').replaceChildren(...Array.from(c.members.values(), (x) => {
    const jump = node('button', `${x.scope.name}${x.scope.topic ? " / " + x.scope.title : ""} · ${memberStatus(x)}`);
    jump.title = label(x.scope);
    jump.setAttribute('aria-pressed', String(x === b));
    jump.onclick = () => chooseMember(c, x.scope);
    return jump;
  }));
  $('memberTitle').textContent = `${t.name} · ${t.title}`;
  $('memberState').textContent = memberStatus(b);
  $('memberPolicy').textContent = `工具上限 · ${permissions[t.tools]}。新建会话使用项目原目录和默认模型，关联已有会话会保留其配置。`;
  $('memberBind').hidden = !!b || c.members.size >= 8;
  $('memberBound').hidden = !b;
  $('memberHint').textContent = !b ? (c.members.size >= 8 ? '已到本面板关联上限，请关闭并重开后重新关联。' : '可以新建会话，或经确认关联桌面当前选中的会话。') :
    `${b.title} · ${b.subscription ? '监听中' : '未监听'}${b.stale ? ' · 请刷新' : ''}`;
  $('memberWatch').textContent = b?.subscription ? '暂停监听' : '监听运行';
  $('memberState').className = b?.state?.activity === 'awaitingApproval' ? 'error' : b?.state?.runId ? 'on' : '';
  $('memberStop').hidden = !b?.state?.runId || b.stale || b.stopping === b.state.runId;
  $('memberEvents').textContent = b?.notice || '';
  // session-stop
  const names = (v) => Array.isArray(v) ? v.join('、') || '无' : '未报告';
  $('memberTools').textContent = '实际工具 · ' + names(resources?.tools);
  $('memberResources').textContent = [
    `技能 · ${names(resources?.skills)}`, `扩展 · ${names(resources?.extensions)}`,
    `就绪状态 · ${resources?.readiness || '未知'}${resources?.truncated ? ' · 仅部分结果' : ''}`,
  ].join('\n');
  const ok = memberPolicy(t, resources);
  if (b && !ok) $('memberTools').textContent += ' · 未能核实工具上限，已禁止发送';
  $('memberTools').className = ok ? '' : 'error';
  const source = c.contexts.get(link(t));
  $('memberOrigin').textContent = source ? `来自${kinds[source.kind]} · ${source.from.name}。只发送编辑框中的文字，队列与交付状态保持不变。` : '';
  const unsure = c.uncertain.has(link(t));
  $('memberRole').disabled = unsure;
  $('memberClear').textContent = unsure ? '核对后清除未确认草稿' : '清空草稿';
  $('memberSend').disabled = !ok || b.stale || !canPrompt(b.state) || unsure;
  // session-result
}
async function memberCall(c, b, action, args = {}) {
  assertMember(c, b);
  const value = await call('member-' + action, { handle: b.handle, ...args });
  assertMember(c, b);
  return value;
}
async function readMember(c, b) {
  const rev = ++b.rev;
  b.stale = true;
  // session-access
  const resources = await memberCall(c, b, 'resources');
  const state = await memberCall(c, b, 'observe');
  if (rev !== b.rev || !memberCursor(state?.cursor) || state.cursor < (b.state?.cursor ?? 0) || (state.runId !== null && !memberId(state.runId)))
    throw Error('会话状态发生变化，请刷新。');
  Object.assign(b, { resources, state, stale: false });
  // session-save-access
  if (!state.runId) b.stopping = null;
  paintMembers(c);
}
async function unsubscribeMember(b) {
  const subscription = b.subscription;
  b.watchRev++;
  b.subscription = b.early = null;
  if (subscription) await call('member-unsubscribe', { subscription });
}
function consumeMember(c, b, value) {
  if (!liveMember(c, b) || !b.subscription || b.subscription !== value.subscription) return;
  const e = value.event;
  if (!e || !['agent_start','agent_end','agent_settled'].includes(e.kind) || !memberCursor(e.cursor) ||
      (e.runId !== null && !memberId(e.runId))) {
    b.rev++;
    b.stale = true;
    b.notice = '监听中断，请重新核对。';
    unsubscribeMember(b).catch(() => {});
    b.state = null;
    paintMembers(c);
    return;
  }
  if (e.cursor <= b.state.cursor) return;
  b.rev++;
  b.state.cursor = e.cursor;
  b.stale = true;
  b.notice = {agent_start:'已开始运行',agent_end:'已结束本轮，等待结算',agent_settled:'运行已结算，请核对结果'}[e.kind];
  paintMembers(c);
  // Never infer delivery or a new stop target from the event itself.
  if (b.refreshing) { b.rescan = true; return; }
  b.refreshing = true;
  queueMicrotask(async () => {
    try {
      do {
        b.rescan = false;
        try { await readMember(c, b); }
        catch { if (liveMember(c, b)) paintMembers(c); }
      } while (b.rescan && b.subscription && liveMember(c, b));
    } finally { b.refreshing = false; }
  });
}
async function watchMember(c, b) {
  await readMember(c, b);
  const rev = ++b.watchRev;
  b.early = [];
  b.overflow = false;
  try {
    const reply = await call('member-subscribe', { handle: b.handle, after: b.state.cursor });
    if (!memberId(reply?.subscription)) throw Error('未确认订阅，请刷新。');
    if (!liveMember(c, b) || rev !== b.watchRev) {
      await call('member-unsubscribe', { subscription: reply.subscription });
      return;
    }
    b.subscription = reply.subscription;
    b.notice = '正在监听本机会话的运行事件。';
    const early = b.early;
    b.early = null;
    if (b.overflow) consumeMember(c, b, {subscription: b.subscription});
    else for (const value of early) consumeMember(c, b, value);
  } finally { b.early = null; }
}
async function bindMember(c, t, create) {
  if (c.members.has(link(t))) return;
  if (c.members.size >= 8) throw Error('本面板最多关联 8 个会话。');
  const nav = c.navigation;
  const selected = (await call('session', { subscribe: true })).value;
  check(c);
  if (nav !== c.navigation) throw Error('会话已切换，请重试。');
  c.selected = selected?.id ?? null;
  if (!create && (!selected?.id || selected.archived || selected.projectId !== JSON.parse(c.project)[2]))
    throw Error('请先在桌面选中本项目的会话。');
  if (!create && [...c.members.values()].some((x) => x.opened)) throw Error('当前会话已关联其他成员。');
  const result = await call(create ? 'member-create' : 'member-open', create ? { tools: t.tools } : {});
  check(c);
  if (nav !== c.navigation || !memberId(result?.handle)) throw Error('未确认关联，请先核对本机会话。');
  const b = { scope: t, handle: result.handle, opened: !create, rev: 0, watchRev: 0,
    title: create ? '新建的受限会话' : '已关联 · ' + (selected.title || '当前会话'), stale: true };
  c.members.set(link(t), b);
  await readMember(c, b);
  message('已关联。发送前请核对实际资源。');
}
async function sendMember(c, t, b) {
  const text = $('memberDraft').value.trim();
  if (!text || bytes(text) > 4096 || text.startsWith('/') || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text))
    throw Error('只支持 1–4096 字节的普通消息，不能发送命令。');
  if (c.uncertain.has(link(t))) throw Error('上次发送待核对，请先检查会话。');
  const before = canonical(b.resources);
  const cursor = b.state?.cursor;
  await readMember(c, b);
  if (!memberPolicy(t, b.resources) || canonical(b.resources) !== before)
    throw Error('实际资源已变化，请重新核对。');
  if (b.state.cursor !== cursor) throw Error('会话已更新，请先核对最新进度。');
  const context = c.contexts.get(link(t));
  await verify(c);
  assertMember(c, b);
  if (context) await checkFollowup(c, context, t);
  if (context && !records(c).some((m) => canonical(m) === canonical(context)))
    throw Error('交接已更新，请重新选取。');
  if (canonical(b.resources) !== before || !memberPolicy(t, b.resources)) throw Error('资源已变化，请重新核对。');
  // session-send-check
  if (document.hidden || b.stale || b.state.cursor !== cursor || !canPrompt(b.state))
    throw Error('请在当前页面确认会话空闲后发送。');
  c.uncertain.add(link(t));
  try {
    // session-pending
    const reply = await memberCall(c, b, 'send', { text });
    // session-issued
    if (reply?.accepted !== true) throw Error('未取得受理回执。');
  } catch (e) {
    if (e.message === '已取消。') c.uncertain.delete(link(t));
    else throw Error('发送结果待核对，请检查本机会话，勿重复发送。');
    throw e;
  }
  c.uncertain.delete(link(t));
  clearMemberDraft(c, t);
  b.notice = '消息已受理，请核对会话进度。';
  await readMember(c, b);
}
async function stopMember(c, t, b) {
  const id = b.state?.runId;
  if (!id || b.stale || b.stopping === id) throw Error('请先核对当前运行。');
  await readMember(c, b);
  // session-match
  if (b.state.runId !== id) throw Error('运行已变化，未请求停止。');
  const result = await memberCall(c, b, 'stop', {runId:id});
  if (!result?.requested || result.runId !== id) throw Error('未确认停止请求，请刷新。');
  b.stopping = id;
  b.notice = '已请求停止，请等待结算或刷新状态。';
  await readMember(c, b);
}
function clearMemberDraft(c, t) {
  c.drafts.delete(memberDraftKey(t));
  c.contexts.delete(link(t));
  $('memberDraft').value = '';
}
function memberAction(id, handler) {
  $(id).onclick = async () => {
    const c = ctx, t = currentMember(c);
    if (!t || !c.ready || c.busy) return;
    const b = c.members.get(link(t));
    busy(c, true);
    message();
    try {
      if (id !== 'memberStop' && id !== 'memberWatch'
          // session-recovery
      ) await profiles(c);
      if (b) assertMember(c, b);
      await handler(c, t, b);
    } catch (e) {
      if (c === ctx) message(e.message, true);
    } finally {
      if (c === ctx) { busy(c, false); paintMembers(c); }
    }
  };
}
memberAction('memberCreate', (c,t) => bindMember(c,t,true));
memberAction('memberOpen', (c,t) => bindMember(c,t,false));
memberAction('memberRead', (c,t,b) => readMember(c,b));
memberAction('memberWatch', async (c,t,b) => {
  if (!b.subscription) return watchMember(c, b);
  await unsubscribeMember(b);
  b.notice = '已暂停监听，会话可继续运行。';
});
memberAction('memberSend', sendMember);
memberAction('memberStop', stopMember);
$('memberScope').onchange = () => chooseMember(ctx, currentMember(ctx));
$('memberDraft').oninput = () => ctx.drafts.set(memberDraftKey(currentMember(ctx)), $('memberDraft').value);
memberAction('memberRole', async (c, t) => {
  const bot = c.bots.find((x) => x.key === t.key);
  if (!bot?.purpose?.trim()) throw Error('请先在 Bots 中填写成员职责。');
  const field = $('memberDraft'), prefix = `项目成员「${t.name}」\n职责：${bot.purpose.trim()}\n\n`;
  if (!field.value.startsWith(prefix)) {
    if (bytes(prefix + field.value) > 4096) throw Error('加入职责后超过 4096 字节，请先精简。');
    field.value = prefix + field.value;
    c.drafts.set(memberDraftKey(t), field.value);
    $('reload').textContent = '重新读取';
  }
  message('已带入名称和职责，请核对消息。未带入记忆、长期说明或其他会话内容。');
});
$('memberClear').onclick = () => {
  const t = currentMember(ctx);
  ctx.uncertain.delete(link(t));
  clearMemberDraft(ctx, t);
  paintMembers(ctx);
};
async function checkFollowup(c, m, t) {
  // session-guard
  if (m.kind !== 'transfer') return;
  const r = m.to[0];
  if (!r.accepted || r.intent || r.returning || r.done || r.answer || link(t) !== link(r))
    throw Error('请先核对转派接管状态。');
  const { original, target } = await assignmentQueues(c, m, r);
  verifyOrigin(m, original);
  if (original.move !== m.id || target?.take !== m.id || target.ticket || target.text !== m.task)
    throw Error('接管任务或批次回执已变化，请先核对。');
  await verify(c);
}
function offerContext(c, m, recipients, card) {
  const r = recipients.find((r) => r.key === $('mailBot').value && !r.done && !r.intent && !r.returning);
  if (c.box !== 'in' || !r || !current(c, r) || !current(c, m.from)) return;
  if (r.answer || (m.kind === 'transfer' && !r.accepted)) return;
  card.append(button(c, '带到成员会话', async () => {
    await checkFollowup(c, m, r);
    if (c.drafts.get(memberDraftKey(r)) || c.uncertain.has(link(r))) throw Error('请先处理该成员的草稿。');
    c.drafts.set(memberDraftKey(r), [m.task, m.text].filter(Boolean).join('\n'));
    c.contexts.set(link(r), m);
    chooseMember(c, r);
    $('memberSessions').open = true;
    $('memberDraft').focus();
    message('已载入可编辑的交接文字，未发送。处理原任务仍需单独接管与审批。');
  }));
}

// session-tools
