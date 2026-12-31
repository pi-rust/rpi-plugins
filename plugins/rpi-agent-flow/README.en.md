# rpi-agent-flow

[中文](README.md) · English

Split a goal into tasks, run independent agents in parallel and pass their results to dependent tasks. Review a plan before running it, compare deliveries and retry unfinished work.

![Two independent reviews followed by a summary](screenshots/timeline.png)

## Conversation actions in 0.2.53

Current base and enhanced builds require WorkrPi `>=0.1.94, <0.2.0`. A separate `desktop.takeUiAction` grant lets **任务与记录** claim the clicked target once. Save unfinished panel edits before clicking as the host reopens the panel. Manual access remains available without the grant. The panel uses `desktop.readSessionTrace` for history and `desktop.observeSession` for session activity.

- **子任务树** matches the tool name and call ID. An `agent_flow` receipt opens its dependency graph, task states and reports. Other delegation tools show the recorded arguments and result preview.
- **核对目标** below a goal notice lists the session’s recorded goal tool results. The notice row lacks a matching goal ID. Check the original notice for current status.
- **审阅计划** shows the selected plan call and result. When the call succeeded and the full `plan` string fits the limits, click **载入只读复核编排** to prepare a read-only review locally. Replacing edits requires confirmation. Writing and sending a draft are separate actions.

Load earlier records if needed. **全部记录** returns to normal history. Navigation does not write or send drafts, execute tools or read project files. Both builds use `src/flow.html` and the static script compressor in `panel_script.py`. From the repository root, run `node tests/session-trace/targets.cjs "$RPI_WORK/apps/work-desktop/src/plugins/panel_bridge.js"` with Playwright. Append an unpacked enhanced plugin directory to test that profile. Set `BROWSER=webkit` for WebKit.

## Project Bots in the local development build

**Full build 0.55.1 · local development**　Open **Bot 收件箱 → 团队求助与回传** to inspect questions, choose recipients and return a reviewed reply to the original Worker. The bundle includes `agent_flow` for confirmed read-only plans, execution, cancellation and receipt lookup. Worktrees, Mess and delivery remain available on the enhanced desktop. See [requirements, build instructions and test notes](REVIEW-0.55.md).

Right-click a project in the sidebar or use its **⋯** menu and select **新建 Bot** below **New Conversation**. Use **Bots** to manage profiles or create one on older hosts. The welcome page has no Bot card. Save a name, a role and optional standing instructions. The daily build (0.2.54) prepares an `agent_flow` draft in your current conversation. Review it before sending. Open **任务与记录** for parallel plans and results. Both panels follow the current desktop theme, including changes between presets of the same brightness. There is no composer shortcut.

The desktop stores up to eight profiles per node and project using `desktop.observeWorkspace`, `desktop.storage.get` and `desktop.storage.set`. Drafts stay in the current panel unless you explicitly add a goal to the enhanced queue. The `--compat` build (0.2.55) also drops profiles when the panel closes. The `--project` build (0.3.11) adds an optional Bot entry to local project registration and a dedicated local RPI conversation per Bot and tool scope. Choose a model and open the conversation after approval. The desktop inserts a draft and waits for you to send it. Removing a profile keeps the conversation history.

The project profile needs an updated desktop and installer supporting `project.create.actions`, `project.row.menu`, `desktop.setProjectEntries`, `desktop.listProjectModels` and `desktop.openProjectSession`. These APIs are available in the default development build. Public 0.1.59 lacks them. The optional `--enhanced` profile (0.52.1) additionally requires the legacy worktree and Mess preview feature.

With sidebar shortcuts enabled, open Bots once per workspace to populate sidebar members. Each profile supports one main conversation and up to five named topics, with separate in-panel drafts. In the enhanced profile, use the Bot panel to launch a worktree worker and optionally a dependent reviewer. The host confirms the source conversation and the execution plan separately. Pending approvals and questions appear above the task editor. Open the original conversation again after restarting to reconnect the panel to its batch history.

In persistent builds, **长期记忆** stores up to 1200 UTF-8 bytes per Bot across its topics. Ordinary tasks and free-form planning include the saved text. Named teams require a separate opt-in per member. Keep secrets out. The previous version remains available after clearing. Load it and save to restore it. Worker excerpts go to an editable preview and require an explicit save.

In 0.52.0, select a specific model and use **AI 拆分任务**. The local `desktop.agent.run` permission lets the host request approval for a model call without tools. Review up to eight tasks, adjust roles, dependencies, tool access and concurrency, then request dispatch. Workers start only after native approval. Once all workers finish, preview the batch summary and write it to the Bot’s main conversation as a draft. Review it before sending.

The Bot home also lists pending work across the same Bot’s linked conversations. Select a topic to switch to it. For a failed worker, choose **前往原地重试**, confirm the source conversation and open **任务与记录** within two minutes. The panel highlights the matching worker for four seconds. Retry still requires native confirmation. If the proposed plan has fewer than eight tasks, you can add a tool-free reviewer. This extra worker runs only after every prior task succeeds and reviews their reports. It cannot inspect files or run tests.

### Far-left entry and team comparison

In the enhanced preview, select a project and click the branch icon on the far-left rail. Its tooltip reads **Bot 协作中心**. The Bot workspace opens in the inspector with the coordination view selected by default. Opening the panel preserves the selected conversation and composer draft. Bot shortcuts in the conversation sidebar are off by default. Restore them under **Settings → Integrations → Plugin management → rpi-agent-flow → Bot 导航**. The project menu still offers **新建 Bot**. Use the inspector tabs to reach other panels.

In **Bot 工作流 → 核对与运行**, expand **团队调度建议**. Select the minimum capability per step, then click **比较负载与替补**. The comparison checks ordered teams of the right size, prioritizing tool coverage and skill coverage, then known load, capability score and verified delivery participation. The initial parallel estimate is capped by the number of independent first steps and the workflow limit.

Only the latest team receipt per conversation can be matched. Current assignments require a matching roster and worker roles. Completed historical batches indicate participation only. Unlinked conversations and missing records leave gaps. The comparison never starts a model or moves a running task. Choosing an alternative rechecks load, applies the entire saved roster and resets tools to read-only or none. Review write access and approve dispatch separately.

![Team comparison](preview/bot-dispatch.png)

### Assign and edit a task

From **协作中心 → 团队**, choose a member and click **分配任务**. The editor selects their filtered topic if applicable, otherwise their main conversation. You can also start with **＋ 新建任务**. Check the member, topic and tool limit. Enter up to 900 UTF-8 bytes and click **加入待办**. This adds one item to the existing queue of up to 12 items. The workspace then shows that conversation’s goals. Execution requires separate native approval.

Use **任务详情 → 编辑待办** for a plain pending item. Its ID and destination stay fixed. Use the dedicated panels for milestones, handoffs, knowledge, workflows and dispatch receipts. A failed save leaves the editor open. Copy your text and reload after a conflict or uncertain receipt. The host has no atomic conditional write, so avoid simultaneous edits in different windows. Switching projects discards unsaved text.

**规划** links recorded stages to available tasks. **知识** searches active, approved knowledge across the whole project. **消息** shows project handoffs and replies, including completed records. Eight native tabs are visible by default. The session excerpt tab has its own switch, independent of sidebar shortcuts. See the [host navigation proposal](HOST_INTEGRATION.md) for current limitations.

![Team members](preview/hub-team.png) ![Add a pending task](preview/hub-assign.png) ![Project plans](preview/hub-plans.png)

### Editing and refresh in 0.42.0

While the task editor is open, scheduled scans pause and deadline counts may lag. A failed in-flight refresh preserves the input. Recheck the member and queue before saving. Changing projects or closing the panel clears unsaved text. If another window changed the active target, the workspace preserves that selection and asks you to check it before choosing again. Storage still lacks atomic conditional writes.

Search and filters keep an open delivery report visible. A new snapshot invalidates an outdated report even within the same attempt. Reopen it to read the new delivery. The workspace reads project knowledge only in **知识** and ignores late replies after navigation. The ten enhanced panels share card and form styling, keyboard focus indicators and primary button hover behavior.

### Priorities and worker activity

Choose normal, high or urgent priority when adding or editing an ordinary pending item. Enter an optional local deadline to the minute. Clear the field to remove it. Pending goals appear first. Within each group, overdue items come first, followed by priority and earliest due date. This ordering only affects the display. The optional queue fields `rank` and `due` stay local and do not change execution order or prompts.

The header counts overdue goals across the project. **需处理 → 逾期** respects the active filters. The workspace checks deadlines during refresh, typically every 7 to 25 seconds while open. Historical batches, uncertain receipts, completed items and items awaiting review do not generate overdue alerts. There is no background notification or automatic retry.

![Set a deadline](preview/schedule-new.png) ![Overdue goals](preview/schedule-late.png)

**团队** displays progress for verified assignments within each team. Click a task beneath a member to inspect the batch. Member details span the project. The host exposes worker states without an online heartbeat. Handoffs link to both members and show reply times. The task header prioritizes approvals and questions, then links to failed or stopped workers for inspection.

Choose **查看交付报告** on a completed worker to recheck the batch, worker, session and attempt before displaying its delivery. **定位复盘** creates a two-minute pointer. Open or reload **Bot 规划** to review the tracked milestone or **Bot 工作流** to inspect the run. A separate confirmation is required for any model review.

![Team progress](preview/schedule-team.png) ![Delivery report](preview/schedule-report.png)

The coordination view groups outstanding items by approval, reply, exception, overdue goal, handoff and review. When several categories are present, click a category to filter, then click again to reset. Member cards use name initials, role labels and status based on verified project assignments. Missing activity does not imply availability.

In a task, choose **依赖图** for prerequisites or **执行时间** for recorded intervals relative to batch start. Select a row to locate the corresponding worker. A single time is shown as a marker. Missing or reversed times do not produce an estimated duration. The chart selection survives refresh. Use the approval or reply shortcut to open the original worker after its identity and state are rechecked.

Inspection plans remain available under **Bot 工作台 → 巡检**. The independent **Bot 巡检** tab is hidden by default. The existing sidebar shortcut switch in **Bot 导航** restores it together with the optional sidebar entries.

![Recorded execution intervals](preview/task-duration.png)

### Task and member details

The existing board tab is now **Bot 工作区**. Use the same far-left icon. Select **任务详情** to inspect the batch, workers, dependency states, linked handoffs and timeline. Select **成员详情** on an attributed worker or a member card to see that person’s assignments, goals, open handoffs and conversations across the project. The member page covers the entire project even when the list is filtered.

At 860 CSS pixels of available inspector width, the workspace shows navigation on the left and the list in the remaining space. Select a member directly in the left column or a task in the list to open details on the right. The navigation and detail columns scroll independently. Filters and board columns adapt to the list width.

Use **收起导航** to give the list more space and **展开导航** to restore the left column. Below 860 pixels, navigation moves to the top and the back controls restore the previous detail or filtered list. Widening the panel restores your previous navigation choice. Changing projects clears the roster and resets this choice. Selecting another item in the list starts a new path. Refresh resolves the latest record by identifier. If a member or task disappears, the old details are cleared. Check the coverage indicator before interpreting an empty list. Use **重试** after a read failure.

Viewing details does not open sessions or invoke a model. Worker navigation and approval remain native. Other plugin panels still use their own inspector tabs.

![Workspace with task details](preview/workspace-wide.png)

![Member navigation and details in dark mode](preview/routes-member.png)

![Task details](preview/workspace-task.png) ![Member details](preview/workspace-member.png)

### Review safeguards in 0.42.0

Changing or adding a queued goal resets each workflow step to read-only or no tools. Approve write access for the current goal separately. Cancelling approval on the same goal preserves the selection. Background refreshes no longer lock the workflow panel, and results for a previous conversation are ignored.

A member filter limits worker actions to that person and includes their incoming and outgoing handoffs. The goals view still shows related batches. Remove an individual filter with its chip. The board shows the expiration time of a cross-panel selection. **取消定位** prevents future preselection without changing panels already loaded.

Domain keywords alone cannot establish role coverage. A team needs role evidence for every step to be suggested automatically. In the explicit comparison, ties on tool gaps, role coverage and known load favor teams with fewer unknown workloads. A past delivery does not establish current availability.

![Member filters and handoffs](preview/center-filter.png)

### Start a project in 0.52.0

Open **Bot 工作流 → 编排 → 项目启动向导** in an existing local project without a saved project plan. Actual worktree launches require a Git project with a commit.

1. Enter an objective and acceptance criteria within 600 UTF-8 bytes. Choose software development, product iteration, code review or content operations. Each recipe contains three ordered roles. Development and review use parallel checks before the final synthesis. Product and content work proceed in sequence.
2. Select three distinct Bots or create new ones. The first member owns the main conversation. You can reuse a three-person team with its owner first. New Bots use the default model and read-only tools, or no tools for content operations. Existing permissions stay unchanged.
3. Review the model, tool limits and plan size. **确认保存并预览** saves the roster, reusable workflow and one pending milestone linked to the long-term objective and project plan. The execution preview opens with the source, template, team and goal selected. Saving launches no workers. Review tools and request separate native approval to run.

Reopen the wizard to resume a matching pending launch or inspect an existing batch. After an interrupted save, review the records before continuing. The temporary project marker holds the objective, scene, selected identifiers, new names and revision checks. Clearing it requires confirmation and preserves completed writes. Avoid concurrent initialization. Check uncertain dispatch receipts before retrying.

The first milestone uses the original ordered team across the wizard, execution page and collaboration suggestions. If the roster changes, verify it before dispatch. Manually restoring a pending task keeps its workflow selection, roster, approved knowledge references, priority and due date. Check the source conversation and batch history before clearing an uncertain receipt.

After adding a milestone during review, look for **计划待补齐**. In **Bot 规划 → 项目总览 → 编辑目标与依赖**, choose **关联阶段 2**, check the preselected dependency and save. This links the existing task without dispatching it. A missing stage suspends project checks and prevents a new archive. Existing archives and the scope of manually curated plans stay unchanged. See the [comparison and validation notes](REVIEW-0.51.md) in Chinese.

### Reassign a queued task

Open **Bot 收件箱 → 新建协作 → 转派原任务**, or start a reassignment draft from a pending task in the project report. Choose an original task and one recipient. The recipient confirms **接管原任务** to hold the original queue entry and take ownership. The recipient’s queue keeps the task text, selected workflow, approved knowledge references, priority and deadline. Model and tool settings follow the recipient's conversation, and dispatch still requires native approval.

The recipient can draft a linked request for help or return the task before dispatch. After delivery, **核对公开交付** checks the current batch and displays its public reports. The recipient writes a summary, then the source owner confirms delivery. The report tracks the original task and records the recipient’s batch at archive time. The responsibility chain retains the offer, takeover, return or delivery confirmation. See [the review and validation notes](REVIEW-0.52.md) in Chinese.

Track progress and blockers in **Bot 工作区**, edit roles and teams in **Bots** and **Bot 工作台**, maintain milestones in **Bot 规划** and review execution in **Bot 工作流**. Use **项目知识 → 团队复盘** for manual or approved model review. After delivery, check the summary in **Bot 收件箱 → 项目报告 → 归档**. Final acceptance remains a separate decision.

![Requirements](preview/kickoff-requirement.png) ![Confirmation](preview/kickoff-confirm.png)

![Team selection](preview/kickoff-roster.png) ![Archived delivery](preview/kickoff-archive.png)

### Cross-team project plan in 0.52.0

In **Bot 规划 → 项目总览**, choose **编辑目标与依赖**. Each local project holds one shared objective and acceptance criteria of up to 600 UTF-8 bytes. Link up to 12 existing queue items or milestones across Bot conversations. Add prerequisites first. Expand **前置交付** on later items and select any earlier dependencies. Unlinking leaves the original tasks untouched.

Save to check progress. Existing batch IDs are pinned when saving. If a linked pending item is dispatched later, save the plan again to pin its batch across sessions. Cross-batch dependencies are advisory. The overview flags out-of-order starts and does not block or dispatch tasks in other panels. Use **查看对话规划** to check the source and link its conversation with native confirmation if required.

Current deliveries need matching goals and complete reports. Historical delivery requires a matching reviewed milestone and a complete history entry. Missing, clipped or ambiguous evidence requires manual review. Expand the team log to inspect current assignments and attempts. Worker times are relative to batch start. Dispatch, handoff, reply and review records use recorded timestamps. Add up to 20 decisions of 360 bytes each. Reopening restores the plan, links, dependencies and decisions, then reads current progress again.

Opening or saving reads once. Choose 1, 3 or 6 additional read-only checks. The first counts toward the limit and remaining checks start about 15 seconds after each result. Risks, completion, pause, page hiding and navigation end the grant. Grants never resume automatically. No models, messages or worker launches are triggered. The node has no background scheduling provider. Avoid concurrent writes to the same project plan.

![Cross-team progress](preview/project-teams.png) ![Project log](preview/project-log.png)

### Project reports and archives

Expand **依赖图** in the overview. Select a task to highlight every unmet prerequisite along its upstream paths. Choose **定位所选任务** to inspect the task. Dependencies remain advisory.

Open **Bot 收件箱 → 项目报告** to read the saved plan. Use **刷新报告** for a new snapshot. The inbox has separate conversation bindings. If a source is missing, use **关联来源对话** and review the native confirmation before opening or creating its conversation. Reading a report never runs a model, sends messages or starts workers.

- Select a health count to inspect matching tasks. Blocked, overdue, risk and approval counts can overlap. Unlinked sources may hide pending approvals.
- **时间线** lists dated events across teams, newest first. Select a numbered event to locate its task. Worker intervals are relative to each batch. Missing or reversed intervals have no estimated duration.
- **团队负载** groups verified assignments by member. The denominator is the number of matched assignments in this plan. Busy assignments include running, waiting, approval and questions. Unmatched records stay separate. They cannot establish availability.
- **周报** combines the current snapshot, recorded events for the last seven local calendar days including today, and suggested follow-ups. Click **全选文本** and press ⌘C or Ctrl+C. The panel has no direct clipboard access. Check task text, decisions and handoffs before sharing.
- **归档** requires verifiable delivery for every linked task. Review the summary and choose **确认归档**. The panel rechecks delivery and saved records. Each project stores up to 10 summaries within 15 KiB, with the objective, short task titles, batches, teams or sources, prerequisites, timestamp and identifiers. Full reports, worker sessions and grants stay out of the archive. Check final acceptance separately. Expand a summary to review or copy it even after the plan is removed. Removal requires a second confirmation and preserves the original plan and queues. Avoid concurrent writes across windows.

![Blocking paths](preview/project-graph.png) ![Project timeline](preview/project-timeline.png) ![Team load](preview/project-load.png)

![Weekly report](preview/project-week.png) ![Delivery archive](preview/project-archive.png)

### Following up across teams

Open **Bot 收件箱 → 项目报告 → 负责人跟进**. Filter by the Bot that owns the source conversation. The list includes undelivered tasks and open handoffs, with approvals and questions first. The impact count includes each waiting downstream task once, even across multiple dependency paths. Select a task and use **查看前置** to trace a blocker. **返回负责人跟进** returns to the list.

Use **前往审批** or **前往答复** to open the matching native Worker session. The panel checks the plan, source, batch, role, session, state and attempt again. Handle approvals and replies in that session. The panel cannot approve, answer or retry on your behalf.

Choose **起草协作** to prepare a request. The draft suggests a different Bot responsible for an unmet prerequisite, or a ready downstream conversation after delivery. Only delivered tasks offer a handoff. Check the recipient, topic, tools and text before sending. Drafts stay in the current view. Sending rechecks the records and writes a single project inbox message with up to 900 UTF-8 bytes of text. On conflict, copy your edits before cancelling and refreshing. The recipient can reply without queueing an existing task again. Dispatch requires separate confirmation.

Expand **协作进度** to inspect each recipient’s status and reply. **处理交接** opens the recipient’s inbox record. **核对答复** opens the sender’s record for review. Closing a thread preserves the original task.

![Follow-up list](preview/lead-queue.png) ![Request for help](preview/lead-draft.png) ![Recipient replies](preview/lead-thread.png)

### Team review and next-stage planning

Start tracking a long-term objective in **Bot 规划** or the dashboard. Open **项目知识 → 团队复盘** and select its owner and conversation. If needed, use **关联来源对话** with native confirmation and then **核对进度**. Inspect each role’s attempt, dependencies, blockers and public delivery excerpt.

Optionally choose a candidate team and up to three approved knowledge entries totaling 600 UTF-8 bytes. Previously curated and published OptChat excerpts are eligible. The review does not search private logs. Check the member names, roles, tags and tool limits before including them.

Choose 1–3 model reviews and a total of 3, 6 or 12 progress checks. **授权检查与复盘** starts with an immediate check, then waits about 15 seconds between checks while delivery is pending. Consistency reads do not consume extra polling slots. A complete, verified stage can trigger one native confirmation for a tool-free model request. The 4096-byte prompt includes the objective, stage, prior summary, planned next stage, public report excerpts and selected context. Calls may incur charges. The model can suggest up to three assignments.

Review and edit the result. Polling stops while you decide. **确认加入下一里程碑** appends one pending task to the original queue, retaining the planned template version when present. Remaining checks can follow that next stage. The candidate team and knowledge are not automatically bound to workers. Dispatch requires separate confirmation in **Bot 工作流** or **Bots**.

**暂停并接管** revokes unused authorization. Hidden pages, exhausted budgets, blocking issues, changed attempts or stale evidence also stop the cycle. Late replies are ignored. Grants never survive reopening. Once delivery is verified, **转为人工复盘** lets you write a summary of up to 480 UTF-8 bytes without a model call. Check uncertain queue receipts in **Bot 规划** before taking further action.

The shared long-term record holds the review, suggested tasks, call count, selected revisions and verification identifiers. Summaries may quote selected material. Raw transcripts, full reports and grants are not copied into that record. Adoption checks delivery evidence and selected references again, including from the planning and dashboard panels.

![Team selection and budgets](preview/cycle-setup.png)

![Paused at a dependency](preview/cycle-blocked.png) ![Reviewing the next stage](preview/cycle-next.png)

### Milestone planning in 0.52.0

Open **Bot 规划** in a local project and select a Bot conversation. The panel and the dashboard share a single long goal per conversation and tool scope. Choose **新建阶段计划** and enter the objective and acceptance criteria within 600 UTF-8 bytes. Add up to six stages manually or approve one tool-free model request to draft them. Each stage is limited to 360 bytes. Optional planning context includes up to three approved project knowledge entries totaling 600 bytes. OptChat excerpts follow the existing project review process. Check generated text for copied details before saving. Knowledge for worker dispatch is selected separately.

Review each stage’s text and workflow. Confirm to queue the first stage only. In **Bot 工作流 → 自动协作**, check the same conversation and load the pinned workflow. Rebind a changed or removed template in the planning panel before launching. Native approval still applies. If the queue receipt is missing, refresh and check the original queue before taking any further action.

Return to **Bot 规划** and link the source conversation. Authorize one to three delivery reviews, one per fully delivered milestone. Each request requires confirmation. The model receives the objective, current milestone, public report excerpts and the next planned stage when available. It assesses evidence and gaps and may suggest up to three follow-up tasks. The progress bar counts deliveries. Final acceptance remains manual.

Choose the original next stage or edit the proposed tasks and workflow. Confirming adds one pending goal and replaces that planned stage. Later stages remain intact. Advancing through the dashboard leaves the next template unbound. Pause review before revising future stages. Use only one panel at a time. Grants are local to the page and do not survive a restart. Planning requests are separately approved and do not use the delivery review budget. Stopping a request discards late output but may still incur model fees.

![Milestone plan](preview/bot-roadmap.png) ![Delivery review](preview/roadmap-review.png)

### Bot workflows in 0.52.0

Open **Bot 工作流** in a local project. Load one of the three templates for delivery and review, parallel audits, or implementation and acceptance. Edit up to eight roles and tasks. Select earlier prerequisites to build dependency layers and choose a concurrency limit of up to six. Save a copy to customize a built-in template. The panel keeps up to eight current project templates within 15 KiB, with incrementing versions. Review dependencies after removing a step.

In **核对与运行**, choose a Bot conversation and pending goal. Choose a team of the same size to map its ordered members to the steps, or use the initiating Bot’s model. Each worker uses the intersection of the owner’s and member’s tool limits. Write access requires a separate selection. Check the 2400-byte plan, selected project knowledge and model choices before approving the source session and native worktree launch. Independent workers receive upstream reports. Changes are never merged automatically.

**执行记录** shows queue receipts, current worker states, approvals, blockers and reports. Active batches refresh about every six seconds. After a restart, reconnect the same source conversation. For uncertain receipts, check **Bots → 目标队列** against batch history before linking an existing batch or returning it to pending. The panel never retries automatically. Use the original session for recovery, verification and Mess communication.

The panel exchanges `rpi-workflow` v1 templates containing one read-only `agent_flow` preview step with a `/goal` input. Exported roles and task text are shared, while runtime assignments, permissions, goals and knowledge stay local. In a native session with both tools, use `workflow` to create, check, run the pinned preview revision and read status. **Running the exported template only previews a plan.** The desktop executes worktrees through its own approval interface. It cannot call arbitrary extensions. No second scheduler, background process or global extension installation is required. OptChat excerpts remain available through the project knowledge selection.

![Workflow editor](preview/bot-workflow.png) ![Review and approve](preview/workflow-dark.png)

### Event checks and delivery review

In **Bot 工作流 → 自动协作**, choose the source conversation, select 1, 3 or 6 checks and press **开始检查**. The first check runs immediately and counts toward the limit. Subsequent checks start about 15 seconds after the preceding check finishes. Pause, switch conversations or leave the tab to end the grant. The grant covers local queue, saved team load and batch checks on this page. It never launches a model, messages a team or retries a worker. Pausing checks leaves running workers and other grants untouched.

Keep the inspection page open until it creates a goal. New inspection goals record the event type and detection time. The workflow panel can pick them up later. It matches a project template by name, then checks review, implementation and delivery keywords. Git events default to parallel review. Other goals default to delivery and review. Saved teams of the correct size are scored in their existing member order using the dashboard’s role and tag scoring. A team must cover every step. Otherwise the initiating Bot supplies the model. Use **载入并核对** to review assignments and tools. Write access and worktree launch still require explicit choices and approval.

Link the source in **执行记录** to see its current batch. The desktop advances dependencies. The panel identifies failed or blocked steps and suggests what to check. Once all steps are delivered, the summary shows the first 220 bytes of each available report. Use **编辑知识候选** to edit an excerpt of up to 500 bytes. Review it for sensitive information before submission. The panel rechecks the batch, attempts, reports and knowledge store. Pending excerpts become project-visible on submission and require approval before reuse. No background scheduler is installed.

![Inspection and team suggestions](preview/bot-events.png) ![Delivery and excerpt review](preview/event-summary.png)

### Lead review and handoff in 0.43.0

The initiating Bot is the lead. Pending work is ordered by overdue status, priority and deadline. Among fully matched teams, the panel compares verified assignments, unknown loads, role scores and delivery history. Loading a suggestion rechecks the proposed team and resets tool access to read-only or none. Unknown load does not imply availability.

Once the goal matches the current batch and all reports are available, **负责人复盘** checks integration, verification and report keywords locally. **起草下游任务** works without a model. For optional analysis, choose a specific model for the lead and click **单次 AI 复盘**. This stops polling. Each check result permits one separately confirmed, tool-free request of at most 4096 prompt bytes. It includes the goal, public report excerpts and any selected approved knowledge. OptChat excerpts go through the existing extraction and review process. The panel does not search personal logs. Pausing or leaving ignores late responses. Submitted calls may still incur charges. There is no automatic retry.

Review the summary, gaps and suggested next step. Choose another member and conversation and edit the text before **确认转交**. This creates one project inbox handoff linked to the original batch. The recipient must choose **加入我的队列** to queue it. Running it requires separate approval. Check the original outbox before retrying an uncertain write. Use **编辑复盘知识** to submit a proposed lesson for manual approval. Changes to the batch, reports or selected knowledge invalidate the suggestion.

![Lead review](preview/lead-review.png) ![Draft handoff](preview/lead-handoff.png)

### Shared project knowledge and OptChat

Enable **在会话中显示记忆摘录标签** under **Bot 导航** first. Open **记忆摘录** in a local source conversation. **读取 OptChat 结果** reads a page of the current session trace on demand. It recognizes existing OptChat `search` snippets and `zoom` message results by tool name and text format. Check the source manually, since the trace does not authenticate the extension and can truncate long results. The panel excludes tool and echo entries. It never scans OptChat logs or attaches another profile.

If the session has OptChat enabled, the panel can append a search or zoom request to the current draft. Review and send it yourself, then reload the results. This can incur model charges. The desktop panel cannot call extensions directly or change tool access. Without OptChat, use manual entries or completed Worker reports from the batch source session. Edit the excerpt before submitting. The selected text and source reference become visible in the local project at submission. Bot memory remains separate.

Use **项目知识 → 待审核** to review, edit and publish. Optional tool-free refinement sends only the edited body and a summarization prompt after native confirmation. Pick a suggestion and review it before publishing. The project holds up to 20 entries within 15 KiB, including the previous version. Each body is limited to 500 UTF-8 bytes. Restore a previous edit or mark outdated knowledge inactive under **来源与版本** and the entry actions. You can manually copy a suggested `/optchat note` command into a trusted session. Revocation cannot retract previous copies or submitted runs.

Under **为待办选取知识**, choose a Bot, topic and pending goal. Local recommendations use task text, responsibilities and tags. Select up to three active versions totaling 600 bytes. Only their version IDs are saved with the queue item. Reload it in **Bots**. Planning does not automatically receive the text. Dispatch checks the versions before and after opening the source conversation and includes the selected text in the shared goal for all workers and downstream reviews. Check the full 2400-byte plan in the native prompt. Changed, expired or deleted versions require fresh selection. Clear the selection and save to detach it.

![Selecting knowledge for a pending goal](preview/knowledge-pick.png)

### Team coordination in 0.52.0

Open **Bot 工作区 → 协作中心** in a local project. Keep the existing member, team, topic and goal filters. The eight views cover requests for attention, active workers, goals, members, teams, plans, knowledge and messages. A batch with both an approval and a failed worker contributes two separate action items. Each unfinished handoff recipient is counted separately. Worker ownership requires a matching saved team roster. Other workers appear separately. Check conversation coverage before interpreting an empty view.

Use **任务详情** to inspect dependencies. If you choose **在看板查看**, use **返回协作中心 · 恢复筛选** to restore the previous filters. Approval and reply buttons recheck the worker session, batch, attempt and state before opening the native conversation.

Choose **定位此目标** on a pending item. Within two minutes, open **项目知识** to select knowledge, save it and open **Bot 工作流** to review the same goal and suggested assignments. Dispatched items lead to execution records. **Bot 规划** selects the conversation and can preselect a first milestone without replacing an active long goal. Choose **定位收件箱** on a handoff and open **Bot 收件箱** to locate the recipient or the sender’s answered thread.

The host requires opening or reloading each destination manually. Save drafts before reloading. The latest pointer for the project is shared across windows and expires after two minutes. It contains identifiers, a timestamp and change fingerprints. Changed goals, conversation identities or receipts require a new selection. Knowledge selections are revalidated independently. Locating an item grants no session access, sends no message and launches no model.

![Action items](preview/team-center.png) ![Member assignments](preview/team-members.png)

### Project home and handoff paths

Select a project, open **Bot 协作中心** on the far-left rail and choose **需处理**. The unfiltered view shows the saved objective, verified delivery count and next task to check. Click **协作中心** again within the center to clear filters. Without a saved plan, start with an existing long-term goal or pending task.

Expand **项目顺序** to inspect dependencies. Follow **前置** or **下游** in task details and use the back button to retrace your steps. The plan uses the same delivery evidence as the planning and report panels. Dependencies remain advisory. The four shortcuts cover the whole workspace. **待办** and **待交接** open pending tasks and open handoffs respectively.

Expand **负责人待办** to see work grouped by the person who needs to act. Verified worker assignments take precedence. The source owner follows up on unattributed work and checks replies. Select a name to inspect responsibilities, abilities, assignments and up to 24 recent batch snapshots from that member’s conversations. These counts describe the batches. Use **核对已选知识** to check the current approved knowledge versions linked to the member’s source tasks. Private memory stays out of this view.

**消息** shows the sender, recipient and recorded steps for each handoff. Select a member or task to inspect it, or expand the record to read a reply. Use **定位收件箱** and open or reload **Bot 收件箱** within two minutes to act on the record. Native approvals remain in Worker sessions.

![Project order](preview/home-plan.png) ![Handoff and reply](preview/home-transfer.png)

![Project and member history](preview/home-member.png)

### Project board in 0.52.0

Open **Bot 工作区** in a local project. Combine member, team, topic and goal filters, search by task, role or batch, and select a status count to narrow the board. Expand **查看与关联** to check coverage. Each conversation requires its own link in this panel. Confirming a link opens or creates the matching conversation without inserting a draft. Viewing the board never starts a worker, model call or approval. Use **重新读取** to refresh manually. Automatic checks run roughly every 7 seconds with active work or approvals and every 25 seconds otherwise.

**任务看板** merges queue and current batch records by conversation and batch ID. Each recipient is tracked separately. Matching accepted items are folded into their destination goal. Expand **分工与依赖** for prerequisites, blocking reasons and worker links. The board checks the live session, attempt and state before opening a worker. Approvals and answers stay in the native session. A completed card indicates delivery or closure. Check integration and verification separately. Old snapshots and unresolved receipts cannot establish current completion.

**协作时间线** orders requests, the latest reminder, acceptance, replies, closures, milestone reviews and up to 24 recent batch snapshots per linked conversation by their recorded time. Worker events use offsets from each batch start and are grouped separately. **成员负载** counts source tasks and attributed workers separately. Attribution requires a matching team receipt and unchanged member order. Free-form workers, additional reviewers and uncertain assignments remain unassigned. Partial reads are flagged. Team filtering includes related outgoing requests without assigning recipient workers to the originating team.

![Project board with sample data](preview/board-wide.png)

### Project inbox in 0.52.0

Open **Bot 收件箱** in a local project with at least two Bots. Choose a member to see received and sent requests. **项目记录** lists shared project history. These views are filters, not separate user accounts. You can search by status, text, goal ID or batch ID.

Choose **＋ 新建协作** to hand a task to one member or request help or review from up to three distinct members. Select one conversation per recipient. To bring in a goal, click **在收件箱协作** on its dashboard card, then **载入工作台目标** in the inbox within two minutes. Review the prefilled text and remove secrets. The original queue, running workers and permissions stay intact.

In the recipient view, **加入我的队列** creates one pending goal. Use **Bots** to plan and approve dispatch. **答复** records a manual reply. The sender can remind or close each recipient separately. Notices appear locally, subject to host limits. Allow at least one minute between manual reminders to the same recipient on the same request. For actual Mess communication, use **前往团队通信** on a linked batch, confirm the source session and open **任务与记录** within two minutes. Verify the room and recipients before approving a message. Inbox actions alone never send external messages or start workers.

The panel persists up to 12 requests per project within 15 KiB, with 900 UTF-8 bytes per request and 600 per reply. Reopen to recover saved records. If a queue receipt is uncertain, **核对原入队记录** checks the same recipient ID and text without replay. Check queue and batch history before withdrawing a failed reservation. Avoid simultaneous edits across windows. Removed members, changed tools or missing topics cannot take over the original identity. Removing closed or orphaned records leaves sessions and queues intact.

![Outgoing multi-member review](preview/bot-mail.png) ![Preparing a request](preview/inbox-dark.png)

### Project dashboard in 0.52.0

Open **Bot 工作台** in the project inspector. The overview lists approvals, questions, blocked or failed workers, unresolved dispatch receipts and check errors. The counters cover the project. Click one to reset filters, or filter by member and search within the current view. **成员**, **团队** and **记忆** show profiles, team order and saved memory. Use **Bots** to edit them.

In **进度**, select **关联对话** and confirm the native prompt to open or create the matching conversation without inserting a draft. The dashboard needs its own session link, even if you already opened the conversation in **Bots**. Reconnect after restarting. Unlinked conversations, failed reads and linked conversations without a current batch have separate labels. Only readable sessions contribute to worker counts. The dashboard refreshes about every 5 seconds during execution and every 20 seconds when idle.

**查看审批** checks the batch, worker session, attempt and state before opening the worker for native review. **＋ 新增目标** adds a pending goal to the selected conversation and tool scope. Open **Bots → 目标队列** to plan and request dispatch. A goal with a different or unavailable batch ID shows unknown progress. Check its history before retrying. The dashboard uses the same 16 permissions as the previous enhanced build.

![Project dashboard with sample data](preview/bot-desk.png) ![Adding a topic goal in dark mode](preview/desk-dark.png)

### Team organization and staffing

Open **Bot 工作台 → 团队**. Pick an owner and a scenario. The six presets cover delivery, design review, iteration planning, product validation, regression testing and launch operations. Optional task keywords refine existing capability matches. Both the owner and the proposed member must meet the tool requirement. The recommendation keeps each member in at most one position and flags missing permissions and roles that only meet tool requirements.

Expand **成员能力矩阵** to compare roles, configured models, tool ceilings, tags, skill and Package preferences, memberships and workload across the project. Saved team cards show the owner, ordered members and shared assignments. **Bot 工作区 → 团队** links to other teams sharing a member and to open handoffs.

Choose **核对团队运行** for a timestamped check of each source conversation’s latest team receipt. After filling positions and covering abilities, recommendations compare known occupancy, uncertain availability, capability scores and delivery participation. Running, waiting, approval and reply requests count as occupied. Completed historical team batches only show prior participation. Missing links and changed rosters leave workload unknown. Expand a current batch to inspect individual states.

**按场景组队** carries the selection to the ability editor. Review candidates and substitutes before saving. If workloads change, choose **结合负载推荐** to recalculate. A legacy project template with the same name as a preset retains its original slots under the **项目模板** label. Saving a roster neither starts workers nor changes permissions. Dispatch requires separate approval.

![Suggested roster](preview/org-match.png) ![Team activity](preview/org-teams.png)

![Capability matrix](preview/org-matrix.png)

### Roles, capability preferences and reusable teams

Open **Bot 工作台 → 能力** or select **配置能力** on a member. Pick an existing Bot or create one from a role template. Choose architect, developer, test engineer, code reviewer, product manager, operations specialist or project manager. **填入模板职责与标签** fills editable responsibilities and tags. New members default to read-only access. Templates never raise permissions. Select **读取本机模型** to check the local model list. The existing Bots panel and native approvals use the saved model and tool ceiling. Changing tool scope switches the conversation and queue.

**Skills, the main Package and reasoning effort are preferences only.** The current project session bridge requires empty skill and package selections and cannot set reasoning effort. The plugin records up to six skill names, one package and a shared project or global scope per Bot. To check availability, paste the full JSON from `rpi resource list --scope project` in the correct project or `rpi resource list --scope global` on the same node. The dashboard clears the input and keeps only a temporary name and status index. A matching entry does not prove the resource is loaded. Do not paste credentials. Automatic binding requires generic desktop APIs for discovery, approved session and worker resource selection, supported reasoning levels and effective state readback.

Select **匹配协作团队** on a pending goal or open **团队模板与能力匹配**. Pick a template and click **按能力匹配**. The plugin filters by the intersection of member and owner tool limits, then finds a distinct roster using role, responsibility, tags and task keywords. It leaves unavailable positions open. Review assignments, save the team, then open **Bots** to load the goal and plan tasks. Dispatch remains a separate native approval. Save up to eight project templates from existing teams. Only ordered roles, tags and tool requirements are copied. Reuse never carries over member IDs, room IDs, models or memory.

![Checking model and resource availability](preview/bot-abilities.png) ![Team suggestions](preview/team-match.png)

### Long-term goals and milestones

In the enhanced dashboard, open **目标** and select **跟踪长期目标** on an existing queue item. Enter your acceptance criteria (up to 600 UTF-8 bytes) and confirm the first milestone. Each Bot conversation and tool scope can track one objective with up to six milestones. Dispatch the selected item through **Bots** with native approval. Return to **长期目标** and link the same conversation if necessary.

Choose a specific model in **Bots**. Authorize up to three review rounds with **授权自动复盘**. When every worker in the matching batch delivers a report, the panel requests native confirmation for a tool-free model call. The prompt includes the objective, current milestone and excerpts from public reports, with a total limit of 4096 UTF-8 bytes. Check reports for sensitive information. Each attempt is recorded before submission, so cancelled or interrupted rounds may appear in the count.

Review the summary and up to three suggested role assignments. Edit them and select **确认加入下一里程碑** to add one pending item of up to 900 UTF-8 bytes. Plan and approve dispatch separately in **Bots**. Earlier milestones retain the summary, batch ID and time. Use **人工接管与结束** to end tracking and retain the record.

Authorization applies only while this tab and conversation stay selected. Leaving the tab, switching conversations, reloading, pausing or restarting requires fresh authorization. Pending approvals, questions, blocked work, changed reports and invalid replies require manual attention. Pausing discards late replies but cannot cancel a model request already sent. Reopen the same scope to recover saved milestones and reviews. Check an uncertain review before authorizing again. If a queue receipt is missing, **核对原入队记录** checks the original ID and text without resubmitting. Avoid concurrent edits across windows. There is no unattended background execution.

![Sample milestone review](preview/bot-long.png)

Building the enhanced dashboard with `pack_panel.py --enhanced` requires esbuild 0.25.12 in `PATH` or `ESBUILD`. The packer combines `src/desk.html`, `src/long.js`, `src/abilities.js` and the shared inspection panel. The packaged `tests/desk.cjs` regression runs `tests/long.cjs` and `tests/abilities.cjs` using a simulated host and model.

### Scheduled checks in the enhanced preview

Open **Bot 工作台 → 巡检** in the project inspector and choose **＋ 新建巡检**. Select a local Bot and a conversation, choose a fixed interval of 1–10080 minutes or a one-time local date, and enter the text to put in the goal queue. You can run a manual check, pause, resume, edit or delete a rule. Manual checks can create a goal without changing the original due time. Saving an edit enables the rule again.

The preview node does not implement the [job-scheduler node API](../job-scheduler/HOST_INTEGRATION.md). The plugin uses its `every` and `at` schedule formats. **Checks run only while Bot 巡检 or the dashboard’s 巡检 tab is open.** Both views share the same rules. Leaving the tab stops its timer. Reopening coalesces missed checks into one per due rule. Sleep and WebView throttling can delay checks. Only the latest state is visible, so events that reverted between checks can be missed.

Choose a reminder without Git, a dirty worktree check, a change in the visible file list or staging status, or a branch name change. Branch checks take a baseline on save. The first file-list check triggers if the worktree has visible changes. Edits that leave the same file status and commits on the same branch do not trigger those change rules. The enhanced archive adds `desktop.git.status` and `desktop.notify`. No file contents are read. File and branch names are excluded from generated goals and notices.

New goals and new errors request an in-app reminder. Check the latest result in the panel if the notice was suppressed. Identical pending or unresolved goals are skipped. A missing Bot, removed topic or changed tool scope stops the affected rule. Use one window per project to avoid competing writes. Open **Bots → 目标队列** to review the goal. No model or Worker starts until you explicitly request and approve it.

### Goal queue and restart recovery

In the enhanced preview, enter a goal and click **＋ 加入目标队列**. The desktop stores up to 12 records for the current node, project, Bot, topic and tool scope. Each goal is limited to 900 UTF-8 bytes and the queue to 15 KiB. Saving a goal does not start a model or a worker. Keep secrets out of the queue.

Use **置顶** to prioritize an item and **载入分工** to load it without overwriting existing input. Choose a single worker, AI planning or a saved team. Review the current model and tool settings before native approval. **退回队列** discards the unsubmitted plan and retains the original goal. Removing a record leaves running workers and worktrees alone.

Return to the same conversation and tool scope after restarting. Pending goals load automatically. **关联对话并核对批次** requests access to the source session and checks the current batch and recent history without inserting a draft. Progress is matched by batch ID. Plans and authorizations must be reviewed again. To resume a historical run use **任务与记录 → 批次历史** in the source session.

If confirmation was interrupted or a receipt was lost, use **重读队列**. Check the session and history before manually linking a matching batch or returning the entry to pending. No task is automatically resubmitted. Storage is checked before and after writes but does not support atomic compare-and-set. Avoid editing the same queue from multiple windows.

### Review a queued goal and plan follow-up work

When you dispatch a queued goal, the initiating Bot’s selected model also applies to the coordinator. Otherwise the coordinator uses the session default. Dispatch does not start automatic review. Choose **前往协调者**, confirm the source conversation and open **任务与记录** within two minutes. Select **开启自动复核** and review the native authorization. The coordinator has no tools. It reviews public reports when work settles, up to three rounds per authorization. Model usage may incur charges.

The queue shows the current batch’s remaining rounds, unfinished workers, suggested replies and proposed follow-up work. A delivery count alone does not verify the goal. Edit and approve a reply or new assignment in the source conversation to continue that batch. Suggested new assignments start with no tools. If the review changes, recheck the suggestion before sending it. To start a separate goal, choose **复制为独立目标草稿**. This copies only the proposed task text and preserves existing input. Review the draft before adding it to the queue.

Use **管理或暂停复核** and then **暂停后续复核** in the source conversation to cancel future rounds. An ongoing review may finish. Closing the panel or removing the queue record does not pause review. A zero budget requires a new native authorization. Check the coordinator session after a failed review. Mess peer exchanges have separate permissions and limits.

### Saved Bot teams and memory suggestions

In the enhanced preview, go to **Worker → ＋ 团队**. Each initiating Bot can save up to five ordered teams of two to eight project Bots. Choose manual assignments to start from the members’ responsibilities, or ask the initiating Bot’s model to plan one task per member. Each member keeps its own model. Tool access is limited by both the initiating Bot and the member. Renaming a Bot preserves membership. Replacing a deleted Bot requires editing the team. The batch belongs to the initiating conversation. Team membership does not create a Mess room.

Select **AI 提炼记忆** on a completed worker to edit a public report excerpt before approving a tool-free model call. Review up to three suggested facts and append selected items to the initiating Bot’s memory draft. Only **保存记忆** persists them. The request excludes existing memory and unfinished drafts.

### Reuse a Mess room and request help

In **编辑团队**, enter the UUID of a Mess room you already joined. You can also copy the current batch’s connected human room with **使用当前批次房间**. Temporary rooms and Agent identities are excluded from this shortcut. Clear the UUID and save to forget the preset. Room credentials and messages stay with Mess.

In a team plan, choose **定向求助**. Pick an asker and an earlier helper. The asker waits for the helper’s delivery and may finish a turn with `QUESTION: #1 <question>` when the helper is worker 1. Choose **双方改为无工具** before dispatch only if neither worker needs tools. This setting applies from the first turn. It does not authorize posting.

After dispatch, choose **前往团队通信**, confirm the source conversation and open **任务与记录** within two minutes. The panel can prefill the saved UUID for a matching batch and unchanged roster. Confirm the connection and check each numbered Mess identity. Existing rooms need a separate membership for the helper in `agent-flow/worker-N` under the Mess state directory. A temporary local team sets up those memberships for you.

With a complete directed question and a finished helper, review **指定求助**. You can approve each exchange manually. When both workers have no tools and the batch is idle, **授权自动问答** permits one to three rounds for that pair in that batch, up to six model continuations. The entire room can see the exchange. The Bot home shows usage and status. Choose **前往撤销或查看**, open **任务与记录** and confirm **撤销自动问答** to stop future actions. Already submitted messages and runs may complete. Reconnect and authorize again after a restart.

## Install the published version

Use [stable 0.2.13](https://github.com/pi-rust/rpi-plugins/releases/tag/rpi-agent-flow-v0.2.13) with public WorkrPi 0.1.59 and a local rpi runtime supporting `IndependentRun` (tested with 1.2.0). Verify the TAR against its SHA-256 sidecar. Import it in Settings → Integrations → Resource catalog → Plugins, or close the local node and run the following command from the download directory.

```sh
rpi-work install ./rpi-agent-flow-0.2.13.tar \
  --grant-panel desktop.insertDraft \
  --grant-panel desktop.readSessionTrace \
  --grant-panel desktop.observeSession
```

These permissions allow the panel to insert drafts, read the current session trace and observe activity. The TAR installs a global native extension. Start a new local conversation with `rpi-agent-flow-extension-0-1-0` enabled. Avoid loading another extension that registers `agent_flow` in the same session. Removing the desktop plugin with `rpi-work remove rpi-agent-flow` leaves its global extension available for separate removal.

## Run a review

Open **rpi-agent-flow** in the composer. Load the example or enter a goal, assign roles and select earlier tasks as dependencies. Check the draft before sending it. `plan` previews the work. `run` starts the agents and consumes model usage. The panel currently uses Chinese labels.

![Set tasks and dependencies](screenshots/plan.png)

Use up to eight tasks and six concurrent agents. The default read mode exposes only `read`. Workspace mode inherits the parent tools and approval policy. All workers share the project directory, so assign disjoint files and serialize dependent edits. Each run is limited to 12 turns and 600 seconds per worker. Changes already written survive cancellation. The panel uses session history for reports. Screenshots use example data and a loopback model.

![Compare worker deliveries](screenshots/compare.png)

[Preview 0.13.2](https://github.com/pi-rust/rpi-plugins/releases/tag/rpi-agent-flow-v0.13.2-preview) requires a development desktop and installer supporting the workflow icon and native Agent Flow capabilities. Public WorkrPi 0.1.59 cannot install this preview. Independent worktrees, Git integration and Mess are host features. The plugin TAR does not include the desktop or Mess server. See the [preview guide in Chinese](PREVIEW.md).
