'use strict';

function createProjectTasksUI({ elements, currentProject, request, selectedConnection, onProject, openTest, openVersion, openLocalOperations }) {
  const dialog = elements.projectTasksDialog;
  const stages = {
    planning: { label: '策划', output: '任务策划案', next: '美术' },
    art: { label: '美术', output: '任务美术设计', next: '技术' },
    technical: { label: '技术', output: '任务技术方案', next: '执行' },
    execution: { label: '执行' },
    acceptance: { label: '验收' },
  };
  const workflow = Object.keys(stages);
  const handoffStatuses = { pending: '待交接', awaiting: '待接收', working: '处理中', approved: '已交付' };
  const filters = [['all', '全部'], ['open', '进行中'], ['done', '已完成']];
  const savedEditors = new Map();
  const selectedByProject = new Map();
  const dateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  let active;
  let refreshTimer;

  dialog.innerHTML = `
    <div class="task-workbench">
      <header class="task-workbench-header">
        <span class="task-workbench-icon"><svg class="icon" aria-hidden="true"><use href="#icon-plan"></use></svg></span>
        <div class="task-workbench-heading"><h2 id="projectTasksTitle">项目任务</h2><p id="projectTasksProject"></p></div>
        <div class="task-workbench-tools">
          <button id="projectTasksRefresh" type="button" class="button secondary">刷新</button>
          <button id="projectTasksCreate" type="button" class="button primary"><svg class="icon small" aria-hidden="true"><use href="#icon-plus"></use></svg>新建任务</button>
          <form method="dialog"><button type="submit" class="icon-button" aria-label="关闭项目任务"><svg class="icon" aria-hidden="true"><use href="#icon-x"></use></svg></button></form>
        </div>
      </header>
      <div class="task-workbench-notices">
        <p id="projectTasksStatus" class="task-workbench-notice" role="status" aria-live="polite" hidden></p>
        <p id="projectTasksError" class="task-workbench-notice task-workbench-error" role="alert" hidden></p>
      </div>
      <div class="task-workbench-layout">
        <aside class="task-workbench-index" aria-label="项目任务列表">
          <div class="task-index-head"><h3>任务列表</h3><span id="projectTasksListCount"></span></div>
          <div id="projectTasksFilters" class="task-index-filters" aria-label="筛选任务"></div>
          <ul id="projectTasksList" class="task-index-list"></ul>
          <p id="projectTasksEmpty" class="task-muted" hidden></p>
        </aside>
        <section id="projectTasksDetail" class="task-workbench-detail" aria-label="任务详情"></section>
      </div>
    </div>`;

  const ui = Object.fromEntries([...dialog.querySelectorAll('[id]')].map(item => [item.id.slice('projectTasks'.length), item]));
  const layout = dialog.querySelector('.task-workbench-layout');

  function node(tag, className, content) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (content !== undefined) item.textContent = content;
    return item;
  }

  function button(label, handler, appearance = 'secondary') {
    const item = node('button', `button ${appearance}`, label);
    item.type = 'button';
    if (handler) item.addEventListener('click', handler);
    return item;
  }

  function chip(label, tone) {
    const item = node('span', 'task-status', label);
    if (tone) item.dataset.tone = tone;
    return item;
  }

  function formField(id, label, input) {
    const wrap = node('div', 'task-field');
    const name = node('label', '', label);
    name.htmlFor = input.id = id;
    wrap.append(name, input);
    return wrap;
  }

  function section(title, className = 'task-panel') {
    const area = node('section', className);
    area.append(node('h4', '', title));
    return area;
  }

  function base(session) {
    return `/api/projects/${encodeURIComponent(session.projectId)}/tasks`;
  }

  function status(task) {
    if (task.phase === 'done') return '已完成';
    if (task.phase === 'acceptance') return '待验收';
    if (task.phase === 'execution') {
      if (task.execution?.status === 'failed') return '执行失败';
      if (task.execution?.mode === 'local' && task.execution?.status === 'running') return '本地执行中';
      return task.execution?.status === 'running' ? '正在执行' : '待执行';
    }
    const stage = stages[task.phase];
    const status = task.stages?.[task.phase]?.status;
    return stage ? `${stage.label}${status === 'awaiting' ? '待接收' : '处理中'}` : '待处理';
  }

  function pick(session) {
    return session.tasks.find(task => task.id === session.taskId);
  }

  function dateLabel(value) {
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? '' : dateFormat.format(date);
  }

  function candidateLabel(task) {
    return task.acceptance?.buildLabel || active.builds.find(build => build.id === task.candidateBuildId)?.label || '任务候选版';
  }

  function updateChrome() {
    if (!active) return;
    ui.Status.textContent = active.pending || active.notice;
    ui.Status.hidden = !ui.Status.textContent;
    ui.Status.dataset.state = active.pending ? 'running' : 'done';
    ui.Error.textContent = active.error;
    ui.Error.hidden = !active.error;
    ui.Refresh.disabled = ui.Create.disabled = Boolean(active.pending);
    ui.Detail.inert = ui.List.inert = ui.Filters.inert = Boolean(active.pending);
    dialog.setAttribute('aria-busy', String(Boolean(active.pending)));
  }

  function showTask(task) {
    active.taskId = task.id;
    selectedByProject.set(active.projectId, task.id);
    active.view = 'detail';
    active.returnOpen = false;
    active.notice = active.error = '';
    render();
    ui.Detail.querySelector('h3')?.focus();
  }

  function renderIndex(session) {
    const matches = session.tasks.filter(task => session.filter === 'all' || (session.filter === 'done') === (task.phase === 'done'));
    ui.ListCount.textContent = `${session.tasks.length} 项`;
    ui.Filters.replaceChildren(...filters.map(([key, label]) => {
      const action = button(label, () => {
        session.filter = key;
        renderIndex(session);
        ui.Filters.querySelector(`[data-filter="${key}"]`)?.focus();
      });
      action.dataset.filter = key;
      action.setAttribute('aria-pressed', String(key === session.filter));
      return action;
    }));
    ui.List.replaceChildren(...matches.map(task => {
      const row = node('li');
      const link = button('', () => showTask(task));
      link.className = 'task-index-item';
      if (session.view === 'detail' && session.taskId === task.id) link.setAttribute('aria-current', 'true');
      const label = node('span', 'task-index-title', task.title);
      const meta = node('span', 'task-index-meta');
      meta.append(node('span', '', task.baseBuildLabel || '首版范围'), chip(status(task), task.phase));
      link.append(label, meta);
      row.append(link);
      return row;
    }));
    ui.Empty.hidden = !session.loaded || matches.length > 0;
    ui.Empty.textContent = session.tasks.length ? '此筛选下没有任务。' : '这个项目还没有任务。';
  }

  function returnToList() {
    active.view = 'list';
    active.returnOpen = false;
    active.notice = active.error = '';
    render();
    ui.List.querySelector('[aria-current]')?.focus();
  }

  function detailHeading(title) {
    const heading = node('div', 'task-detail-title');
    const back = button('任务列表', returnToList);
    back.classList.add('task-list-back');
    const titleNode = node('h3', '', title);
    titleNode.tabIndex = -1;
    heading.append(back, titleNode);
    return heading;
  }

  function renderCreate(session) {
    const intro = node('p', 'task-muted', '说明想在项目中新增或改变什么。策划案确认后可以发给美术。');
    const form = node('form', 'task-create-form');
    const name = node('input');
    name.required = true;
    name.maxLength = 100;
    name.placeholder = '例如，增加门将体力系统';
    name.value = session.createTitle;
    name.addEventListener('input', () => { session.createTitle = name.value; });
    const brief = node('textarea');
    brief.required = true;
    brief.maxLength = 4000;
    brief.rows = 5;
    brief.placeholder = '例如，连续扑救会消耗体力，体力低时扑救动作变慢。';
    brief.value = session.createBrief;
    brief.addEventListener('input', () => { session.createBrief = brief.value; });
    const versions = node('select');
    versions.required = session.builds.length > 0;
    versions.replaceChildren(...(session.builds.length ? session.builds.map(build => new Option(
      build.current ? `${build.label}（当前版）` : build.label, build.id,
    )) : [new Option('首版范围 · 项目暂无可选版本', '')]));
    const chosen = session.baseBuildId || session.builds.find(build => build.current)?.id;
    if (session.builds.some(build => build.id === chosen)) versions.value = chosen;
    versions.addEventListener('change', () => { session.baseBuildId = versions.value; });
    const footer = node('div', 'task-actions');
    const submit = node('button', 'button primary', '创建并进入策划');
    submit.type = 'submit';
    submit.disabled = !session.loaded;
    footer.append(button('取消', returnToList), submit);
    form.append(formField('projectTaskCreateName', '任务名称', name), formField('projectTaskCreateBase', '基线版本', versions),
      formField('projectTaskCreateBrief', '想法与目标', brief), footer);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!name.value.trim() || !brief.value.trim()) {
        session.error = '请填写任务名称和想法。';
        updateChrome();
        return;
      }
      mutate(null, '', { title: name.value.trim(), brief: brief.value.trim(), baseBuildId: versions.value || null },
        '正在建立任务…', '任务已建立，可以开始写策划案。', () => {
          session.createTitle = session.createBrief = '';
          session.filter = 'all';
        });
    });
    ui.Detail.replaceChildren(detailHeading('新建策划任务'), intro, form);
  }

  function renderFlow(task) {
    const flow = node('ol', 'task-flow');
    flow.setAttribute('aria-label', '任务流转进度');
    const activeIndex = workflow.indexOf(task.phase);
    for (const [index, phase] of workflow.entries()) {
      const part = node('li', 'task-flow-step');
      const complete = task.phase === 'done' || index < activeIndex;
      const current = task.phase === phase;
      part.dataset.status = current ? 'current' : complete ? 'complete' : 'pending';
      if (current) part.setAttribute('aria-current', 'step');
      const stageStatus = handoffStatuses[task.stages?.[phase]?.status];
      const caption = current && (phase === 'execution' || phase === 'acceptance') ? status(task)
        : complete ? '已交付' : stageStatus || '待流转';
      part.append(node('span', 'task-flow-label', stages[phase].label), node('span', 'task-flow-caption', caption));
      flow.append(part);
    }
    return flow;
  }

  function editorKey(task) {
    return `${active.projectId}:${task.id}:${task.phase}`;
  }

  function documentLink(task, stage, label) {
    const link = node('a', 'button secondary task-document-link', label);
    link.href = `${base(active)}/${encodeURIComponent(task.id)}/document?${new URLSearchParams({ stage })}`;
    link.download = '';
    return link;
  }

  function renderUpstream(task) {
    const handed = (active.schema || []).filter(role => task.stages?.[role.id]?.approved);
    const cards = handed.map(role => {
      const approved = task.stages[role.id].approved;
      const details = node('details', 'task-upstream-doc');
      details.append(node('summary', '', `${stages[role.id].output} · 已交付`));
      const list = node('dl', 'task-readonly-fields');
      for (const field of role.fields) {
        if (!approved.fields?.[field.id]) continue;
        list.append(node('dt', '', field.label), node('dd', '', approved.fields[field.id]));
      }
      details.append(list, documentLink(task, role.id, '下载 Markdown'));
      return details;
    });
    if (!cards.length) return null;
    const block = section('已交付的产物');
    block.append(...cards);
    return block;
  }

  function renderRole(task, schema) {
    const role = task.stages?.[task.phase];
    const spec = stages[task.phase];
    if (!role) return null;
    const panel = section(spec.output);
    const returned = [...task.history].reverse().find(item =>
      item.kind === 'return' && item.target === task.phase || item.kind === 'baseline' && task.phase === 'planning');
    if (returned) {
      const feedback = node('div', 'task-return-note');
      feedback.append(node('strong', '', returned.kind === 'baseline' ? '基线已选定' : '退回意见'), node('p', '', returned.detail));
      panel.append(feedback);
    }
    if (role.status === 'awaiting') {
      const from = stages[workflow[workflow.indexOf(task.phase) - 1]]?.output;
      panel.append(node('p', 'task-muted', returned ? '接收修订任务后即可更新稿件。' : `已收到${from || '上游产物'}。接收后即可开始处理。`),
        button(`接收${spec.label}任务`, () => mutate(task, 'receive', { stage: task.phase }, '正在接收…', '已接收，可以起草或填写产物。'), 'primary'));
      return panel;
    }
    const key = editorKey(task);
    const stored = savedEditors.get(key);
    const editor = stored?.revision === task.revision ? stored : { revision: task.revision, fields: { ...role.fields } };
    const form = node('form', 'task-role-form');
    const actions = node('div', 'task-actions');
    const save = button('保存草稿', () => mutate(task, 'draft', { stage: task.phase, fields: editor.fields },
      '正在保存草稿…', '草稿已保存。', () => savedEditors.delete(key)));
    const send = node('button', 'button primary', `确认并发送给${spec.next}`);
    send.type = 'submit';
    const project = currentProject();
    const currentConnection = project && selectedConnection(project);
    const draft = button('让 AI 起草', () => mutate(task, 'generate', {
      stage: task.phase, fields: editor.fields, connectionId: currentConnection?.id, request: instructions.value.trim(),
    }, `AI 正在起草${spec.output}…`, '已生成草稿。核对后可继续编辑或发送。', () => savedEditors.delete(key)));
    draft.disabled ||= !currentConnection;
    const aiTools = node('div', 'task-ai-tools');
    const aiActions = node('div', 'task-ai-actions');
    const advanced = node('details');
    const instructions = node('textarea');
    instructions.rows = 2;
    instructions.maxLength = 1800;
    instructions.placeholder = '可补充这一环节的要求';
    advanced.append(node('summary', '', '补充起草要求'), formField('projectTaskAIInstruction', '起草要求（选填）', instructions));
    aiActions.append(draft, node('span', 'task-muted', currentConnection ? currentConnection.name || currentConnection.type : '连接 AI 后可起草。'));
    aiTools.append(aiActions, advanced);
    for (const field of schema.fields) {
      const input = node('textarea');
      input.rows = field.id === 'objective' ? 2 : 3;
      input.placeholder = field.placeholder || '';
      input.maxLength = 4000;
      input.required = Boolean(field.required);
      input.value = editor.fields[field.id] || '';
      input.addEventListener('input', () => {
        editor.fields[field.id] = input.value;
        savedEditors.set(key, editor);
        save.disabled = false;
      });
      form.append(formField(`projectTaskField-${field.id}`, field.required ? field.label : `${field.label}（选填）`, input));
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      mutate(task, 'send', { stage: task.phase, fields: editor.fields }, '正在确认并发送…',
        `${spec.output}已确认，等待${spec.next}接收。`, () => savedEditors.delete(key));
    });
    if (Object.values(role.fields || {}).some(Boolean)) actions.append(documentLink(task, task.phase, '下载已保存稿件'));
    actions.append(save, send);
    form.append(actions);
    panel.append(aiTools, form);
    return panel;
  }

  function moveTo(callback, details) {
    if (typeof callback !== 'function') return;
    dialog.close();
    callback(details);
  }

  function openLocal(task) {
    moveTo(openLocalOperations, { taskId: task.id, title: task.title, baseBuildLabel: task.baseBuildLabel });
  }

  function renderExecution(task) {
    const panel = section('执行方式');
    const execution = task.execution;
    if (execution?.status === 'failed') {
      const run = execution.runs?.at(-1);
      const failure = node('p', 'task-execution-failure', execution.error || run?.detail || run?.summary || '执行中断，可以重试或退回技术修订。');
      failure.setAttribute('role', 'status');
      panel.append(failure);
    }
    if (execution?.status === 'running') {
      panel.append(node('p', 'task-muted', execution.mode === 'local'
        ? '本地操作需要核对文件方案并批准写入。完成后回到这里验收。'
        : '正在构建此任务的独立候选。构建完成后会显示试玩和验收入口。'));
      if (execution.mode === 'local' && openLocalOperations) panel.append(button('继续本地操作', () => openLocal(task), 'primary'));
      return panel;
    }
    const choices = node('div', 'task-execution-choices');
    const build = section('构建试玩候选', 'task-execution-choice');
    const project = currentProject();
    const connection = project && selectedConnection(project);
    build.append(node('p', 'task-muted', '基于任务选定版本，构建一个独立试玩候选。适用于当前引擎能验证的改动。'));
    const buildButton = button('构建候选', () => mutate(task, 'execute', { connectionId: connection?.id },
      '正在发起构建…', '已发起候选构建。'), 'primary');
    buildButton.disabled ||= !connection || !task.baseBuildId || execution?.mode === 'local';
    build.append(buildButton);
    if (execution?.mode === 'local') build.append(node('p', 'task-muted', '这个任务已进入本地执行。可继续本地操作，或退回技术重审。'));
    else if (!task.baseBuildId) build.append(node('p', 'task-muted', '需要一个已制作的基线版本。'));
    else if (!connection) build.append(node('p', 'task-muted', '连接 AI 后可构建候选。'));
    choices.append(build);
    if (openLocalOperations && active.localExecutionAvailable) {
      const local = section('在本地项目执行', 'task-execution-choice');
      local.append(node('p', 'task-muted', '让 AI 根据已交付的技术方案准备文件改动，再核对和批准写入。'));
      const launch = button('打开本地操作', () => openLocal(task));
      launch.disabled ||= !connection;
      local.append(launch);
      choices.append(local);
    }
    panel.append(choices);
    return panel;
  }

  function renderAcceptance(task) {
    const complete = task.phase === 'done';
    const panel = section(complete ? '验收完成' : '验收交付');
    const execution = task.execution;
    const local = execution?.mode === 'local';
    const actions = node('div', 'task-actions');
    if (local) {
      const receipt = execution.runs?.at(-1);
      const files = [...new Map((execution.runs || []).flatMap(run => run.files || []).map(file => [file.path, file])).values()];
      if (files.length) {
        const changed = node('ul', 'task-local-files');
        changed.replaceChildren(...files.map(item => node('li', '', typeof item === 'string' ? item : item.path || item.name)));
        panel.append(node('p', 'task-muted', '本地交付文件'), changed);
      }
      if (complete) {
        if (task.acceptance?.record?.notes) panel.append(node('p', 'task-brief', task.acceptance.record.notes));
        return panel;
      }
      if (receipt?.checks?.length) {
        const verification = node('ul', 'task-local-files');
        verification.replaceChildren(...receipt.checks.map(check => {
          const row = node('li');
          row.append(chip(check.passed ? '通过' : '未通过', check.passed ? 'done' : 'return'), node('span', '', check.label));
          return row;
        }));
        panel.append(node('p', 'task-muted', '本地检查'), verification);
      }
      if (task.acceptance?.reason) panel.append(node('p', 'task-muted', task.acceptance.reason));
      const form = node('form', 'task-acceptance-form');
      const notes = node('textarea');
      notes.rows = 3;
      notes.required = true;
      notes.maxLength = 1600;
      notes.placeholder = '记录核对结果和依据';
      const pass = node('button', 'button primary', '确认验收通过');
      pass.type = 'submit';
      pass.disabled = !task.acceptance?.canAccept;
      if (openLocalOperations && active.localExecutionAvailable) actions.append(button('继续本地修改', () => openLocal(task)));
      actions.append(pass);
      form.append(formField('projectTaskAcceptanceNotes', '验收记录', notes), actions);
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (!notes.value.trim()) return;
        mutate(task, 'accept', { passed: true, notes: notes.value.trim() }, '正在记录验收…', '任务验收完成。');
      });
      panel.append(form);
      return panel;
    }
    const evidence = task.acceptance || {};
    const passed = evidence.canAccept === true;
    const label = candidateLabel(task);
    panel.append(node('p', 'task-muted', complete ? `${label} 已完成任务验收。` : passed ? `${label} 已有通过的人工复测记录。`
      : evidence.reason || `${label} 待人工复测。请按任务策划案中的验收条件核对。`));
    if (evidence.summary) panel.append(node('p', 'task-brief', evidence.summary));
    if (evidence.changes?.length) {
      const details = node('details', 'task-upstream-doc');
      details.append(node('summary', '', `查看实际改动（${evidence.changes.length} 项）`));
      const differences = node('ul', 'task-build-evidence');
      for (const change of evidence.changes) {
        const row = node('li');
        const values = node('dl', 'task-build-difference');
        values.append(node('dt', '', '原配置'), node('dd', '', change.before), node('dt', '', '候选配置'), node('dd', '', change.after));
        row.append(node('strong', '', change.label), values);
        differences.append(row);
      }
      details.append(differences);
      panel.append(details);
    }
    if (evidence.checks?.length) {
      const checks = node('details', 'task-upstream-doc');
      checks.append(node('summary', '', `配置检查 · ${evidence.checks.filter(check => check.passed).length}/${evidence.checks.length} 项通过`));
      const list = node('ul', 'task-build-evidence');
      for (const check of evidence.checks) {
        const row = node('li');
        row.append(chip(check.passed ? '通过' : '未通过', check.passed ? 'done' : 'return'), node('strong', '', check.label));
        if (check.detail) row.append(node('p', 'task-muted', check.detail));
        list.append(row);
      }
      checks.append(list);
      panel.append(checks);
    }
    if (task.candidateBuildId) {
      if (!complete && openTest) actions.append(button('打开候选测试', () => moveTo(openTest, {
        buildId: task.candidateBuildId, testId: evidence.testId, taskId: task.id,
      }), passed ? 'secondary' : 'primary'));
      if (openVersion) actions.append(button('查看候选版本', () => moveTo(openVersion, { buildId: task.candidateBuildId, taskId: task.id })));
    }
    if (!complete) {
      const accept = button('确认验收通过', () => mutate(task, 'accept', {}, '正在确认验收…', '任务验收完成，可以在版本管理中核对候选。'), 'primary');
      accept.disabled ||= !passed;
      actions.append(accept);
    }
    panel.append(actions);
    return panel;
  }

  function returnPanel(task) {
    const index = workflow.indexOf(task.phase);
    const targets = workflow.slice(0, Math.min(index, 3)).reverse();
    if (!targets.length || task.execution?.status === 'running') return null;
    if (!active.returnOpen) {
      const action = button('退回上游', () => {
        active.returnOpen = true;
        renderDetail(active);
        dialog.querySelector('#projectTaskReturnReason')?.focus();
      });
      action.classList.add('task-return-start');
      return action;
    }
    const panel = section('退回上游');
    const form = node('form', 'task-return-form');
    const target = node('select');
    target.replaceChildren(...targets.map(phase => new Option(stages[phase].label, phase)));
    const reason = node('textarea');
    reason.rows = 2;
    reason.required = true;
    reason.maxLength = 1500;
    reason.placeholder = '写明需要修订的地方';
    const actions = node('div', 'task-actions');
    const submit = node('button', 'button primary', '确认退回');
    submit.type = 'submit';
    actions.append(button('取消', () => { active.returnOpen = false; renderDetail(active); }), submit);
    form.append(formField('projectTaskReturnTarget', '退回环节', target), formField('projectTaskReturnReason', '退回原因', reason), actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!reason.value.trim()) return;
      mutate(task, 'return', { target: target.value, reason: reason.value.trim() }, '正在发回修订…',
        '已退回上游，可以根据退回原因修订。');
    });
    panel.append(form);
    return panel;
  }

  function renderHistory(task) {
    if (!task.history?.length) return null;
    const panel = section('流转记录', 'task-panel task-history');
    const list = node('ol', 'task-history-list');
    list.replaceChildren(...[...task.history].reverse().map(event => {
      const item = node('li', '');
      const row = node('div', 'task-history-row');
      row.append(node('strong', '', event.label), node('time', '', dateLabel(event.at)));
      item.append(row);
      if (event.detail) item.append(node('p', '', event.detail));
      return item;
    }));
    panel.append(list);
    return panel;
  }

  function selectBaseline(task) {
    if (task.baseBuildId || task.execution || ['acceptance', 'done'].includes(task.phase) || !active.builds.length) return null;
    const details = node('details', 'task-upstream-doc');
    details.append(node('summary', '', '选择基线版本'));
    const versions = node('select');
    versions.replaceChildren(...active.builds.map(build => new Option(build.current ? `${build.label}（当前版）` : build.label, build.id)));
    versions.value = active.builds.find(build => build.current)?.id || active.builds[0].id;
    details.append(formField('projectTaskBaseline', '基线版本', versions));
    if (task.phase !== 'planning') details.append(node('p', 'task-muted', '选定后会回到策划，核对已有稿件并重新交接。'));
    details.append(button('确认基线', () => mutate(task, 'base', { baseBuildId: versions.value },
      '正在绑定基线版本…', '基线版本已绑定。')));
    return details;
  }

  function renderDetail(session) {
    if (session.view === 'create') {
      renderCreate(session);
      return;
    }
    const task = session.view === 'detail' && pick(session);
    if (!task) {
      const empty = node('div', 'task-detail-empty');
      empty.append(node('h3', '', session.loaded && !session.tasks.length ? '从一个新想法开始' : '选择一个任务'));
      if (session.loaded && !session.tasks.length) {
        empty.append(node('p', 'task-muted', '可以选择一个已有版本，把新增系统拆成策划、美术和技术任务。'),
          button('新建策划任务', () => startCreate(), 'primary'));
      }
      ui.Detail.replaceChildren(empty);
      return;
    }
    const heading = detailHeading(task.title);
    const summary = node('div', 'task-summary');
    const meta = node('div', 'task-summary-meta');
    const baseText = task.baseBuildLabel ? `基线 ${task.baseBuildLabel}` : '基线 首版范围';
    meta.append(chip(status(task), task.phase), node('span', '', baseText));
    if (task.baseBuildId && openVersion) meta.append(button('查看基线', () => moveTo(openVersion, { buildId: task.baseBuildId, taskId: task.id })));
    summary.append(meta, node('p', 'task-brief', task.brief));
    const contents = [heading, summary, renderFlow(task)];
    const baseline = selectBaseline(task);
    if (baseline) contents.push(baseline);
    const upstream = renderUpstream(task);
    if (upstream) contents.push(upstream);
    const schema = session.schema.find(role => role.id === task.phase);
    const work = schema ? renderRole(task, schema)
      : task.phase === 'execution' ? renderExecution(task)
        : task.phase === 'acceptance' || task.phase === 'done' ? renderAcceptance(task) : null;
    if (work) contents.push(work);
    const back = returnPanel(task);
    if (back) contents.push(back);
    const history = renderHistory(task);
    if (history) contents.push(history);
    ui.Detail.replaceChildren(...contents);
  }

  function render() {
    if (!active) return;
    layout.dataset.view = active.view;
    ui.Project.textContent = active.projectTitle;
    renderIndex(active);
    renderDetail(active);
    updateChrome();
  }

  function receive(session, result) {
    if (!Array.isArray(result.tasks) || !Array.isArray(result.schema) || !Array.isArray(result.builds)) {
      throw new Error('工作台暂时未能读取任务。');
    }
    session.tasks = result.tasks;
    session.schema = result.schema;
    session.builds = result.builds;
    session.localExecutionAvailable = result.localExecutionAvailable;
    session.loaded = true;
    if (result.project) onProject?.(result.project);
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    if (!dialog.open || !active?.tasks.some(task => task.execution?.status === 'running' && task.execution.mode !== 'local')) return;
    refreshTimer = setTimeout(() => refresh({ quiet: true }), 1600);
  }

  async function refresh({ quiet = false } = {}) {
    const session = active;
    if (!session || session.pending) return;
    const revision = ++session.fetchRevision;
    if (!quiet) {
      session.pending = '正在读取项目任务…';
      session.error = session.notice = '';
      updateChrome();
    }
    try {
      const previous = pick(session);
      const result = await request(base(session));
      if (active !== session || session.fetchRevision !== revision) return;
      receive(session, result);
      const updated = pick(session);
      const changed = previous?.revision !== updated?.revision;
      if (changed && previous?.execution?.status === 'running' && updated?.phase === 'acceptance') session.notice = '候选构建完成，可以验收。';
      if (!quiet || changed) render();
      else renderIndex(session);
    } catch (error) {
      if (active === session && !quiet && session.fetchRevision === revision) session.error = error.message;
    } finally {
      if (active === session && session.fetchRevision === revision) {
        session.pending = '';
        updateChrome();
        scheduleRefresh();
      }
    }
  }

  async function mutate(task, action, payload, pending, notice, onSuccess) {
    const session = active;
    if (!session || session.pending) return;
    session.fetchRevision++;
    session.pending = pending;
    session.error = session.notice = '';
    updateChrome();
    let changed = false;
    try {
      const path = task ? `${base(session)}/${encodeURIComponent(task.id)}/${action}` : base(session);
      const result = await request(path, 'POST', task ? { ...payload, revision: task.revision } : payload);
      if (active !== session) return;
      receive(session, result);
      changed = true;
      if (result.task) {
        session.taskId = result.task.id;
        selectedByProject.set(session.projectId, result.task.id);
      }
      session.view = 'detail';
      session.returnOpen = false;
      session.notice = notice;
      onSuccess?.(result);
    } catch (error) {
      if (active === session) session.error = error.message;
    } finally {
      if (active === session) {
        session.pending = '';
        if (changed) {
          render();
          if (dialog.open) ui.Detail.querySelector('h3')?.focus();
        } else updateChrome();
        scheduleRefresh();
      }
    }
  }

  function startCreate(baseBuildId) {
    active.view = 'create';
    active.baseBuildId = baseBuildId;
    active.notice = active.error = '';
    render();
    dialog.querySelector('#projectTaskCreateName')?.focus();
  }

  function open({ create = false, baseBuildId, taskId } = {}) {
    const project = currentProject();
    if (!project) return;
    if (dialog.open) {
      if (create && !active.pending) startCreate(baseBuildId);
      return;
    }
    const selected = taskId || selectedByProject.get(project.id);
    active = { projectId: project.id, projectTitle: project.title, view: create ? 'create' : selected ? 'detail' : 'list',
      taskId: selected, baseBuildId, createTitle: '', createBrief: '', filter: 'all', tasks: [], schema: [], builds: [],
      loaded: false, fetchRevision: 0, error: '', notice: '', pending: '' };
    if (elements.projectDocumentsDialog?.open) elements.projectDocumentsDialog.close();
    render();
    dialog.showModal();
    refresh().then(() => {
      if (dialog.open && active.view === 'create') dialog.querySelector('#projectTaskCreateName')?.focus();
    });
  }

  ui.Refresh.addEventListener('click', () => refresh());
  ui.Create.addEventListener('click', () => startCreate());
  elements.projectTasksOpen?.addEventListener('click', () => open());
  for (const entry of [elements.planningTaskNew, elements.projectDocumentsNewTask]) {
    entry?.addEventListener('click', () => open({ create: true }));
  }
  dialog.addEventListener('close', () => clearTimeout(refreshTimer));
  return { open };
}
