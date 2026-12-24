// Direct tool calls are always scoped to one approved, already-open session.
// A plan receipt authorizes no run. A second click revalidates every input.
async function memberAccess(c, b) {
  const directory = await memberCall(c, b, 'access');
  const allowed = (operation) => {
    const action = directory?.actions?.['member-' + operation];
    return (
      directory?.protocol === 1 &&
      action?.localOnly === true &&
      action.capability === 'desktop.sessions.' + operation &&
      directory.session?.[operation] === true
    );
  };
  return { send: allowed('send'), stop: allowed('stop') };
}
function showReceipt(b) {
  if (b?.state?.runId && !b.access?.stop) {
    $('memberStop').hidden = true;
    $('memberEvents').textContent += ' 当前运行时不支持按编号停止，请在原会话处理。';
    return;
  }
  if (b?.issued === undefined || !b.state?.runId) return;
  if (b.issued !== b.state.runId) {
    $('memberStop').hidden = true;
    $('memberEvents').textContent += ' 当前运行与发送回执未能匹配，请在会话中人工核对和停止。';
  } else $('memberEvents').textContent += ' 已匹配发送回执。';
}
const sessionPlans = (() => {
  // session-templates
  return async (c) =>
    [...builtins, ...(await templates(c, c.project.replace('bots.v1', 'pipelines.v1')))].map(decode);
})();
const readyTool = (t, b) =>
  b?.opened &&
  t.tools !== 'none' &&
  !b.stale &&
  canPrompt(b.state) &&
  b.resources?.readiness === 'verified' &&
  b.resources.executable === true &&
  b.resources.truncated === false &&
  Array.isArray(b.resources.tools) &&
  ['agent_flow', 'read'].every((x) => b.resources.tools.includes(x));
function showTool(c, t, b) {
  if (b && !b.access?.send) {
    $('memberSend').disabled = true;
    $('memberHint').textContent += ' · 发送能力未核实';
  }
  const f = b?.flow;
  $('sessionFlow').hidden = !b?.opened || t.tools === 'none';
  $('flowTemplates').hidden = !f?.plans;
  $('flowTemplate').replaceChildren(
    ...(f?.plans || []).map((x) => new Option(`${x.title} · v${x.version}`, x.id)),
  );
  if (f?.selected) $('flowTemplate').value = f.selected;
  $('flowTemplate').disabled = $('flowCatalog').disabled = !!f?.job || !!f?.outcome;
  $('toolTasks').replaceChildren();
  const plan = f?.plans?.find((x) => x.id === f.selected);
  if (plan) {
    $('toolTasks').append(
      node('small', `${plan.tasks.length} 项 · 并发 ${plan.parallel} · 只读执行会调用模型，可能计费。`),
    );
    plan.tasks.forEach((x, i) =>
      $('toolTasks').append(
        node('p', `#${i + 1} ${x.role}${x.deps.length ? ' · 依赖 ' + x.deps.join('、') : ''} · ${x.task}`),
      ),
    );
  }
  const available = !!plan && !f.job && !f.outcome && readyTool(t, b) && !c.uncertain.has(link(t));
  $('toolPreview').hidden = !available;
  $('toolRun').hidden = !available || !f.preview || f.preview.goal !== $('memberDraft').value.trim();
  $('toolReceipt').hidden = !(f?.job || f?.unconfirmed);
  $('toolCancel').hidden = !f?.job?.id || f.job.cancelling;
  $('toolClear').hidden = !f?.outcome;
  $('toolStatus').textContent = f?.notice || '需启用 read 与 agent_flow，并由本机运行时支持单次工具调用。';
  $('toolOutput').hidden = !f?.output;
  $('toolOutput').textContent = f?.output || '';
  $('toolReply').hidden = !f?.summary || !f.recipient;
  if (f?.job || f?.outcome === 'unknown') $('memberSend').disabled = true;
}
async function toolIdentity(c, b) {
  const catalog = await memberCall(c, b, 'catalog');
  const items = catalog?.tools?.filter((x) => x.name === 'agent_flow');
  if (catalog?.supported !== true) throw Error('当前运行时不支持会话工具，请更新本机 rpi。');
  if (
    catalog.truncated !== false ||
    items?.length !== 1 ||
    !/^[a-f0-9-]{36}$/i.test(catalog.generation) ||
    !/^[a-f0-9]{64}$/i.test(items[0].schemaId)
  )
    throw Error('未核实 agent_flow。请检查会话资源与工具授权。');
  return { generation: catalog.generation, schemaId: items[0].schemaId };
}
memberAction('flowCatalog', async (c, t, b) => {
  if (!b?.opened || b.flow?.job || b.flow?.outcome) return;
  b.flow = null;
  await readMember(c, b);
  const identity = await toolIdentity(c, b);
  if (!readyTool(t, b)) throw Error('请先核对会话空闲、资源就绪并启用 read 和 agent_flow。');
  const plans = await sessionPlans(c);
  assertMember(c, b);
  b.flow = {
    identity,
    plans,
    selected: plans[0].id,
    notice: '请选择模板并填写下方会话消息，先核对只读计划。',
  };
});
$('flowTemplate').onchange = () => {
  const f = ctx.members.get(link(currentMember(ctx))).flow;
  if (!f.job && !f.outcome) {
    f.selected = $('flowTemplate').value;
    f.preview = null;
    f.notice = '请核对新计划。';
    paintMembers(ctx);
  }
};
$('memberDraft').addEventListener('input', () => {
  const b = ctx.members.get(link(currentMember(ctx)));
  if (b?.flow?.preview) {
    b.flow.preview = null;
    paintMembers(ctx);
  }
});
function finishTool(c, b, result) {
  const f = b.flow,
    job = f.job;
  clearTimeout(job.timer);
  f.job = null;
  f.preview = null;
  f.outcome = 'unknown';
  f.output = '';
  f.summary = '';
  f.notice = '调用结果未知。请先在原会话核对，勿重复执行。';
  if (result?.cancelled === true && !result.unknown) {
    f.outcome = 'cancelled';
    f.notice = '已取消。请核对已产生的结果。';
  } else if (result && !result.unknown && typeof result.text === 'string' && bytes(result.text) <= 8192) {
    f.output = result.text;
    if (result.isError === true || result.truncated === true) {
      f.notice = result.truncated ? '返回内容已截断，请人工核对。' : '工具报错，请核对原任务。';
      f.outcome = 'review';
    } else if (result.isError === false && result.truncated === false && f.output.startsWith('FLOW/1 ')) {
      try {
        const { plan, rows } = JSON.parse(f.output.split('\n')[0].slice(7));
        if (canonical(plan) === canonical(job.plan) && Array.isArray(rows)) {
          if (plan.action === 'plan' && !rows.length) {
            f.preview = plan;
            f.outcome = null;
            f.output = '目标 · ' + plan.goal;
            f.notice = '计划已核对。执行将启动独立只读任务，请检查目标和依赖。';
          } else if (plan.action === 'run' && rows.length === plan.tasks.length) {
            f.outcome = 'review';
            const done = rows.filter((x) => x.state === 'done').length;
            f.notice = `完成 ${done}/${rows.length}，请核对报告。协作记录未自动更新。`;
            f.output = f.output.slice(f.output.indexOf('\n') + 1);
            if (done === rows.length)
              f.summary = rows.map((x, i) => `${plan.tasks[i].role}：${x.summary || ''}`).join('\n');
          }
        }
      } catch {
        /* Retain the raw result for manual inspection. */
      }
    }
  }
  job.early = [];
  f.unconfirmed = f.outcome === 'unknown' ? job : null;
  paintMembers(c);
}
function awaitResult(c, b, job) {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => {
    if (liveMember(c, b) && b.flow?.job === job) finishTool(c, b, null);
  }, 200000);
}
// A lookup never calls the tool, including when the host lost the admission.
memberAction('toolReceipt', async (c, t, b) => {
  const f = b.flow,
    job = f?.job || f?.unconfirmed;
  if (!job) return;
  const receipt = await memberCall(c, b, 'receipt', { requestId: job.requestId });
  if (job !== (f.job || f.unconfirmed)) return;
  if (!memberId(receipt?.callId) || (job.id && job.id !== receipt.callId))
    throw Error('未找到匹配回执。不能据此判断未执行，请人工核对。');
  if (
    receipt.state !== 'pending' &&
    (!['completed', 'failed', 'cancelled', 'unknown'].includes(receipt.state) ||
      receipt.result?.callId !== receipt.callId)
  )
    throw Error('回执不完整，请在原会话核对。');
  job.id = receipt.callId;
  f.job = job;
  f.unconfirmed = null;
  f.outcome = null;
  if (receipt.state !== 'pending') return finishTool(c, b, receipt.result);
  f.notice = '原调用尚未结束，未重新提交。';
  awaitResult(c, b, job);
});
function toolEvent(c, value) {
  const b = [...c.members.values()].find((x) => x.handle === value?.handle),
    job = b?.flow?.job,
    result = value?.result;
  if (!job || !memberId(result?.callId)) return;
  if (job.id === result.callId) finishTool(c, b, result);
  else if (!job.id && job.early.length < 8) job.early.push(result);
}
async function invokeTool(c, t, b, action) {
  const f = b.flow,
    goal = $('memberDraft').value.trim();
  if (!f || f.job || f.outcome || c.uncertain.has(link(t)) || !textOk(goal))
    throw Error('请核对调用状态，并填写 1–900 字节的目标。');
  const chosen = f.plans.find((x) => x.id === f.selected);
  const { parallel, tasks } = chosen;
  const plan = { action, mode: 'read', goal, parallel, tasks };
  if (bytes(JSON.stringify(plan)) > 2400) throw Error('只读计划超过 2400 字节，请精简目标。');
  if (action === 'run' && canonical({ ...plan, action: 'plan' }) !== canonical(f.preview))
    throw Error('请先核对当前计划。');
  const cursor = b.state.cursor,
    before = canonical(b.resources);
  const linked = c.contexts.get(link(t));
  await verify(c);
  if (linked) {
    if (!records(c).some((m) => canonical(m) === canonical(linked))) throw Error('交接记录已更新。');
    await checkFollowup(c, linked, t);
  }
  if (!(await sessionPlans(c)).some((x) => canonical(x) === canonical(chosen)))
    throw Error('模板已变化，请重新检查。');
  await readMember(c, b);
  const identity = await toolIdentity(c, b);
  if (
    !readyTool(t, b) ||
    document.hidden ||
    cursor !== b.state.cursor ||
    before !== canonical(b.resources) ||
    canonical(identity) !== canonical(f.identity)
  )
    throw Error('会话或工具已变化，请重新检查。');
  f.recipient =
    linked?.kind !== 'transfer' && linked?.to.find((r) => link(r) === link(t) && !r.done && !r.answer)?.id;
  // Opaque WebKit origins may lack crypto.randomUUID().
  const id = randomId();
  const requestId = `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20)}`;
  const job = (f.job = { plan, requestId, early: [] });
  f.preview = null;
  f.notice = '等待原生确认…';
  paintMembers(c);
  try {
    const { callId } = await call('agent_flow', {
      handle: b.handle,
      requestId,
      ...identity,
      arguments: plan,
    });
    assertMember(c, b);
    if (!memberId(callId)) throw Error('未确认调用。');
    job.id = callId;
    f.notice = '已提交，等待最终结果。';
    const early = job.early.find((x) => x.callId === callId);
    job.early = [];
    if (early) finishTool(c, b, early);
    else awaitResult(c, b, job);
  } catch (e) {
    if (liveMember(c, b) && f.job === job)
      finishTool(c, b, e.message === '已取消。' ? { cancelled: true } : null);
    throw e;
  }
}
memberAction('toolPreview', (c, t, b) => invokeTool(c, t, b, 'plan'));
memberAction('toolRun', (c, t, b) => invokeTool(c, t, b, 'run'));
memberAction('toolCancel', async (c, t, b) => {
  const f = b.flow,
    job = f?.job;
  if (!job?.id || job.cancelling) return;
  const result = await memberCall(c, b, 'cancel', { callId: job.id });
  if (f.job !== job) return;
  job.cancelling = result?.requested === true;
  f.notice = job.cancelling ? '已请求取消，请等待结算。' : '取消未确认，请核对最终结果。';
});
memberAction('toolClear', async (c, t, b) => {
  if (!b.flow?.job) b.flow = null;
});
memberAction('toolReply', async (c, t, b) => {
  const f = b.flow;
  await verify(c);
  const m = records(c).find((x) =>
    x.to.some((r) => r.id === f.recipient && link(r) === link(t) && !r.answer && !r.done && !r.intent),
  );
  if (!f.summary || !m || canonical(m) !== canonical(c.contexts.get(link(t))))
    throw Error('协作已变化，请核对记录。');
  const key = 'reply:' + f.recipient;
  if (c.drafts.get(key)) throw Error('请先处理答复草稿。');
  c.drafts.set(key, f.summary);
  switchBox(c, 'in');
  const input = $('mailList').querySelector(`[data-recipient="${f.recipient}"] textarea`);
  input.parentNode.hidden = false;
  input.focus();
  message('已带入任务摘要，可能截断。请对照完整报告并精简至 600 字节。');
});
