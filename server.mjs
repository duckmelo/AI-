import { createHash, randomUUID } from 'node:crypto';
import { readFile, lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DEEPSEEK_MODEL, findCodex, getArtReply, getConceptReply, getGameplayReply, getStageChatReply,
  getStructuredReply, supportsChatImages, verifyConnection } from './providers.mjs';
import { listConnectionModels } from './connection-models.mjs';
import { conceptDirectionFields, conceptInstructions, conceptModeFor, conceptModes } from './concept.mjs';
import { stageRole, stageRoleInstructions } from './project-role-skills.mjs';
import { researchConcept } from './concept-research.mjs';
import { stageChatContext, stageChatInstructions } from './stage-chat.mjs';
import { chatImagePath, chatImagePreview, chatImageRecord, ChatAttachmentError, hasImageSignature, maxChatAttachmentBytes,
  readChatImage, resolveChatImageRecords } from './chat-attachments.mjs';
import { canFocusLocalFile, createLocalOperations } from './local-operations.mjs';
import { createLocalLayout } from './local-layout.mjs';
import { createProjectDocuments, documentContext } from './project-documents.mjs';
import { createProjectTasks } from './project-tasks.mjs';
import { captureWorkflowBaseline, initializeWorkflowBaselines, staleWorkflowStages, workflowImpact } from './workflow-impact.mjs';
import { advanceBuildRun, beginBuildRun, buildIsWorking, buildPlan, completeBuildRun, failBuildRun,
  matchProductionArt, productionInputFingerprint } from './build-trace.mjs';
import { protectKey, unprotectKey } from './credentials.mjs';
import { ensureProduction, executeProductionAction, fillHistoricalFeedback, findBuild, needsProductionAI, ProductionError, requireStage,
  buildFeatureTask, buildPromotionStatus, buildTestRepair, commitFeatureTaskBuild, commitTestRepair,
  prepareTestRepair, reviewProductionFeedback, supportsProductionFeedbackAI, testRepairPlan } from './production.mjs';
import { supportsFootballProduction } from './football.mjs';
import { supportsScratchProduction } from './scratch-engine.mjs';
import { verifyImageConnection } from './image-provider.mjs';
import { planVisualStyles, renderVisualImage, seededVisualOptions, visualReferences } from './visual-styles.mjs';

const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
const dataDir = process.env.GAME_WORKBENCH_DATA_DIR || join(
  process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'),
  'AI游戏工作台',
);
const statePath = join(dataDir, 'workspace.json');
const visualImagesDir = join(dataDir, 'visual-styles');
const buildArtDir = join(dataDir, 'build-art-references');
const visualInputsDir = join(dataDir, 'visual-inputs');
const chatImagesDir = join(dataDir, 'chat-attachments');
const localLayout = createLocalLayout({ dataDir });
const localOperations = createLocalOperations({ dataDir, getStructuredReply, localLayout });
const projectDocuments = createProjectDocuments({ dataDir });
const projectTasks = createProjectTasks({ getStructuredReply });
const maxVisualUploadBytes = 10 * 1024 * 1024;
const maxVisualUploads = 4;
const visualMimeTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/art-styles.js', ['art-styles.js', 'text/javascript; charset=utf-8']],
  ['/production.js', ['production.js', 'text/javascript; charset=utf-8']],
  ['/stage-chat.js', ['stage-chat.js', 'text/javascript; charset=utf-8']],
  ['/chat-attachments.js', ['chat-attachments.js', 'text/javascript; charset=utf-8']],
  ['/chat-attachments.css', ['chat-attachments.css', 'text/css; charset=utf-8']],
  ['/local-operations.js', ['local-operations.js', 'text/javascript; charset=utf-8']],
  ['/local-layout.js', ['local-layout.js', 'text/javascript; charset=utf-8']],
  ['/local-layout.css', ['local-layout.css', 'text/css; charset=utf-8']],
  ['/project-documents.js', ['project-documents.js', 'text/javascript; charset=utf-8']],
  ['/project-documents.css', ['project-documents.css', 'text/css; charset=utf-8']],
  ['/project-tasks.js', ['project-tasks.js', 'text/javascript; charset=utf-8']],
  ['/project-tasks.css', ['project-tasks.css', 'text/css; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/art-ux.css', ['art-ux.css', 'text/css; charset=utf-8']],
  ['/production-ux.css', ['production-ux.css', 'text/css; charset=utf-8']],
  ['/play', ['play.html', 'text/html; charset=utf-8']],
  ['/play.js', ['play.js', 'text/javascript; charset=utf-8']],
  ['/play.css', ['play.css', 'text/css; charset=utf-8']],
  ['/engine.mjs', ['../engine.mjs', 'text/javascript; charset=utf-8']],
  ['/football', ['football.html', 'text/html; charset=utf-8']],
  ['/football.js', ['football.js', 'text/javascript; charset=utf-8']],
  ['/football.css', ['football.css', 'text/css; charset=utf-8']],
  ['/scratch', ['scratch.html', 'text/html; charset=utf-8']],
  ['/scratch.js', ['scratch.js', 'text/javascript; charset=utf-8']],
  ['/scratch.css', ['scratch.css', 'text/css; charset=utf-8']],
  ['/scratch-engine.mjs', ['../scratch-engine.mjs', 'text/javascript; charset=utf-8']],
  ['/football-renderer.js', ['football-renderer.js', 'text/javascript; charset=utf-8']],
  ['/three.module.min.js', ['three.module.min.js', 'text/javascript; charset=utf-8']],
  ['/three.core.min.js', ['three.core.min.js', 'text/javascript; charset=utf-8']],
  ['/three-LICENSE.txt', ['three-LICENSE.txt', 'text/plain; charset=utf-8']],
  ['/style-images/football-broadcast.png', ['style-images/football-broadcast.png', 'image/png']],
  ['/style-images/football-street.png', ['style-images/football-street.png', 'image/png']],
  ['/style-images/football-minimal.png', ['style-images/football-minimal.png', 'image/png']],
  ['/style-images/football-night-match.png', ['style-images/football-night-match.png', 'image/png']],
  ['/style-images/football-night-shot.png', ['style-images/football-night-shot.png', 'image/png']],
]);
const providers = {
  deepseek: { name: 'DeepSeek API', model: DEFAULT_DEEPSEEK_MODEL },
  codex: { name: 'Codex CLI', model: '' },
  'openai-image': { name: 'OpenAI 图像', model: '' },
};
const emptyConcept = {
  summary: '',
  moment: '',
  scope: '',
  confirmed: [],
  openQuestions: [],
};
const gameplayFields = ['loop', 'controls', 'winCondition', 'loseCondition'];
const emptyGameplayDraft = {
  loop: '',
  controls: '',
  winCondition: '',
  loseCondition: '',
  openQuestions: [],
};
const documentSuggestionSchema = {
  type: 'object', additionalProperties: false, required: ['sections'],
  properties: { sections: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'content'],
    properties: { id: { type: 'string' }, content: { type: 'string' } } } } },
};
const artTextFields = ['style', 'scene', 'highlight', 'notes'];
const draftFeedbackStages = {
  concept: {
    name: '概念', destination: 'gameplay',
    fields: { summary: '一句话概念', moment: '代表瞬间', scope: '首版范围', validation: '首版要验证什么', confirmed: '已经确定', openQuestions: '待决定事项' },
    required: ['summary', 'moment', 'scope'],
    handoff: '玩法会沿用这个首版范围，接着明确核心循环、操作和一局如何结束。',
  },
  gameplay: {
    name: '玩法', destination: 'art',
    fields: { loop: '核心循环', controls: '操作方式', winCondition: '胜利条件', loseCondition: '失败条件', openQuestions: '待核对事项' },
    required: ['loop', 'controls', 'winCondition', 'loseCondition'],
    handoff: '美术会沿用已确认的玩法，重点呈现核心动作、目标和玩家需要读清的反馈。',
  },
  art: {
    name: '美术', destination: 'type',
    fields: { style: '画面风格', scene: '场景设计', highlight: '核心动作表现', palette: '色板', notes: '制作备注', openQuestions: '待核对事项' },
    required: ['style', 'scene', 'highlight', 'palette'],
    handoff: '类型阶段会结合这份美术稿和已确认的玩法，选择支撑首版体验的视角和游戏类型。',
  },
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const keys = new Map();
const modelCatalogs = new Map();
const modelSaves = new Set();
const chatImageLeases = new Map();
const projectLocks = new Set();
const projectCommitWaiters = new Map();
const stageChatLocks = new Set();
const localWorkspaceLocks = new Set();
const featureTaskLocks = new Set();
const featureBuildJobs = new Map();
const visualJobs = new Map();
const visualSubmissions = new Set();
const productionReviewJobs = new Map();
const testRepairJobs = new Map();
const testRepairRequests = new Map();
const productionBuildJobs = new Map();
let state = await loadState();
let pendingMutation = Promise.resolve();
let visualQueue = Promise.resolve();

async function loadState() {
  let raw;
  try {
    raw = await readFile(statePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { connections: [], projects: [] };
    throw new Error('读取项目数据失败。请检查工作台数据目录。', { cause: error });
  }
  try {
    const saved = JSON.parse(raw);
    const connections = [];
    for (const connection of saved.connections) {
      if (usesApiKey(connection.type)) {
        if (!connection.protectedKey) continue;
        try {
          keys.set(connection.id, await unprotectKey(connection.protectedKey));
        } catch {
          console.warn('有一条 API 连接的凭据无法解锁，请重新连接。');
          continue;
        }
      }
      connections.push(connection);
    }
    const projects = saved.projects.map(project => {
      if (project.step === 'done') ensureGameplay(project);
      if (project.gameplay?.step === 'done') {
        ensureProduction(project);
        ensureArtReview(project);
      }
      const confirmedDrafts = {
        concept: project.step === 'done' && project.concept,
        gameplay: project.gameplay?.step === 'done' && project.gameplay.draft,
        art: project.artReview?.step === 'done' && project.artReview.draft,
      };
      for (const [phase, draft] of Object.entries(confirmedDrafts)) {
        if (draft && !project.draftFeedback?.[phase]) rememberDraftFeedback(project, phase, 'confirm', draft, draft);
      }
      fillHistoricalFeedback(project);
      for (const test of project.production?.tests || []) {
        if (repairIsRunning(test.repair)) failTestRepair(test.repair, '上次修复随工作台关闭而中断。可按原记录重新生成。');
      }
      for (const record of [...(project.production?.tests || []), ...(project.production?.issues || [])]) {
        if (record.feedback?.reviewStatus === 'pending') {
          record.feedback = interruptedFeedback(record.feedback, '上次 AI 复核随工作台关闭而中断。');
        }
      }
      return project;
    });
    let migrated = false;
    for (const project of projects) {
      if (buildIsWorking(project.buildRun)) {
        failBuildRun(project.buildRun, '工作台重启中断了这次制作，可以重新发起。');
        migrated = true;
      }
      if (projectTasks.interruptExecutions(project)) migrated = true;
      if (initializeWorkflowBaselines(project)) migrated = true;
      if (await projectDocuments.sync(project)) migrated = true;
    }
    if (migrated) await writeWorkspace({ ...saved, projects });
    return { connections, projects };
  } catch (error) {
    throw new Error('读取项目数据失败。请检查工作台数据目录。', { cause: error });
  }
}

async function writeWorkspace(value) {
  await mkdir(dataDir, { recursive: true });
  const tempPath = join(dataDir, `workspace-${randomUUID()}.tmp`);
  try {
    await writeFile(tempPath, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    await rename(tempPath, statePath);
  } finally {
    await rm(tempPath, { force: true }).catch(() => {});
  }
}

function updateState(change) {
  const mutation = pendingMutation.then(async () => {
    const next = structuredClone(state);
    const result = change(next);
    for (const project of next.projects) {
      initializeWorkflowBaselines(project);
      await projectDocuments.sync(project);
    }
    await writeWorkspace(next);
    state = next;
    return result;
  });
  pendingMutation = mutation.catch(() => {});
  return mutation;
}

function publicConnection({ id, type, name, model, modelImageInput }) {
  return { id, type, name, model, supportsChatImages: supportsChatImages({ type, model, modelImageInput }) };
}

function productionFeedbackRecord(project, { kind, id }) {
  const records = kind === 'test' ? project.production?.tests : project.production?.issues;
  return records?.find(record => record.id === id);
}

function interruptedFeedback(feedback, reviewNote) {
  return { ...feedback, reviewStatus: 'unavailable', reviewNote };
}

function repairIsRunning(repair) {
  return ['queued', 'running'].includes(repair?.status);
}

function repairTestRecord(project, testId) {
  const test = project.production?.tests?.find(record => record.id === testId);
  if (!test) throw new HttpError(404, '找不到这条测试记录。');
  return test;
}

function showRepairStep(repair, active) {
  repair.status = 'running';
  for (const [index, step] of repair.steps.entries()) {
    step.state = index < active ? 'done' : index === active ? 'active' : 'pending';
  }
}

function failTestRepair(repair, error) {
  const step = repair.steps.find(item => item.state === 'active' || item.state === 'pending');
  if (step) step.state = 'failed';
  repair.status = 'failed';
  repair.error = error;
}

async function runTestRepair(projectId, testId, job) {
  const updateRepair = change => updateState(next => {
    const project = getProject(next.projects, projectId);
    const test = repairTestRecord(project, testId);
    change(project, test);
    return project;
  });
  const { signal } = job.controller;
  try {
    await withProjectLock(projectId, async () => {
      const started = await updateRepair((_, test) => showRepairStep(test.repair, 0));
      findBuild(started, repairTestRecord(started, testId).repair.sourceBuildId);
      signal.throwIfAborted();
      await updateRepair((_, test) => showRepairStep(test.repair, 1));
      const source = findBuild(started, repairTestRecord(started, testId).repair.sourceBuildId);
      const inputs = await versionBuildInputs(started, source, job.connection);
      const candidate = await buildTestRepair(structuredClone(started), testId, job.connection, signal, inputs);
      signal.throwIfAborted();
      await updateRepair((_, test) => showRepairStep(test.repair, 2));
      await updateRepair((project, test) => {
        signal.throwIfAborted();
        const repair = commitTestRepair(project, test.id, candidate);
        for (const step of repair.steps) step.state = 'done';
        repair.steps[2].detail = `${candidate.label} 已就绪，${repair.checks.length} 项自动检查通过，等待人工复测。`;
        project.updatedAt = new Date().toISOString();
      });
    });
  } catch (error) {
    const detail = signal.aborted ? '修复使用的 AI 已断开，可重新选择后重试。'
      : error instanceof HttpError || error instanceof ProductionError ? error.message : '修复暂未完成，可按原记录重试。';
    await updateRepair((_, test) => failTestRepair(test.repair, detail));
  } finally {
    if (testRepairJobs.get(projectId) === job) testRepairJobs.delete(projectId);
  }
}

async function startTestRepair(projectId, body) {
  const project = getProject(state.projects, projectId);
  const test = repairTestRecord(project, body.testId);
  const running = testRepairJobs.get(projectId);
  if (test.repair?.status === 'ready' || running?.testId === test.id) return { project, repair: test.repair };
  if (running) throw new HttpError(409, '此项目已有修复候选在生成，可先查看进度。');
  const accepting = testRepairRequests.get(projectId);
  if (accepting?.testId === test.id) return accepting.response;
  if (accepting) throw new HttpError(409, '此项目已有修复请求正在提交。');
  const response = withProjectLock(projectId, async () => {
    const selected = state.connections.find(item => item.id === body.connectionId && item.type !== 'openai-image') || chatConnection(project);
    const connection = selected && { ...selected, apiKey: keys.get(selected.id) };
    const { saved, repair, started } = await updateState(next => {
      const saved = getProject(next.projects, projectId);
      const { test, started } = prepareTestRepair(saved, body.testId, connection);
      if (started) saved.updatedAt = new Date().toISOString();
      return { saved, repair: test.repair, started };
    });
    if (started) {
      const job = { testId: test.id, connection: repair.mode === 'arcade' ? null : connection, controller: new AbortController() };
      testRepairJobs.set(projectId, job);
      setImmediate(() => runTestRepair(projectId, test.id, job).catch(() => console.warn('修复进度未能保存。')));
    }
    return { project: saved, repair };
  });
  testRepairRequests.set(projectId, { testId: test.id, response });
  try {
    return await response;
  } finally {
    testRepairRequests.delete(projectId);
  }
}

function preserveCompletedFeedback(original, current, updated) {
  for (const kind of ['tests', 'issues']) {
    const inFlight = new Set((original?.[kind] || []).filter(record => record.feedback?.reviewStatus === 'pending').map(record => record.id));
    const existing = new Map((current?.[kind] || []).map(record => [record.id, record.feedback]));
    for (const record of updated[kind] || []) {
      const feedback = existing.get(record.id);
      if (inFlight.has(record.id) && record.feedback?.reviewStatus === 'pending' && feedback?.reviewStatus && feedback.reviewStatus !== 'pending') {
        record.feedback = feedback;
      }
    }
  }
}

function queueProductionFeedback(project, review, connection) {
  const record = productionFeedbackRecord(project, review);
  if (record?.feedback?.reviewStatus !== 'pending') return;
  const key = `${project.id}:${review.kind}:${review.id}`;
  const controller = new AbortController();
  if (productionReviewJobs.has(key)) return;
  productionReviewJobs.set(key, { controller, connectionId: connection?.id });

  void (async () => {
    let feedback;
    try {
      if (!connection || !state.connections.some(item => item.id === connection.id)) {
        throw new Error('AI 连接已移除。');
      }
      feedback = await reviewProductionFeedback(project, review, connection, controller.signal);
    } catch {
      feedback = interruptedFeedback(record.feedback, 'AI 暂未完成复核，可先按当前反馈继续。');
    }
    if (!feedback || feedback.reviewStatus === 'pending') {
      feedback = interruptedFeedback(record.feedback, 'AI 暂未完成复核，可先按当前反馈继续。');
    }
    if (controller.signal.aborted) feedback = interruptedFeedback(record.feedback, 'AI 连接已移除，已保留本次反馈。');
    await updateState(next => {
      const current = next.projects.find(item => item.id === project.id);
      const liveRecord = current && productionFeedbackRecord(current, review);
      if (liveRecord?.feedback?.reviewStatus === 'pending') liveRecord.feedback = feedback;
    });
  })().catch(() => {
    console.warn('AI 复核结果未能保存。');
  }).finally(() => productionReviewJobs.delete(key));
}

function usesApiKey(type) {
  return type === 'deepseek' || type === 'openai-image';
}

function chatConnection(project) {
  return state.connections.find(item => item.id === project.connectionId && item.type !== 'openai-image') ||
    state.connections.find(item => item.type !== 'openai-image');
}

function visualImageConnection(project) {
  const chat = chatConnection(project);
  if (!chat) return null;
  if (chat.type === 'codex') return chat;
  return state.connections.find(item => item.type === 'codex') ||
    state.connections.find(item => item.type === 'openai-image' && keys.has(item.id)) || null;
}

function visualFeedback(project) {
  return project.visualFeedback || { brief: '', uploads: [], comments: [] };
}

function visualImageId(option) {
  return option.imageUrl?.startsWith('/style-images/') ? null : option.imageId || option.id;
}

function visualOptions(project) {
  const run = project.visualStyleRun;
  return run?.hash === conceptFingerprint(project.concept) && run.options?.length
    ? run.options : seededVisualOptions(project);
}

function productionArtSource(project) {
  const option = matchProductionArt(project, visualOptions(project));
  if (!option) return undefined;
  const asset = option.imageUrl?.startsWith('/style-images/') && assets.get(option.imageUrl);
  const imageId = visualImageId(option);
  if (!asset && !/^[\w-]+$/.test(imageId || '')) return undefined;
  return { file: asset ? join(publicDir, asset[0]) : join(visualImagesDir, `${imageId}.png`),
    reference: { title: option.title, criteria: option.criteria || [],
      url: asset ? option.imageUrl : `/api/projects/${project.id}/visual-styles/image/${imageId}`,
      ...(imageId === 'a6576bcd-ca76-4e44-8734-daf974c5d6e4' && { layout: 'screenprint-ticket-v1' }) } };
}

function projectBuildPlan(project) {
  return buildPlan(project, productionArtSource(project)?.reference);
}

async function freezeProductionArt(project) {
  const source = productionArtSource(project);
  if (!source) return null;
  const bytes = await readFile(source.file).catch(error => {
    if (error.code === 'ENOENT') throw new HttpError(409, '美术参考图已变动，请刷新制作依据后重试。');
    throw error;
  });
  if (bytes.length > maxVisualUploadBytes || !hasImageSignature(bytes, 'image/png')) throw new HttpError(422, '这张美术参考图无法用于本次构建。');
  const digest = createHash('sha256').update(bytes).digest('hex');
  await mkdir(buildArtDir, { recursive: true });
  const destination = join(buildArtDir, `${digest}.png`);
  if (!await lstat(destination).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) {
    const temp = join(buildArtDir, `${randomUUID()}.tmp`);
    try {
      await writeFile(temp, bytes, { flag: 'wx' });
      await rename(temp, destination);
    } finally {
      await rm(temp, { force: true });
    }
  }
  return { ...source.reference, digest };
}

function activeVisualJob(id, hash) {
  const job = visualJobs.get(id);
  return job?.hash === hash && !job.controller.signal.aborted ? job : null;
}

function publicVisualStyles(project) {
  const hash = conceptFingerprint(project.concept);
  const run = project.visualStyleRun?.hash === hash ? project.visualStyleRun : null;
  const active = activeVisualJob(project.id, hash);
  const image = visualImageConnection(project);
  const canGenerate = Boolean(image);
  const options = visualOptions(project).map(option => {
    const { imageId, ...visible } = option;
    visible.imageUrl = option.imageUrl || `/api/projects/${project.id}/visual-styles/image/${visualImageId(option)}`;
    return visible;
  });
  const feedback = visualFeedback(project);
  const interrupted = run?.status === 'generating' && !active;
  return {
    status: active?.status || (interrupted ? 'failed' : run?.status) ||
      (options.length ? 'ready' : canGenerate ? 'queued' : 'needs-connection'),
    options,
    references: visualReferences(project),
    feedback: {
      ...feedback,
      maxUploads: maxVisualUploads,
      uploads: feedback.uploads.map(upload => ({
        ...upload, imageUrl: `/api/projects/${project.id}/visual-styles/references/${upload.id}`,
      })),
    },
    canGenerate,
    imageProvider: active?.imageProvider || (image ? { type: image.type, name: image.name } : null),
    ...(active?.progress ? { progress: active.progress } : {}),
    updatedAt: run?.updatedAt,
    error: interrupted ? '上次生成已中断，可以重新生成。' : active ? undefined : run?.error,
  };
}

function publicProject(project) {
  const { visualStyleRun, visualFeedback, conceptSelection, chatAttachments, documentRecords, latestLocalOperation, workflowBaselines,
    localWorkspace, localWorkspaceRevision, featureTasks, ...visible } = project;
  if (localWorkspace?.path) visible.localWorkspace = { path: localWorkspace.path };
  visible.openTaskCount = (featureTasks || []).filter(task => task.phase !== 'done').length;
  visible.workflowImpact = workflowImpact(project);
  visible.conceptMode = conceptModeFor(project);
  visible.stageRoles = Object.fromEntries(['concept', 'gameplay', 'art', 'type', 'engine', 'build', 'versions', 'tests', 'issues']
    .filter(stage => stage !== 'concept' || visible.conceptMode)
    .map(stage => [stage, stageRole(stage, stage === 'concept' ? { mode: visible.conceptMode } : undefined)]));
  const plan = projectBuildPlan(project);
  if (plan) visible.buildPlan = plan;
  if (conceptSelection) {
    const { messageId, directionId, title } = conceptSelection;
    visible.conceptSelection = { messageId, directionId, title, canUndo: canUndoConceptChoice(project) };
  }
  if (project.production) {
    const production = project.production;
    visible.production = { ...production,
      builds: (production.builds || []).map(build => ({ ...build, promotion: buildPromotionStatus(production, build) })),
      tests: (production.tests || []).map(test => {
        const repairPlan = testRepairPlan(project, test);
        return repairPlan && !test.repair ? { ...test, repairPlan } : test;
      }),
    };
  }
  if (project.step === 'done') visible.visualStyles = publicVisualStyles(project);
  if (project.step === 'done' && project.gameplay?.step === 'done') {
    if (supportsScratchProduction(project)) visible.productionHint = { engine: 'scratch2d' };
    else if (supportsFootballProduction(project)) visible.productionHint = { engine: 'webgl-football' };
  }
  return visible;
}

function activeVisualProject(id, hash) {
  return state.projects.find(item => item.id === id && item.step === 'done' && conceptFingerprint(item.concept) === hash);
}

async function saveVisualRun(id, hash, value) {
  const dropped = await updateState(next => {
    const project = next.projects.find(item => item.id === id);
    if (!project || project.step !== 'done' || conceptFingerprint(project.concept) !== hash) return null;
    const previous = project.visualStyleRun;
    project.visualStyleRun = {
      ...(previous?.hash === hash ? previous : {}),
      ...value, hash, updatedAt: new Date().toISOString(),
    };
    const liveIds = new Set(project.visualStyleRun.options?.map(visualImageId));
    return (previous?.options || []).map(visualImageId).filter(optionId => optionId && !liveIds.has(optionId));
  });
  if (dropped === null) return false;
  await Promise.all(dropped.filter(id => /^[a-f\d-]{36}$/i.test(id)).map(id =>
    rm(join(visualImagesDir, `${id}.png`), { force: true }).catch(() => {}),
  ));
  return true;
}

async function visualJobReferences(job) {
  const uploads = await Promise.all(job.feedback.uploads.map(async upload => ({
    name: upload.name,
    mime: upload.mime,
    bytes: await readFile(join(visualInputsDir, upload.id)),
  })));
  const option = job.selected;
  if (!option) return uploads;
  const seed = assets.get(option.imageUrl);
  const source = option.imageUrl?.startsWith('/style-images/') && seed
    ? join(publicDir, seed[0])
    : join(visualImagesDir, `${visualImageId(option)}.png`);
  return [{ name: '选中方向.png', mime: 'image/png', bytes: await readFile(source) }, ...uploads];
}

async function cleanDetachedVisualInputs(id, uploads) {
  const project = state.projects.find(item => item.id === id);
  const currentIds = new Set(project ? visualFeedback(project).uploads.map(upload => upload.id) : []);
  const queuedIds = new Set(visualJobs.get(id)?.feedback.uploads.map(upload => upload.id));
  const detached = uploads.filter(upload => /^[a-f\d-]{36}$/i.test(upload.id) &&
    !currentIds.has(upload.id) && !queuedIds.has(upload.id));
  await Promise.all(detached.map(upload => rm(join(visualInputsDir, upload.id), { force: true }).catch(() => {})));
}

async function executeVisualJob(id, job) {
  const { hash, controller } = job;
  const { signal } = controller;
  const written = [];
  let kept = false;
  try {
    const project = activeVisualProject(id, hash);
    if (!project || signal.aborted) return;
    const image = state.connections.find(item => item.id === job.connectionId);
    const chat = image?.type === 'codex' ? image : chatConnection(project);
    if (!image || !chat || (image.type === 'openai-image' && !keys.has(image.id))) {
      throw new Error('出图连接已不可用，请检查 AI 连接后重试。');
    }
    if (!await saveVisualRun(id, hash, { status: 'generating', error: undefined })) return;
    job.status = 'generating';
    job.progress = { step: 'planning', completed: 0, total: job.selected ? 1 : 3 };
    const options = await planVisualStyles({
      concept: project.concept, connection: { ...chat, apiKey: keys.get(chat.id) },
      gameplay: project.gameplay?.step === 'done' ? project.gameplay.draft : null,
      football: supportsFootballProduction(project), signal, feedback: job.feedback, selected: job.selected,
      documents: documentContext(project, ['design', 'art']),
    });
    if (!activeVisualProject(id, hash) || signal.aborted) return;
    await mkdir(visualImagesDir, { recursive: true });
    const references = await visualJobReferences(job);
    job.progress = { step: 'drawing', completed: 0, total: options.length };
    async function draw(option) {
      const { bytes, mime } = await renderVisualImage({ option, connection: image, apiKey: keys.get(image.id), signal, references });
      if (mime !== 'image/png' || !hasImageSignature(bytes, mime)) {
        throw new Error('出图服务没有返回可读取的 PNG 图片。');
      }
      const imageId = randomUUID();
      const path = join(visualImagesDir, `${imageId}.png`);
      await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
      written.push(path);
      const sameTitle = job.options.filter(item => item.title.toLowerCase() === option.title.toLowerCase());
      const optionId = job.selected?.id || (sameTitle.length === 1 ? sameTitle[0].id : imageId);
      return { id: optionId, imageId, title: option.title, summary: option.summary, rationale: option.rationale, draft: option.draft, criteria: option.criteria };
    }
    const results = await Promise.allSettled(options.map(option => draw(option).finally(() => {
      job.progress.completed += 1;
    })));
    if (signal.aborted) throw new Error('图像连接已移除。重新连接后可以再生成。');
    const ready = results.filter(item => item.status === 'fulfilled').map(item => item.value);
    if (!ready.length) throw new Error(results[0].reason?.message || '图像生成失败，可以重试。');
    const sameBoard = job.selected
      ? job.options.map(option => option.id === job.selected.id ? ready[0] : option)
      : ready;
    kept = await saveVisualRun(id, hash, {
      status: ready.length === options.length ? 'ready' : 'partial', options: sameBoard,
      error: ready.length === options.length ? undefined : `已生成 ${ready.length} / ${options.length} 个视觉方向。其余方向生成失败，可以重试。`,
    });
  } catch (error) {
    await saveVisualRun(id, hash, {
      status: 'failed',
      error: signal.aborted ? '图像连接已移除。重新连接后可以再生成。' : error.message || '图像生成失败，可以重试。',
    });
  } finally {
    if (!kept) await Promise.all(written.map(path => rm(path, { force: true }).catch(() => {})));
    if (visualJobs.get(id) === job) visualJobs.delete(id);
    await cleanDetachedVisualInputs(id, job.feedback.uploads);
  }
}

function queueVisualStyles(project, regenerate = false, selected = null, description) {
  if (project.step !== 'done') return;
  if (description === undefined && visualSubmissions.has(project.id)) return;
  const image = visualImageConnection(project);
  if (!image) return;
  const hash = conceptFingerprint(project.concept);
  const current = visualJobs.get(project.id);
  if (current?.hash === hash && !current.controller.signal.aborted) return;
  if (!regenerate && publicVisualStyles(project).status !== 'queued') return;
  if (current) current.controller.abort();
  const options = visualOptions(project);
  const feedback = { ...visualFeedback(project), previousOptions: options.map(({ id, title, summary }) => ({ id, title, summary })) };
  if (description !== undefined) {
    feedback.brief = selected ? '' : description;
    feedback.comments = selected ? [{ optionId: selected.id, title: selected.title, text: description }] : [];
  }
  const job = {
    status: 'queued', hash, connectionId: image.id, imageProvider: { type: image.type, name: image.name },
    controller: new AbortController(), options, feedback, selected,
  };
  visualJobs.set(project.id, job);
  visualQueue = visualQueue.then(() => executeVisualJob(project.id, job)).catch(() => {
    console.error('视觉方向未能保存。');
  });
  return true;
}

function queueEligibleVisualStyles() {
  for (const project of state.projects) queueVisualStyles(project);
}

function getVisualProject(projects, id) {
  const project = getProject(projects, id);
  if (project.step !== 'done') throw new HttpError(409, '请先确认概念，之后就可以整理视觉方向。');
  return project;
}

async function saveVisualFeedback(id, body) {
  if (Object.hasOwn(body, 'brief') && typeof body.brief !== 'string') {
    throw new HttpError(400, '请填写整组方向的文字要求。');
  }
  const givesComment = Object.hasOwn(body, 'optionId') || Object.hasOwn(body, 'comment');
  if (givesComment && (typeof body.optionId !== 'string' || typeof body.comment !== 'string')) {
    throw new HttpError(400, '请先选中方向并填写点评。');
  }
  if (!givesComment && !Object.hasOwn(body, 'brief')) throw new HttpError(400, '没有可保存的反馈。');
  return updateState(next => {
    const project = getVisualProject(next.projects, id);
    const feedback = visualFeedback(project);
    const brief = Object.hasOwn(body, 'brief') ? text(body.brief, 2400) : feedback.brief;
    let { comments } = feedback;
    if (givesComment) {
      const option = visualOptions(project).find(item => item.id === body.optionId);
      if (!option) throw new HttpError(404, '这个方向已更新，请重新选择要点评的图。');
      comments = comments.filter(comment => comment.optionId !== option.id);
      const message = text(body.comment, 1800);
      if (message) comments.push({ optionId: option.id, title: option.title, text: message });
    }
    project.visualFeedback = { ...feedback, brief, comments };
    return project;
  });
}

async function submitVisualStyles(id, body) {
  const project = getVisualProject(state.projects, id);
  if (body.mode !== undefined && !['all', 'single'].includes(body.mode)) {
    throw new HttpError(400, '请选择重做一个方向或重做整组。');
  }
  const options = visualOptions(project);
  const selected = body.mode === 'single' ? options.find(option => option.id === body.optionId) : null;
  if (body.mode === 'single' && !selected) throw new HttpError(404, '这个方向已更新，请重新选择。');
  if (!visualImageConnection(project)) {
    throw new HttpError(409, '请连接 Codex CLI，或连接对话 AI 和 OpenAI 图像 API。');
  }
  if (!Object.hasOwn(body, 'brief') && !Object.hasOwn(body, 'comment')) {
    queueVisualStyles(project, body.regenerate === true, selected);
    return project;
  }

  const field = selected ? 'comment' : 'brief';
  if (typeof body[field] !== 'string' || Object.hasOwn(body, selected ? 'brief' : 'comment')) {
    throw new HttpError(400, '请填写本次生成要使用的描述。');
  }
  const description = text(body[field], selected ? 1800 : 2400);
  if (!description && (selected || options.length)) {
    throw new HttpError(400, '请描述你希望看到的新画面。');
  }
  if (visualSubmissions.has(id) || activeVisualJob(id, conceptFingerprint(project.concept))) {
    throw new HttpError(409, '本项目正在出图，请等当前生成结束后再试。');
  }

  visualSubmissions.add(id);
  try {
    const feedback = selected ? { optionId: selected.id, comment: description } : { brief: description };
    const updated = await saveVisualFeedback(id, feedback);
    if (!queueVisualStyles(updated, true, selected, description)) {
      throw new HttpError(409, '暂时无法提交出图请求，请检查图像服务或稍后重试。');
    }
    return updated;
  } finally {
    visualSubmissions.delete(id);
  }
}

async function saveVisualUpload(id, fileName, req) {
  const current = getVisualProject(state.projects, id);
  if (visualFeedback(current).uploads.length >= maxVisualUploads) {
    throw new HttpError(409, `本项目可添加 ${maxVisualUploads} 张参考图。可以移除一张再上传。`);
  }
  const mime = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (!visualMimeTypes.has(mime)) throw new HttpError(415, '请选择 PNG、JPG 或 WebP 图片。');
  const chunks = [];
  let size = 0;
  if (Number(req.headers['content-length']) > maxVisualUploadBytes) throw new HttpError(413, '单张参考图须在 10 MB 以内。');
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxVisualUploadBytes) throw new HttpError(413, '单张参考图须在 10 MB 以内。');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, size);
  if (!hasImageSignature(bytes, mime)) throw new HttpError(400, '图片内容与格式不匹配，请重新导出后上传。');
  const name = text(fileName?.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, ''), 120) || '参考图';
  const upload = { id: randomUUID(), name, mime, size };
  await mkdir(visualInputsDir, { recursive: true });
  const path = join(visualInputsDir, upload.id);
  await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
  try {
    return await updateState(next => {
      const project = getVisualProject(next.projects, id);
      const feedback = visualFeedback(project);
      if (feedback.uploads.length >= maxVisualUploads) {
        throw new HttpError(409, `本项目可添加 ${maxVisualUploads} 张参考图。可以移除一张再上传。`);
      }
      project.visualFeedback = { ...feedback, uploads: [...feedback.uploads, upload] };
      return project;
    });
  } catch (error) {
    await rm(path, { force: true }).catch(() => {});
    throw error;
  }
}

async function removeVisualUpload(id, refId) {
  let removed;
  const project = await updateState(next => {
    const current = getVisualProject(next.projects, id);
    const feedback = visualFeedback(current);
    removed = feedback.uploads.find(upload => upload.id === refId);
    if (!removed) throw new HttpError(404, '找不到这张参考图。');
    current.visualFeedback = { ...feedback, uploads: feedback.uploads.filter(upload => upload.id !== refId) };
    return current;
  });
  await cleanDetachedVisualInputs(id, [removed]);
  return project;
}

async function saveChatImage(projectId, fileName, req) {
  getProject(state.projects, projectId);
  const { bytes, record } = await readChatImage(req, fileName);
  const path = chatImagePath(chatImagesDir, record);
  await mkdir(chatImagesDir, { recursive: true });
  await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
  let expired = [];
  try {
    await updateState(next => {
      const project = getProject(next.projects, projectId);
      const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const entries = project.chatAttachments || [];
      expired = entries.filter(item => !item.used && !chatImageLeases.has(item.id) && Date.parse(item.createdAt) < cutoff);
      const pending = entries.filter(item => !item.used && !expired.includes(item));
      if (pending.length >= 48) throw new HttpError(409, '未发送的图片过多，请先发送或移除几张。');
      project.chatAttachments = [...entries.filter(item => !expired.includes(item)), record];
    });
  } catch (error) {
    await rm(path, { force: true }).catch(() => {});
    throw error;
  }
  for (const entry of expired) await rm(chatImagePath(chatImagesDir, entry), { force: true }).catch(() => {});
  return chatImagePreview(projectId, record);
}

async function removeChatImage(projectId, id) {
  const record = await updateState(next => {
    const project = getProject(next.projects, projectId);
    const image = chatImageRecord(project, id);
    if (image.used || chatImageLeases.has(id)) throw new HttpError(409, '这张图片已发送或正在使用。');
    project.chatAttachments = project.chatAttachments.filter(item => item.id !== id);
    return image;
  });
  await rm(chatImagePath(chatImagesDir, record), { force: true }).catch(() => {});
}

async function withChatImages(projectId, body, send) {
  const project = getProject(state.projects, projectId);
  const records = resolveChatImageRecords(project, body.attachments);
  if (!records.length) return send([]);
  const connection = getConnection(body.connectionId);
  if (!supportsChatImages(connection)) {
    throw new HttpError(409, '当前 AI 模型无法读取图片。请选择 Codex CLI 或支持图片的 DeepSeek Flash。');
  }
  for (const { id } of records) chatImageLeases.set(id, (chatImageLeases.get(id) || 0) + 1);
  try {
    const images = await Promise.all(records.map(async (record) => {
      const path = chatImagePath(chatImagesDir, record);
      const file = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (!file?.isFile() || file.size !== record.size) throw new HttpError(404, '有图片无法读取，请重新上传后发送。');
      return { ...chatImagePreview(projectId, record), path };
    }));
    return await send(images);
  } finally {
    for (const { id } of records) {
      const count = chatImageLeases.get(id) - 1;
      if (count) chatImageLeases.set(id, count);
      else chatImageLeases.delete(id);
    }
  }
}

function markChatImagesUsed(project, messages) {
  for (const message of messages) {
    for (const preview of message.attachments || []) chatImageRecord(project, preview.id).used = true;
  }
}

function text(value, limit) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, limit).join('') : '';
}

function list(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(item => text(item, 300)).filter(Boolean))].slice(0, 12);
}

function normalizeConcept(value) {
  const validation = text(value?.validation, 600);
  return {
    summary: text(value?.summary, 600),
    moment: text(value?.moment, 600),
    scope: text(value?.scope, 600),
    confirmed: list(value?.confirmed),
    openQuestions: list(value?.openQuestions),
    ...(validation && { validation }),
  };
}

function isCompleteConcept(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const hasTextFields = ['summary', 'moment', 'scope'].every(key => typeof value[key] === 'string');
  const hasLists = ['confirmed', 'openQuestions'].every(key =>
    Array.isArray(value[key]) && value[key].every(entry => typeof entry === 'string'),
  );
  return hasTextFields && hasLists && (value.validation === undefined || typeof value.validation === 'string');
}

function conceptReview(value) {
  if (!Array.isArray(value)) return [];
  const statuses = ['strength', 'risk', 'question', 'fit'];
  return value.slice(0, 8).map(item => ({
    topic: text(item?.topic, 48), status: item?.status, finding: text(item?.finding, 350), next: text(item?.next, 320),
  })).filter(item => item.topic && item.finding && statuses.includes(item.status)).slice(0, 5);
}

const conceptDesignSources = [
  { title: 'MDA 原论文 · 规则、行为与体验', url: 'https://users.cs.northwestern.edu/~hunicke/pubs/MDA.pdf' },
  { title: 'MIT CMS.608 · 有意义的决策', url: 'https://ocw.mit.edu/courses/cms-608-game-design-spring-2014/resources/ses02_1/' },
  { title: 'MIT CMS.301 · 原型迭代与 A/B 试玩', url: 'https://ocw.mit.edu/courses/cms-301-introduction-to-game-design-methods-spring-2016/51c8e0a79962c8957bcd32eb9d0619b2_MITCMS_301S16_Assigment7.pdf' },
];

function completeConceptResearch(research, value) {
  if (!research) return null;
  const criteria = (Array.isArray(value) ? value : []).slice(0, 5).map(item => ({
    label: text(item?.label, 60), judgment: text(item?.judgment, 360), test: text(item?.test, 320),
  })).filter(item => item.label && item.judgment && item.test).slice(0, 3);
  return { ...research, criteria, ...(criteria.length && { methodSources: conceptDesignSources }) };
}

function conceptDirections(value) {
  if (!Array.isArray(value)) return [];
  const titles = new Set();
  const directions = [];
  for (const item of value.slice(0, 8)) {
    const title = text(item?.title, 48);
    const experience = text(item?.experience, 320);
    const impact = text(item?.impact, 320);
    const changes = Object.fromEntries(conceptDirectionFields.map(field => [field, text(item?.changes?.[field], 600)])
      .filter(([, result]) => result));
    if (!title || !experience || !impact || !Object.keys(changes).length || titles.has(title)) continue;
    titles.add(title);
    directions.push({ id: randomUUID(), title, experience, impact, changes });
    if (directions.length === 3) break;
  }
  return directions;
}

function normalizeQuickReply(value) {
  const question = text(value?.question, 160);
  if (!question || !Array.isArray(value?.options)) return null;
  const options = new Map();
  for (const item of value.options.slice(0, 8)) {
    const label = text(item?.label, 48);
    const key = label.toLocaleLowerCase();
    if (!label || options.has(key)) continue;
    const description = text(item?.description, 160);
    options.set(key, { id: randomUUID(), label, ...(description && { description }) });
    if (options.size === 4) break;
  }
  return options.size >= 2 ? { question, options: [...options.values()] } : null;
}

function conceptStep(concept) {
  if (!concept.summary) return 'idea';
  if (!concept.moment) return 'experience';
  if (!concept.scope) return 'scope';
  return 'review';
}

function ensureGameplay(project) {
  project.gameplay ??= { step: 'loop', messages: [], draft: structuredClone(emptyGameplayDraft) };
  return project.gameplay;
}

function normalizeGameplayDraft(value, previousQuestions = []) {
  const fields = Object.fromEntries(gameplayFields.map(key => [key, text(value?.[key], 1000)]));
  return { ...fields, openQuestions: list(value?.openQuestions ?? previousQuestions) };
}

function isGameplayDraft(value) {
  if (!gameplayFields.every(key => typeof value?.[key] === 'string')) return false;
  const questions = value.openQuestions;
  return questions === undefined || (Array.isArray(questions) && questions.every(item => typeof item === 'string'));
}

function gameplayStep(draft) {
  if (!draft.loop) return 'loop';
  if (!draft.controls) return 'controls';
  if (!draft.winCondition || !draft.loseCondition) return 'conditions';
  return 'review';
}

function normalizeArtDraft(value) {
  return {
    style: text(value?.style, 120),
    scene: text(value?.scene, 1000),
    highlight: text(value?.highlight, 1000),
    palette: Array.isArray(value?.palette) ? value.palette.map(color => text(color, 32)).filter(Boolean).slice(0, 12) : [],
    notes: text(value?.notes, 1200),
    openQuestions: list(value?.openQuestions),
  };
}

function isArtDraft(value) {
  return artTextFields.every(key => typeof value?.[key] === 'string') &&
    ['palette', 'openQuestions'].every(key => Array.isArray(value[key]) && value[key].every(item => typeof item === 'string'));
}

function artStep(draft) {
  if (!draft.style) return 'style';
  if (!draft.scene) return 'scene';
  if (!draft.highlight) return 'highlight';
  return 'review';
}

function rememberDraftFeedback(project, phase, action, previous, draft) {
  const { name, fields, required, destination, handoff } = draftFeedbackStages[phase];
  const changes = Object.keys(fields).filter(key => JSON.stringify(previous?.[key]) !== JSON.stringify(draft[key]));
  if (action === 'conversation' && !changes.length) return;
  const confirmed = action === 'confirm';
  const selected = confirmed ? [...new Set([...required, ...(phase === 'concept' && draft.validation ? ['validation'] : []), ...changes])] : changes;
  const missing = required.filter(key => key === 'palette'
    ? !Array.isArray(draft.palette) || draft.palette.length < 3 || draft.palette.length > 7 || draft.palette.some(color => !/^#[\da-f]{6}$/i.test(color))
    : !draft[key]);
  const pending = draft.openQuestions?.length || 0;
  const guidance = confirmed ? handoff : missing.length
    ? `还需核对${missing.map(key => fields[key]).join('、')}，补齐后可以确认。`
    : pending ? `必填项齐全。还有 ${pending} 项待核对，可以接着讨论。` : '必填项齐全，可以核对后确认。';
  project.draftFeedback ??= {};
  project.draftFeedback[phase] = {
    action,
    title: confirmed ? `${name}已确认` : action === 'conversation' ? `对话更新了 ${changes.length} 项${name}决定` : `${name}稿已核对`,
    guidance,
    entries: selected.map(key => ({ label: fields[key], previous: previous?.[key], value: draft[key] })),
    ...(confirmed ? { destination } : {}),
  };
}

function ensureArtReview(project) {
  const confirmed = project.production?.art;
  project.artReview ??= { step: confirmed ? 'done' : 'style', messages: [], draft: normalizeArtDraft(confirmed) };
  return project.artReview;
}

function conceptFingerprint(concept) {
  return createHash('sha256').update(JSON.stringify(concept)).digest('hex');
}

function requireCurrentDraft(project, baseUpdatedAt, phase) {
  if (baseUpdatedAt !== undefined && project.updatedAt !== baseUpdatedAt) {
    throw new HttpError(409, `这份${phase}稿已在其他窗口更新。请先复制本次修改，再刷新核对。`);
  }
}

function getProject(projects, id) {
  const project = projects.find(item => item.id === id);
  if (!project) throw new HttpError(404, '找不到这个项目。');
  return project;
}

function getGameplay(project) {
  if (project.step !== 'done') throw new HttpError(409, '请先确认概念稿。');
  return project.gameplay;
}

function getArtReview(project) {
  if (project.step !== 'done' || project.gameplay?.step !== 'done' || staleWorkflowStages(project).gameplay) {
    throw new HttpError(409, '请先确认概念和玩法稿。');
  }
  return project.artReview;
}

function requireConnection() {
  if (!state.connections.some(item => item.type !== 'openai-image')) throw new HttpError(409, '请先连接至少一个可用于对话的 AI。');
}

function getConnection(id) {
  const connection = state.connections.find(item => item.id === id && item.type !== 'openai-image');
  if (!connection) throw new HttpError(409, '当前 AI 已断开，请重新选择。');
  return connection;
}

async function connectionModelCatalog(connection, signal, refresh = false) {
  const previous = modelCatalogs.get(connection.id);
  if (!refresh && previous && previous.expires > Date.now()) return previous.catalog;
  if (refresh) modelCatalogs.delete(connection.id);
  const catalog = await listConnectionModels({ ...connection, apiKey: keys.get(connection.id) }, { signal, resolveCodexExecutable: findCodex });
  signal?.throwIfAborted();
  if (!state.connections.some(item => item.id === connection.id)) throw new HttpError(409, '此 AI 连接已断开。');
  modelCatalogs.set(connection.id, { catalog, expires: Date.now() + 60_000 });
  return catalog;
}

async function changeConnectionModel(id, body, signal) {
  if (typeof body.model !== 'string' || body.model.length > 100 || (body.custom !== undefined && typeof body.custom !== 'boolean')) {
    throw new HttpError(400, '请选择一个模型或恢复默认模型。');
  }
  const model = body.model.trim();
  if (model && !/^\w[\w./:-]*$/.test(model)) throw new HttpError(400, '请输入有效的模型 ID。');
  if (modelSaves.has(id)) throw new HttpError(409, '这个连接正在保存模型，请稍后重试。');
  modelSaves.add(id);
  try {
    const connection = getConnection(id);
    let known;
    if (model && !body.custom) {
      const catalog = await connectionModelCatalog(connection, signal);
      known = catalog.models.find(item => item.id === model);
      if (!known) throw new HttpError(409, '模型列表中暂时没有这个模型。请刷新或验证手动输入的模型 ID。');
    } else if (model && body.custom && model !== connection.model) {
      try { await verifyConnection({ ...connection, model, apiKey: keys.get(id) }, { signal }); }
      catch (error) { throw new HttpError(502, error.message); }
    }
    signal.throwIfAborted();
    return await updateState(next => {
      const saved = next.connections.find(item => item.id === id && item.type !== 'openai-image');
      if (!saved) throw new HttpError(409, '此 AI 连接已断开。');
      if (saved.model !== model) delete saved.modelImageInput;
      saved.model = model;
      if (typeof known?.supportsImages === 'boolean') saved.modelImageInput = known.supportsImages;
      return publicConnection(saved);
    });
  } finally {
    modelSaves.delete(id);
  }
}

function userMessageFrom(body, history, mode, images = []) {
  const supplement = text(body.text, 6001);
  if (Array.from(supplement).length > 6000) throw new HttpError(400, '一条消息最多 6000 字，请分段发送。');
  const attachments = images.map(({ path, ...preview }) => preview);
  const message = { role: 'user', ...(attachments.length && { attachments }) };
  if (body.quickAnswer === undefined) {
    if (!supplement && !attachments.length) throw new HttpError(400, '先输入要聊的内容，或添加一张图片。');
    return { ...message, text: supplement || '请结合项目看图，说明最值得关注的地方。', ...(!supplement && { imageOnly: true }) };
  }

  const { messageId, optionId } = body.quickAnswer ?? {};
  if (typeof messageId !== 'string' || !messageId || typeof optionId !== 'string' || !optionId) {
    throw new HttpError(400, '选择的答案不完整，请重新点选。');
  }
  const previous = history.at(-1);
  const question = previous?.quickReply;
  const option = question?.options?.find(item => item.id === optionId);
  if (previous?.role !== 'assistant' || previous.id !== messageId || (mode && previous.conceptMode !== mode) || !option) {
    throw new HttpError(409, '这个追问已经更新，请核对最新回复后再发送。');
  }
  const answer = [
    `「${question.question}」`,
    `我的选择：${option.label}${option.description ? `（${option.description}）` : ''}`,
    ...(supplement ? [`我的补充：${supplement}`] : []),
  ].join('\n');
  return { ...message, text: answer, quickAnswer: { messageId, optionId } };
}

function resolveDirectionDiscussion(body, history, mode) {
  if (body.directionDiscussion === undefined) return null;
  if (body.quickAnswer !== undefined) throw new HttpError(400, '请单独发送方向反馈或快捷回答。');
  const { messageId, directionId } = body.directionDiscussion ?? {};
  if (typeof messageId !== 'string' || !messageId || typeof directionId !== 'string' || !directionId) {
    throw new HttpError(400, '请选择要讨论的概念方向。');
  }
  const source = history.find(message => message.role === 'assistant' && message.id === messageId);
  const direction = source?.directions?.find(item => item.id === directionId);
  if (!direction || source.conceptMode !== mode) {
    throw new HttpError(409, '请从当前对话角色选择要讨论的方向。');
  }
  return { direction, source, reference: { messageId, directionId, title: direction.title } };
}

function conceptMessageForAI(message) {
  if (message.role !== 'user' || !message.directionDiscussion) return message;
  const { title, experience } = message.directionDiscussion;
  return { ...message, text: [`我想讨论方向「${title}」。`, `原方向：${experience}`, `我的反馈：${message.text}`].join('\n') };
}

function saveDialogue(project, history, messages, connection, reply, { quickReply, ...details } = {}) {
  markChatImagesUsed(project, messages);
  const source = [connection.name, connection.model].filter(Boolean).join(' · ');
  const choices = normalizeQuickReply(quickReply);
  history.push(...messages, { role: 'assistant', id: randomUUID(), text: reply, source, ...details,
    ...(choices && { quickReply: choices }),
  });
  project.connectionId = state.connections.some(item => item.id === connection.id) ? connection.id : null;
  project.updatedAt = new Date().toISOString();
}

async function withProjectLock(id, task, locks = projectLocks) {
  if (locks.has(id)) throw new HttpError(409, locks === localWorkspaceLocks ? '本地目录已有操作正在处理，请稍后再试。'
    : locks === featureTaskLocks ? '这个任务正在处理，请等待本次结果。' : '这轮对话还在进行，请稍后再试。');
  locks.add(id);
  try {
    return await task();
  } finally {
    locks.delete(id);
    if (locks === projectLocks) {
      const waiters = projectCommitWaiters.get(id);
      projectCommitWaiters.delete(id);
      for (const resume of waiters || []) resume();
    }
  }
}

async function withProjectCommit(id, task) {
  while (projectLocks.has(id)) {
    await new Promise(resolve => {
      const waiters = projectCommitWaiters.get(id) || [];
      waiters.push(resolve);
      projectCommitWaiters.set(id, waiters);
    });
  }
  return withProjectLock(id, task);
}

async function lockedBuildDocuments(project, revisions, { historical = false } = {}) {
  const { documents } = projectDocuments.get(project);
  const entries = await Promise.all(Object.entries(revisions || {}).map(async ([kind, revisionId]) => {
    const doc = documents.find(document => document.kind === kind);
    const revision = doc?.history.find(item => item.id === revisionId);
    if (!revision) {
      if (historical) return null;
      throw new HttpError(409, '制作使用的文档修订找不到了，请先核对构建依据。');
    }
    const artifact = await projectDocuments.download(project, kind, revisionId).catch(error => {
      if (historical && error.status === 404) return null;
      throw error;
    });
    if (!artifact) return null;
    const current = doc.revision?.id === revisionId;
    const confirmedAtRevision = Boolean(revision.approvedAt);
    return [kind, { title: doc.title, revisionId, revisionNumber: revision.number,
      status: current ? doc.status : confirmedAtRevision ? 'confirmed' : 'historical',
      approvedRevisionId: confirmedAtRevision ? revisionId : current ? doc.approvedRevisionId : null, markdown: artifact.markdown }];
  }));
  return Object.fromEntries(entries.filter(Boolean));
}

function frozenReferenceImages(reference, connection) {
  if (!connection || !supportsChatImages(connection) || !/^[a-f0-9]{64}$/.test(reference?.digest || '')) return [];
  return [{ path: join(buildArtDir, `${reference.digest}.png`), mime: 'image/png', name: `已确认美术方向 · ${reference.title}` }];
}

async function versionBuildInputs(project, base, connection) {
  if (!base) return {};
  const artReference = base.artReference || null;
  const referenceImages = [];
  for (const image of frozenReferenceImages(artReference, connection)) {
    const file = await lstat(image.path).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (file?.isFile()) referenceImages.push(image);
  }
  return { handoffDocuments: await lockedBuildDocuments(project, base.design?.documentRevisionIds, { historical: true }), artReference, referenceImages };
}

async function runProductionBuild(id, job) {
  const { signal } = job.controller;
  const patchRun = change => updateState(next => {
    const project = getProject(next.projects, id);
    if (project.buildRun?.id !== job.id) throw new HttpError(409, '制作记录已更新，请使用新的构建。');
    change(project.buildRun);
    return project;
  });
  const onProgress = event => patchRun(run => advanceBuildRun(run, event));
  try {
    return await withProjectCommit(id, async () => {
      const original = getProject(state.projects, id);
      const plan = projectBuildPlan(original);
      if (!plan || productionInputFingerprint(original, plan) !== job.fingerprint) {
        throw new HttpError(409, '排队期间制作依据已更新，请先核对稿件和版本后重试。');
      }
      signal.throwIfAborted();
      await onProgress({ stage: 'spec', detail: '正在读取已确认的玩法、美术和锁定的关键文档。' });
      const handoffDocuments = await lockedBuildDocuments(original, plan.context.documents);
      const reference = await freezeProductionArt(original);
      const referenceImages = frozenReferenceImages(reference, job.connection);
      await patchRun(run => {
        run.source.documents = Object.fromEntries(Object.entries(handoffDocuments).map(([kind, item]) => [kind, item.revisionId]));
        run.steps[0].detail = `已读取 ${Object.keys(handoffDocuments).length} 份锁定修订${reference ? '及对应的美术参考图' : ''}。`;
      });
      await onProgress({ stage: 'match', detail: plan.capability || '正在核对已确认要求与运行引擎。' });
      if (!plan.compatible) throw new HttpError(422, plan.explanation || '现有引擎无法覆盖稿件的核心要求，请在技术阶段调整制作方式。');
      const outcome = await executeProductionAction(structuredClone(original), 'build', job.body, job.connection, signal, {
        onProgress, artReference: reference, handoffDocuments, referenceImages,
      });
      signal.throwIfAborted();
      const previousIds = new Set(original.production.builds.map(build => build.id));
      const candidate = outcome.project.production.builds.find(build => !previousIds.has(build.id));
      if (!candidate || candidate.engine !== plan.engine) throw new HttpError(422, '构建产物未使用已经核对的引擎，制作已停止。');
      const artReference = reference && { ...reference, url: `/api/projects/${id}/builds/${candidate.id}/art-reference` };
      candidate.productionTrace = { ...candidate.productionTrace,
        runId: job.id, source: { buildId: candidate.sourceId, documents: plan.context.documents, artReference },
        requirements: plan.requirements, visualChecks: plan.visualChecks,
      };
      if (artReference) candidate.artReference = artReference;
      const saved = await updateState(next => {
        signal.throwIfAborted();
        const current = getProject(next.projects, id);
        if (current.buildRun?.id !== job.id || productionInputFingerprint(current, projectBuildPlan(current)) !== job.fingerprint) {
          throw new HttpError(409, '制作期间上游稿件已变化，请核对后重新构建。');
        }
        preserveCompletedFeedback(original.production, current.production, outcome.project.production);
        current.production = outcome.project.production;
        if (job.connection && next.connections.some(connection => connection.id === job.connection.id)) current.connectionId = job.connection.id;
        completeBuildRun(current.buildRun, candidate);
        current.buildRun.feedback = outcome.feedback;
        current.updatedAt = new Date().toISOString();
        return current;
      });
      return { project: saved, run: saved.buildRun, feedback: outcome.feedback };
    });
  } catch (error) {
    if (!error.status && !signal.aborted) console.error('制作构建失败。', error.code || error.name);
    const detail = signal.aborted ? '制作所用 AI 已断开，可以重新连接后重试。'
      : error.status ? error.message : '这次制作暂未完成，可以在核对输入后重试。';
    const status = signal.aborted ? 408 : error.status || 500;
    const project = await patchRun(run => failBuildRun(run, detail, status === 422));
    return { project, run: project.buildRun, status };
  } finally {
    if (productionBuildJobs.get(id) === job) productionBuildJobs.delete(id);
  }
}

async function startProductionBuild(id, body) {
  const running = productionBuildJobs.get(id);
  if (running) return running;
  return withProjectLock(id, async () => {
    const project = getProject(state.projects, id);
    requireStage(project, 'build');
    if (testRepairJobs.has(id)) throw new HttpError(409, '此项目已有修复候选正在生成。');
    const plan = projectBuildPlan(project);
    if (!plan) throw new HttpError(409, '请先确认玩法、美术和引擎，完成制作依据。');
    const selected = plan.compatible && plan.engine !== 'scratch2d' ? getConnection(body.connectionId) : null;
    const request = text(body.request, 1500);
    const run = beginBuildRun(project, plan, request);
    await updateState(next => { getProject(next.projects, id).buildRun = run; });
    const job = { id: run.id, body: { request }, fingerprint: productionInputFingerprint(project, plan),
      connection: selected && { ...selected, apiKey: keys.get(selected.id) }, controller: new AbortController() };
    productionBuildJobs.set(id, job);
    job.result = new Promise(resolve => setImmediate(resolve)).then(() => runProductionBuild(id, job));
    job.result.catch(error => console.error('制作记录暂未保存。', error.code || error.name));
    return job;
  });
}

const featureTaskKey = (projectId, taskId) => `${projectId}:${taskId}`;

async function runFeatureBuild(projectId, taskId, job) {
  const key = featureTaskKey(projectId, taskId);
  const { controller, connection, executionId } = job;
  try {
    const project = getProject(state.projects, projectId);
    const task = projectTasks.get(project, taskId);
    const base = task.baseBuildId && findBuild(project, task.baseBuildId);
    const inputs = await versionBuildInputs(project, base, connection);
    const draft = await buildFeatureTask(project, task, connection, controller.signal, inputs);
    controller.signal.throwIfAborted();
    await withProjectCommit(projectId, () => updateState(next => {
      const current = getProject(next.projects, projectId);
      const activeTask = projectTasks.get(current, taskId);
      if (activeTask.execution?.id !== executionId || activeTask.execution.status !== 'running') return;
      controller.signal.throwIfAborted();
      const build = commitFeatureTaskBuild(current, activeTask, draft);
      projectTasks.finishExecution(current, taskId, { executionId, buildId: build.id });
      current.updatedAt = new Date().toISOString();
    }));
  } catch (error) {
    await updateState(next => {
      const current = getProject(next.projects, projectId);
      projectTasks.failExecution(current, taskId, { executionId, error: controller.signal.aborted ? 'AI 连接已断开，请重新选择后执行。' : error.message });
    });
  } finally {
    if (featureBuildJobs.get(key) === job) featureBuildJobs.delete(key);
  }
}

function withLocalFolderLock(project, task) {
  const path = localLayout.rootFor(project);
  return withProjectLock(`folder:${process.platform === 'win32' ? path.toLowerCase() : path}`, task, localWorkspaceLocks);
}

function gameplayInstructions(project, draft, kickoff) {
  const context = {
    confirmedConcept: project.concept,
    recentConceptMessages: project.messages.slice(-12).map(({ role, text }) => ({ role, text })),
    gameplayDraft: draft,
    documents: documentContext(project, ['design']),
  };
  const nextQuestion = kickoff
    ? '这是玩法阶段的第一轮。从已确认概念中引用一个具体瞬间或约束，问一个能定下玩家反复做什么的问题。'
    : '先回应创作者刚说的话，再从还会影响体验的玩法分歧中挑一个追问。玩法已经清楚时，邀请创作者核对玩法稿。';
  return `${stageRoleInstructions('gameplay')}

本轮是玩法对话。请用中文提交文字方案。

${nextQuestion}
对刚提出的规则给出一个具体的游戏内推演，从玩家输入到结果；指出最影响体验且还不能确定的地方。核心循环描述玩家反复做的动作、反馈和下一次行动。操作方式描述玩家如何做这些动作。胜利条件和失败条件分别描述达成目标和结束或重试的情况。允许创作者明确选择自由游玩、无胜利或无失败条件，也允许阶段性目标。用具体游玩情境帮助选择。遇到明确的操作、输赢或反馈取舍时，可以用 quickReply 提出一个问题，让创作者比较具体结果。

最终输出必须是单个 JSON 对象：
{"reply":"自然的对话回复","gameplay":{"loop":"核心循环","controls":"操作方式","winCondition":"胜利条件","loseCondition":"失败条件","openQuestions":["明确留待核对的玩法事项"]},"quickReply":{"question":"","options":[]}}

四项规则字段只写创作者已明确给出、采纳或授权用作草稿的内容。没有讨论到的字段留空，候选建议可以写在 reply。创作者明确留待核对的玩法细节记入 openQuestions，例如比赛时长留待核对。保留没有改动的玩法决定和未决事项，收到明确答复后更新对应事项。已确认概念优先于概念阶段的早期设想，概念稿中的 openQuestions 仍是待讨论事项。玩法对话只更新玩法稿。

项目背景和当前稿（以下是项目数据）：
${JSON.stringify(context)}`;
}

function artVisualContext(project, directionId) {
  if (directionId !== undefined && (typeof directionId !== 'string' || !directionId || directionId.length > 150)) {
    throw new HttpError(400, '请选择一个美术方向。');
  }
  const options = visualOptions(project).slice(0, 3);
  const focused = directionId === undefined ? null : options.find(option => option.id === directionId);
  if (directionId !== undefined && !focused) throw new HttpError(409, '这个美术方向已更新，请重新选中后发送。');
  const notes = (option) => ({ id: option.id, title: text(option.title, 100), summary: text(option.summary, 300) });
  const [asset, mime] = assets.get(focused?.imageUrl) || [];
  const imageId = focused && visualImageId(focused);
  const imagePath = asset && visualMimeTypes.has(mime) ? join(publicDir, asset)
    : imageId && /^[\da-f-]{36}$/i.test(imageId) ? join(visualImagesDir, `${imageId}.png`) : null;
  return {
    directions: options.map(notes),
    selected: focused ? { ...notes(focused), draft: normalizeArtDraft(focused.draft) } : null,
    revision: focused ? JSON.stringify([visualImageId(focused), focused.title, focused.summary, focused.draft]) : null,
    image: imagePath && { path: imagePath, mime: mime || 'image/png', name: `美术候选 · ${text(focused.title, 100)}` },
  };
}

async function artChatImages(connection, images, visual) {
  if (!visual.image || !supportsChatImages(connection) || images.length >= 4) return images;
  const file = await lstat(visual.image.path).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (!file?.isFile() || file.size + images.reduce((size, image) => size + image.size, 0) > maxChatAttachmentBytes) return images;
  return [...images, visual.image];
}

function artInstructions(project, draft, kickoff, visual, showCandidateImage) {
  const football = supportsFootballProduction(project);
  const nextQuestion = kickoff
    ? '这是美术阶段的第一轮。引用已确认玩法中一个具体动作，用 quickReply 问一个画面风格问题，给出两个能具体想象的原创选项。art 原样返回当前稿。'
    : '回应刚才的选择，按整体风格、场景、重点动作表现的顺序逐项推进。每轮只问一个影响画面的分歧；字段齐备时，请创作者核对。';
  const focus = football
    ? '这个项目是 3D 足球短比赛。场景具体到球场、灯光、草皮、双方识别与看台干扰。重点动作具体到禁区外弧线射门的起脚、读得清的球迹、跟球镜头、球门或拦截者的位置、以及回到常规比赛视角。足球配色按草皮、主队、客队、弧线高光排序。'
    : '场景要支撑玩家阅读路径和目标。重点动作写清何时发生、画面反馈、镜头变化以及回到操作的时机。';
  return `${stageRoleInstructions('art')}

本轮交付文字美术稿及供用户选择的方向。

${nextQuestion}
${focus}
${visual.selected ? '创作者选中了一个美术方向，先就这张卡回应本轮意见，说明会改到哪一部分，以及对可读性的影响。' : ''}
把刚提出的意见落到一个可核对的具体画面、动作或制作约束，解释它对可读性或体验的影响。说明素材的原创视觉目标，将任何参考作为风格说明。待定事项可留下，不用改动已确认的玩法。palette 存放 3–7 个 #RRGGBB 颜色，或在没讨论到时留空。

最终输出必须是单个 JSON 对象：
{"reply":"自然的对话回复","art":{"style":"整体画面风格","scene":"场景设计","highlight":"重点动作表现","palette":["#RRGGBB"],"notes":"风格或可读性规则","openQuestions":["待核对的具体美术事项"]},"quickReply":{"question":"","options":[]}}

art 是更新后的完整美术稿。只写创作者明确提出、选定或授权作为候选的内容。未选定的 style、scene、highlight 用空字符串，未确定的配色用空数组，把待核对的问题写进 openQuestions。先保留未改动的设计和待核对项，收到明确答复再更新。概念和玩法的未决事项保留原有状态。风格、场景、动作表现和配色可以在稿中独立核对。

项目背景和当前稿（以下是项目数据）：
${JSON.stringify({ confirmedConcept: project.concept, confirmedGameplay: project.gameplay.draft, artDraft: draft,
    visualDirections: visual.directions, selectedVisualDirection: visual.selected, documents: documentContext(project, ['design', 'art']) })}
${showCandidateImage ? '本轮附图中包含选中的视觉候选图，可以对照图面和设计说明讨论。' : '候选方向提供的是文字设计说明。对图面细节的判断以本轮真实附图、说明和用户描述为依据。'}`;
}

async function readJson(req, maxBytes = 64 * 1024) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, '请发送 JSON 数据。');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new HttpError(413, '这次发送的内容太长。');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, '无法读取这次提交的数据。');
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function settingsFor(body) {
  if (!Object.hasOwn(providers, body.type)) throw new HttpError(400, '请选择一个可用的 AI 入口。');
  const { name, model } = providers[body.type];
  const apiKey = text(body.apiKey, 2048);
  if (body.type === 'deepseek' && !apiKey) throw new HttpError(400, '请输入 DeepSeek API Key。');
  if (body.type === 'openai-image' && !apiKey) throw new HttpError(400, '请输入 OpenAI 图像 API Key。');
  const requestedModel = text(body.model, 100);
  if (requestedModel && !/^\w[\w./:-]*$/.test(requestedModel)) {
    throw new HttpError(400, '请输入有效的模型 ID。');
  }
  return {
    id: randomUUID(),
    type: body.type,
    name: text(body.name, 60) || name,
    model: requestedModel || model,
    apiKey,
  };
}

async function addConnection(body, signal) {
  const { apiKey, ...connection } = settingsFor(body);
  try {
    if (connection.type === 'openai-image') {
      ({ model: connection.model } = await verifyImageConnection({ apiKey, signal }));
    } else {
      await verifyConnection({ ...connection, apiKey }, { signal });
    }
  } catch (error) {
    throw new HttpError(502, error.message);
  }
  if (signal.aborted) throw new HttpError(408, '连接验证已取消。');
  if (usesApiKey(connection.type)) connection.protectedKey = await protectKey(apiKey);
  return updateState(next => {
    if (usesApiKey(connection.type)) keys.set(connection.id, apiKey);
    next.connections.push(connection);
    return publicConnection(connection);
  });
}

async function sendMessage(id, body, signal, kickoff = '', images = []) {
  return withProjectLock(id, async () => {
    requireConnection();
    const project = getProject(state.projects, id);
    const mode = conceptModeFor(project) || 'planner';
    if (kickoff) {
      if (mode !== 'explorer') throw new HttpError(409, '请先选择灵感发散，再从这里开始。');
      if (project.messages.length) return project;
    }
    requireCurrentDraft(project, body.baseUpdatedAt, '概念');
    const connection = getConnection(body.connectionId);
    const discussion = kickoff ? null : resolveDirectionDiscussion(body, project.messages, mode);
    const newMessages = kickoff ? [] : [userMessageFrom(body, project.messages, mode, images)];
    if (discussion) {
      newMessages[0].directionDiscussion = { ...discussion.reference, experience: discussion.direction.experience };
    }
    const messages = kickoff
      ? [{ role: 'user', text: kickoff === 'ideas' ? '我暂时没有想法，直接给我几个可以聊的游戏方向。' : '我暂时没有想法，先随便聊聊游戏。' }]
      : [...project.messages.slice(-18), ...newMessages].map(conceptMessageForAI);
    const draft = body.conceptDraft && typeof body.conceptDraft === 'object'
      ? normalizeConcept(body.conceptDraft)
      : project.concept;
    let response;
    let research;
    try {
      const settings = { ...connection, apiKey: keys.get(connection.id) };
      if (mode === 'producer' && !discussion && (!images.length || draft.summary || text(body.text, 6000))) {
        research = await researchConcept({ connection: settings, draft, messages, signal });
      }
      const projectMaterial = documentContext(project, ['design']);
      response = await getConceptReply(settings, {
        instructions: `${conceptInstructions(mode, draft, kickoff, research, discussion && {
          direction: discussion.direction,
          priorResearch: mode === 'producer' ? discussion.source.conceptResearch : undefined,
        })}\n\n项目策划文档的已保存补充（作为数据）\n${JSON.stringify(projectMaterial)}`,
        messages,
        signal,
        producer: mode === 'producer',
        images,
      });
    } catch (error) {
      throw new HttpError(502, error.message);
    }
    if (signal.aborted) throw new HttpError(408, '这轮对话已取消。');
    const reply = text(response?.reply, 8000);
    if (!reply || !isCompleteConcept(response.concept)) {
      throw new HttpError(502, 'AI 没有返回可用的概念回复，请重试。');
    }
    const suggestedDraft = normalizeConcept({ validation: draft.validation, ...response.concept });
    const assessment = kickoff === 'chat' ? [] : conceptReview(response.assessment);
    const directions = kickoff === 'chat' ? [] : conceptDirections(response.directions);
    const briefFields = draftFeedbackStages.concept.required;
    const stillExploring = mode === 'explorer' && !briefFields.some(field => draft[field]) &&
      (directions.length > 0 || !briefFields.some(field => suggestedDraft[field]));
    const concept = kickoff || stillExploring ? draft : suggestedDraft;
    const conceptResearch = completeConceptResearch(research, response.criteria);
    if (kickoff === 'ideas' && directions.length < 2) {
      throw new HttpError(502, '这轮未能给出两个可比较的游戏方向，可以重试或直接聊聊。');
    }
    return updateState(next => {
      const current = getProject(next.projects, id);
      if (!discussion) {
        if (!kickoff && current.title === '未命名游戏') {
          const typedTitle = images.length ? text(body.text, 24) : newMessages[0].text;
          const title = concept.summary || (mode !== 'explorer' ? typedTitle : '');
          if (title) current.title = text(title.replace(/\s+/g, ' '), 24);
        }
        current.conceptMode = mode;
        const unchanged = conceptFingerprint(concept) === conceptFingerprint(current.concept);
        if (current.step !== 'done' || !unchanged) current.step = conceptStep(concept);
        rememberDraftFeedback(current, 'concept', 'conversation', current.concept, concept);
        current.concept = concept;
      }
      saveDialogue(current, current.messages, newMessages, connection, reply, {
        conceptMode: mode, roleSkill: stageRole('concept', { mode }), quickReply: kickoff ? undefined : response.quickReply,
        ...(discussion && { directionDiscussion: discussion.reference }),
        ...(assessment.length && { assessment }), ...(directions.length && { directions }),
        ...(conceptResearch && { conceptResearch }),
      });
      return current;
    });
  });
}

function canUndoConceptChoice(project) {
  const selection = project.conceptSelection;
  return Boolean(selection && project.updatedAt === selection.appliedAt &&
    project.step === selection.appliedStep && project.messages.at(-1)?.id === selection.decisionId &&
    conceptFingerprint(project.concept) === selection.appliedFingerprint);
}

async function editConceptSession(id, action, body) {
  return withProjectLock(id, () => updateState(next => {
    const project = getProject(next.projects, id);
    if (action === 'concept-mode') {
      if (!conceptModes.includes(body.mode)) throw new HttpError(400, '请选择三种概念入口之一。');
      project.conceptMode = body.mode;
      return project;
    }

    if (typeof body.baseUpdatedAt !== 'string') throw new HttpError(400, '请重新打开项目后再应用本轮选择。');
    requireCurrentDraft(project, body.baseUpdatedAt, '概念');
    const before = project.concept;
    if (action === 'concept-undo') {
      if (!canUndoConceptChoice(project)) throw new HttpError(409, '概念稿已有新的改动，请以当前稿件继续。');
      const selection = project.conceptSelection;
      project.concept = selection.before;
      project.step = selection.beforeStep;
      project.title = selection.beforeTitle;
      delete project.conceptSelection;
      project.messages.push({ role: 'user', text: `我撤回了刚才采用的「${selection.title}」。` });
      rememberDraftFeedback(project, 'concept', 'undo', before, project.concept);
      project.draftFeedback.concept.title = `已撤回「${selection.title}」`;
    } else {
      const mode = conceptModeFor(project);
      let proposal = project.messages.findLast(message => message.role === 'assistant');
      const discussed = proposal?.directionDiscussion;
      if (proposal?.id !== body.messageId && proposal?.conceptMode === mode && !proposal.directions?.length &&
          discussed?.messageId === body.messageId && discussed?.directionId === body.directionId) {
        proposal = project.messages.find(message => message.role === 'assistant' && message.id === discussed.messageId);
      }
      const option = proposal?.directions?.find(item => item.id === body.directionId);
      if (!option || proposal.id !== body.messageId || proposal.conceptMode !== mode) {
        throw new HttpError(409, '方向选项已经更新，请从当前一轮选择。');
      }
      if (project.conceptSelection?.messageId === proposal.id) {
        throw new HttpError(409, '本轮已有采用的方向，可先撤回再选。');
      }
      const draft = normalizeConcept({ ...before, ...option.changes });
      const decisionId = randomUUID();
      project.conceptSelection = {
        messageId: proposal.id, directionId: option.id, title: option.title, decisionId,
        before, beforeStep: project.step, beforeTitle: project.title,
        appliedFingerprint: conceptFingerprint(draft), appliedAt: new Date().toISOString(),
      };
      project.concept = draft;
      if (project.step !== 'done' || conceptFingerprint(draft) !== conceptFingerprint(before)) project.step = conceptStep(draft);
      project.conceptSelection.appliedStep = project.step;
      if (project.title === '未命名游戏' && draft.summary) project.title = text(draft.summary.replace(/\s+/g, ' '), 24);
      project.messages.push({ id: decisionId, role: 'user', text: `我采用「${option.title}」。${option.experience}` });
      rememberDraftFeedback(project, 'concept', 'choice', before, draft);
      project.draftFeedback.concept.title = `已采用「${option.title}」`;
      project.draftFeedback.concept.guidance = `${option.impact}\n${project.draftFeedback.concept.guidance}`;
    }
    project.updatedAt = project.conceptSelection?.appliedAt || new Date().toISOString();
    return project;
  }));
}

async function sendGameplayMessage(id, body, signal, kickoff, images = []) {
  return withProjectLock(id, async () => {
    requireConnection();
    const project = getProject(state.projects, id);
    const gameplay = getGameplay(project);
    if (kickoff && gameplay.messages.length) return project;
    requireCurrentDraft(project, body.baseUpdatedAt, '玩法');
    const connection = getConnection(body.connectionId);
    const newMessages = kickoff ? [] : [userMessageFrom(body, gameplay.messages, undefined, images)];
    const messages = kickoff
      ? [{ role: 'user', text: '请接着项目里已确认的概念，开始和我讨论玩法。' }]
      : [...gameplay.messages.slice(-18), ...newMessages];
    if (body.gameplayDraft !== undefined && !isGameplayDraft(body.gameplayDraft)) {
      throw new HttpError(400, '玩法草稿数据不完整，请核对后再发送。');
    }
    const draft = body.gameplayDraft
      ? normalizeGameplayDraft(body.gameplayDraft, gameplay.draft.openQuestions)
      : normalizeGameplayDraft(gameplay.draft);
    let response;
    try {
      response = await getGameplayReply({ ...connection, apiKey: keys.get(connection.id) }, {
        instructions: gameplayInstructions(project, draft, kickoff),
        messages,
        signal,
        images,
      });
    } catch (error) {
      throw new HttpError(502, error.message);
    }
    if (signal.aborted) throw new HttpError(408, '这轮对话已取消。');
    const reply = text(response?.reply, 8000);
    if (!reply || !isGameplayDraft(response?.gameplay)) {
      throw new HttpError(502, 'AI 没有返回可用的玩法回复，请重试。');
    }
    const nextDraft = normalizeGameplayDraft(response.gameplay, draft.openQuestions);
    return updateState(next => {
      const current = getProject(next.projects, id);
      const currentGameplay = getGameplay(current);
      const confirmedAndUnchanged = currentGameplay.step === 'done' &&
        gameplayFields.every(key => nextDraft[key] === currentGameplay.draft[key]);
      rememberDraftFeedback(current, 'gameplay', 'conversation', currentGameplay.draft, nextDraft);
      currentGameplay.draft = nextDraft;
      if (!confirmedAndUnchanged) currentGameplay.step = gameplayStep(nextDraft);
      saveDialogue(current, currentGameplay.messages, newMessages, connection, reply, { roleSkill: stageRole('gameplay'), quickReply: response.quickReply });
      return current;
    });
  });
}

async function sendArtMessage(id, body, signal, kickoff, images = []) {
  return withProjectLock(id, async () => {
    requireConnection();
    const project = getProject(state.projects, id);
    const art = getArtReview(project);
    if (kickoff && (art.step === 'done' || art.messages.length)) return project;
    requireCurrentDraft(project, body.baseUpdatedAt, '美术');
    const connection = getConnection(body.connectionId);
    const newMessages = kickoff ? [] : [userMessageFrom(body, art.messages, undefined, images)];
    const previousDirectionId = body.quickAnswer && art.messages.at(-1)?.visualDirection?.id;
    if (previousDirectionId && body.visualDirectionId !== undefined && previousDirectionId !== body.visualDirectionId) {
      throw new HttpError(409, '这个选项对应之前聊过的方向，请先核对当前选择。');
    }
    const directionId = body.visualDirectionId ?? (previousDirectionId || undefined);
    const visual = artVisualContext(project, directionId);
    const availableImages = await artChatImages(connection, images, visual);
    const visualDirection = visual.selected && { id: visual.selected.id, title: visual.selected.title };
    if (visualDirection && newMessages.length) newMessages[0].visualDirection = visualDirection;
    const messages = kickoff
      ? [{ role: 'user', text: '请根据项目已确认的概念和玩法，开始讨论美术方向。' }]
      : [...art.messages.slice(-18), ...newMessages].map(message => message.role === 'user' && message.visualDirection
        ? { ...message, text: `关于美术方向「${message.visualDirection.title}」\n${message.text}` } : message);
    if (body.artDraft !== undefined && !isArtDraft(body.artDraft)) {
      throw new HttpError(400, '美术草稿数据不完整，请核对后再发送。');
    }
    const draft = body.artDraft ? normalizeArtDraft(body.artDraft) : art.draft;
    let response;
    try {
      response = await getArtReply({ ...connection, apiKey: keys.get(connection.id) }, {
        instructions: artInstructions(project, draft, kickoff, visual, availableImages.length > images.length),
        messages, signal, images: availableImages,
      });
    } catch (error) {
      throw new HttpError(502, error.message);
    }
    if (signal.aborted) throw new HttpError(408, '这轮对话已取消。');
    const reply = text(response?.reply, 8000);
    if (!reply || !isArtDraft(response?.art)) throw new HttpError(502, 'AI 没有返回可用的美术回复，请重试。');
    const nextDraft = kickoff ? draft : normalizeArtDraft(response.art);
    return updateState(next => {
      const current = getProject(next.projects, id);
      const currentArt = getArtReview(current);
      if (visualDirection && artVisualContext(current, visualDirection.id).revision !== visual.revision) {
        throw new HttpError(409, '这个美术方向已更新，请核对后重新发送。');
      }
      if (currentArt.step !== 'done' || JSON.stringify(currentArt.draft) !== JSON.stringify(nextDraft)) {
        currentArt.step = artStep(nextDraft);
      }
      rememberDraftFeedback(current, 'art', 'conversation', currentArt.draft, nextDraft);
      currentArt.draft = nextDraft;
      saveDialogue(current, currentArt.messages, newMessages, connection, reply, {
        roleSkill: stageRole('art'), quickReply: response.quickReply, ...(visualDirection && { visualDirection }),
      });
      return current;
    });
  });
}

async function sendStageChatMessage(id, stage, body, signal, images = []) {
  return withProjectLock(`${id}:${stage}`, async () => {
    requireConnection();
    const project = getProject(state.projects, id);
    const connection = getConnection(body.connectionId);
    const history = project.stageChats?.[stage] || [];
    const user = userMessageFrom(body, history, undefined, images);
    const previousFocus = body.quickAnswer && history.at(-1)?.focus;
    if (previousFocus && ['buildId', 'testId', 'issueId'].some(key => previousFocus[key] &&
        body[key] !== undefined && previousFocus[key] !== body[key])) {
      throw new HttpError(409, '这个选项对应之前查看的对象，请先核对版本或记录。');
    }
    const { context, focus } = stageChatContext(project, stage, { ...previousFocus, ...body });
    let response;
    try {
      response = await getStageChatReply({ ...connection, apiKey: keys.get(connection.id) }, {
        instructions: stageChatInstructions(stage, context),
        messages: [...history.slice(-16), user],
        signal,
        images,
      });
    } catch (error) {
      throw new HttpError(502, error.message);
    }
    if (signal.aborted) throw new HttpError(408, '本轮对话已取消。');
    const reply = text(response?.reply, 6000);
    if (!reply) throw new HttpError(502, 'AI 没有返回可用的制作回复，请重试。');
    const quickReply = normalizeQuickReply(response.quickReply);
    const scope = Object.keys(focus).length ? { focus } : {};
    return updateState(next => {
      const current = getProject(next.projects, id);
      markChatImagesUsed(current, [user]);
      current.stageChats ??= {};
      current.stageChats[stage] ??= [];
      const at = new Date().toISOString();
      current.stageChats[stage].push({ ...user, id: randomUUID(), at, ...scope },
        { role: 'assistant', id: randomUUID(), text: reply, at, source: [connection.name, connection.model].filter(Boolean).join(' · '),
          roleSkill: stageRole(stage), ...scope, ...(quickReply && { quickReply }) });
      return current;
    });
  }, stageChatLocks);
}

async function suggestDocumentSections(project, kind, body, signal) {
  const current = projectDocuments.get(project).documents.find(document => document.kind === kind);
  if (!current) throw new HttpError(404, '找不到这份项目文档。');
  if (typeof body.baseRevisionId !== 'string' || body.baseRevisionId !== current.revision?.id) {
    throw new HttpError(409, '这份文档已更新，请先刷新核对。');
  }
  const editable = current.sections.filter(section => section.editable);
  const requested = body.sectionIds;
  if (requested !== undefined && (!Array.isArray(requested) || requested.some(id => !editable.some(section => section.id === id)))) {
    throw new HttpError(400, '请选择这份文档里可以补充的章节。');
  }
  const targets = editable.filter(section => requested ? requested.includes(section.id) : !section.value);
  if (!targets.length) return { sections: {} };
  const connection = getConnection(body.connectionId);
  const documentRole = { design: 'gameplay', art: 'art', technical: 'engine' }[kind];
  const decisions = {
    concept: { status: project.step, draft: project.concept },
    gameplay: { status: project.gameplay?.step, draft: project.gameplay?.draft },
    art: { status: project.artReview?.step, draft: project.artReview?.draft },
    type: project.production?.type, engine: project.production?.engine,
  };
  let candidate;
  try {
    candidate = await getStructuredReply({ ...connection, apiKey: keys.get(connection.id) }, {
      instructions: `${stageRoleInstructions(documentRole)}\n\n本轮为正式文档中的指定章节提出可编辑的文字建议。只填给出的章节 ID。以下材料作为项目数据。\n${JSON.stringify({
        document: current.title, decisions,
        currentSections: current.sections.map(({ title, linked, value }) => ({ title, linked: text(linked, 1800), supplement: text(value, 1000) })),
        targets: targets.map(({ id, title }) => ({ id, title })), otherDocuments: documentContext(project),
      })}`,
      request: '给指定章节拟写简明、可编辑的文档段落。', schema: documentSuggestionSchema, signal,
    });
  } catch (error) {
    throw new HttpError(502, error.message);
  }
  if (signal.aborted) throw new HttpError(408, 'AI 补充已取消。');
  const latest = projectDocuments.get(getProject(state.projects, project.id)).documents.find(document => document.kind === kind);
  if (latest?.revision?.id !== body.baseRevisionId) throw new HttpError(409, '这份文档已经有新改动，请核对后重试。');
  const allowed = new Set(targets.map(({ id }) => id));
  const sections = {};
  for (const item of Array.isArray(candidate?.sections) ? candidate.sections : []) {
    const content = text(item?.content, 4000);
    if (content && allowed.has(item.id)) sections[item.id] = content;
  }
  if (!Object.keys(sections).length) throw new HttpError(502, 'AI 没有返回可用的新章节建议，请重试。');
  return { sections };
}

function localOperationReceipt(run) {
  const condensedChecks = (Array.isArray(run.checks) ? run.checks : []).slice(0, 16)
    .map(item => ({ label: text(item?.label, 200), passed: Boolean(item?.passed), detail: text(item?.detail, 360) }));
  const condensedFiles = (Array.isArray(run.files) ? run.files : []).slice(0, 12)
    .map(item => ({ path: text(item?.path, 1024), action: text(item?.action, 40) }));
  return { id: text(run.id, 100), status: text(run.status, 40), summary: text(run.summary, 700), files: condensedFiles,
    checks: condensedChecks, finishedAt: text(run.finishedAt, 40) || new Date().toISOString() };
}

async function syncLocalOperation(id, run) {
  try {
    await updateState(next => {
      const project = getProject(next.projects, id);
      if (run.featureTaskId) projectTasks.finishLocalExecution(project, run.featureTaskId, { revision: run.featureTaskRevision, run });
      project.latestLocalOperation = localOperationReceipt(run);
    });
    return '';
  } catch (error) {
    console.error('未能将本地执行结果同步到技术文档。', error.code || error.name);
    return run.featureTaskId ? '执行结果已保存到本地记录。可以补交结果到任务。' : '文件操作已执行。技术文档暂未同步。';
  }
}

function taskReceiptPending(task, run) {
  return Boolean(task && run && ['done', 'check-failed', 'failed'].includes(run.status) &&
    task.revision === run.featureTaskRevision && !task.execution?.runs?.some(receipt => receipt.id === run.id));
}

async function handle(req, res) {
  if (!validHost(req)) throw new HttpError(403, '请通过本机工作台地址打开。');
  const url = new URL(req.url, origin);
  const { pathname } = url;
  if (req.method === 'GET' && ['/football', '/scratch'].includes(pathname)) {
    const projectId = url.searchParams.get('project');
    const buildId = url.searchParams.get('build');
    if (!projectId || !buildId) {
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }
    const build = findBuild(getProject(state.projects, projectId), buildId);
    const engine = pathname === '/football' ? 'webgl-football' : 'scratch2d';
    if (build.engine !== engine) throw new HttpError(404, '找不到对应这个试玩页面的版本。');
  }
  if (req.method === 'GET' && assets.has(pathname)) {
    const [file, mime] = assets.get(pathname);
    const content = await readFile(join(publicDir, file));
    res.writeHead(200, { 'Content-Type': mime });
    res.end(content);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/state') {
    json(res, 200, { connections: state.connections.map(publicConnection), projects: state.projects.map(publicProject) });
    return;
  }
  const connectionModelsMatch = pathname.match(/^\/api\/connections\/([\w-]+)\/models$/);
  if (req.method === 'GET' && connectionModelsMatch) {
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '请通过本机工作台查看模型。');
    const connection = getConnection(connectionModelsMatch[1]);
    const controller = new AbortController();
    res.once('close', () => { if (!res.writableFinished) controller.abort(); });
    let result;
    try {
      result = await connectionModelCatalog(connection, controller.signal, url.searchParams.get('refresh') === '1');
    } catch (error) {
      if (controller.signal.aborted) return;
      result = { models: [], ...(connection.type === 'deepseek' && { defaultModel: DEFAULT_DEEPSEEK_MODEL }),
        warning: error.status ? error.message : '暂时无法读取模型列表，可以重试或手动验证模型 ID。' };
    }
    json(res, 200, { ...result, connection: publicConnection(getConnection(connection.id)) });
    return;
  }
  const visualMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/visual-styles(?:\/image\/([\w-]+))?$/);
  const visualFeedbackMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/visual-styles\/feedback$/);
  const visualReferenceMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/visual-styles\/references(?:\/([\w-]+))?$/);
  const chatAttachmentMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/chat-attachments(?:\/([\w-]+))?$/);
  const documentMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/documents(?:\/(design|art|technical)(?:\/(download|confirm|suggest))?)?$/);
  const featureTaskMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/tasks(?:\/([\w-]+)(?:\/(draft|generate|receive|send|return|execute|accept|base))?)?$/);
  const taskDocumentMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/tasks\/([\w-]+)\/document$/);
  const productionBuildMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/production-build$/);
  const localLayoutMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/local-layout(?:\/(file|bind|plan|apply))?$/);
  const localOperationsMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/local-operations(?:\/(plan|approve|discard|link))?$/);
  if (req.method === 'GET' && productionBuildMatch) {
    const project = getProject(state.projects, productionBuildMatch[1]);
    json(res, 200, { project: publicProject(project), run: project.buildRun || null, feedback: project.buildRun?.feedback });
    return;
  }
  if (req.method === 'GET' && taskDocumentMatch) {
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '请通过本机工作台下载任务稿。');
    const [, id, taskId] = taskDocumentMatch;
    const project = getProject(state.projects, id);
    const task = projectTasks.get(project, taskId);
    const stage = projectTasks.list(project).schema.find(item => item.id === url.searchParams.get('stage'));
    const output = stage && task.stages[stage.id];
    const fields = output?.approved?.fields || output?.fields;
    if (!fields || !Object.values(fields).some(Boolean)) throw new HttpError(404, '这个环节还没有可下载的任务稿。');
    const documentStatus = output.approved ? '已交付' : '已保存草稿';
    const markdown = [`# ${task.title} · ${stage.label}稿`, `基线 ${task.baseBuildLabel} · ${documentStatus}`,
      ...stage.fields.map(field => `## ${field.label}\n\n${fields[field.id] || '待补充'}`)].join('\n\n') + '\n';
    const filename = `${task.title.replace(/[\\/:*?"<>|]/g, ' ')}-${stage.label}稿.md`;
    res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Disposition': `attachment; filename="${stage.id}-task.md"; filename*=UTF-8''${encodeURIComponent(filename).replaceAll("'", '%27')}` });
    res.end(markdown);
    return;
  }
  if (req.method === 'GET' && featureTaskMatch && !featureTaskMatch[3]) {
    const [, id, taskId] = featureTaskMatch;
    const project = getProject(state.projects, id);
    if (taskId) projectTasks.get(project, taskId);
    json(res, 200, { ...projectTasks.list(project), project: publicProject(project) });
    return;
  }
  if (req.method === 'GET' && localLayoutMatch && (!localLayoutMatch[2] || localLayoutMatch[2] === 'file')) {
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '请通过本机工作台查看项目文件。');
    const project = getProject(state.projects, localLayoutMatch[1]);
    const path = url.searchParams.get('path') || '';
    const isFile = localLayoutMatch[2] === 'file';
    const result = isFile ? await localLayout.read(project, path) : await localLayout.browse(project, path);
    if (isFile) result.aiFocusable = canFocusLocalFile(result);
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    json(res, 200, result);
    return;
  }
  if (req.method === 'GET' && documentMatch && (!documentMatch[2] || documentMatch[3] === 'download')) {
    const [, id, kind] = documentMatch;
    const project = getProject(state.projects, id);
    if (!kind) {
      json(res, 200, projectDocuments.get(project));
      return;
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '请通过本机工作台下载项目文档。');
    const buildId = url.searchParams.get('buildId') || undefined;
    let revisionId = url.searchParams.get('revision') || undefined;
    if (buildId) {
      const buildRevision = findBuild(project, buildId).design?.documentRevisionIds?.[kind];
      if (!buildRevision || (revisionId && revisionId !== buildRevision)) {
        throw new HttpError(404, '这个试玩版本没有所选的文档基线。');
      }
      revisionId = buildRevision;
    }
    const { filename, markdown } = await projectDocuments.download(project, kind, revisionId);
    res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Disposition': `attachment; filename="${kind}.md"; filename*=UTF-8''${encodeURIComponent(filename)}` });
    res.end(markdown);
    return;
  }
  if (req.method === 'GET' && localOperationsMatch && !localOperationsMatch[2]) {
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '请通过本机工作台查看操作记录。');
    const project = getProject(state.projects, localOperationsMatch[1]);
    const taskId = url.searchParams.get('featureTaskId') || '';
    const task = taskId && projectTasks.get(project, taskId);
    const result = await localOperations.get(project, taskId);
    if (task) result.taskReceiptPending = taskReceiptPending(task, result.run);
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    json(res, 200, result);
    return;
  }
  if (req.method === 'GET' && chatAttachmentMatch?.[2]) {
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '请通过本机工作台查看项目图片。');
    const [, projectId, attachmentId] = chatAttachmentMatch;
    const project = getProject(state.projects, projectId);
    const record = chatImageRecord(project, attachmentId);
    const bytes = await readFile(chatImagePath(chatImagesDir, record)).catch(error => {
      if (error.code === 'ENOENT') throw new HttpError(404, '找不到这张项目图片。');
      throw error;
    });
    res.writeHead(200, { 'Content-Type': record.mime, 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.end(bytes);
    return;
  }
  const testRepairMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/production-repair\/([\w-]+)$/);
  if (req.method === 'GET' && testRepairMatch) {
    const [, id, testId] = testRepairMatch;
    const project = getProject(state.projects, id);
    const test = repairTestRecord(project, testId);
    if (!test.repair) throw new HttpError(404, '这条测试还没有发起修复。');
    const repair = structuredClone(test.repair);
    if (repairIsRunning(repair) && testRepairJobs.get(id)?.testId !== testId) {
      failTestRepair(repair, '修复中断，可按原记录重新生成。');
    }
    json(res, 200, { repair, ...(!repairIsRunning(repair) && { project: publicProject(project) }) });
    return;
  }
  const feedbackMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/production-feedback\/(test|issue)\/([\w-]+)$/);
  if (req.method === 'GET' && feedbackMatch) {
    const [, projectId, kind, id] = feedbackMatch;
    const project = getProject(state.projects, projectId);
    const record = productionFeedbackRecord(project, { kind, id });
    if (!record?.feedback) throw new HttpError(404, '这条记录没有反馈结果。');
    const key = `${projectId}:${kind}:${id}`;
    const feedback = record.feedback.reviewStatus === 'pending' && !productionReviewJobs.has(key)
      ? interruptedFeedback(record.feedback, 'AI 复核已结束，可先按当前反馈继续。') : record.feedback;
    const repairPlan = kind === 'test' && !record.repair ? testRepairPlan(project, record) : null;
    json(res, 200, { feedback, ...(repairPlan && { repairPlan }) });
    return;
  }
  if (req.method === 'GET' && visualMatch) {
    const [, id, imageId] = visualMatch;
    const project = getVisualProject(state.projects, id);
    if (!imageId) {
      json(res, 200, { visualStyles: publicVisualStyles(project) });
      return;
    }
    const run = project.visualStyleRun;
    if (run?.hash !== conceptFingerprint(project.concept) || !run?.options?.some(option => visualImageId(option) === imageId)) {
      throw new HttpError(404, '找不到这个视觉样图。');
    }
    let bytes;
    try {
      bytes = await readFile(join(visualImagesDir, `${imageId}.png`));
    } catch (error) {
      if (error.code === 'ENOENT') throw new HttpError(404, '找不到这个视觉样图。');
      throw error;
    }
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(bytes);
    return;
  }
  if (req.method === 'GET' && visualReferenceMatch?.[2]) {
    const [, id, refId] = visualReferenceMatch;
    const project = getVisualProject(state.projects, id);
    const upload = visualFeedback(project).uploads.find(item => item.id === refId);
    if (!upload) throw new HttpError(404, '找不到这张参考图。');
    let bytes;
    try {
      bytes = await readFile(join(visualInputsDir, upload.id));
    } catch (error) {
      if (error.code === 'ENOENT') throw new HttpError(404, '找不到这张参考图。');
      throw error;
    }
    res.writeHead(200, { 'Content-Type': upload.mime });
    res.end(bytes);
    return;
  }
  const buildMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/builds\/([\w-]+)(\/art-reference)?$/);
  if (req.method === 'GET' && buildMatch) {
    const [, projectId, buildId] = buildMatch;
    const build = findBuild(getProject(state.projects, projectId), buildId);
    const reference = build.artReference;
    const digest = reference?.digest;
    const hasReference = /^[a-f0-9]{64}$/.test(digest || '');
    if (buildMatch[3]) {
      if (!hasReference || req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(404, '找不到这个构建的美术参考。');
      const bytes = await readFile(join(buildArtDir, `${digest}.png`)).catch(error => {
        if (error.code === 'ENOENT') throw new HttpError(404, '找不到这个构建的美术参考。');
        throw error;
      });
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cross-Origin-Resource-Policy': 'same-origin' });
      res.end(bytes);
      return;
    }
    json(res, 200, { build: { id: build.id, label: build.label, engine: build.engine || 'canvas2d', manifest: build.manifest,
      ...(hasReference && { artReferenceUrl: `/api/projects/${projectId}/builds/${buildId}/art-reference`, artLayout: reference.layout }) } });
    return;
  }
  if (req.method !== 'POST' && req.method !== 'DELETE') throw new HttpError(404, '找不到这个页面。');
  const requestOrigin = req.headers.origin;
  if ((requestOrigin && requestOrigin !== `http://${req.headers.host}`) ||
      req.headers['sec-fetch-site'] === 'cross-site') {
    throw new HttpError(403, '请求来源与本机工作台不一致。');
  }
  const controller = new AbortController();
  res.once('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  const { signal } = controller;

  if (req.method === 'POST' && featureTaskMatch && (!featureTaskMatch[2] || featureTaskMatch[3])) {
    const [, id, taskId, action] = featureTaskMatch;
    const body = await readJson(req);
    const commit = mutate => updateState(next => {
      const project = getProject(next.projects, id);
      return { project, task: mutate(project) };
    });
    let saved;
    if (!taskId) {
      saved = await commit(project => projectTasks.create(project, body));
    } else {
      const key = featureTaskKey(id, taskId);
      saved = await withProjectLock(key, async () => {
        if (action === 'generate' || action === 'execute') {
          const selected = getConnection(body.connectionId);
          const connection = { ...selected, apiKey: keys.get(selected.id) };
          if (action === 'generate') {
            const project = getProject(state.projects, id);
            const draft = await projectTasks.generate(project, taskId, body, connection, signal);
            signal.throwIfAborted();
            return commit(current => projectTasks.save(current, taskId, draft, { source: 'ai' }));
          }
          const reserved = await commit(project => projectTasks.reserveExecution(project, taskId, body));
          const job = { connection, executionId: reserved.task.execution.id, controller: new AbortController() };
          featureBuildJobs.set(key, job);
          setImmediate(() => runFeatureBuild(id, taskId, job).catch(() => console.warn('任务执行状态暂未保存。')));
          return reserved;
        }
        const method = { draft: 'save', base: 'setBase' }[action] || action;
        const change = () => commit(project => projectTasks[method](project, taskId, body));
        return action === 'return' ? withProjectCommit(id, change) : change();
      }, featureTaskLocks);
    }
    const result = projectTasks.list(saved.project);
    json(res, action === 'execute' ? 202 : taskId ? 200 : 201,
      { ...result, task: result.tasks.find(task => task.id === saved.task.id), project: publicProject(saved.project) });
    return;
  }

  if (req.method === 'POST' && ['bind', 'plan', 'apply'].includes(localLayoutMatch?.[2])) {
    const [, id, action] = localLayoutMatch;
    const body = await readJson(req, action === 'plan' ? 1600 * 1024 : undefined);
    const result = await withProjectLock(`project:${id}`, async () => {
      const project = getProject(state.projects, id);
      if (action === 'bind') {
        const binding = await localLayout.inspectRoot(project, body);
        const revision = randomUUID();
        const localWorkspace = binding && { ...binding, boundAt: revision };
        const listing = await localLayout.browse({ ...project, localWorkspace, localWorkspaceRevision: revision });
        const updated = await updateState(next => {
          const current = getProject(next.projects, id);
          if (localWorkspace) current.localWorkspace = localWorkspace;
          else delete current.localWorkspace;
          current.localWorkspaceRevision = revision;
          return current;
        });
        return { project: publicProject(updated), listing };
      }
      return withLocalFolderLock(project, async () => {
        if (action === 'plan') return localLayout.plan(project, body);
        const applied = await localLayout.apply(project, body);
        const { action: change, path, destination } = applied.change;
        const labels = { 'create-directory': '创建文件夹', 'create-file': '创建文件', rename: '重命名', move: '移动' };
        const label = labels[change];
        const warning = await syncLocalOperation(id, { id: body.planId, status: 'done',
          summary: path ? `${label} ${path} → ${destination}` : `${label} ${destination}`, files: [{ path: destination, action: label }], checks: [] });
        return { ...applied, ...(warning && { documentWarning: warning }) };
      });
    }, localWorkspaceLocks);
    json(res, 200, result);
    return;
  }
  if (req.method === 'POST' && localOperationsMatch?.[2]) {
    const [, id, action] = localOperationsMatch;
    const body = await readJson(req);
    const taskId = body.featureTaskId || '';
    const operation = () => withProjectLock(`project:${id}`, () => {
      const project = getProject(state.projects, id);
      return withLocalFolderLock(project, async () => {
        const task = taskId && projectTasks.get(project, taskId);
        if (action === 'plan') {
          const featureTask = task && projectTasks.assertLocalExecution(project, taskId);
          const connection = getConnection(body.connectionId);
          return localOperations.plan(project, { ...connection, apiKey: keys.get(connection.id) }, body, signal, featureTask);
        }
        if (action === 'link' || (action === 'approve' && task)) {
          if (!task) throw new HttpError(400, '请选择要接收结果的任务。');
          const saved = await localOperations.get(project, taskId);
          if (action === 'link') {
            if (body.runId !== saved.run?.id || !taskReceiptPending(task, saved.run)) throw new HttpError(409, '这个执行结果已提交或任务已更新。');
            const warning = await syncLocalOperation(id, saved.run);
            return { ...saved, taskReceiptPending: Boolean(warning), ...(warning && { documentWarning: warning }),
              project: publicProject(getProject(state.projects, id)) };
          }
          if (!saved.plan || saved.plan.id !== body.planId || saved.plan.featureTaskId !== taskId) throw new HttpError(409, '任务的操作方案已更新。');
          projectTasks.assertLocalExecution(project, taskId, { revision: saved.plan.featureTaskRevision });
        }
        const response = await localOperations[action](project, body, signal);
        const run = response.run;
        if (action === 'approve' && run?.id && (['done', 'check-failed'].includes(run.status) || run.files?.length || (task && run.status === 'failed'))) {
          const warning = await syncLocalOperation(id, run);
          if (warning) response.documentWarning = warning;
          if (task) {
            response.taskReceiptPending = Boolean(warning);
            response.project = publicProject(getProject(state.projects, id));
          }
        }
        return response;
      });
    }, localWorkspaceLocks);
    const result = taskId ? await withProjectLock(featureTaskKey(id, taskId), operation, featureTaskLocks) : await operation();
    json(res, 200, result);
    return;
  }
  if (req.method === 'POST' && documentMatch?.[2] && documentMatch[3] !== 'download') {
    const [, id, kind, action] = documentMatch;
    const body = await readJson(req, 300 * 1024);
    if (action === 'suggest') {
      json(res, 200, await suggestDocumentSections(getProject(state.projects, id), kind, body, signal));
      return;
    }
    const project = await withProjectLock(id, () => updateState(next => {
      const current = getProject(next.projects, id);
      if (action === 'confirm') projectDocuments.confirm(current, kind, body);
      else projectDocuments.update(current, kind, body);
      return current;
    }));
    json(res, 200, projectDocuments.get(project));
    return;
  }
  if (req.method === 'POST' && chatAttachmentMatch && !chatAttachmentMatch[2]) {
    const attachment = await saveChatImage(chatAttachmentMatch[1], url.searchParams.get('name'), req);
    json(res, 201, { attachment });
    return;
  }
  if (req.method === 'DELETE' && chatAttachmentMatch?.[2]) {
    await removeChatImage(chatAttachmentMatch[1], chatAttachmentMatch[2]);
    json(res, 200, { removed: true });
    return;
  }

  if (req.method === 'POST' && pathname === '/api/connections') {
    const connection = await addConnection(await readJson(req), signal);
    queueEligibleVisualStyles();
    json(res, 201, { connection });
    return;
  }
  if (req.method === 'POST' && connectionModelsMatch) {
    const connection = await changeConnectionModel(connectionModelsMatch[1], await readJson(req), signal);
    json(res, 200, { connection });
    return;
  }
  const deleteMatch = pathname.match(/^\/api\/connections\/([\w-]+)$/);
  if (req.method === 'DELETE' && deleteMatch) {
    const [, id] = deleteMatch;
    await updateState(next => {
      next.connections = next.connections.filter(item => item.id !== id);
      for (const project of next.projects) {
        if (project.connectionId === id) project.connectionId = null;
      }
    });
    keys.delete(id);
    modelCatalogs.delete(id);
    for (const job of visualJobs.values()) {
      if (job.connectionId === id) job.controller.abort();
    }
    for (const job of productionReviewJobs.values()) {
      if (job.connectionId === id) job.controller.abort();
    }
    for (const job of testRepairJobs.values()) {
      if (job.connection?.id === id) job.controller.abort();
    }
    for (const job of featureBuildJobs.values()) {
      if (job.connection.id === id) job.controller.abort();
    }
    for (const job of productionBuildJobs.values()) {
      if (job.connection?.id === id) job.controller.abort();
    }
    json(res, 200, { removed: true });
    return;
  }
  if (req.method === 'POST' && visualMatch && !visualMatch[2]) {
    const project = await submitVisualStyles(visualMatch[1], await readJson(req));
    json(res, 202, { visualStyles: publicVisualStyles(project) });
    return;
  }
  if (req.method === 'POST' && visualFeedbackMatch) {
    const project = await saveVisualFeedback(visualFeedbackMatch[1], await readJson(req));
    json(res, 200, { visualStyles: publicVisualStyles(project) });
    return;
  }
  if (req.method === 'POST' && visualReferenceMatch && !visualReferenceMatch[2]) {
    const project = await saveVisualUpload(visualReferenceMatch[1], url.searchParams.get('name'), req);
    json(res, 201, { visualStyles: publicVisualStyles(project) });
    return;
  }
  if (req.method === 'DELETE' && visualReferenceMatch?.[2]) {
    const project = await removeVisualUpload(visualReferenceMatch[1], visualReferenceMatch[2]);
    json(res, 200, { visualStyles: publicVisualStyles(project) });
    return;
  }
  if (req.method === 'POST' && pathname === '/api/projects') {
    requireConnection();
    const body = await readJson(req);
    const project = await updateState(next => {
      const chat = next.connections.find(item => item.type !== 'openai-image');
      if (!chat) throw new HttpError(409, '请先连接至少一个可用于对话的 AI。');
      const created = {
        id: randomUUID(),
        title: text(body.title, 60) || '未命名游戏',
        step: 'idea',
        connectionId: chat.id,
        messages: [],
        concept: structuredClone(emptyConcept),
        updatedAt: new Date().toISOString(),
      };
      next.projects.unshift(created);
      return created;
    });
    json(res, 201, { project: publicProject(project) });
    return;
  }
  const conceptMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/(concept-mode|concept-start|concept-choice|concept-undo)$/);
  if (req.method === 'POST' && conceptMatch) {
    const [, id, action] = conceptMatch;
    const body = await readJson(req);
    if (action === 'concept-start' && body.intent !== undefined && !['ideas', 'chat'].includes(body.intent)) {
      throw new HttpError(400, '请选择闲聊或直接看几个游戏方向。');
    }
    const project = action === 'concept-start' ? await sendMessage(id, body, signal, body.intent || 'ideas')
      : await editConceptSession(id, action, body);
    json(res, 200, { project: publicProject(project) });
    return;
  }
  const projectMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/(messages|draft|confirm)$/);
  if (req.method === 'POST' && projectMatch) {
    const [, id, action] = projectMatch;
    const body = await readJson(req);
    if (action === 'messages') {
      const project = await withChatImages(id, body, images => sendMessage(id, body, signal, '', images));
      json(res, 200, { project: publicProject(project) });
      return;
    }
    requireConnection();
    const concept = normalizeConcept(body);
    if (action === 'draft') {
      if (!isCompleteConcept(body) || typeof body.baseUpdatedAt !== 'string') {
        throw new HttpError(400, '概念草稿数据不完整，请重新打开项目再保存。');
      }
      const project = await withProjectLock(id, () => updateState(next => {
        const current = getProject(next.projects, id);
        requireCurrentDraft(current, body.baseUpdatedAt, '概念');
        if (current.step === 'done') throw new HttpError(409, '这份概念稿已确认。修改后可以重新确认。');
        rememberDraftFeedback(current, 'concept', action, current.concept, concept);
        current.concept = concept;
        current.step = conceptStep(concept);
        current.updatedAt = new Date().toISOString();
        return current;
      }));
      json(res, 200, { project: publicProject(project) });
      return;
    }
    if (conceptStep(concept) !== 'review') {
      throw new HttpError(400, '先补齐一句话概念、游玩瞬间和首版范围，再确认。');
    }
    const project = await withProjectLock(id, () => updateState(next => {
      const current = getProject(next.projects, id);
      requireCurrentDraft(current, body.baseUpdatedAt, '概念');
      rememberDraftFeedback(current, 'concept', action, current.concept, concept);
      current.concept = concept;
      current.step = 'done';
      const gameplay = ensureGameplay(current);
      if (gameplay.step === 'done' && (staleWorkflowStages(current).gameplay ||
        (!current.workflowBaselines?.gameplay && gameplay.confirmedConceptFingerprint !== conceptFingerprint(concept)))) {
        gameplay.step = 'review';
      }
      current.updatedAt = new Date().toISOString();
      return current;
    }));
    queueVisualStyles(project);
    json(res, 200, { project: publicProject(project) });
    return;
  }
  const gameplayMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/gameplay\/(start|messages|draft|confirm)$/);
  if (req.method === 'POST' && gameplayMatch) {
    const [, id, action] = gameplayMatch;
    const body = await readJson(req);
    if (action === 'start' || action === 'messages') {
      const project = action === 'start' ? await sendGameplayMessage(id, body, signal, true)
        : await withChatImages(id, body, images => sendGameplayMessage(id, body, signal, false, images));
      json(res, 200, { project: publicProject(project) });
      return;
    }
    requireConnection();
    if (!isGameplayDraft(body) || (action === 'draft' && typeof body.baseUpdatedAt !== 'string')) {
      throw new HttpError(400, '玩法草稿数据不完整，请重新打开项目再提交。');
    }
    const project = await withProjectLock(id, () => updateState(next => {
      const current = getProject(next.projects, id);
      const gameplay = getGameplay(current);
      requireCurrentDraft(current, body.baseUpdatedAt, '玩法');
      const draft = normalizeGameplayDraft(body, gameplay.draft.openQuestions);
      const step = gameplayStep(draft);
      if (action === 'draft' && gameplay.step === 'done' && !staleWorkflowStages(current).gameplay) {
        throw new HttpError(409, '这份玩法稿已确认。修改后可以重新确认。');
      }
      if (action === 'confirm' && step !== 'review') {
        throw new HttpError(400, '先补齐核心循环、操作方式、胜利条件和失败条件，再确认。');
      }
      rememberDraftFeedback(current, 'gameplay', action, gameplay.draft, draft);
      gameplay.draft = draft;
      gameplay.step = action === 'confirm' ? 'done' : step;
      if (action === 'confirm') {
        gameplay.confirmedConceptFingerprint = conceptFingerprint(current.concept);
        captureWorkflowBaseline(current, 'gameplay');
        ensureProduction(current);
        ensureArtReview(current);
      }
      current.updatedAt = new Date().toISOString();
      return current;
    }));
    json(res, 200, { project: publicProject(project) });
    return;
  }
  const artMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/art\/(start|messages|draft|confirm)$/);
  if (req.method === 'POST' && artMatch) {
    const [, id, action] = artMatch;
    const body = await readJson(req);
    if (action === 'start' || action === 'messages') {
      const project = action === 'start' ? await sendArtMessage(id, body, signal, true)
        : await withChatImages(id, body, images => sendArtMessage(id, body, signal, false, images));
      json(res, 200, { project: publicProject(project) });
      return;
    }
    requireConnection();
    if (!isArtDraft(body) || (action === 'draft' && typeof body.baseUpdatedAt !== 'string')) {
      throw new HttpError(400, '美术草稿数据不完整，请重新打开项目再提交。');
    }
    const project = await withProjectLock(id, () => updateState(next => {
      const current = getProject(next.projects, id);
      const art = getArtReview(current);
      requireCurrentDraft(current, body.baseUpdatedAt, '美术');
      const draft = normalizeArtDraft(body);
      const step = artStep(draft);
      if (action === 'draft' && art.step === 'done' && !staleWorkflowStages(current).art) {
        throw new HttpError(409, '这份美术稿已确认。修改后可以重新确认。');
      }
      if (action === 'confirm') {
        if (step !== 'review') throw new HttpError(400, '先补齐画面风格、场景设计和重点动作表现，再确认。');
        if (draft.palette.length < 3 || draft.palette.length > 7 || !draft.palette.every(color => /^#[\da-f]{6}$/i.test(color))) {
          throw new HttpError(400, '请确认 3 到 7 个六位十六进制色值，例如 #34704F。');
        }
        draft.palette = draft.palette.map(color => color.toLowerCase());
        current.production.art = draft;
      }
      rememberDraftFeedback(current, 'art', action, art.draft, draft);
      art.draft = draft;
      art.step = action === 'confirm' ? 'done' : step;
      if (action === 'confirm') captureWorkflowBaseline(current, 'art');
      current.updatedAt = new Date().toISOString();
      return current;
    }));
    json(res, 200, { project: publicProject(project) });
    return;
  }
  const stageChatMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/assistant\/(type|engine|build|versions|tests|issues)\/messages$/);
  if (req.method === 'POST' && stageChatMatch) {
    const [, id, stage] = stageChatMatch;
    const body = await readJson(req);
    const project = await withChatImages(id, body, images => sendStageChatMessage(id, stage, body, signal, images));
    json(res, 200, { project: publicProject(project) });
    return;
  }
  const productionMatch = pathname.match(/^\/api\/projects\/([\w-]+)\/production\/([\w-]+)$/);
  if (req.method === 'POST' && productionMatch) {
    const [, id, action] = productionMatch;
    const body = await readJson(req);
    if (action === 'build') {
      const job = await startProductionBuild(id, body);
      if (body.trackProgress === true) {
        const project = getProject(state.projects, id);
        json(res, 202, { project: publicProject(project), run: project.buildRun });
      } else {
        const result = await job.result;
        if (result.status) throw new HttpError(result.status, result.run.error);
        json(res, 200, { ...result, project: publicProject(result.project) });
      }
      return;
    }
    if (action !== 'visual-review') requireConnection();
    if (action === 'repair-test') {
      const { project, repair } = await startTestRepair(id, body);
      json(res, repairIsRunning(repair) ? 202 : 200, { project: publicProject(project), repair });
      return;
    }
    if (testRepairJobs.has(id)) throw new HttpError(409, '此项目正在生成修复候选，可在测试反馈里查看进度。');
    const result = await withProjectLock(id, async () => {
      const original = getProject(state.projects, id);
      const project = structuredClone(original);
      if (action === 'art' && project.artReview?.step !== 'done') {
        throw new HttpError(409, '请先在美术阶段核对并确认完整的美术稿。');
      }
      const requiresAI = needsProductionAI(action);
      const connection = requiresAI ? getConnection(body.connectionId) : supportsProductionFeedbackAI(action)
        ? state.connections.find(item => item.id === body.connectionId && item.type !== 'openai-image') || chatConnection(project)
        : null;
      const settings = connection && { ...connection, apiKey: keys.get(connection.id) };
      const issue = action === 'fix' && original.production?.issues.find(item => item.id === body.issueId);
      const source = issue && original.production.builds.find(build => build.id === (issue.candidateBuildId || issue.buildId));
      const outcome = await executeProductionAction(project, action, body, settings, signal, source ? await versionBuildInputs(original, source, settings) : undefined);
      if (!outcome.project) return outcome;
      if (signal.aborted) throw new HttpError(408, '本次操作已取消。');
      const saved = await updateState(next => {
        const current = getProject(next.projects, id);
        preserveCompletedFeedback(original.production, current.production, outcome.project.production);
        current.production = outcome.project.production;
        if (action === 'type' || action === 'engine') captureWorkflowBaseline(current, action);
        if (action === 'art') {
          const art = ensureArtReview(current);
          art.draft = normalizeArtDraft({ ...art.draft, ...current.production.art });
          current.production.art = art.draft;
        }
        if (requiresAI && connection && next.connections.some(item => item.id === connection.id)) {
          current.connectionId = connection.id;
        }
        current.updatedAt = new Date().toISOString();
        return current;
      });
      if (outcome.review) queueProductionFeedback(saved, outcome.review, settings);
      return { ...outcome, project: saved };
    });
    json(res, 200, result.project ? { ...result, project: publicProject(result.project) } : result);
    return;
  }
  throw new HttpError(404, '找不到这个操作。');
}

let origin;
function validHost(req) {
  const port = server.address().port;
  return req.headers.host === `127.0.0.1:${port}` || req.headers.host === `localhost:${port}`;
}

const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const ancestors = ['/play', '/football', '/scratch'].includes(req.url?.split('?')[0]) ? "'self'" : "'none'";
  const referenceImages = 'https://drop-assets.ea.com https://img.konami.com https://cms-assets.unrealengine.com https://img.itch.zone https://ashorthike.com https://rawfury.com';
  res.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob: ${referenceImages}; font-src 'self'; base-uri 'none'; form-action 'self'; frame-src 'self'; frame-ancestors ${ancestors}`);
  handle(req, res).catch(error => {
    if (res.destroyed) return;
    if (!(error instanceof HttpError || error instanceof ProductionError || error instanceof ChatAttachmentError) && !error.status) {
      console.error('工作台请求失败。', error.code || error.name);
    }
    json(res, error.status || 500, { error: error.status ? error.message : '工作台没有完成这次操作，请重试。' });
  });
});

const port = Number(process.env.GAME_WORKBENCH_PORT ?? 4371);
server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${port} 已占用。可以打开现有工作台，或调整 GAME_WORKBENCH_PORT 后重启。`);
  } else {
    console.error('工作台无法启动。', error.code || error.name);
  }
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  origin = `http://127.0.0.1:${server.address().port}`;
  console.log(`工作台已启动 ${origin}`);
  queueEligibleVisualStyles();
});
