'use strict';

function createLocalOperationsUI({ elements, request, currentProject, viewedPhase, selectedConnection, openTask, onProject }) {
  const dialog = elements.localOperationsDialog;
  const input = elements.localOperationRequest;
  const drafts = new Map();
  let activeId;
  let state;
  let pending = '';
  let focusPath = '';
  let task;

  const node = (tag, className, content) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (content !== undefined) item.textContent = content;
    return item;
  };
  const endpoint = id => `/api/projects/${encodeURIComponent(id)}/local-operations`;
  const scopedEndpoint = id => endpoint(id) + (task ? `?${new URLSearchParams({ featureTaskId: task.taskId })}` : '');
  const draftKey = id => task ? `${id}:${task.taskId}` : id;

  function setError(message = '') {
    elements.localOperationError.textContent = message;
    elements.localOperationError.hidden = !message;
  }

  function updateButtons() {
    const plan = state?.plan;
    const available = Boolean(plan && (plan.files.length || plan.checkPaths.length || plan.buildId));
    const project = currentProject();
    const canPlan = Boolean(project && selectedConnection(project));
    input.disabled = Boolean(pending);
    elements.localOperationGenerate.disabled = Boolean(pending || !canPlan || !input.value.trim());
    elements.localOperationApprove.disabled = Boolean(pending || !available);
    elements.localOperationDiscard.disabled = Boolean(pending || !plan);
    elements.localOperationCopy.disabled = !state?.workspace;
    elements.localOperationFileContext.hidden = !focusPath;
    elements.localOperationFileContextPath.textContent = focusPath;
    elements.localOperationClearFileContext.disabled = Boolean(pending);
    elements.localOperationTaskContext.hidden = !task;
    elements.localOperationTaskCaption.textContent = task ? [task.title, task.baseBuildLabel && `基线 ${task.baseBuildLabel}`, '按已确认的任务稿在当前项目目录中执行'].filter(Boolean).join(' · ') : '';
    elements.localOperationReturnTask.disabled = Boolean(pending);
    elements.localOperationLinkTask.hidden = !state?.taskReceiptPending;
    elements.localOperationLinkTask.disabled = Boolean(pending);
    elements.localOperationTaskFileField.hidden = !task || !project?.localWorkspace;
    elements.localOperationTaskFile.disabled = Boolean(pending);
    elements.localOperationStatus.textContent = ({ load: '正在读取操作记录…', plan: '正在整理操作方案…',
      approve: '正在写入已批准的文件并执行检查…', discard: '正在移除方案…', link: '正在回传执行结果…' })[pending]
      || (!canPlan ? '连接 AI 后可生成操作方案。' : '');
  }

  function showPlan(plan) {
    elements.localOperationPlan.hidden = !plan;
    if (!plan) return;
    const rows = [node('p', 'local-operation-summary', plan.summary)];
    if (plan.source) rows.push(node('p', 'local-operation-meta', plan.source));
    for (const file of plan.files) {
      const details = document.createElement('details');
      details.className = 'local-operation-file';
      details.open = plan.files.length === 1;
      details.append(node('summary', '', `${file.before === null ? '创建' : '修改'} ${file.path}`));
      if (file.reason) details.append(node('p', '', file.reason));
      const changes = node('div', 'local-operation-changes');
      if (file.before !== null) {
        const original = node('div', '');
        original.append(node('strong', '', '原内容'), node('pre', '', file.before));
        changes.append(original);
      }
      const proposed = node('div', '');
      proposed.append(node('strong', '', '拟写入'), node('pre', '', file.content));
      changes.append(proposed);
      details.append(changes);
      rows.push(details);
    }
    if (plan.checkPaths.length || plan.buildId) {
      const list = node('ul', 'local-operation-lines');
      for (const path of plan.checkPaths) list.append(node('li', '', `文件检查 · ${path}`));
      if (plan.buildId) list.append(node('li', '', `试玩版本检查 · ${plan.buildLabel || plan.buildId}`));
      rows.push(list);
    }
    elements.localOperationPlanBody.replaceChildren(...rows);
  }

  function showRun(run) {
    elements.localOperationRun.hidden = !run;
    if (!run) return;
    const title = ({ running: '正在执行', done: '执行完成', 'check-failed': '已执行，有检查未通过',
      failed: '文件写入中断', interrupted: '上次操作中断' })[run.status] || '操作结果';
    const badge = node('span', 'local-operation-result', title);
    badge.dataset.status = run.status;
    const rows = [badge, node('p', '', run.summary)];
    if (run.detail) rows.push(node('p', '', run.detail));
    if (run.files.length) {
      const files = node('ul', 'local-operation-lines');
      for (const file of run.files) files.append(node('li', '', `${file.action} · ${file.path}`));
      rows.push(files);
    }
    if (run.checks.length) {
      const checks = node('ul', 'local-operation-checks');
      for (const check of run.checks) {
        const row = node('li', '');
        const status = node('strong', 'local-operation-result', check.passed ? '通过' : '未通过');
        status.dataset.status = check.passed ? 'done' : 'failed';
        row.append(status, node('span', '', check.label));
        if (check.detail) row.append(node('small', '', check.detail));
        checks.append(row);
      }
      rows.push(checks);
    }
    elements.localOperationRunBody.replaceChildren(...rows);
  }

  function render() {
    elements.localOperationWorkspace.value = state?.workspace || '';
    showPlan(state?.plan);
    showRun(state?.run);
    updateButtons();
  }

  async function run(id, action, path, method, data) {
    if (pending) return;
    pending = action;
    setError();
    updateButtons();
    try {
      const body = task && data ? { ...data, featureTaskId: task.taskId } : data;
      const result = await request(path, method, body);
      if (activeId === id) {
        state = result;
        if (result.project) onProject?.(result.project);
        if (result.documentWarning) setError(result.documentWarning);
      }
    } catch (error) {
      if (activeId === id) setError(error.message);
      if (action === 'approve' && activeId === id) {
        try { state = await request(scopedEndpoint(id)); } catch { /* Keep the available scope and error. */ }
      }
    } finally {
      pending = '';
      if (activeId === id) {
        render();
        if (dialog.open && action === 'approve' && state?.run?.status !== 'running') {
          elements.localOperationRun.tabIndex = -1;
          if (!elements.localOperationRun.hidden) elements.localOperationRun.focus();
        }
      }
    }
  }

  function open(path = '') {
    const project = currentProject();
    if (!project || dialog.open) return;
    const nextTask = typeof path === 'object' && path?.taskId ? path : null;
    if (pending && (activeId !== project.id || task?.taskId !== nextTask?.taskId)) return;
    activeId = project.id;
    if (!pending) {
      task = nextTask;
      focusPath = typeof path === 'string' ? path : '';
      elements.localOperationTaskFile.value = '';
      state = null;
    }
    elements.localOperationProject.textContent = project.title;
    input.value = drafts.get(draftKey(project.id)) ?? (task ? '请按这个任务已确认的技术方案准备代码改动和检查。' : '');
    setError();
    render();
    dialog.showModal();
    run(project.id, 'load', scopedEndpoint(project.id));
  }

  elements.localOperationsOpen.addEventListener('click', () => open());
  elements.localOperationClearFileContext.addEventListener('click', () => {
    focusPath = '';
    updateButtons();
    input.focus();
  });
  input.addEventListener('input', () => {
    drafts.set(draftKey(activeId), input.value);
    updateButtons();
  });
  elements.localOperationForm.addEventListener('submit', event => {
    event.preventDefault();
    const project = currentProject();
    const connection = project && selectedConnection(project);
    const text = input.value.trim();
    if (!connection || !text || project.id !== activeId) return;
    const sourcePath = task && project.localWorkspace ? elements.localOperationTaskFile.value.trim() : focusPath;
    run(activeId, 'plan', `${endpoint(activeId)}/plan`, 'POST', { connectionId: connection.id, phase: viewedPhase(project), text,
      ...(sourcePath && { focusPath: sourcePath }) });
  });
  for (const action of ['approve', 'discard']) {
    const button = action === 'approve' ? elements.localOperationApprove : elements.localOperationDiscard;
    button.addEventListener('click', () => {
      if (!state?.plan || currentProject()?.id !== activeId) return;
      run(activeId, action, `${endpoint(activeId)}/${action}`, 'POST', { planId: state.plan.id });
    });
  }
  elements.localOperationCopy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(state.workspace); }
    catch { elements.localOperationWorkspace.select(); }
  });
  elements.localOperationReturnTask.addEventListener('click', () => {
    if (!task || pending) return;
    dialog.close();
    openTask?.(task.taskId);
  });
  elements.localOperationLinkTask.addEventListener('click', () => {
    if (!task || pending || !state?.taskReceiptPending) return;
    run(activeId, 'link', `${endpoint(activeId)}/link`, 'POST', { runId: state.run.id });
  });
  return { open };
}
