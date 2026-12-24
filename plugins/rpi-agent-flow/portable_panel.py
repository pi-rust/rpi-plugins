"""Wire the portable workflow to plugin storage and approved tool-free requests."""

def adapt(text, client, scripts, inject, workflow):
    # A portable panel must never forward a private preview action to the host.
    client = inject(client, 'portable-call', '''
      if (action === 'flow-state' && args.source)
        return portableState(ctx, args.source, args.history ? 'history' : 'current');
      if (action.startsWith('flow-')) return Promise.reject(Error('该操作需要独立工作树接口。'));
    ''')
    client = inject(client, 'portable-team', '''
      if (key.startsWith('flow.team.v1:')) return portableState(c, key.slice('flow.team.v1:'.length), 'team');
    ''')
    client += '\n' + scripts('portable-state')
    if workflow:
        client += '\n' + scripts('portable-run')
        for marker, code in [
            ('portable-policy', "policiesUsed = list.map(() => 'none');"),
            ('portable-tools', 'return 0;'),
            ('portable-launch', 'return createRun(c, t, item, p, g);'),
            ('portable-record', 'runActions(c, t, item, card);'),
            ('portable-step', 'localStep(c, t, item, i, step);'),
            ('portable-manual', 'return;'),
            ('portable-draft', '''if ([...(ctx?.stepDrafts?.values() || [])].some(Boolean) && $('reload').textContent !== '确认重读') {
                $('reload').textContent = '确认重读'; message('重读将丢弃交付草稿。', true); return;
            }'''),
        ]:
            text = inject(text, marker, code)
        for old, new in [
            ('项目工作流</strong>', '项目工作流 · 逐步确认</strong>'),
            ('同层可并行。前置任务全部成功后才启动下游，仅传递报告，改动不会自动合并。', '同层可任选顺序。确认前置交付后，下游才可引用报告。并发上限仅用于模板交换。'),
            ('实际工作树由「核对与运行」启动。', '本版逐步核对交付，不创建工作树。'),
            ('团队按保存顺序逐项对应。工具权限取发起人与成员的交集，写权限需本次单独选择。改动在独立工作树中进行。', '按团队顺序分工。可手写交付或请求无工具模型，模型无法读写项目文件。'),
            ('以下操作会先请求打开来源对话，再请求原生工作树确认，执行可能产生模型费用。请逐项核对目标、共享知识和权限。', '仅在项目内保存批次。模型请求逐步确认，可能产生费用。核对后的交付会保存在项目队列。'),
            ('id="link">关联来源对话', 'id="link">打开来源对话'),
            ('已关联 · 当前批次 ', '项目批次 '),
            ('已关联 · 暂无当前批次', '本来源暂无通用批次'),
            ('请求原生确认并启动', '建立批次并核对步骤'),
            ('暂停复核、重试、恢复历史批次、Mess\n        通信和交付验收请在来源对话的「任务与记录」操作。已交付报告可经「记忆摘录」提交项目审核。', '每次只请求一个步骤。回复需要核对后手动发布，未确认的草稿关闭后丢弃。'),
            (' · 并发 ${p.plan.parallel}', ' · 逐步确认'),
            ('预览默认最多只读。启动需另行确认。', '只使用无工具模型，按步骤确认。'),
        ]:
            if text.count(old) != 1:
                raise ValueError(f'Missing workflow label: {old}')
            text = text.replace(old, new)
    text = text.replace('<button id="reports">读取当前批次的公开交付报告', '<button id="reports" hidden>读取当前批次的公开交付报告')
    text = text.replace("if (m.batch) row.append(button(c, '前往团队通信', () => locate(c, m)));", '')
    text = text.replace('在 Bots 载入目标，核对后派发', '在 Bot 工作流选择待办并建立批次')
    text = text.replace('等待在 Bots 中派发', '等待在 Bot 工作流建立批次')
    text = text.replace('关联后可查看批次。确认后可能新建对话，不写草稿。', '显示通用工作流的批次。打开对话需另行确认。')
    return text, client
