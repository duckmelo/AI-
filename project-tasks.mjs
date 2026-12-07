import { randomUUID } from 'node:crypto';
import { stageRole, stageRoleInstructions } from './project-role-skills.mjs';

const field = (id, label, placeholder, required = true) => ({ id, label, placeholder, required });
const schema = [
  { id: 'planning', label: '策划', fields: [
    field('objective', '目标体验', '玩家会多做什么，为什么值得做？'),
    field('loop', '玩法与规则', '从触发、操作到反馈和结果，分别发生什么？'),
    field('scope', '本轮范围', '基线已有内容怎么保留，本轮新增或修改什么？'),
    field('acceptance', '验收标准', '给出可试玩、可观察的通过条件。'),
  ] },
  { id: 'art', label: '美术', fields: [
    field('direction', '视觉方向', '使用既有风格还是增加新表现？说明与基线的关系。'),
    field('assets', '资源与界面清单', '列出需要新增、修改或复用的资源、界面和特效。'),
    field('states', '状态与反馈', '描述正常、成功、失败和边界状态的视觉反馈。'),
    field('delivery', '交付与核对', '美术交给技术什么，试玩时如何验证？'),
  ] },
  { id: 'technical', label: '技术', fields: [
    field('implementation', '实现方案', '说明规则怎么落到状态、输入、数据或模块。'),
    field('changes', '变更范围', '说明基线版本、拟改动对象和需要保留的行为。'),
    field('validation', '测试与验收', '列出执行步骤、预期结果和需要回归的原有行为。'),
    field('rollback', '回退方式', '说明怎样恢复基线或撤回这项修改。', false),
  ] },
];
const stageInfo = Object.fromEntries(schema.map(stage => [stage.id, stage]));
const phases = [...schema.map(stage => stage.id), 'execution', 'acceptance', 'done'];
const phaseLabel = phase => stageInfo[phase]?.label || ({ execution: '制作执行', acceptance: '验收', done: '已完成' })[phase];
const buildLabel = build => build.label || (build.number ? `v${build.number}` : '已保存版本');
const fail = (status, message) => Object.assign(new Error(message), { status });

function normalized(value, max) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, max).join('') : '';
}

function required(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) throw fail(400, `请填写${label}。`);
  if (Array.from(value.trim()).length > max) throw fail(400, `${label}最多 ${max} 个字符。`);
  return value.trim();
}

function buildFor(project, id) {
  return (project.production?.builds || []).find(build => build.id === id);
}

function taskFor(project, id) {
  const task = (project.featureTasks || []).find(item => item.id === id);
  if (!task) throw fail(404, '找不到这个项目任务。');
  return task;
}

function guardRevision(task, expected) {
  if (!Number.isInteger(expected) || task.revision !== expected) {
    throw fail(409, '任务已更新，请刷新后核对最新内容。');
  }
}

function guardStage(task, input, status) {
  guardRevision(task, input?.revision);
  const current = task.stages[task.phase];
  if (!current || (input.stage && input.stage !== task.phase) || current.status !== status) {
    throw fail(409, status === 'awaiting' ? '这份交接已更新，请打开当前接收方。' : '请在当前已接收的环节编辑或发送。');
  }
  return current;
}

function record(task, kind, stage, label, extra = {}) {
  const at = new Date().toISOString();
  task.revision += 1;
  task.updatedAt = at;
  task.history.push({ id: randomUUID(), kind, stage, at, label, ...extra });
  return task;
}

function blankFields(stage) {
  return Object.fromEntries(stageInfo[stage].fields.map(({ id }) => [id, '']));
}

function draftFields(stage, fields, previous) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw fail(400, '请填写本环节的任务稿。');
  return Object.fromEntries(stageInfo[stage].fields.map(({ id, label }) => {
    if (!Object.hasOwn(fields, id)) return [id, previous[id]];
    const value = fields[id];
    if (typeof value !== 'string' || Array.from(value.trim()).length > 4000) throw fail(400, `${label}最多 4000 个字符。`);
    return [id, value.trim()];
  }));
}

function summarizeRun(run) {
  const files = (Array.isArray(run.files) ? run.files : []).slice(0, 12).map(file => ({
    path: normalized(file?.path, 1024), action: normalized(file?.action, 100),
  })).filter(file => file.path);
  const checks = (Array.isArray(run.checks) ? run.checks : []).slice(0, 16).map(check => ({
    label: normalized(check?.label, 200), passed: check?.passed === true, detail: normalized(check?.detail, 400),
  }));
  return { id: normalized(run.id, 100), status: run.status, summary: normalized(run.summary, 700), files, checks,
    ...(run.detail && { detail: normalized(run.detail, 400) }), finishedAt: normalized(run.finishedAt, 50) || new Date().toISOString() };
}

function acceptanceFor(project, task) {
  if (task.execution?.mode === 'local') {
    const runs = task.execution.runs || [];
    const run = runs.at(-1);
    const changed = runs.some(item => item.files.length);
    const passed = run?.status === 'done' && run.checks.every(check => check.passed) && changed;
    return { mode: 'local', canAccept: Boolean(passed), runId: run?.id || null,
      ...(task.acceptanceRecord && { record: task.acceptanceRecord }),
      reason: passed ? '' : '请先批准并完成任务关联的本地文件操作，核对失败的检查后再验收。' };
  }
  const buildId = task.candidateBuildId;
  const build = buildId && buildFor(project, buildId);
  const manual = build && (project.production?.tests || []).find(test => test.buildId === buildId && test.mode === 'manual');
  const passed = Boolean(build && !build.featureTaskSuperseded && manual?.passed === true);
  return { mode: 'build', buildId: build?.id || null, buildLabel: build ? buildLabel(build) : null,
    testId: manual?.id || null, passed: manual?.passed ?? null, canAccept: passed,
    ...(build && { summary: build.summary, changes: build.changes || [], checks: build.checks || [] }),
    ...(task.acceptanceRecord && { record: task.acceptanceRecord }),
    reason: passed ? '' : manual ? '候选版本最近的人工试玩未通过。' : '请在候选版本上登记一次人工试玩。' };
}

const instructions = {
  planning: '作为策划负责人，说明目标体验、可执行的规则、最小变更范围和可验证的通过条件。比较想法与基线现有行为，标出需要用户作决定的假设。',
  art: '作为美术负责人，沿用已发送的策划规则和基线画风，明确需要画什么、复用什么、界面和动作如何反馈，以及技术要收到什么。以可制作的规格写交付要求。',
  technical: '作为技术负责人，依照策划和美术已发送的内容，拆出实现位置、依赖、测试与回退。分清现有引擎配置能实现的部分和需要写代码或制作资产的部分。说明玩家如何复测新增系统与基线的原有行为。',
};
const taskRoles = { planning: 'gameplay', art: 'art', technical: 'engine' };

export function createProjectTasks({ getStructuredReply, localExecutionAvailable } = {}) {
  function list(project) {
    const builds = (project.production?.builds || []).map(build => ({ id: build.id, label: buildLabel(build),
      engine: build.engine || 'canvas2d', current: project.production.activeBuildId === build.id }));
    return { schema, builds, localExecutionAvailable: localExecutionAvailable ? Boolean(localExecutionAvailable(project)) : true,
      tasks: (project.featureTasks || []).map(task => ({ ...task, acceptance: acceptanceFor(project, task) })) };
  }

  function create(project, input) {
    const title = required(input?.title, '任务名称', 100);
    const brief = required(input?.brief, '点子或任务说明', 4000);
    const baseBuildId = input.baseBuildId || null;
    const base = baseBuildId && buildFor(project, baseBuildId);
    if (!base && (baseBuildId || project.production?.builds?.length)) throw fail(409, '请从当前项目中选择一个基线版本。');
    const stages = Object.fromEntries(schema.map(({ id }) => [id, { status: id === 'planning' ? 'working' : 'pending', fields: blankFields(id) }]));
    const createdAt = new Date().toISOString();
    const task = { id: randomUUID(), title, brief, baseBuildId, baseBuildLabel: base ? buildLabel(base) : '待确定基线',
      phase: 'planning', stages, history: [], candidateBuildId: null, candidateBuildIds: [], execution: null,
      revision: 0, createdAt, updatedAt: createdAt,
      ...(!base && { initialDesign: structuredClone({ concept: project.concept, gameplay: project.gameplay?.draft,
        art: project.artReview?.draft, type: project.production?.type, engine: project.production?.engine }) }) };
    (project.featureTasks ??= []).unshift(task);
    return record(task, 'create', 'planning', '创建策划任务', { detail: task.baseBuildLabel });
  }

  function setBase(project, id, input) {
    const task = taskFor(project, id);
    guardRevision(task, input?.revision);
    if (task.baseBuildId || task.execution || ['acceptance', 'done'].includes(task.phase)) {
      throw fail(409, '这个任务已有基线或执行结果，请新建任务来选择另一版本。');
    }
    const build = input.baseBuildId && buildFor(project, input.baseBuildId);
    if (!build) throw fail(409, '请从当前项目中选择一个基线版本。');
    const previousPhase = task.phase;
    task.baseBuildId = build.id;
    task.baseBuildLabel = buildLabel(build);
    if (task.phase !== 'planning') {
      for (const { id: stage } of schema) {
        task.stages[stage].status = stage === 'planning' ? 'awaiting' : 'pending';
        delete task.stages[stage].approved;
      }
      task.phase = 'planning';
    }
    return record(task, 'baseline', task.phase, `已选择 ${task.baseBuildLabel} 作为基线`,
      { buildId: build.id, detail: previousPhase === 'planning' ? '后续草稿将参考这个版本。' : '请按所选版本复核策划并重新发送。' });
  }

  function save(project, id, input, { source = 'user' } = {}) {
    const task = taskFor(project, id);
    const stage = guardStage(task, input, 'working');
    const next = draftFields(task.phase, input.fields, stage.fields);
    if (source !== 'ai' && JSON.stringify(next) === JSON.stringify(stage.fields)) return task;
    stage.fields = next;
    return record(task, source === 'ai' ? 'generate' : 'save', task.phase,
      source === 'ai' ? `AI 已拟写${phaseLabel(task.phase)}稿` : `已保存${phaseLabel(task.phase)}稿`,
      source === 'ai' ? { roleSkill: stageRole(taskRoles[task.phase]) } : {});
  }

  function receive(project, id, input) {
    const task = taskFor(project, id);
    const stage = guardStage(task, input, 'awaiting');
    stage.status = 'working';
    return record(task, 'receive', task.phase, `${phaseLabel(task.phase)}已接收任务`);
  }

  function send(project, id, input) {
    const task = taskFor(project, id);
    const stage = guardStage(task, input, 'working');
    const from = task.phase;
    const fields = input.fields ? draftFields(from, input.fields, stage.fields) : stage.fields;
    const missing = stageInfo[from].fields.filter(field => field.required && !fields[field.id]).map(field => field.label);
    if (missing.length) throw fail(400, `请补齐${missing.join('、')}后再发送。`);
    const next = phases[phases.indexOf(from) + 1];
    stage.status = 'approved';
    stage.fields = fields;
    stage.approved = { fields: { ...fields }, at: new Date().toISOString() };
    if (task.stages[next]) task.stages[next].status = 'awaiting';
    task.phase = next;
    return record(task, 'send', from, `${phaseLabel(from)}已发送给${phaseLabel(next)}`, { target: next, fields: { ...fields } });
  }

  function returnTask(project, id, input) {
    const task = taskFor(project, id);
    guardRevision(task, input?.revision);
    if (task.phase === 'done' || task.execution?.status === 'running') throw fail(409, '当前任务暂不能退回。');
    const from = task.phase;
    const current = phases.indexOf(from);
    const target = input.target || (current > 2 ? 'technical' : phases[current - 1]);
    const index = phases.indexOf(target);
    if (!Object.hasOwn(stageInfo, target) || index >= current) throw fail(400, '请选择已交接的上游环节。');
    const reason = required(input.reason, '退回原因', 1600);
    const candidate = buildFor(project, task.candidateBuildId);
    if (candidate) candidate.featureTaskSuperseded = true;
    task.candidateBuildId = null;
    task.execution = null;
    for (const { id: stage } of schema.slice(index)) {
      task.stages[stage].status = stage === target ? 'awaiting' : 'pending';
      delete task.stages[stage].approved;
    }
    task.phase = target;
    return record(task, 'return', from, `已退回${phaseLabel(target)}`, { target, detail: reason });
  }

  async function generate(project, id, input, connection, signal) {
    const task = taskFor(project, id);
    const stage = guardStage(task, input, 'working');
    const stageId = task.phase;
    const definition = stageInfo[stageId];
    const properties = Object.fromEntries(definition.fields.map(field => [field.id, { type: 'string' }]));
    const base = buildFor(project, task.baseBuildId);
    const request = {
      task: { title: task.title, brief: task.brief },
      baseline: { version: task.baseBuildLabel, engine: base?.engine, design: base?.design || task.initialDesign,
        configuration: base?.manifest },
      approved: Object.fromEntries(schema.slice(0, phases.indexOf(stageId)).map(({ id }) => [id, task.stages[id].approved?.fields])),
      draft: input.fields ? draftFields(stageId, input.fields, stage.fields) : stage.fields,
      feedback: task.history.filter(item => item.kind === 'return').slice(-4).map(({ target, detail }) => ({ target: phaseLabel(target), detail })),
      request: normalized(input.request, 4000), fields: definition.fields,
    };
    let result;
    try {
      result = await getStructuredReply(connection, { instructions: `${stageRoleInstructions(taskRoles[stageId])}\n\n本轮处理独立任务。${instructions[stageId]} 请用中文拟写当前${definition.label}稿。每个键返回对应字段的正文。以选定基线和已发送的任务稿为依据。结果供用户核对和发送。`,
        request: JSON.stringify(request), schema: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties }, signal });
    } catch (error) {
      if (signal?.aborted) throw fail(408, '已经取消本次草稿生成。');
      throw fail(502, error?.message || 'AI 生成失败。可以重试或手动编辑任务稿。');
    }
    if (!result || definition.fields.some(field => typeof result[field.id] !== 'string' || (field.required && !result[field.id].trim()))) {
      throw fail(502, 'AI 返回的稿件缺少必要内容。可以补充要求后重试。');
    }
    return { stage: stageId, revision: task.revision,
      fields: Object.fromEntries(definition.fields.map(({ id }) => [id, normalized(result[id], 4000)])) };
  }

  function reserveExecution(project, id, input) {
    const task = taskFor(project, id);
    guardRevision(task, input?.revision);
    if (task.phase !== 'execution' || task.execution?.status === 'running' || task.execution?.mode === 'local') {
      throw fail(409, '请先确认技术稿，完成当前执行或退回技术后再制作。');
    }
    if (!task.baseBuildId || !buildFor(project, task.baseBuildId)) throw fail(409, '请先制作基线版本，或从本地工程执行技术方案。');
    task.execution = { id: randomUUID(), mode: 'build', status: 'running', startedAt: new Date().toISOString() };
    return record(task, 'execute', 'execution', '开始生成任务候选', { detail: `基线 ${task.baseBuildLabel}` });
  }

  function running(project, id, executionId) {
    const task = taskFor(project, id);
    if (task.phase !== 'execution' || task.execution?.status !== 'running' || task.execution.id !== executionId) {
      throw fail(409, '这次制作任务已更新，结果未写入任务。');
    }
    return task;
  }

  function finishExecution(project, id, { executionId, buildId }) {
    const task = running(project, id, executionId);
    const build = buildFor(project, buildId);
    if (!build || build.featureTaskId !== task.id || build.sourceId !== task.baseBuildId) {
      throw fail(409, '候选版本和任务基线不一致。');
    }
    task.candidateBuildId = build.id;
    task.candidateBuildIds.push(build.id);
    Object.assign(task.execution, { status: 'ready', finishedAt: new Date().toISOString(), buildId: build.id });
    task.phase = 'acceptance';
    return record(task, 'candidate', 'acceptance', '候选版本已送验收', { detail: buildLabel(build), buildId: build.id });
  }

  function failExecution(project, id, { executionId, error }) {
    const task = running(project, id, executionId);
    const detail = normalized(error, 800) || '候选生成中断，可以重新执行。';
    Object.assign(task.execution, { status: 'failed', error: detail, finishedAt: new Date().toISOString() });
    return record(task, 'failure', 'execution', '制作执行未完成', { detail });
  }

  function assertLocalExecution(project, id, { revision } = {}) {
    const task = taskFor(project, id);
    if (revision !== undefined) guardRevision(task, revision);
    const buildInProgress = task.execution?.mode === 'build' && task.execution.status === 'running';
    if (!task.stages.technical.approved || buildInProgress || task.candidateBuildId || !['execution', 'acceptance'].includes(task.phase)) {
      throw fail(409, '请发送技术稿并进入本地执行，或从验收退回技术后切换执行方式。');
    }
    return task;
  }

  function finishLocalExecution(project, id, { revision, run }) {
    const task = assertLocalExecution(project, id, { revision });
    if (!run?.id || run.featureTaskId !== task.id || run.featureTaskRevision !== task.revision ||
      !['done', 'check-failed', 'failed'].includes(run.status)) throw fail(409, '请从任务关联的执行记录写入结果。');
    const receipt = summarizeRun(run);
    if (task.execution?.mode !== 'local') {
      task.execution = { id: randomUUID(), mode: 'local', status: 'working', startedAt: new Date().toISOString(), runs: [] };
    }
    if (task.execution.runs.some(previous => previous.id === receipt.id)) return task;
    task.execution.runs.push(receipt);
    task.execution.status = receipt.status === 'done' ? 'ready' : 'failed';
    task.execution.finishedAt = receipt.finishedAt;
    if (task.execution.runs.some(item => item.files.length)) task.phase = 'acceptance';
    return record(task, 'local-result', task.phase, receipt.status === 'done' ? '本地执行结果已回传' : '本地执行有未完成项',
      { detail: receipt.detail || receipt.summary, runId: receipt.id, files: receipt.files, checks: receipt.checks });
  }

  function accept(project, id, input) {
    const task = taskFor(project, id);
    guardRevision(task, input?.revision);
    if (task.phase !== 'acceptance') throw fail(409, '当前任务还未进入验收。');
    const evidence = acceptanceFor(project, task);
    if (!evidence.canAccept) throw fail(409, evidence.reason);
    const notes = evidence.mode === 'local' ? required(input.notes, '人工验收反馈', 1600) : normalized(input.notes, 1600);
    if (evidence.mode === 'local' && input.passed !== true) throw fail(400, '请确认人工验收通过，或退回技术继续处理。');
    task.acceptanceRecord = { mode: evidence.mode, at: new Date().toISOString(), notes,
      ...(evidence.mode === 'build' ? { buildId: evidence.buildId, testId: evidence.testId } : { runId: evidence.runId }) };
    task.phase = 'done';
    return record(task, 'accept', 'done', '人工验收通过，任务完成', {
      detail: notes || evidence.buildLabel, ...(evidence.buildId && { buildId: evidence.buildId, testId: evidence.testId }),
    });
  }

  function interruptExecutions(project) {
    let changed = false;
    for (const task of project.featureTasks || []) {
      if (task.phase !== 'execution' || task.execution?.status !== 'running') continue;
      failExecution(project, task.id, { executionId: task.execution.id, error: '工作台重启中断了候选生成，可以重新执行。' });
      changed = true;
    }
    return changed;
  }

  return { list, get: taskFor, create, setBase, save, receive, send, return: returnTask, generate,
    reserveExecution, finishExecution, failExecution, assertLocalExecution, finishLocalExecution, accept, interruptExecutions };
}
