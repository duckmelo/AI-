'use strict';

const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map((element) => [element.id, element]));
const phases = {
  concept: {
    name: '概念',
    title: '聊概念',
    draftTitle: '概念稿',
    confirmLabel: '确认概念，进入玩法',
    confirmedStatus: '概念已确认。下一阶段是确定玩法。',
    reviewStatus: '概念稿待确认。确认后进入玩法阶段。',
    incompleteStatus: '填写概念、游玩瞬间和首版范围后即可确认。',
    placeholder: '说说你想做的游戏……',
    inputLabel: '描述游戏点子',
    pendingText: '正在整理想法…',
    nextPhase: 'gameplay',
    steps: ['idea', 'experience', 'scope', 'review'],
    progress: elements.progressSteps,
    emptyChat: elements.chatEmpty,
    fieldGroup: elements.conceptDraftFields,
    fields: {
      summary: elements.conceptSummary,
      moment: elements.conceptMoment,
      scope: elements.conceptScope,
      validation: elements.conceptValidation,
      confirmed: elements.conceptConfirmed,
      openQuestions: elements.conceptOpenQuestions,
    },
    required: ['summary', 'moment', 'scope'],
  },
  gameplay: {
    name: '玩法',
    title: '确定玩法',
    draftTitle: '玩法稿',
    confirmLabel: '确认玩法，进入美术',
    confirmedStatus: '玩法已确认。',
    reviewStatus: '玩法稿待核对。确认后进入美术阶段。',
    incompleteStatus: '填写核心循环、操作、获胜和失败条件后即可确认。',
    placeholder: '说说玩家会怎么操作、怎么完成目标……',
    inputLabel: '描述游戏玩法',
    pendingText: '正在整理玩法…',
    openingText: '正在准备第一个玩法问题…',
    nextPhase: 'art',
    steps: ['loop', 'controls', 'conditions', 'review'],
    progress: elements.gameplayProgressSteps,
    emptyChat: elements.gameplayChatEmpty,
    fieldGroup: elements.gameplayDraftFields,
    fields: {
      loop: elements.gameplayLoop,
      controls: elements.gameplayControls,
      winCondition: elements.gameplayWinCondition,
      loseCondition: elements.gameplayLoseCondition,
      openQuestions: elements.gameplayOpenQuestions,
    },
    required: ['loop', 'controls', 'winCondition', 'loseCondition'],
  },
  art: {
    name: '美术',
    title: '确定美术风格',
    draftTitle: '美术稿',
    confirmLabel: '确认美术，进入类型',
    confirmedStatus: '美术已确认。下一阶段是确定游戏类型。',
    reviewStatus: '美术稿待核对。确认后进入类型阶段。',
    incompleteStatus: '填写美术风格、场景设计、核心动作表现和色板后即可确认。',
    placeholder: '说说你喜欢的画面、场景和动作表现……',
    inputLabel: '描述游戏美术方向',
    pendingText: '正在整理美术方向…',
    openingText: '正在准备第一个美术问题…',
    nextPhase: 'type',
    steps: ['style', 'scene', 'highlight', 'review'],
    progress: elements.artProgressSteps,
    emptyChat: elements.artChatEmpty,
    fieldGroup: elements.artDraftFields,
    fields: {
      style: elements.artStyle,
      scene: elements.artScene,
      highlight: elements.artHighlight,
      palette: elements.artPalette,
      notes: elements.artNotes,
      openQuestions: elements.artOpenQuestions,
    },
    required: ['style', 'scene', 'highlight'],
  },
};
const conceptModes = {
  producer: {
    name: '制作人评审',
    function: '对照同类玩法，判断首版风险',
    heading: '把已有构思交给制作人评审',
    introduction: '贴上你的构思。你选择的 AI 会先查公开的玩法先例和数据，再给出制作人判断。资料暂缺时，仍会给出首版验证建议。',
    placeholder: '贴上现有构思，或说说你最想评估的地方……',
    pending: '正在查找相似玩法并整理制作人评审…',
    prompts: [['评估足球游戏构思', '我想做一款节奏快、动作夸张的网页足球游戏，玩家观察后卫的封堵站位，再换角度踢弧线球破门。请先查相似玩法和公开表现，再判断这个设计最值得验证什么。']],
  },
  planner: {
    name: '策划共创',
    function: '从已有点子定下核心体验和首版',
    heading: '从一个想做的瞬间聊起',
    introduction: '说一个画面、动作或感受。每轮一起定清一件会改变游玩的事，最后核对代表瞬间和首版范围。',
    placeholder: '说说你想到的画面、动作，或想让玩家感受到什么……',
    pending: '正在整理体验与待决定的问题…',
    prompts: [
      ['雨夜便利店找猫', '我想做一个雨夜便利店找猫的游戏。'],
      ['在山顶开一家小店', '我想做一个在山顶开小店的游戏。'],
    ],
  },
  explorer: {
    name: '灵感发散',
    function: '聊喜欢的体验，试几个原创点子',
    heading: '先聊点你爱玩的',
    introduction: '聊聊一个难忘的游玩瞬间，或直接看几个能想象怎么玩的点子。喜欢其中一部分，也可以拼在一起。',
    placeholder: '比如：我喜欢那种玩几分钟就能发生意外的游戏……',
    pending: '正在整理下一轮灵感…',
    prompts: [['快节奏的足球', '关键词：快节奏的足球、夸张的反转、浏览器。给我几个体验不同的游戏概念。']],
  },
};
const conceptDirectionFields = ['summary', 'moment', 'scope', 'validation'];
const assessmentLabels = { strength: '亮点', risk: '风险', question: '待核对', fit: '适配' };
const conceptResearchLabels = { similar: '找到相似玩法', none_found: '本次未找到直接先例', unavailable: '公开资料暂不可用' };
const emptyGameplay = {
  step: 'loop', messages: [],
  draft: { loop: '', controls: '', winCondition: '', loseCondition: '', openQuestions: [] },
};
const emptyArt = {
  step: 'style', messages: [],
  draft: { style: '', scene: '', highlight: '', palette: [], notes: '', openQuestions: [] },
};

let connections = [];
let projects = [];
let activeProjectId = '';
let loaded = false;
let creating = false;
let connecting = false;
let removing = '';
let editingModel = null;
const customConnectionModel = ':custom:';
const modelShortcuts = [...document.querySelectorAll('[data-model-for]')];

const chatDrafts = new Map();
const quickAnswers = new Map();
const directionDiscussions = new Map();
const draftEdits = new Map();
const appliedDraftFeedback = new Map();
const showDraft = new Map();
const viewedPhases = new Map();
const artViews = new Map();
const chatErrors = new Map();
const draftErrors = new Map();
const pendingMessages = new Map();
const pendingDrafts = new Map();
const pendingConceptActions = new Map();
const conceptActionNotices = new Map();
const attemptedKickoff = new Set();
const kickoffFailures = new Set();
const compactLayout = window.matchMedia('(max-width: 850px)');
let renderedChatKey = '';
let renderedMessages;
let renderedPending;
let renderedConceptMode;
let renderedConceptSelection;

const selectionKey = 'game-workbench.ai-selections';
const projectKey = 'game-workbench.active-project';
const phaseButtons = [...elements.phaseNav.querySelectorAll('[data-phase]')];
const lockedPhaseHints = new Map(phaseButtons.map((button) => [button.dataset.phase, button.title]));
const phaseNames = new Map(phaseButtons.map((button) => [button.dataset.phase, button.textContent.trim()]));
const workflowGroups = [
  ['游戏设计', ['concept', 'gameplay', 'art']],
  ['制作准备与构建', ['type', 'engine', 'build']],
  ['试玩与迭代', ['versions', 'tests', 'issues']],
];
const workflowMilestones = workflowGroups.slice(0, 2).flatMap(([, stages]) => stages);
const productionUI = createProductionUI({
  elements, request, replaceProject, currentProject, selectedConnection, renderWorkspace, selectPhase, conversationBusy,
  openTask: options => projectTasksUI.open(options),
});
const visualStylesUI = createVisualStylesUI({
  elements,
  request,
  currentProject,
  openImageConnections,
  canApply: canApplyVisualDraft,
  conflictsFor: visualDraftConflicts,
  applyCandidate: applyVisualDraft,
  onSelectionChanged: () => stageChatUI.refreshContext(),
});
const stageChatUI = createStageChatUI({
  elements, request, selectedConnection, renderConnectionSelect, chooseConnection,
  contextFor: stageChatContext, isArtBusy: project => pendingDrafts.has(phaseKey(project, 'art')) || productionUI.isBusy(project),
  acceptReply: acceptStageChatReply, renderWorkspace,
});
const chatAttachmentUI = createChatAttachmentUI({
  composer: elements.chatForm, input: elements.chatAttachmentInput, trigger: elements.chatAttachmentAdd,
  list: elements.chatAttachmentList, error: elements.chatAttachmentError, request,
  onChange: () => {
    const project = currentProject();
    if (project && !elements.conversationArea.hidden && !elements.chatArea.hidden) updateComposer(project);
  },
});
const localOperationsUI = createLocalOperationsUI({ elements, request, currentProject, viewedPhase, selectedConnection,
  openTask: taskId => projectTasksUI.open({ taskId }), onProject(project) { replaceProject(project); renderWorkspace(); } });
const projectTasksUI = createProjectTasksUI({
  elements, currentProject, request, selectedConnection, openLocalOperations: localOperationsUI.open,
  onProject(project) { replaceProject(project); renderWorkspace(); },
  openTest({ buildId, testId }) {
    return productionUI.focusWorkflow(currentProject(), { phase: 'tests', buildId, testId, action: testId ? 'result' : 'prepare' });
  },
  openVersion({ buildId }) {
    return productionUI.focusWorkflow(currentProject(), { phase: 'versions', buildId, action: 'preview' });
  },
});
initializeLocalLayout({ elements, currentProject, request, openLocalOperations: localOperationsUI.open, onProject(project) {
  replaceProject(project);
  renderWorkspace();
} });
createProjectDocumentsUI({
  elements, request, currentProject, selectedConnection,
  viewedPhase: project => isVisualPreview(project) ? 'art' : viewedPhase(project),
});
let visualPreviewProjectId = '';
let lastRenderedPhase = '';
let aiSelections = {};
try {
  aiSelections = JSON.parse(localStorage.getItem(selectionKey) || '{}') || {};
  activeProjectId = localStorage.getItem(projectKey) || '';
} catch {
  // The workbench also works when browser storage is unavailable.
}

function savePreference(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Preferences stay available for the current page session.
  }
}

async function request(path, method = 'GET', body) {
  const options = { method };
  if (body instanceof Blob) {
    options.headers = { 'Content-Type': body.type };
    options.body = body;
  } else if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('工作台连接中断了。请检查本地工作台是否仍在运行，再试一次。');
  }

  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error || '工作台暂时无法完成这次操作，请重试。');
  }
  return result;
}

function textElement(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

function useIcon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  icon.setAttribute('class', 'icon small');
  icon.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#icon-${name}`);
  icon.append(use);
  return icon;
}

for (const button of phaseButtons) {
  const indicator = textElement('span', 'phase-indicator', '');
  indicator.setAttribute('aria-hidden', 'true');
  indicator.append(useIcon('check'), useIcon('lock'));
  button.replaceChildren(indicator, textElement('span', 'phase-nav-name', phaseNames.get(button.dataset.phase)),
    textElement('span', 'phase-nav-status', ''));
}

function showError(element, message = '') {
  if (!element) return;
  element.textContent = message;
  element.hidden = !message;
}

function currentProject() {
  return projects.find((project) => project.id === activeProjectId);
}

function artView(project) {
  return artViews.get(project.id) || 'board';
}

function isVisualPreview(project) {
  return project.step === 'done' && project.id === visualPreviewProjectId;
}

function viewedPhase(project) {
  const selected = viewedPhases.get(project.id);
  if (selected && isPhaseUnlocked(project, selected)) return selected;
  const stale = project.workflowImpact?.stages || {};
  if (project.step !== 'done') return 'concept';
  if (project.gameplay?.step !== 'done' || stale.gameplay) return 'gameplay';
  if (project.artReview?.step !== 'done' || stale.art) return 'art';
  if (stale.type) return 'type';
  if (stale.engine) return 'engine';
  return productionUI.defaultStage(project) || 'art';
}

function isPhaseUnlocked(project, phase) {
  if (phase === 'concept') return true;
  if (['versions', 'tests', 'issues'].includes(phase)) return Boolean(project.production?.builds?.length);
  const stale = project.workflowImpact?.stages || {};
  if (phase === 'gameplay') return project.step === 'done';
  if (phase === 'art') return project.step === 'done' && project.gameplay?.step === 'done' && !stale.gameplay;
  if (stale.gameplay || stale.art || (phase !== 'type' && stale.type) || (phase === 'build' && stale.engine)) return false;
  return project.artReview?.step === 'done' && productionUI.isUnlocked(project, phase);
}

function currentBuildFor(project) {
  const { builds = [], activeBuildId } = project.production || {};
  return builds.find(build => build.id === activeBuildId) || builds[0];
}

function testEvidence(project, buildId) {
  const records = (project.production?.tests || []).filter(test => test.buildId === buildId);
  return { manual: records.find(test => test.mode === 'manual'), automatic: records.find(test => test.mode === 'auto') };
}

function historicalWorkflowStep(project) {
  const { builds = [], tests = [], issues = [], activeBuildId, stableBuildId } = project.production || {};
  const active = currentBuildFor(project);
  if (!active) return null;
  const candidates = issues.filter(issue => issue.candidateBuildId);
  const ranked = [...candidates].sort((first, second) => Number(second.buildId === active.id) - Number(first.buildId === active.id));
  for (const issue of ranked) {
    const candidate = builds.find(build => build.id === issue.candidateBuildId);
    if (!candidate) continue;
    const original = tests.find(test => test.id === candidate.promotion?.sourceTestId) ||
      tests.find(test => test.repair?.candidateBuildId === candidate.id) || tests.find(test => test.id === issue.testId && test.passed === false);
    const retest = tests.find(test => test.mode === 'manual' && test.buildId === candidate.id && test.issueId === issue.id &&
      (!original || test.sourceTestId === original.id));
    const accepted = candidate.promotion?.canRestore ?? retest?.passed;
    if (issue.state === 'closed' && !accepted) continue;
    if (accepted && (candidate.id === activeBuildId || candidate.id === stableBuildId)) continue;
    if (accepted) return { phase: 'versions', action: 'preview', buildId: candidate.id, testId: retest?.id,
      label: `核对 ${candidate.label} 并选择版本`, detail: `${candidate.label} 的关联人工复测已通过。` };
    const base = builds.find(build => build.id === (original?.buildId || issue.buildId));
    return { phase: 'tests', action: 'retest', buildId: candidate.id, testId: original?.id, issueId: issue.id,
      label: `复测 ${candidate.label}`, detail: base ? `从 ${base.label} 的反馈进入候选复测。` : '打开问题对应的候选复测。' };
  }
  const running = tests.find(test => test.repair?.status === 'queued' || test.repair?.status === 'running');
  if (running) return { phase: 'tests', action: 'repair', testId: running.id, buildId: running.buildId,
    label: '查看候选生成进度', detail: '对应修复正在生成。' };
  const { manual, automatic } = testEvidence(project, active.id);
  if (manual?.passed === false) return { phase: 'tests', action: 'repair', testId: manual.id, buildId: active.id,
    label: `查看 ${active.label} 的失败记录`, detail: '从失败反馈进入修复。' };
  if (automatic?.passed === false) return { phase: 'tests', action: 'result', testId: automatic.id, buildId: active.id,
    label: `查看 ${active.label} 的检查结果`, detail: '配置检查有未通过项。' };
  if (!manual) return { phase: 'tests', action: 'prepare', buildId: active.id, label: `测试 ${active.label}`,
    detail: active.id === activeBuildId ? '打开当前版本的人工试玩入口。' : '打开已有版本的人工试玩入口。' };
  const unresolved = issues.find(issue => issue.state !== 'closed');
  if (unresolved) return { phase: 'issues', action: 'result', issueId: unresolved.id, buildId: unresolved.buildId,
    label: '打开待处理问题', detail: unresolved.title };
  return { phase: 'versions', action: 'preview', buildId: active.id, label: `查看 ${active.label}`, detail: '打开该版本的试玩预览。' };
}

function workflowStages(project) {
  const production = project.production || {};
  const versions = production.builds || [];
  const active = currentBuildFor(project);
  const current = versions.find(build => build.id === production.activeBuildId);
  const { manual, automatic } = testEvidence(project, active?.id);
  const stale = project.workflowImpact?.stages || {};
  const buildImpact = project.workflowImpact?.builds?.[active?.id];
  const issues = production.issues || [];
  const openIssues = issues.filter((issue) => issue.state !== 'closed').length;
  const stages = {};
  for (const phase of phaseNames.keys()) {
    const prerequisite = lockedPhaseHints.get(phase);
    if (!isPhaseUnlocked(project, phase)) {
      stages[phase] = { status: 'locked', label: stale[phase] ? '上游待复核' : '待解锁', detail: prerequisite };
      continue;
    }
    if (stale[phase]) {
      stages[phase] = { status: 'review', label: '待复核', detail: stale[phase].changes.map(change => change.label).join('、') + '有变动' };
      continue;
    }
    const state = phaseState(project, phase);
    if (phases[phase]) {
      const done = state.step === 'done';
      const ready = canConfirmDraft(phase, draftValues(project, phase));
      const started = Boolean(state.messages?.length || Object.values(savedDraft(project, phase)).some(value => value?.length));
      stages[phase] = done ? { status: 'done', label: '已确认' }
        : ready ? { status: 'review', label: '待核对' }
          : started ? { status: 'active', label: '进行中' } : { status: 'ready', label: '可开始' };
    } else if (phase === 'type' || phase === 'engine') {
      const setting = production[phase];
      stages[phase] = setting ? { status: 'done', label: '已确认', detail: phase === 'type' ? setting.genre
        : ({ canvas2d: 'Canvas 2D', 'webgl-football': 'WebGL 3D 足球', scratch2d: 'Canvas 2D · 桌面刮票' })[project.buildPlan?.engine || setting.id] } : { status: 'ready', label: '可设置' };
    } else if (phase === 'build') {
      const { buildRun, buildPlan } = project;
      const result = versions.find(build => build.id === buildRun?.buildId) || (!current && active?.productionCandidate ? active : null);
      if (['queued', 'running'].includes(buildRun?.status)) stages[phase] = { status: 'active', label: '制作中' };
      else if (result?.productionCandidate && result.id !== current?.id) stages[phase] = { status: 'review', label: '候选待核对', detail: result.label };
      else if (buildPlan?.legacyMismatch) stages[phase] = { status: 'attention', label: '需按稿重做', detail: `${active?.label || '旧版本'} 的玩法与稿件不符` };
      else stages[phase] = active ? { status: buildImpact?.changes.length ? 'review' : 'done',
        label: buildImpact?.changes.length ? '基于旧稿' : '可试玩', detail: active.label } : { status: 'ready', label: '待构建' };
    } else if (phase === 'versions') {
      stages[phase] = { status: 'ready', label: `${versions.length} 个版本`, detail: current?.label ? `当前 ${current.label}` : active?.productionCandidate ? `候选 ${active.label}` : '' };
    } else if (phase === 'tests') {
      const checks = automatic ? `配置${automatic.passed ? '通过' : '未通过'}` : '';
      const detail = [active?.label, checks].filter(Boolean).join(' · ');
      stages[phase] = manual ? { status: manual.passed ? 'done' : 'attention', label: manual.passed ? '人工通过' : '人工未通过', detail }
        : automatic ? { status: automatic.passed ? 'review' : 'attention', label: automatic.passed ? '待人工试玩' : '配置未通过', detail }
          : { status: 'ready', label: !current && active?.productionCandidate ? '候选待测' : '当前版待测', detail };
    } else {
      stages[phase] = openIssues ? { status: 'attention', label: `${openIssues} 项待处理` }
        : { status: 'ready', label: issues.length ? '问题已关闭' : '暂无问题' };
    }
  }
  return stages;
}

function nextWorkflowStep(project, stages) {
  const phase = workflowMilestones.find((id) => stages[id].status !== 'done');
  if (phase && phases[phase]) {
    const review = stages[phase].status === 'review';
    return { phase, review, label: review ? `核对${phases[phase].draftTitle}`
      : ({ concept: '继续聊概念', gameplay: '继续确定玩法', art: '查看视觉方向' })[phase],
    detail: project.workflowImpact?.stages?.[phase] ? stages[phase].detail
      : review ? '必填项已齐，核对后可以确认。' : stages[phase].label };
  }
  if (phase) return { phase, label: phase === 'build' && stages.build.label === '候选待核对' ? `核对 ${stages.build.detail} 制作候选`
    : phase === 'build' && stages.build.status === 'review' ? '根据已核对稿件制作新版'
    : ({ type: '核对游戏类型', engine: '核对制作引擎', build: '打开制作阶段' })[phase], detail: stages[phase].detail || stages[phase].label };
  return historicalWorkflowStep(project) || { phase: 'versions', label: '查看可试玩版本', detail: stages.versions.detail };
}

function renderWorkflowNavigation(project, phase, changedPhase) {
  const stages = workflowStages(project);
  for (const button of phaseButtons) {
    const id = button.dataset.phase;
    const stage = stages[id];
    const selected = id === phase;
    button.disabled = stage.status === 'locked';
    button.title = stage.detail || '';
    button.dataset.status = stage.status;
    button.querySelector('.phase-nav-status').textContent = stage.label;
    button.setAttribute('aria-pressed', String(selected));
    if (selected) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
    if (selected && changedPhase && compactLayout.matches) {
      requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    }
  }
  if (elements.projectOverviewDialog.open) renderProjectOverview(project, stages);
  return stages[phase];
}

function renderProjectOverview(project, stages = workflowStages(project)) {
  const completed = workflowMilestones.filter((phase) => stages[phase].status === 'done').length;
  const next = nextWorkflowStep(project, stages);
  const existing = historicalWorkflowStep(project);
  elements.projectOverviewName.textContent = project.title;
  elements.projectOverviewProgress.textContent = `已完成 ${completed} / ${workflowMilestones.length} 个首版里程碑`;
  elements.projectOverviewNextText.textContent = next.detail || '';
  elements.projectOverviewNext.firstElementChild.textContent = next.label;
  elements.projectOverviewExisting.hidden = !existing || existing.label === next.label;
  elements.projectOverviewTasks.hidden = !project.openTaskCount;
  elements.projectOverviewTasksText.textContent = `${project.openTaskCount || 0} 个任务进行中`;
  if (existing) {
    elements.projectOverviewExistingText.textContent = existing.detail;
    elements.projectOverviewExistingAction.textContent = existing.label;
  }
  elements.projectOverviewStages.replaceChildren(...workflowGroups.map(([label, phases]) => {
    const section = document.createElement('section');
    section.append(textElement('h3', '', label));
    for (const phase of phases) {
      const stage = stages[phase];
      const locked = stage.status === 'locked';
      const row = document.createElement(locked ? 'div' : 'button');
      row.className = 'project-overview-stage';
      row.dataset.status = stage.status;
      if (!locked) {
        row.type = 'button';
        row.dataset.overviewPhase = phase;
      }
      const title = textElement('span', 'overview-stage-title', '');
      title.append(textElement('strong', '', phaseNames.get(phase)), textElement('span', 'overview-stage-status', stage.label));
      row.append(title);
      if (stage.detail) row.append(textElement('small', '', stage.detail));
      section.append(row);
    }
    return section;
  }));
}

function phaseKey(project, phase = viewedPhase(project)) {
  return `${project.id}:${phase}`;
}

function phaseState(project, phase) {
  if (phase === 'gameplay') return project.gameplay || emptyGameplay;
  if (phase === 'art') return project.artReview || emptyArt;
  return project;
}

function phasePath(project, phase, action) {
  return `/api/projects/${encodeURIComponent(project.id)}${phase === 'concept' ? '' : `/${phase}`}/${action}`;
}

function conceptMode(project) {
  if (project.conceptMode === '' || Object.hasOwn(conceptModes, project.conceptMode)) return project.conceptMode;
  if (project.step === 'done' || phases.concept.required.every(field => project.concept?.[field])) return 'producer';
  return project.messages.length || project.concept?.summary ? 'planner' : '';
}

function conversationBusy(project) {
  if (pendingConceptActions.has(project.id)) return true;
  if (stageChatUI.isPending(project, 'art')) return true;
  return Object.keys(phases).some((phase) => {
    const key = phaseKey(project, phase);
    return pendingMessages.has(key) || pendingDrafts.has(key);
  });
}

function projectBusy(project) {
  return conversationBusy(project) || productionUI.isBusy(project);
}

function rememberProject(projectId) {
  if (activeProjectId !== projectId) visualPreviewProjectId = '';
  activeProjectId = projectId;
  savePreference(projectKey, projectId);
}

function replaceProject(project) {
  const previous = projects.find(({ id }) => id === project.id);
  const older = previous?.updatedAt && project.updatedAt && Date.parse(previous.updatedAt) > Date.parse(project.updatedAt);
  const latest = older ? previous : project;
  const other = older ? project : previous;
  const preserved = Object.entries(other?.stageChats || {}).filter(([phase, messages]) =>
    messages.length > (latest.stageChats?.[phase]?.length || 0));
  if (older && !preserved.length) return;
  const merged = preserved.length ? { ...latest, stageChats: { ...latest.stageChats, ...Object.fromEntries(preserved) } } : latest;
  projects = [merged, ...projects.filter(({ id }) => id !== project.id)];
}

function selectedConnection(project) {
  const available = textConnections();
  return available.find(({ id }) => id === aiSelections[project.id])
    || available.find(({ id }) => id === project.connectionId)
    || available[0];
}

function chooseConnection(project, id) {
  aiSelections[project.id] = id;
  savePreference(selectionKey, JSON.stringify(aiSelections));
  for (const select of [elements.connectionSelect, elements.productionConnectionSelect, elements.stageChatConnection]) {
    if ([...select.options].some(option => option.value === id)) select.value = id;
    renderModelShortcut(select, selectedConnection(project));
  }
  if (!elements.conversationArea.hidden && !elements.chatArea.hidden) updateComposer(project);
  stageChatUI.refreshContext();
}

function stageChatContext(project, phase) {
  if (phase === 'art') {
    const direction = visualStylesUI.selectedDirection(project.id);
    const body = direction ? { visualDirectionId: direction.id } : {};
    if (draftEdits.has(phaseKey(project, 'art'))) {
      body.artDraft = draftValues(project, 'art');
      body.baseUpdatedAt = project.updatedAt;
    }
    return { body, label: direction ? `视觉方向 · ${direction.title}` : '' };
  }
  const scope = productionUI.assistantContext?.(project, phase) || {};
  const { buildId, testId, issueId } = scope;
  const build = project.production?.builds?.find(item => item.id === buildId);
  const test = project.production?.tests?.find(item => item.id === testId);
  const issue = project.production?.issues?.find(item => item.id === issueId);
  const label = [build?.label, issue?.title || (test && (test.mode === 'auto' ? '自动测试' : '人工试玩'))].filter(Boolean).join(' · ');
  return { body: scope, label };
}

function acceptStageChatReply(project, phase, body) {
  replaceProject(project);
  if (phase !== 'art') return;
  const key = phaseKey(project, phase);
  if (body.artDraft) draftEdits.delete(key);
  appliedDraftFeedback.delete(key);
  draftErrors.delete(key);
}

function textConnections() {
  return connections.filter(({ type }) => type !== 'openai-image');
}

function connectionTypeName(type) {
  return { codex: 'Codex CLI', deepseek: 'DeepSeek API', 'openai-image': 'OpenAI 图像 API' }[type] || type;
}

function connectionName(connection) {
  return connection.name || connectionTypeName(connection.type);
}

function renderProjects() {
  const items = projects.map((project) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'project-item';
    button.dataset.projectId = project.id;
    button.title = project.title;
    button.append(textElement('span', 'project-item-name', project.title));
    if (project.id === activeProjectId) {
      button.classList.add('is-active');
      button.setAttribute('aria-current', 'true');
    }
    return button;
  });
  elements.projectList.replaceChildren(...items);
}

function renderSteps(project, phase) {
  const { steps, progress } = phases[phase];
  const step = project.workflowImpact?.stages?.[phase] ? 'review' : phaseState(project, phase).step;
  const active = step === 'done' ? steps.length : steps.indexOf(step);
  for (const item of progress.querySelectorAll('[data-step]')) {
    const index = steps.indexOf(item.dataset.step);
    item.classList.toggle('is-current', index === active);
    item.classList.toggle('is-complete', index < active);
    if (index === active) {
      item.setAttribute('aria-current', 'step');
    } else {
      item.removeAttribute('aria-current');
    }
  }
}

function renderAssessment(items) {
  const section = document.createElement('section');
  section.className = 'concept-assessment';
  section.append(textElement('h3', '', '制作人评审'));
  const list = document.createElement('ul');
  for (const item of items) {
    const row = document.createElement('li');
    const header = document.createElement('div');
    const badge = textElement('span', 'concept-assessment-badge', assessmentLabels[item.status] || '判断');
    badge.dataset.status = item.status;
    header.append(badge, textElement('strong', '', item.topic));
    const finding = textElement('p', 'concept-assessment-finding', '');
    finding.append(textElement('strong', '', '依据'), document.createTextNode(item.finding));
    row.append(header, finding);
    if (item.next) {
      const next = textElement('p', 'concept-assessment-next', '');
      next.append(textElement('strong', '', '下一步'), document.createTextNode(item.next));
      row.append(next);
    }
    list.append(row);
  }
  section.append(list);
  return section;
}

function conceptResearchLink(label, href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.origin === location.origin) return null;
  const link = textElement('a', '', label || url.hostname);
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function renderConceptResearchSources(sources, heading) {
  const list = document.createElement('ul');
  const seen = new Set();
  for (const source of sources || []) {
    const link = conceptResearchLink(source.title, source.url);
    if (!link || seen.has(link.href)) continue;
    seen.add(link.href);
    const item = document.createElement('li');
    item.append(link);
    list.append(item);
  }
  if (!list.childElementCount) return null;
  const section = document.createElement('div');
  section.className = 'concept-research-sources';
  section.append(textElement('strong', '', heading), list);
  return section;
}

function appendResearchDetail(parent, label, content) {
  if (!content) return;
  const row = document.createElement('p');
  row.append(textElement('strong', '', label), document.createTextNode(content));
  parent.append(row);
}

function renderConceptResearchComparison(comparison) {
  const card = document.createElement('article');
  card.className = 'concept-research-card';
  card.append(textElement('h4', '', comparison.title));
  appendResearchDetail(card, '相似玩法', comparison.overlap);

  const data = document.createElement('dl');
  data.className = 'concept-research-data';
  for (const evidence of comparison.evidence || []) {
    const link = conceptResearchLink('查看来源', evidence.url);
    if (!link || !evidence.label || !evidence.value) continue;
    link.setAttribute('aria-label', `查看${comparison.title}的${evidence.label}来源`);
    const value = textElement('dd', '', evidence.value);
    value.append(link);
    if (evidence.note) value.append(textElement('span', 'concept-research-data-note', evidence.note));
    const metric = document.createElement('div');
    metric.append(textElement('dt', '', evidence.label), value);
    data.append(metric);
  }
  if (data.childElementCount) card.append(textElement('strong', 'concept-research-data-label', '公开表现'), data);
  else appendResearchDetail(card, '公开表现', '本次未找到可核对的公开数据');

  appendResearchDetail(card, '对你的概念', comparison.analysis);
  const sources = renderConceptResearchSources(comparison.sources, '玩法资料');
  if (sources) card.append(sources);
  return card;
}

function renderConceptResearch(research) {
  const section = document.createElement('section');
  section.className = 'concept-research';
  const header = document.createElement('div');
  header.className = 'concept-research-heading';
  header.append(textElement('h3', '', '玩法先例与证据'));
  const status = conceptResearchLabels[research.status];
  if (status) {
    const badge = textElement('span', 'concept-research-status', status);
    badge.dataset.status = research.status;
    header.append(badge);
  }
  section.append(header);
  if (research.summary) section.append(textElement('p', 'concept-research-summary', research.summary));
  if (research.source) {
    const provenance = textElement('p', 'concept-research-provenance', research.source);
    const date = new Date(research.searchedAt);
    if (!Number.isNaN(date.valueOf())) {
      const time = textElement('time', '', date.toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }));
      time.dateTime = date.toISOString();
      provenance.append(document.createTextNode(' · '), time);
    }
    section.append(provenance);
  }
  if (research.comparisons?.length) {
    const comparisons = document.createElement('div');
    comparisons.className = 'concept-research-cards';
    comparisons.append(...research.comparisons.map(renderConceptResearchComparison));
    section.append(comparisons);
  }
  const sources = renderConceptResearchSources(research.sources, '检索资料');
  if (sources) section.append(sources);
  if (research.criteria?.length) {
    const list = document.createElement('ul');
    list.className = 'concept-research-criteria';
    for (const criterion of research.criteria) {
      const item = document.createElement('li');
      item.append(textElement('h5', '', criterion.label));
      if (criterion.judgment) item.append(textElement('p', '', criterion.judgment));
      appendResearchDetail(item, '怎么验证', criterion.test);
      list.append(item);
    }
    section.append(textElement('h4', 'concept-research-criteria-heading', '制作人玩法判断'), list);
  }
  const methodSources = renderConceptResearchSources(research.methodSources, '玩法设计课程与方法');
  if (methodSources) section.append(methodSources);
  return section;
}

function conceptDirectionChanges(direction) {
  return conceptDirectionFields.filter(field => direction?.changes?.[field]);
}

function conceptProposalStatus(project, message, directionId) {
  const latest = project.messages.findLast(item => item.role === 'assistant');
  const discussion = latest?.directionDiscussion;
  const discussed = discussion && !latest.directions?.length && discussion.messageId === message.id && discussion.directionId === directionId;
  if (message !== latest && !discussed) return '历史方向';
  if (message.conceptMode !== conceptMode(project)) {
    const role = conceptModes[message.conceptMode];
    return role ? `切换至${role.name}后可选` : '历史方向';
  }
  if (project.conceptSelection?.messageId === message.id) {
    return project.conceptSelection.canUndo ? '先撤回再选择' : '本轮已选定';
  }
  return '';
}

function canDiscussConceptDirection(project, message) {
  return message?.id && message.role === 'assistant' && message.conceptMode === conceptMode(project);
}

function discussionDirection(project, messageId, directionId) {
  const message = project.messages.find(item => item.id === messageId);
  return canDiscussConceptDirection(project, message) ? message.directions?.find(item => item.id === directionId) : null;
}

function selectedDirectionDiscussion(project, phase) {
  if (phase !== 'concept') return null;
  const selected = directionDiscussions.get(phaseKey(project, phase));
  if (!selected) return null;
  const direction = discussionDirection(project, selected.messageId, selected.directionId);
  return direction ? { ...selected, title: direction.title } : null;
}

function renderDirections(project, message) {
  const section = document.createElement('section');
  section.className = 'concept-directions';
  section.append(textElement('h3', '', message.directions.length > 1 ? '比较概念方向' : '建议方向'));
  const list = document.createElement('div');
  list.className = 'concept-direction-list';
  for (const direction of message.directions) {
    const card = document.createElement('article');
    card.className = 'concept-direction';
    const selected = project.conceptSelection?.messageId === message.id && project.conceptSelection.directionId === direction.id;
    card.classList.toggle('is-selected', selected);
    card.append(textElement('h4', '', direction.title), textElement('p', '', direction.experience));
    if (direction.impact) {
      const impact = textElement('p', 'concept-direction-impact', '');
      impact.append(textElement('strong', '', '制作取舍'), document.createTextNode(direction.impact));
      card.append(impact);
    }
    const fields = conceptDirectionChanges(direction);
    if (fields.length) {
      const details = document.createElement('details');
      details.append(textElement('summary', '', '查看会写入的内容'));
      const values = document.createElement('dl');
      for (const field of fields) {
        values.append(textElement('dt', '', fieldLabel(phases.concept.fields[field])), textElement('dd', '', direction.changes[field]));
      }
      details.append(values);
      card.append(details);
    }
    if (message.id && direction.id) {
      const actions = document.createElement('div');
      actions.className = 'concept-direction-actions';
      if (canDiscussConceptDirection(project, message)) {
        const discuss = textElement('button', 'button secondary concept-direction-discuss', '讨论这个方向');
        discuss.type = 'button';
        discuss.dataset.conceptDiscuss = direction.id;
        discuss.dataset.messageId = message.id;
        discuss.setAttribute('aria-label', `讨论这个方向，${direction.title}`);
        discuss.setAttribute('aria-pressed', 'false');
        actions.append(discuss);
      }
      if (fields.length) {
        const status = selected ? '已应用到概念稿' : conceptProposalStatus(project, message, direction.id);
        const apply = textElement('button', 'button concept-direction-apply', status || '应用到概念稿');
        apply.type = 'button';
        apply.dataset.conceptDirection = direction.id;
        apply.dataset.messageId = message.id;
        apply.dataset.applied = String(selected);
        apply.dataset.unavailable = String(Boolean(status));
        apply.setAttribute('aria-label', status ? `${direction.title}，${status}` : `应用${direction.title}到概念稿`);
        apply.disabled = Boolean(status);
        actions.append(apply);
      }
      if (actions.childElementCount) card.append(actions);
    }
    list.append(card);
  }
  section.append(list);
  return section;
}

function activeQuickReply(project, phase) {
  const message = phaseState(project, phase).messages.at(-1);
  if (message?.role !== 'assistant' || !message.id || !message.quickReply?.question || !message.quickReply.options?.length) return null;
  if (phase === 'concept' && message.conceptMode && message.conceptMode !== conceptMode(project)) return null;
  return message;
}

function selectedQuickOption(key, message) {
  const answer = quickAnswers.get(key);
  if (!message || answer?.messageId !== message.id) return null;
  return message.quickReply.options.find(option => option.id === answer.optionId) || null;
}

function renderQuickReply(message) {
  const section = document.createElement('section');
  section.className = 'chat-quick-reply';
  const question = textElement('h3', 'chat-quick-reply-question', message.quickReply.question);
  question.id = `quick-reply-question-${message.id}`;
  const options = document.createElement('div');
  options.className = 'chat-quick-reply-options';
  options.setAttribute('role', 'group');
  options.setAttribute('aria-labelledby', question.id);
  for (const option of message.quickReply.options) {
    const button = textElement('button', 'chat-quick-reply-option', '');
    button.type = 'button';
    button.dataset.quickReplyOption = option.id;
    button.dataset.messageId = message.id;
    button.setAttribute('aria-pressed', 'false');
    button.append(textElement('span', 'chat-quick-reply-label', option.label));
    if (option.description) button.append(textElement('span', 'chat-quick-reply-description', option.description));
    options.append(button);
  }
  section.append(question, options);
  return section;
}

function messageElement(message, isPending = false, conceptProject, showQuickReply = false) {
  const article = document.createElement('article');
  article.className = `message message-${message.role}`;
  if (isPending) article.classList.add('message-pending');
  const name = message.role === 'user' ? '你' : message.source || 'AI';
  const meta = textElement('div', 'message-meta', name);
  if (conceptProject && message.role === 'assistant') {
    const role = conceptModes[message.conceptMode || message.mode];
    if (role) meta.append(textElement('span', 'concept-message-role', role.name));
  }
  if (message.directionDiscussion?.title) {
    meta.append(textElement('span', 'message-discussion-target', `讨论方向 · ${message.directionDiscussion.title}`));
  }
  article.append(meta);
  if (message.text && !message.imageOnly) article.append(textElement('div', 'message-body', message.text));
  const images = renderChatImages(message.attachments);
  if (images) article.append(images);
  if (showQuickReply) article.append(renderQuickReply(message));
  else if (message.quickReply?.question && !message.text?.includes(message.quickReply.question)) {
    article.append(textElement('p', 'chat-quick-reply-history', message.quickReply.question));
  }
  if (conceptProject && message.conceptResearch) article.append(renderConceptResearch(message.conceptResearch));
  if (conceptProject && message.assessment?.length) article.append(renderAssessment(message.assessment));
  if (conceptProject && message.directions?.length) article.append(renderDirections(conceptProject, message));
  return article;
}

function conceptIntro(mode) {
  const role = conceptModes[mode];
  const intro = elements.conceptRoleEmpty.content.cloneNode(true);
  intro.querySelector('h2').textContent = role.heading;
  intro.querySelector('p').textContent = role.introduction;
  intro.querySelector('.concept-explore-actions').hidden = mode !== 'explorer';
  intro.querySelector('.starter-prompts').append(...role.prompts.map(([label, prompt]) => {
    const button = textElement('button', '', label);
    button.type = 'button';
    button.dataset.prompt = prompt;
    return button;
  }));
  return intro;
}

function renderChat(project, phase) {
  const key = phaseKey(project, phase);
  const { messages } = phaseState(project, phase);
  const pending = pendingMessages.get(key);
  const mode = phase === 'concept' ? conceptMode(project) : '';
  const selection = phase === 'concept' ? project.conceptSelection : undefined;
  if (renderedChatKey === key && renderedMessages === messages && renderedPending === pending
      && renderedConceptMode === mode && renderedConceptSelection === selection) return;
  const previousLast = renderedMessages?.at(-1);
  const last = messages.at(-1);
  const changedConversation = renderedChatKey !== key || renderedPending !== pending
    || renderedMessages?.length !== messages.length || (previousLast?.id || previousLast?.text) !== (last?.id || last?.text);
  const scrollTop = elements.chatMessages.scrollTop;
  renderedChatKey = key;
  renderedMessages = messages;
  renderedPending = pending;
  renderedConceptMode = mode;
  renderedConceptSelection = selection;

  if (!messages.length && !pending) {
    const intro = mode ? conceptIntro(mode) : phases[phase].emptyChat.content.cloneNode(true);
    elements.chatMessages.replaceChildren(intro);
    elements.chatLatest.hidden = true;
    return;
  }

  const conceptProject = phase === 'concept' ? project : undefined;
  const quickReply = activeQuickReply(project, phase);
  const records = messages.map((message) => messageElement(message, false, conceptProject, message === quickReply));
  if (pending) {
    const { directionDiscussion, attachments } = pending;
    const submitted = pending.text || attachments?.length;
    if (submitted) records.push(messageElement({ role: 'user', text: pending.text, directionDiscussion, attachments }));
    const text = pending.status || conceptModes[pending.mode]?.pending || (submitted ? phases[phase].pendingText : phases[phase].openingText);
    records.push(messageElement({ role: 'assistant', source: pending.source, text, mode: pending.mode, directionDiscussion }, true, conceptProject));
  }
  elements.chatMessages.replaceChildren(...records);
  if (!changedConversation && phase === 'concept') {
    elements.chatMessages.scrollTop = scrollTop;
    updateChatLatest();
  }
  else requestAnimationFrame(() => {
    if (renderedChatKey !== key) return;
    if (conceptProject && last?.conceptResearch && !pending) {
      const messageTop = records.at(-1).getBoundingClientRect().top;
      const chatTop = elements.chatMessages.getBoundingClientRect().top;
      elements.chatMessages.scrollTop += messageTop - chatTop - 12;
    } else {
      elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
    }
    updateChatLatest();
  });
}

function updateChatLatest() {
  const list = elements.chatMessages;
  elements.chatLatest.hidden = !renderedMessages?.length || list.scrollHeight - list.clientHeight - list.scrollTop < 145;
}

function renderConnectionSelect(project, select = elements.connectionSelect) {
  const selected = selectedConnection(project);
  const options = textConnections().map((connection) => {
    const label = connection.model ? `${connectionName(connection)} · ${connection.model}` : connectionName(connection);
    return new Option(label, connection.id);
  });
  select.replaceChildren(...options);
  select.value = selected?.id || '';
  select.disabled = !selected;
  renderModelShortcut(select, selected);
}

function supportsModelSelection(connection) {
  return connection?.type === 'codex' || connection?.type === 'deepseek';
}

function renderModelShortcut(select, connection) {
  const shortcut = modelShortcuts.find(button => button.dataset.modelFor === select.id);
  if (!shortcut) return;
  shortcut.hidden = !supportsModelSelection(connection);
  if (shortcut.hidden) return;
  const label = `更换 ${connectionName(connection)} 的模型`;
  shortcut.setAttribute('aria-label', label);
  shortcut.title = `${label} · ${connection.model || '默认设置'}`;
}

function savedDraft(project, phase) {
  if (phase === 'gameplay') return { ...emptyGameplay.draft, ...phaseState(project, phase).draft };
  if (phase === 'art') return { ...emptyArt.draft, ...phaseState(project, phase).draft };
  return project.concept;
}

function draftValues(project, phase) {
  return { ...savedDraft(project, phase), ...draftEdits.get(phaseKey(project, phase)) };
}

function canConfirmDraft(phase, values) {
  if (!phases[phase].required.every((field) => values[field]?.trim())) return false;
  return phase !== 'art' || (Array.isArray(values.palette) && values.palette.length >= 3 && values.palette.length <= 7
    && values.palette.every((color) => /^#[\da-f]{6}$/i.test(color)));
}

function fieldLabel(field) {
  return field.labels[0]?.firstChild?.textContent.trim() || '';
}

function feedbackText(value) {
  return Array.isArray(value) ? value.join('、') : value || '';
}

function renderFeedbackEntries(container, entries, compare) {
  container.replaceChildren(...entries.map(({ label, previous, value }) => {
    const row = document.createElement('div');
    const current = feedbackText(value);
    const was = feedbackText(previous);
    row.append(textElement('dt', '', label), textElement('dd', '', current || '本次已清空'));
    if (compare && was && was !== current) row.append(textElement('dd', 'draft-feedback-previous', `原内容：${was}`));
    return row;
  }));
}

function renderDraftFeedback(project, phase) {
  const key = phaseKey(project, phase);
  const feedback = appliedDraftFeedback.get(key) || project.draftFeedback?.[phase];
  const card = elements.draftFeedbackCard;
  card.hidden = !feedback;
  if (!feedback || card.signature === feedback) return;
  card.signature = feedback;
  elements.draftFeedbackTitle.textContent = feedback.title;
  elements.draftFeedbackGuidance.textContent = feedback.guidance;
  renderFeedbackEntries(elements.draftFeedbackEntries, feedback.entries, true);
  card.open = feedback.action === 'draft' || feedback.action === 'apply';
}

function renderStageRole(project, phase, preview) {
  const role = project.stageRoles?.[phase];
  const panel = elements.phaseRole;
  panel.hidden = preview || !role?.title;
  if (panel.hidden) {
    panel.open = false;
    panel.signature = '';
    return;
  }
  const signature = JSON.stringify([project.id, phase, role.id, role.title, role.description, role.revision]);
  if (panel.signature === signature) return;
  panel.signature = signature;
  panel.open = false;
  elements.phaseRoleTitle.textContent = role.title;
  elements.phaseRoleDescription.hidden = !role.description;
  elements.phaseRoleDescription.textContent = role.description || '';
  elements.phaseRoleRevision.hidden = !role.revision;
  elements.phaseRoleRevision.textContent = role.revision ? `技能修订 ${role.revision}` : '';
}

function renderPhaseHandoff(project, phase, preview) {
  const panel = elements.phaseHandoff;
  const previous = Object.keys(phases).find(name => phases[name].nextPhase === phase);
  const nextAlreadyConfirmed = phase === 'type' ? Boolean(project.production?.type) : phaseState(project, phase).step === 'done';
  const feedback = previous && project.draftFeedback?.[previous];
  panel.hidden = preview || nextAlreadyConfirmed || Boolean(project.workflowImpact?.stages?.[phase]) ||
    feedback?.destination !== phase || phaseState(project, previous).step !== 'done';
  if (panel.hidden || panel.signature === feedback) return;
  panel.signature = feedback;
  panel.open = false;
  elements.phaseHandoffTitle.textContent = feedback.title;
  elements.phaseHandoffGuidance.textContent = feedback.guidance;
  renderFeedbackEntries(elements.phaseHandoffEntries, feedback.entries, false);
}

function renderWorkflowImpact(project, phase, preview) {
  const active = currentBuildFor(project);
  const design = project.workflowImpact?.stages?.[phase];
  const version = project.workflowImpact?.builds?.[active?.id];
  elements.workflowImpactBanner.hidden = preview || (!design && !version);
  if (elements.workflowImpactBanner.hidden) return;
  const changes = design?.changes || version.changes;
  const title = design ? `${phaseNames.get(phase)}待复核` : changes.length ? `${active.label} 基于旧稿` : `${active.label} 可继续试玩`;
  const steps = [];
  if (design && phases[phase] && (phase !== 'art' || artView(project) !== 'review')) {
    steps.push({ phase, review: true, label: `核对${phases[phase].draftTitle}` });
  }
  const existing = historicalWorkflowStep(project);
  if (existing && existing.phase !== phase && existing.action !== 'preview') steps.push(existing);
  if (active && phase !== 'versions') steps.push({ phase: 'versions', action: 'preview', buildId: active.id, label: `查看 ${active.label}` });
  const signature = JSON.stringify([project.id, phase, title, changes, steps]);
  if (elements.workflowImpactBanner.signature === signature) return;
  elements.workflowImpactBanner.signature = signature;
  elements.workflowImpactTitle.textContent = title;
  elements.workflowImpactHint.textContent = changes.length ? changes.slice(0, 3).map(change => change.label).join('、') + '已变动' : '新制作需先核对当前设计。';
  elements.workflowImpactDetails.open = false;
  elements.workflowImpactDetails.classList.toggle('is-summary-only', !changes.length);
  elements.workflowImpactDetails.firstElementChild.tabIndex = changes.length ? 0 : -1;
  elements.workflowImpactChanges.replaceChildren(...changes.map(({ label, before, after }) => {
    const row = document.createElement('div');
    row.append(textElement('dt', '', label), textElement('dd', 'draft-feedback-previous', `原稿 ${before || '未填写'}`),
      textElement('dd', '', `当前 ${after || '未填写'}`));
    return row;
  }));
  elements.workflowImpactActions.replaceChildren(...steps.map(step => {
    const button = textElement('button', 'button secondary', step.label);
    button.type = 'button';
    button.addEventListener('click', () => openWorkflowStep(step));
    return button;
  }));
}

function renderDraftChecklist(phase, values, busy) {
  const { fields, required } = phases[phase];
  const names = phase === 'art' ? [...required, 'palette'] : required;
  const checks = names.map((name) => {
    const value = values[name];
    const complete = name === 'palette' ? Array.isArray(value) && value.length >= 3 && value.length <= 7 && value.every(color => /^#[\da-f]{6}$/i.test(color))
      : Boolean(value?.trim());
    return { name, label: fieldLabel(fields[name]), complete };
  });
  const signature = JSON.stringify([phase, busy, checks]);
  if (elements.draftChecklist.signature === signature) return;
  elements.draftChecklist.signature = signature;
  const completed = checks.filter(check => check.complete).length;
  elements.draftChecklistSummary.textContent = `必填项 ${completed} / ${checks.length}`;
  elements.draftChecklist.replaceChildren(...checks.map(({ name, label, complete }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'draft-field-link';
    button.dataset.draftField = name;
    button.dataset.complete = String(complete);
    button.setAttribute('aria-label', `${label}，${complete ? '已填写' : '待填写'}`);
    button.disabled = busy;
    button.append(complete ? useIcon('check') : textElement('span', 'draft-checklist-dot', ''), textElement('span', '', label));
    return button;
  }));
}

function updateDraftStatus(project, phase, values) {
  const key = phaseKey(project, phase);
  const config = phases[phase];
  const edits = draftEdits.get(key);
  const changed = Boolean(edits);
  const pending = pendingDrafts.get(key);
  const ready = canConfirmDraft(phase, values);
  const stale = Boolean(project.workflowImpact?.stages?.[phase]);
  const done = phaseState(project, phase).step === 'done' && !stale;
  const revisingArt = phase === 'art' && done && changed;
  const busy = projectBusy(project);
  renderDraftChecklist(phase, values, busy);
  elements.confirmConcept.disabled = busy || !ready || (done && !changed);
  const label = elements.confirmConceptLabel || elements.confirmConcept;
  label.textContent = pending === 'confirm' ? '正在核对并确认…' : config.confirmLabel;
  elements.saveConceptDraft.hidden = done;
  elements.saveConceptDraft.disabled = done || busy || !changed;
  elements.saveConceptDraft.textContent = pending === 'draft' ? '正在核对改动…' : '保存并核对';
  elements.conceptDraftSaveState.hidden = done && !revisingArt;
  const changedLabels = Object.keys(edits || {}).map(name => fieldLabel(config.fields[name]));
  elements.conceptDraftSaveState.textContent = pending === 'draft' ? '正在核对改动…'
    : changed ? `待提交的改动：${changedLabels.join('、')}` : '草稿已保存';
  elements.conceptDraftSaveState.classList.toggle('is-dirty', changed);
  const questionCount = done && !revisingArt ? 0 : values.openQuestions?.length || 0;
  const questionHint = phase === 'concept' ? '待决定事项，可在对话中继续核对。' : '待核对事项，可继续讨论。';
  elements.conceptOpenQuestionsHint.hidden = questionCount === 0;
  elements.conceptOpenQuestionsHint.textContent = questionCount ? `还有 ${questionCount} 个${questionHint}` : '';
  for (const [name, field] of Object.entries(config.fields)) {
    const marker = field.labels[0]?.querySelector('.draft-field-dirty');
    if (marker) marker.hidden = !edits || !Object.hasOwn(edits, name);
  }
  elements.conceptStatus.hidden = false;
  const error = draftErrors.get(key);
  elements.conceptStatus.classList.toggle('error-text', Boolean(error));
  if (error) elements.conceptStatus.textContent = error;
  else if (pending === 'confirm') elements.conceptStatus.textContent = '正在核对必填项，并准备带入下一阶段。';
  else if (done && !changed) elements.conceptStatus.textContent = config.confirmedStatus;
  else if (ready && stale) elements.conceptStatus.textContent = '上游稿件已修改。请核对后重新确认这份稿件。';
  else if (ready) elements.conceptStatus.textContent = changed ? '必填项齐全，可以核对这次改动后确认。' : config.reviewStatus;
  else {
    const missing = config.required.filter(name => !values[name]?.trim()).map(name => fieldLabel(config.fields[name]));
    if (phase === 'art') {
      const palette = values.palette || [];
      const invalid = palette.filter(color => !/^#[\da-f]{6}$/i.test(color));
      if (invalid.length) missing.push(`修正色值 ${invalid.slice(0, 2).join('、')}`);
      else if (palette.length < 3 || palette.length > 7) missing.push(`色板需 3 到 7 种颜色，当前 ${palette.length} 种`);
    }
    elements.conceptStatus.textContent = missing.length ? `待核对：${missing.join('、')}` : config.incompleteStatus;
  }
}

function renderDraft(project, phase = viewedPhase(project)) {
  const key = phaseKey(project, phase);
  const values = draftValues(project, phase);
  const hasDraft = draftEdits.has(key) || Object.values(values).some((value) => value?.length);
  const editorOnly = phase === 'art' && artView(project) === 'review';
  const visible = editorOnly || (showDraft.get(key) ?? (hasDraft && !compactLayout.matches));
  elements.conceptPanel.hidden = !visible;
  elements.chatArea.inert = visible && compactLayout.matches && !editorOnly;
  elements.conceptHeading.textContent = phases[phase].draftTitle;
  elements.closeDraft.hidden = editorOnly;
  elements.conceptToggle.hidden = editorOnly;
  elements.conceptToggle.setAttribute('aria-expanded', String(visible));
  elements.conceptToggle.classList.toggle('is-active', visible);
  if (elements.draftToggleLabel) {
    const title = phases[phase].draftTitle;
    const needsReview = phaseState(project, phase).step === 'review' || project.workflowImpact?.stages?.[phase];
    elements.draftToggleLabel.textContent = visible ? `收起${title}` : needsReview ? `核对${title}` : title;
  }
  if (phase === 'art') {
    const hint = '填写 3 到 7 个 #RRGGBB 色值，以逗号或换行分隔。';
    elements.artPaletteHint.textContent = project.productionHint?.engine === 'webgl-football'
      ? `${hint}前三项依次用于球场、主队、客队，第四项可用于弧线强调色。` : hint;
  }

  const busy = projectBusy(project);
  for (const [name, { fieldGroup, fields }] of Object.entries(phases)) {
    const active = name === phase;
    fieldGroup.hidden = !active;
    for (const [fieldName, field] of Object.entries(fields)) {
      field.disabled = !active || busy;
      if (!active) continue;
      const value = values[fieldName];
      const formatted = Array.isArray(value) ? value.join(fieldName === 'palette' ? ', ' : '\n') : value || '';
      if (field.value !== formatted) field.value = formatted;
    }
  }
  updateDraftStatus(project, phase, values);
  renderDraftFeedback(project, phase);
}

function updateComposer(project, phase = viewedPhase(project)) {
  const key = phaseKey(project, phase);
  const config = phases[phase];
  const pending = pendingMessages.has(key);
  const mode = phase === 'concept' ? conceptMode(project) : '';
  const discussion = selectedDirectionDiscussion(project, phase);
  const question = activeQuickReply(project, phase);
  const option = discussion ? null : selectedQuickOption(key, question);
  elements.chatInput.disabled = projectBusy(project) || !textConnections().length;
  const supportsImages = chatImagesSupported(selectedConnection(project));
  chatAttachmentUI.sync({ key, projectId: project.id, disabled: elements.chatInput.disabled, sending: pending, supportsImages });
  const imageOnly = chatAttachmentUI.hasReady(key, supportsImages);
  elements.chatInput.required = !option && !imageOnly;
  const placeholder = discussion ? `针对「${discussion.title}」写下想法或问题……`
    : option ? '补充你的理由、限制或想法（可选）……'
      : question ? '也可以直接输入自己的回答……' : conceptModes[mode]?.placeholder || config.placeholder;
  elements.chatInput.placeholder = placeholder;
  const inputLabel = discussion ? '输入针对该方向的反馈'
    : option ? '补充你的回答（可选）' : question ? '输入自己的回答' : config.inputLabel;
  elements.chatInput.setAttribute('aria-label', inputLabel);
  elements.quickAnswerSelection.hidden = !option;
  elements.clearQuickAnswer.disabled = elements.chatInput.disabled;
  elements.directionDiscussionSelection.hidden = !discussion;
  elements.clearDirectionDiscussion.disabled = elements.chatInput.disabled;
  if (discussion) {
    if (elements.directionDiscussionLabel.textContent !== discussion.title) elements.directionDiscussionLabel.textContent = discussion.title;
    elements.chatInput.setAttribute('aria-describedby', elements.directionDiscussionStatus.id);
  } else if (option) {
    if (elements.quickAnswerLabel.textContent !== option.label) elements.quickAnswerLabel.textContent = option.label;
    elements.chatInput.setAttribute('aria-describedby', elements.quickAnswerStatus.id);
  } else {
    elements.chatInput.removeAttribute('aria-describedby');
  }
  for (const button of elements.chatMessages.querySelectorAll('[data-quick-reply-option]')) {
    button.disabled = elements.chatInput.disabled;
    button.setAttribute('aria-pressed', String(button.dataset.quickReplyOption === option?.id));
  }
  for (const button of elements.chatMessages.querySelectorAll('[data-concept-discuss]')) {
    button.disabled = elements.chatInput.disabled;
    const selected = Boolean(discussion && button.dataset.messageId === discussion.messageId && button.dataset.conceptDiscuss === discussion.directionId);
    button.setAttribute('aria-pressed', String(selected));
  }
  const sendLabel = discussion ? '发送方向反馈' : question ? '发送回答' : mode === 'producer' ? '提交制作人评审' : '发送消息';
  elements.sendMessage.setAttribute('aria-label', sendLabel);
  elements.sendMessage.title = sendLabel;
  elements.sendMessage.disabled = elements.chatInput.disabled || chatAttachmentUI.blocked(key, supportsImages)
    || (!option && !imageOnly && !elements.chatInput.value.trim());
  elements.chatForm.setAttribute('aria-busy', String(pending));
}

function renderConceptControls(project, phase) {
  const active = phase === 'concept';
  const mode = active ? conceptMode(project) : '';
  const role = conceptModes[mode];
  const pending = pendingConceptActions.get(project.id);
  const busy = active && projectBusy(project);
  elements.conceptModeToolbar.hidden = !role;
  if (role) {
    elements.conceptModeLabel.textContent = role.name;
    elements.conceptModeHint.textContent = role.function;
    for (const button of elements.conceptModeToolbar.querySelectorAll('[data-concept-switch]')) {
      button.setAttribute('aria-pressed', String(button.dataset.conceptSwitch === mode));
      button.disabled = busy;
    }
  }
  if (active) {
    for (const button of elements.chatMessages.querySelectorAll('[data-concept-mode], [data-concept-direction], [data-concept-kickoff]')) {
      button.disabled = busy || button.dataset.unavailable === 'true';
    }
  }

  const selection = active && project.conceptSelection;
  const notice = active && conceptActionNotices.get(project.id);
  let status = notice;
  if (!status && selection?.title) {
    const directions = project.messages.find(message => message.id === selection.messageId)?.directions;
    const direction = directions?.find(item => item.id === selection.directionId);
    const labels = conceptDirectionChanges(direction).map(field => fieldLabel(phases.concept.fields[field]));
    status = `「${selection.title}」已应用到概念稿${labels.length ? `，可核对${labels.join('、')}` : ''}。`;
  }
  if (active && pending) {
    if (pending.action === 'concept-mode') status = `正在切换到${conceptModes[pending.mode].name}…`;
    if (pending.action === 'concept-choice') status = '正在把方向写入概念稿…';
    if (pending.action === 'concept-undo') status = '正在恢复应用前的概念稿…';
  }
  elements.conceptActionFeedback.hidden = !status;
  if (!status) return;
  if (elements.conceptActionStatus.textContent !== status) elements.conceptActionStatus.textContent = status;
  const draft = elements.conceptActionFeedback.querySelector('[data-concept-draft]');
  const undo = elements.conceptActionFeedback.querySelector('[data-concept-undo]');
  draft.hidden = !selection && !notice;
  undo.hidden = !selection?.canUndo;
  draft.disabled = busy;
  undo.disabled = busy;
}

function renderProject(project) {
  const phase = viewedPhase(project);
  const config = phases[phase];
  const key = phaseKey(project, phase);
  const changedPhase = lastRenderedPhase !== key;
  if (project.step !== 'done' && project.id === visualPreviewProjectId) visualPreviewProjectId = '';
  const preview = isVisualPreview(project);
  const visualOpen = preview || (phase === 'art' && artView(project) === 'board');
  const editorOnly = phase === 'art' && artView(project) === 'review';
  elements.phaseWorkspace.dataset.stage = phase;
  elements.conversationArea.dataset.phase = phase;
  const visualOpening = visualOpen && elements.visualStylesView.hidden;
  elements.visualStylesView.hidden = !visualOpen;
  if (visualOpening) elements.visualStylesView.scrollTop = 0;
  elements.openVisualStyles.setAttribute('aria-expanded', String(visualOpen));
  elements.visualBack.hidden = !preview;
  elements.visualDiscuss.hidden = preview;
  elements.visualReview.hidden = preview;
  elements.planningTaskNew.hidden = !['concept', 'gameplay'].includes(phase);
  elements.artBackToVisual.hidden = phase !== 'art';
  elements.chatArea.hidden = editorOnly;
  elements.conversationArea.classList.toggle('is-art-review', editorOnly);
  visualStylesUI.sync(project, { visible: visualOpen, readOnly: preview });
  elements.projectTitle.textContent = project.title;
  const stage = renderWorkflowNavigation(project, phase, changedPhase);
  lastRenderedPhase = key;
  renderStageRole(project, phase, preview);
  renderPhaseHandoff(project, phase, preview);
  renderWorkflowImpact(project, phase, preview);
  elements.conversationArea.hidden = !config || visualOpen;
  elements.productionArea.hidden = Boolean(config) || visualOpen;
  if (elements.projectStatus) {
    elements.projectStatus.textContent = stage.label;
    elements.projectStatus.dataset.status = stage.status;
    elements.projectStatus.hidden = false;
  }
  if (visualOpen) {
    stageChatUI.sync(project, phase, !preview && phase === 'art');
    return;
  }
  if (!config) {
    if (elements.productionConnectionSelect) renderConnectionSelect(project, elements.productionConnectionSelect);
    productionUI.render(project, phase);
    stageChatUI.sync(project, phase, true);
    return;
  }
  elements.flowTitle.textContent = config.title;
  for (const [name, { progress }] of Object.entries(phases)) progress.hidden = name !== phase;
  renderSteps(project, phase);
  renderChat(project, phase);
  renderConceptControls(project, phase);
  renderConnectionSelect(project);
  renderDraft(project, phase);
  renderGameplayFlow(project, phase);
  stageChatUI.sync(project, phase, phase === 'art');
  const mode = phase === 'concept' && conceptMode(project);
  elements.chatForm.classList.toggle('is-concept-review', mode === 'producer');
  const draft = chatDrafts.get(key) || '';
  if (elements.chatInput.value !== draft) elements.chatInput.value = draft;
  updateComposer(project, phase);
  showError(elements.chatError, chatErrors.get(key));
  elements.gameplayKickoffRetry.hidden = !config.openingText || !kickoffFailures.has(key)
    || phaseState(project, phase).messages.length > 0;
  elements.gameplayKickoffRetry.disabled = projectBusy(project);
}

function renderWorkspace() {
  const canCreate = loaded && textConnections().length > 0;
  const accessible = loaded && (canCreate || projects.length > 0);
  elements.startup.hidden = loaded;
  elements.onboarding.hidden = !loaded || accessible;
  elements.workspace.hidden = !accessible;
  elements.newProject.disabled = creating || !canCreate;
  elements.emptyNewProject.disabled = creating || !canCreate;
  if (!accessible) {
    visualStylesUI.sync(null);
    stageChatUI.sync(null);
    return;
  }

  const project = currentProject();
  elements.projectArea.hidden = !project;
  elements.projectOverviewOpen.hidden = !project;
  elements.projectDocumentsOpen.hidden = !project;
  elements.projectTasksOpen.hidden = !project;
  elements.projectTasksCount.hidden = !project?.openTaskCount;
  elements.projectTasksCount.textContent = project?.openTaskCount || '';
  elements.localOperationsOpen.hidden = !project;
  elements.localLayoutOpen.hidden = !project;
  elements.emptyProject.hidden = Boolean(project);
  renderProjects();
  if (project) {
    renderProject(project);
    if (!attemptedKickoff.has(phaseKey(project))) startInterview();
  } else {
    visualStylesUI.sync(null);
    stageChatUI.sync(null);
    elements.projectTitle.textContent = '全部项目';
    if (elements.projectStatus) elements.projectStatus.hidden = true;
  }
}

function renderConnectionList() {
  const items = connections.map((connection) => {
    const item = document.createElement('div');
    item.className = 'connection-item';
    const info = document.createElement('div');
    info.className = 'connection-info';
    const type = connectionTypeName(connection.type);
    info.append(
      textElement('strong', '', connectionName(connection)),
      textElement('span', '', supportsModelSelection(connection) ? `${type} · ${connection.model || '默认模型'}` : type),
    );
    const actions = document.createElement('div');
    actions.className = 'connection-item-actions';
    if (supportsModelSelection(connection)) {
      const edit = textElement('button', 'connection-model-edit', '更换模型');
      edit.type = 'button';
      edit.dataset.editConnectionModel = connection.id;
      edit.disabled = connecting || Boolean(removing) || Boolean(editingModel?.saving);
      edit.setAttribute('aria-label', `更换 ${connectionName(connection)} 的模型`);
      edit.setAttribute('aria-controls', elements.connectionModelForm.id);
      edit.setAttribute('aria-expanded', String(editingModel?.connection.id === connection.id));
      actions.append(edit);
    }
    const remove = textElement('button', 'connection-remove', removing === connection.id ? '正在移除…' : '移除');
    remove.type = 'button';
    remove.dataset.removeConnection = connection.id;
    remove.disabled = connecting || Boolean(removing) || Boolean(editingModel?.saving);
    remove.setAttribute('aria-label', `移除 ${connectionName(connection)}`);
    actions.append(remove);
    item.append(info, actions);
    return item;
  });
  elements.connectionList.replaceChildren(...items);
  elements.connectionList.hidden = !items.length;
}

function renderConnectionForm() {
  elements.connectionForm.hidden = Boolean(editingModel);
  const type = elements.connectionType.value;
  const codex = type === 'codex';
  const image = type === 'openai-image';
  elements.connectionKeyField.hidden = codex;
  elements.connectionKey.disabled = codex || connecting;
  elements.connectionKey.required = !codex;
  elements.connectionName.placeholder = connectionTypeName(type);
  elements.connectionModelField.hidden = image;
  elements.connectionModel.placeholder = codex ? '留空使用 CLI 的默认模型' : '留空使用 DeepSeek 的默认模型';
  elements.connectionHint.textContent = codex
    ? '本机已安装并登录的 Codex CLI 可用于项目对话和美术出图。'
    : image ? '可选的出图连接。填写具备图像生成权限的 OpenAI API 密钥。'
      : '填入你的 DeepSeek API Key，工作台会验证一次对话调用。';
  const label = elements.connectionSubmitLabel || elements.connectionSubmit;
  label.textContent = connecting ? '正在验证…' : '验证并连接';
  for (const field of [elements.connectionType, elements.connectionName, elements.connectionModel, elements.connectionSubmit]) {
    field.disabled = connecting || (image && field === elements.connectionModel);
  }
}

function openConnections() {
  showError(elements.connectionError);
  showError(elements.connectionModelNotice);
  renderConnectionForm();
  renderConnectionList();
  renderConnectionModelForm();
  if (!elements.connectionDialog.open) elements.connectionDialog.showModal();
}

function connectionModelsPath(connection) {
  return `/api/connections/${encodeURIComponent(connection.id)}/models`;
}

function modelFieldValue() {
  const choice = elements.connectionModelChoice.value;
  return choice === customConnectionModel ? elements.connectionModelCustomId.value.trim() : choice;
}

function renderModelSelection() {
  const session = editingModel;
  if (!session) return;
  const { connection, loading, saving } = session;
  const choice = elements.connectionModelChoice.value;
  const isCustom = choice === customConnectionModel;
  const customInput = elements.connectionModelCustomId;
  const model = session.models.find(item => item.id === choice);
  const imageSupport = typeof model?.supportsImages === 'boolean' ? (model.supportsImages ? '可接收图片' : '适用于文字对话') : '';
  const detail = [model?.description, imageSupport].filter(Boolean).join(' · ');
  elements.connectionModelCustomField.hidden = loading || !isCustom;
  customInput.required = !loading && isCustom;
  customInput.disabled = loading || saving || !isCustom;
  showError(elements.connectionModelDescription, isCustom ? '保存前会先验证这个模型可以连接。' : detail);
  elements.connectionModelSave.textContent = saving ? '正在保存…' : isCustom ? '验证并保存' : '保存模型';
  elements.connectionModelSave.disabled = loading || saving || (isCustom && !modelFieldValue()) || modelFieldValue() === (connection.model || '');
}

function renderConnectionModelForm() {
  const session = editingModel;
  elements.connectionModelForm.hidden = !session;
  elements.closeConnections.disabled = Boolean(session?.saving);
  if (!session) return;
  const { connection, loading, saving, warning } = session;
  elements.connectionModelTitle.textContent = `${connectionName(connection)} · 更换模型`;
  showError(elements.connectionModelCatalogStatus, loading ? '正在获取可用模型…' : warning);
  elements.connectionModelOptions.hidden = loading;
  elements.connectionModelChoice.disabled = loading || saving;
  elements.connectionModelRefresh.disabled = loading || saving;
  elements.connectionModelCancel.disabled = saving;
  renderModelSelection();
}

function setModelChoices(session, preferred) {
  const { connection, models, defaultModel, warning } = session;
  const automatic = connection.type === 'codex' ? '跟随 Codex 默认模型' : '使用 DeepSeek 默认模型';
  const options = [new Option(defaultModel ? `${automatic}（${defaultModel}）` : automatic, '')];
  options.push(...models.map(item => new Option(item.label && item.label !== item.id ? `${item.label} · ${item.id}` : item.id, item.id)));
  if (connection.model && !models.some(item => item.id === connection.model)) {
    options.push(new Option(`${connection.model}（当前设置）`, connection.model));
  }
  const manual = connection.type === 'codex' || !models.length || Boolean(warning);
  if (manual) options.push(new Option('手动输入模型 ID', customConnectionModel));
  const choice = elements.connectionModelChoice;
  choice.replaceChildren(...options);
  const picked = preferred ?? connection.model ?? '';
  const listed = options.some(option => option.value === picked);
  choice.value = listed ? picked : manual ? customConnectionModel : connection.model || '';
  elements.connectionModelCustomId.value = choice.value === customConnectionModel ? picked : '';
}

async function loadConnectionModels(refresh = false) {
  const session = editingModel;
  if (!session || session.saving) return;
  const preferred = refresh ? modelFieldValue() : undefined;
  session.loading = true;
  showError(elements.connectionModelError);
  renderConnectionModelForm();
  try {
    const result = await request(connectionModelsPath(session.connection) + (refresh ? '?refresh=1' : ''));
    if (editingModel !== session) return;
    if (result.connection?.id === session.connection.id) session.connection = result.connection;
    session.models = (Array.isArray(result.models) ? result.models : []).filter(model => typeof model.id === 'string' && model.id);
    session.defaultModel = result.defaultModel;
    session.warning = result.warning || (!session.models.length ? '提供方暂未返回可用模型列表。' : '');
  } catch (error) {
    if (editingModel !== session) return;
    session.models = [];
    session.warning = error.message;
  }
  session.loading = false;
  setModelChoices(session, preferred);
  renderConnectionModelForm();
  elements.connectionModelChoice.focus();
}

function openConnectionModel(id) {
  const connection = connections.find(item => item.id === id);
  if (!supportsModelSelection(connection) || connecting || removing || editingModel?.saving) return;
  editingModel = { connection, models: [], loading: true, saving: false };
  openConnections();
  loadConnectionModels();
}

function finishConnectionModel() {
  const previousId = editingModel?.connection.id;
  editingModel = null;
  renderConnectionForm();
  renderConnectionList();
  renderConnectionModelForm();
  [...elements.connectionList.querySelectorAll('[data-edit-connection-model]')]
    .find(button => button.dataset.editConnectionModel === previousId)?.focus();
}

async function saveConnectionModel(event) {
  event.preventDefault();
  const session = editingModel;
  if (!session || session.loading || session.saving || elements.connectionModelSave.disabled) return;
  const model = modelFieldValue();
  const custom = elements.connectionModelChoice.value === customConnectionModel;
  session.saving = true;
  showError(elements.connectionModelError);
  renderConnectionList();
  renderConnectionModelForm();
  try {
    const { connection } = await request(connectionModelsPath(session.connection), 'POST', { model, ...(custom && { custom }) });
    if (connection?.id !== session.connection.id) throw new Error('工作台未返回更新后的连接，请刷新后核对模型。');
    connections = connections.map(item => item.id === connection.id ? connection : item);
    finishConnectionModel();
    showError(elements.connectionModelNotice, `${connectionName(connection)} 已切换至${connection.model ? ` ${connection.model}` : '默认模型'}。`);
    renderWorkspace();
  } catch (error) {
    session.saving = false;
    showError(elements.connectionModelError, error.message);
    renderConnectionList();
    renderConnectionModelForm();
  }
}

function openImageConnections() {
  if (connecting) return;
  elements.connectionType.value = 'codex';
  elements.connectionKey.value = '';
  elements.connectionModel.value = '';
  openConnections();
}

async function loadState() {
  showError(elements.startupError);
  if (elements.retryStartup) elements.retryStartup.hidden = true;
  try {
    const state = await request('/api/state');
    connections = state.connections;
    projects = state.projects;
    const entry = new URLSearchParams(location.search);
    const linkedProject = projects.find(({ id }) => id === entry.get('project'));
    if (linkedProject) rememberProject(linkedProject.id);
    if (!currentProject()) rememberProject(projects[0]?.id || '');
    const linkedPhase = phaseButtons.find(button => button.dataset.phase === entry.get('phase'))?.dataset.phase;
    const project = currentProject();
    if (project && linkedPhase && isPhaseUnlocked(project, linkedPhase)) {
      viewedPhases.set(project.id, linkedPhase);
      if (linkedPhase === 'tests' && entry.has('test')) productionUI.selectTestRecord(project, entry.get('test'));
    }
    loaded = true;
    renderWorkspace();
  } catch (error) {
    showError(elements.startupError, error.message);
    if (elements.retryStartup) elements.retryStartup.hidden = false;
  }
}

async function createProject() {
  if (creating || !textConnections().length) return;
  creating = true;
  showError(elements.projectError);
  const previous = currentProject();
  renderWorkspace();
  try {
    const { project } = await request('/api/projects', 'POST', {});
    replaceProject(project);
    rememberProject(project.id);
  } catch (error) {
    if (previous) {
      chatErrors.set(phaseKey(previous), error.message);
    } else if (elements.projectError) {
      showError(elements.projectError, error.message);
    } else {
      window.alert(error.message);
    }
  } finally {
    creating = false;
    renderWorkspace();
    if (activeProjectId !== previous?.id) {
      const entry = elements.chatMessages.querySelector('#conceptModePanel [data-concept-mode]');
      (entry || elements.chatInput).focus({ preventScroll: true });
    }
  }
}

async function performConceptAction(project, action, body, applyResponse) {
  const key = phaseKey(project, 'concept');
  pendingConceptActions.set(project.id, { action, mode: body.mode });
  chatErrors.delete(key);
  renderProject(project);
  try {
    const result = await request(phasePath(project, 'concept', action), 'POST', body);
    applyResponse?.(result.project);
    replaceProject(result.project);
    return true;
  } catch (error) {
    chatErrors.set(key, error.message);
    return false;
  } finally {
    pendingConceptActions.delete(project.id);
    renderWorkspace();
  }
}

async function chooseConceptMode(mode) {
  const project = currentProject();
  if (!project || viewedPhase(project) !== 'concept' || projectBusy(project)
      || !Object.hasOwn(conceptModes, mode) || conceptMode(project) === mode) return;
  const changed = await performConceptAction(project, 'concept-mode', { mode }, () => {
    directionDiscussions.delete(phaseKey(project, 'concept'));
  });
  const current = currentProject();
  if (!changed || current?.id !== project.id || viewedPhase(current) !== 'concept') return;
  const selected = elements.conceptModeToolbar.querySelector(`[data-concept-switch="${mode}"]`);
  selected?.focus({ preventScroll: true });
}

async function startConceptExploration(intent) {
  const project = currentProject();
  if (!project || viewedPhase(project) !== 'concept' || projectBusy(project)
      || conceptMode(project) !== 'explorer' || project.messages.length) return;
  const connection = selectedConnection(project);
  if (!connection) return;
  const key = phaseKey(project, 'concept');
  chatErrors.delete(key);
  pendingMessages.set(key, { source: connectionName(connection), mode: 'explorer',
    ...(intent === 'chat' && { status: '正在准备这轮游戏闲聊…' }) });
  renderProject(project);
  try {
    const { project: updated } = await request(phasePath(project, 'concept', 'concept-start'), 'POST', { connectionId: connection.id, intent });
    if (!updated.messages.length) throw new Error('这轮还没收到 AI 回应，请再试一次。');
    replaceProject(updated);
  } catch (error) {
    chatErrors.set(key, error.message);
  } finally {
    pendingMessages.delete(key);
    renderWorkspace();
  }
}

async function applyConceptDirection(messageId, directionId) {
  const project = currentProject();
  if (!project || viewedPhase(project) !== 'concept' || projectBusy(project)) return;
  const message = project.messages.find(item => item.id === messageId);
  const direction = message?.directions?.find(item => item.id === directionId);
  if (!direction || conceptProposalStatus(project, message, directionId)) return;
  const key = phaseKey(project, 'concept');
  const fields = conceptDirectionChanges(direction);
  const changed = await performConceptAction(project, 'concept-choice', {
    messageId, directionId, baseUpdatedAt: project.updatedAt,
  }, (updated) => {
    const edits = draftEdits.get(key);
    const replaced = Object.fromEntries(Object.entries(edits || {}).filter(([field]) => fields.includes(field)));
    if (edits) {
      const remaining = Object.fromEntries(Object.entries(edits).filter(([field]) => !fields.includes(field)));
      if (Object.keys(remaining).length) draftEdits.set(key, remaining);
      else draftEdits.delete(key);
    }
    appliedDraftFeedback.delete(key);
    draftErrors.delete(key);
    conceptActionNotices.delete(project.id);
    const entries = conceptDraftChanges({ concept: { ...project.concept, ...replaced } }, updated);
    if (entries.length) {
      appliedDraftFeedback.set(key, {
        action: 'apply', title: `「${direction.title}」已应用到概念稿`,
        guidance: '核对写入的内容，可在对话底部撤回这次应用。', entries, replaced, directionId,
      });
    }
    if (!compactLayout.matches && updated.conceptSelection) showDraft.set(key, true);
  });
  const current = currentProject();
  if (changed && current?.id === project.id && viewedPhase(current) === 'concept') {
    elements.conceptActionFeedback.querySelector('[data-concept-draft]')?.focus({ preventScroll: true });
  }
}

async function undoConceptDirection() {
  const project = currentProject();
  if (!project || viewedPhase(project) !== 'concept' || !project.conceptSelection?.canUndo || projectBusy(project)) return;
  await performConceptAction(project, 'concept-undo', { baseUpdatedAt: project.updatedAt }, () => {
    const key = phaseKey(project, 'concept');
    const applied = appliedDraftFeedback.get(key);
    if (applied?.directionId === project.conceptSelection.directionId && Object.keys(applied.replaced).length) {
      draftEdits.set(key, { ...applied.replaced, ...draftEdits.get(key) });
    }
    appliedDraftFeedback.delete(key);
    conceptActionNotices.set(project.id, `已撤回「${project.conceptSelection.title}」，恢复应用前的概念稿。`);
  });
}

function openConceptDraft() {
  const project = currentProject();
  if (!project || viewedPhase(project) !== 'concept') return;
  showDraft.set(phaseKey(project, 'concept'), true);
  renderDraft(project, 'concept');
  elements.conceptSummary.focus({ preventScroll: true });
}

async function startInterview() {
  const project = currentProject();
  if (!project || projectBusy(project) || isVisualPreview(project)) return;
  const phase = viewedPhase(project);
  if (phase === 'art') return;
  const config = phases[phase];
  if (!config?.openingText) return;
  const { messages, step } = phaseState(project, phase);
  if (messages.length || step === 'done') return;
  const connection = selectedConnection(project);
  if (!connection) return;

  const key = phaseKey(project, phase);
  attemptedKickoff.add(key);
  kickoffFailures.delete(key);
  chatErrors.delete(key);
  pendingMessages.set(key, { source: connectionName(connection) });
  renderProject(project);
  try {
    const result = await request(phasePath(project, phase, 'start'), 'POST', { connectionId: connection.id });
    if (!phaseState(result.project, phase).messages.length) throw new Error(`AI 没有返回第一个${config.name}问题，请重试。`);
    replaceProject(result.project);
  } catch (error) {
    kickoffFailures.add(key);
    chatErrors.set(key, error.message);
  } finally {
    pendingMessages.delete(key);
    renderWorkspace();
  }
}

async function sendMessage(event) {
  event.preventDefault();
  const project = currentProject();
  if (!project || elements.conversationArea.hidden || elements.chatArea.hidden || projectBusy(project)) return;
  const phase = viewedPhase(project);
  const key = phaseKey(project, phase);
  const input = elements.chatInput.value;
  const text = input.trim();
  const discussion = selectedDirectionDiscussion(project, phase);
  const question = activeQuickReply(project, phase);
  const option = discussion ? null : selectedQuickOption(key, question);
  const connection = selectedConnection(project);
  if (!connection) {
    openConnections();
    return;
  }
  const supportsImages = chatImagesSupported(connection);
  if (chatAttachmentUI.blocked(key, supportsImages) || (!text && !option && !chatAttachmentUI.hasReady(key, supportsImages))) return;

  const body = { connectionId: connection.id, text };
  const images = chatAttachmentUI.ids(key);
  if (images.length) body.attachments = images;
  let pendingText = text;
  if (discussion) {
    const { messageId, directionId } = discussion;
    body.directionDiscussion = { messageId, directionId };
  } else if (option) {
    body.quickAnswer = { messageId: question.id, optionId: option.id };
    const chosen = option.description ? `${option.label}（${option.description}）` : option.label;
    pendingText = [`「${question.quickReply.question}」`, `我的选择：${chosen}`, ...(text ? [`我的补充：${text}`] : [])].join('\n');
  }
  if (draftEdits.has(key)) {
    body[`${phase}Draft`] = draftValues(project, phase);
    body.baseUpdatedAt = project.updatedAt;
  }

  chatErrors.delete(key);
  chatDrafts.delete(key);
  quickAnswers.delete(key);
  directionDiscussions.delete(key);
  const mode = phase === 'concept' ? conceptMode(project) || 'planner' : undefined;
  pendingMessages.set(key, {
    text: pendingText, source: connectionName(connection), mode, attachments: chatAttachmentUI.summaries(key),
    ...(discussion && { directionDiscussion: discussion, status: '正在回应这条方向反馈…' }),
    ...(!discussion && !option && !text && images.length && mode === 'producer' && !project.concept?.summary && { status: '正在查看图片并整理概念反馈…' }),
  });
  renderProject(project);

  try {
    const result = await request(phasePath(project, phase, 'messages'), 'POST', body);
    replaceProject(result.project);
    chatAttachmentUI.clear(key);
    if (!discussion) {
      draftEdits.delete(key);
      appliedDraftFeedback.delete(key);
      if (phase === 'concept') showConceptDraftChanges(project, result.project);
      draftErrors.delete(key);
    }
    kickoffFailures.delete(key);
  } catch (error) {
    chatDrafts.set(key, input);
    if (body.quickAnswer) quickAnswers.set(key, body.quickAnswer);
    if (body.directionDiscussion) directionDiscussions.set(key, body.directionDiscussion);
    chatErrors.set(key, error.message);
  } finally {
    pendingMessages.delete(key);
    renderWorkspace();
    const active = currentProject();
    if (active?.id === project.id && viewedPhase(active) === phase && !elements.connectionDialog.open) elements.chatInput.focus();
  }
}

function conceptDraftChanges(previous, updated) {
  return Object.entries(phases.concept.fields).filter(([name]) =>
    feedbackText(previous.concept[name]) !== feedbackText(updated.concept[name]),
  ).map(([name, field]) => ({
    label: fieldLabel(field), previous: previous.concept[name], value: updated.concept[name],
  }));
}

function showConceptDraftChanges(previous, updated) {
  const entries = conceptDraftChanges(previous, updated);
  conceptActionNotices.delete(updated.id);
  if (!entries.length) return;
  const labels = entries.map(({ label }) => label).join('、');
  conceptActionNotices.set(updated.id, `这轮已更新概念稿中的${labels}。`);
  appliedDraftFeedback.set(phaseKey(updated, 'concept'), {
    action: 'apply', title: '本轮对话修改了概念稿', guidance: '核对以下改动，再继续讨论或确认概念。', entries,
  });
}

async function connect(event) {
  event.preventDefault();
  if (connecting || editingModel) return;
  const type = elements.connectionType.value;
  const wasUnconnected = !textConnections().length;
  const image = type === 'openai-image';
  const artProvider = type === 'codex' || image;
  const data = {
    type,
    name: elements.connectionName.value.trim(),
  };
  if (!image) data.model = elements.connectionModel.value.trim();
  if (type !== 'codex') data.apiKey = elements.connectionKey.value.trim();
  connecting = true;
  showError(elements.connectionError);
  renderConnectionForm();
  renderConnectionList();

  try {
    const { connection } = await request('/api/connections', 'POST', data);
    connections = [...connections, connection];
    elements.connectionForm.reset();
    elements.connectionKey.value = '';
    if (elements.connectionDialog.open && ((!image && wasUnconnected) || (artProvider && !elements.visualStylesView.hidden))) {
      elements.connectionDialog.close();
    }
    renderWorkspace();
    if (!elements.visualStylesView.hidden) visualStylesUI.refresh();
  } catch (error) {
    showError(elements.connectionError, error.message);
  } finally {
    connecting = false;
    renderConnectionForm();
    renderConnectionList();
  }
}

async function removeConnection(connectionId) {
  if (connecting || removing || editingModel?.saving) return;
  removing = connectionId;
  showError(elements.connectionError);
  renderConnectionList();
  try {
    await request(`/api/connections/${encodeURIComponent(connectionId)}`, 'DELETE');
    connections = connections.filter(({ id }) => id !== connectionId);
    if (editingModel?.connection.id === connectionId) finishConnectionModel();
    for (const projectId of Object.keys(aiSelections)) {
      if (aiSelections[projectId] === connectionId) delete aiSelections[projectId];
    }
    savePreference(selectionKey, JSON.stringify(aiSelections));
    renderWorkspace();
    if (!elements.visualStylesView.hidden) visualStylesUI.refresh();
  } catch (error) {
    showError(elements.connectionError, error.message);
  } finally {
    removing = '';
    renderConnectionList();
  }
}

function editDraftField(project, phase, field, value) {
  const key = phaseKey(project, phase);
  draftErrors.delete(key);
  const edits = draftEdits.get(key) || {};
  if (JSON.stringify(savedDraft(project, phase)[field]) === JSON.stringify(value)) delete edits[field];
  else edits[field] = value;
  if (Object.keys(edits).length) draftEdits.set(key, edits);
  else draftEdits.delete(key);
  const values = draftValues(project, phase);
  updateDraftStatus(project, phase, values);
  if (phase === 'gameplay') renderGameplayFlow(project, phase, values);
}

function renderGameplayFlow(project, phase, values = draftValues(project, phase)) {
  elements.gameplayFlow.hidden = phase !== 'gameplay';
  if (phase !== 'gameplay') return;
  const cards = [
    ['loop', '核心循环', values.loop, '玩家每轮反复做什么？'],
    ['controls', '操作与反馈', values.controls, '玩家如何操作？'],
    [values.winCondition ? 'loseCondition' : 'winCondition', '一局如何结束',
      [values.winCondition && `胜利 ${values.winCondition}`, values.loseCondition && `失败 ${values.loseCondition}`].filter(Boolean).join(' · '),
      '胜负或结算条件待定'],
  ];
  elements.gameplayFlow.replaceChildren(...cards.map(([field, label, value, placeholder]) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'gameplay-flow-card';
    card.dataset.gameplayField = field;
    card.dataset.complete = String(Boolean(value));
    card.title = value || placeholder;
    card.append(textElement('strong', '', label), textElement('span', '', value || placeholder));
    return card;
  }));
}

function selectArtView(view) {
  const project = currentProject();
  if (!project || viewedPhase(project) !== 'art' || isVisualPreview(project)) return;
  artViews.set(project.id, view);
  renderWorkspace();
  if (view === 'review') requestAnimationFrame(() => elements.artStyle.focus());
  if (view === 'board') requestAnimationFrame(() => elements.visualReview.focus());
}

function canApplyVisualDraft(project, draft) {
  return viewedPhase(project) === 'art' && artView(project) === 'board' && !isVisualPreview(project)
    && isPhaseUnlocked(project, 'art') && !projectBusy(project) && Boolean(draft && canConfirmDraft('art', draft));
}

function visualDraftFields(draft) {
  return { ...emptyArt.draft, ...draft };
}

function visualDraftConflicts(project, draft) {
  const edits = draftEdits.get(phaseKey(project, 'art'));
  if (!edits) return [];
  const labels = { style: '美术风格', scene: '场景设计', highlight: '核心动作表现', palette: '色板', notes: '制作备注', openQuestions: '待核对事项' };
  const target = visualDraftFields(draft);
  return Object.keys(labels).filter((field) => Object.hasOwn(edits, field)
    && JSON.stringify(edits[field]) !== JSON.stringify(target[field])).map((field) => labels[field]);
}

function applyVisualDraft(projectId, draft, title) {
  const project = currentProject();
  if (project?.id !== projectId || !canApplyVisualDraft(project, draft)) return;
  const key = phaseKey(project, 'art');
  const saved = savedDraft(project, 'art');
  const target = visualDraftFields(draft);
  const edits = {};
  for (const field of Object.keys(phases.art.fields)) {
    if (JSON.stringify(target[field]) !== JSON.stringify(saved[field])) edits[field] = target[field];
  }
  if (Object.keys(edits).length) draftEdits.set(key, edits);
  else draftEdits.delete(key);
  appliedDraftFeedback.set(key, {
    action: 'apply', title: `已将「${title}」带入美术稿`,
    guidance: '先核对画面风格、场景和动作是否符合你的要求，再确认美术稿。',
    entries: ['style', 'scene', 'highlight', 'palette'].map(name => ({ label: fieldLabel(phases.art.fields[name]), value: target[name] })),
  });
  draftErrors.delete(key);
  selectArtView('review');
}

async function storeDraft(action) {
  const project = currentProject();
  if (!project || elements.conversationArea.hidden || projectBusy(project)) return;
  const phase = viewedPhase(project);
  if (!phases[phase]) return;
  const key = phaseKey(project, phase);
  const values = draftValues(project, phase);
  const savingOnly = action === 'draft';
  if (savingOnly) {
    if ((phaseState(project, phase).step === 'done' && !project.workflowImpact?.stages?.[phase]) || !draftEdits.has(key)) return;
  } else if (!canConfirmDraft(phase, values)) {
    return;
  }
  draftErrors.delete(key);
  pendingDrafts.set(key, action);
  renderProject(project);
  try {
    const body = { ...values, baseUpdatedAt: project.updatedAt };
    const result = await request(phasePath(project, phase, action), 'POST', body);
    replaceProject(result.project);
    draftEdits.delete(key);
    appliedDraftFeedback.delete(key);
    if (phase === 'concept') conceptActionNotices.delete(project.id);
    if (!savingOnly) viewedPhases.set(project.id, phases[phase].nextPhase);
  } catch (error) {
    draftErrors.set(key, error.message);
  } finally {
    pendingDrafts.delete(key);
    renderWorkspace();
  }
}

function selectPhase(projectId, phase) {
  const project = projects.find(({ id }) => id === projectId);
  if (!project || !isPhaseUnlocked(project, phase)) return;
  if (phase === viewedPhase(project) && !isVisualPreview(project) && (phase !== 'art' || artView(project) === 'board')) return;
  if (isVisualPreview(project)) visualPreviewProjectId = '';
  if (phase === 'art') artViews.set(project.id, 'board');
  viewedPhases.set(project.id, phase);
  if (project.id === activeProjectId) renderWorkspace();
}

function toggleDraft(visible) {
  const project = currentProject();
  if (!project || elements.conversationArea.hidden || elements.conversationArea.classList.contains('is-art-review')) return;
  showDraft.set(phaseKey(project), visible);
  renderDraft(project);
  if (!visible) elements.conceptToggle.focus({ preventScroll: true });
  else if (compactLayout.matches) elements.closeDraft.focus({ preventScroll: true });
  updateChatLatest();
}

function openOverviewStage(phase, review = false) {
  const project = currentProject();
  if (!project || !isPhaseUnlocked(project, phase)) return;
  if (elements.projectOverviewDialog.open) elements.projectOverviewDialog.close();
  selectPhase(project.id, phase);
  if (review && phase === 'art') selectArtView('review');
  else if (review) toggleDraft(true);
  requestAnimationFrame(() => {
    if (currentProject()?.id !== project.id || viewedPhase(project) !== phase) return;
    const focus = review && !elements.conceptPanel.hidden && !elements.confirmConcept.disabled ? elements.confirmConcept
      : !elements.visualStylesView.hidden ? elements['visual-styles-title']
        : !elements.productionArea.hidden ? elements.productionPhaseTitle
          : elements.chatMessages.querySelector('[data-concept-mode]:not(:disabled)') || elements.flowTitle;
    if (focus.matches('h1')) focus.tabIndex = -1;
    focus.focus({ preventScroll: true });
  });
}

function openWorkflowStep(step) {
  const project = currentProject();
  if (!step || !project || !isPhaseUnlocked(project, step.phase)) return;
  if (elements.projectOverviewDialog.open) elements.projectOverviewDialog.close();
  if (step.action && productionUI.focusWorkflow(project, step)) return;
  openOverviewStage(step.phase, step.review);
}

elements.projectList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-project-id]');
  if (!button || button.dataset.projectId === activeProjectId) return;
  rememberProject(button.dataset.projectId);
  renderWorkspace();
});
elements.newProject.addEventListener('click', createProject);
elements.emptyNewProject.addEventListener('click', createProject);
elements.retryStartup?.addEventListener('click', loadState);
for (const button of phaseButtons) {
  button.addEventListener('click', () => selectPhase(activeProjectId, button.dataset.phase));
}
elements.projectOverviewOpen.addEventListener('click', () => {
  const project = currentProject();
  if (!project || elements.projectOverviewDialog.open) return;
  renderProjectOverview(project);
  elements.projectOverviewDialog.showModal();
  elements.projectOverviewNext.focus();
});
elements.projectOverviewNext.addEventListener('click', () => {
  const project = currentProject();
  if (!project) return;
  openWorkflowStep(nextWorkflowStep(project, workflowStages(project)));
});
elements.projectOverviewExistingAction.addEventListener('click', () => {
  const project = currentProject();
  if (project) openWorkflowStep(historicalWorkflowStep(project));
});
elements.projectOverviewTasksAction.addEventListener('click', () => {
  elements.projectOverviewDialog.close();
  projectTasksUI.open();
});
elements.projectOverviewStages.addEventListener('click', (event) => {
  const button = event.target.closest('[data-overview-phase]');
  if (button) openOverviewStage(button.dataset.overviewPhase);
});
elements.openVisualStyles.addEventListener('click', () => {
  const project = currentProject();
  if (project?.step !== 'done') return;
  if (viewedPhase(project) === 'art') selectArtView('board');
  else {
    visualPreviewProjectId = project.id;
    renderWorkspace();
  }
});
elements.visualBack.addEventListener('click', () => {
  visualPreviewProjectId = '';
  renderWorkspace();
  elements.openVisualStyles.focus();
});
elements.visualDiscuss.addEventListener('click', () => stageChatUI.open());
elements.visualReview.addEventListener('click', () => selectArtView('review'));
elements.artBackToVisual.addEventListener('click', () => selectArtView('board'));
elements.gameplayKickoffRetry.addEventListener('click', startInterview);

elements.manageConnections.addEventListener('click', openConnections);
elements.onboardingConnect.addEventListener('click', openConnections);
elements.onboarding.addEventListener('click', event => {
  const option = event.target.closest('[data-connect-provider]');
  if (!option || connecting) return;
  elements.connectionType.value = option.dataset.connectProvider;
  openConnections();
});
elements.closeConnections.addEventListener('click', () => elements.connectionDialog.close());
elements.connectionDialog.addEventListener('cancel', event => { if (editingModel?.saving) event.preventDefault(); });
elements.connectionDialog.addEventListener('close', () => {
  elements.connectionKey.value = '';
  editingModel = null;
  renderConnectionForm();
  renderConnectionModelForm();
});
elements.connectionForm.addEventListener('submit', connect);
elements.connectionModelForm.addEventListener('submit', saveConnectionModel);
elements.connectionModelCancel.addEventListener('click', finishConnectionModel);
elements.connectionModelRefresh.addEventListener('click', () => loadConnectionModels(true));
elements.connectionModelChoice.addEventListener('change', () => {
  showError(elements.connectionModelError);
  renderModelSelection();
  if (elements.connectionModelChoice.value === customConnectionModel) elements.connectionModelCustomId.focus();
});
elements.connectionModelCustomId.addEventListener('input', () => {
  showError(elements.connectionModelError);
  renderModelSelection();
});
elements.connectionType.addEventListener('change', () => {
  showError(elements.connectionError);
  elements.connectionModel.value = '';
  elements.connectionKey.value = '';
  renderConnectionForm();
});
elements.connectionList.addEventListener('click', (event) => {
  const edit = event.target.closest('[data-edit-connection-model]');
  if (edit) openConnectionModel(edit.dataset.editConnectionModel);
  const remove = event.target.closest('[data-remove-connection]');
  if (remove) removeConnection(remove.dataset.removeConnection);
});
for (const shortcut of modelShortcuts) {
  shortcut.addEventListener('click', () => {
    const project = currentProject();
    const connection = project && selectedConnection(project);
    if (connection) openConnectionModel(connection.id);
  });
}
for (const select of [elements.connectionSelect, elements.productionConnectionSelect]) {
  select?.addEventListener('change', () => {
    const project = currentProject();
    if (project) chooseConnection(project, select.value);
  });
}
for (const name of ['click', 'change']) elements.phaseWorkspace.addEventListener(name, () => stageChatUI.refreshContext());
elements.gameplayFlow.addEventListener('click', event => {
  const card = event.target.closest('[data-gameplay-field]');
  if (!card || phases.gameplay.fields[card.dataset.gameplayField].disabled) return;
  toggleDraft(true);
  phases.gameplay.fields[card.dataset.gameplayField].focus();
});

elements.chatForm.addEventListener('submit', sendMessage);
for (const [button, selection] of [[elements.clearQuickAnswer, quickAnswers], [elements.clearDirectionDiscussion, directionDiscussions]]) {
  button.addEventListener('click', () => {
    const project = currentProject();
    if (!project || elements.chatInput.disabled) return;
    selection.delete(phaseKey(project));
    updateComposer(project);
    elements.chatInput.focus({ preventScroll: true });
  });
}
elements.chatInput.addEventListener('input', () => {
  const project = currentProject();
  if (!project) return;
  chatDrafts.set(phaseKey(project), elements.chatInput.value);
  updateComposer(project);
});
elements.chatInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    if (!elements.sendMessage.disabled) elements.chatForm.requestSubmit();
  }
});
elements.chatMessages.addEventListener('click', (event) => {
  const answer = event.target.closest('[data-quick-reply-option]');
  if (answer) {
    const project = currentProject();
    if (!project || elements.chatInput.disabled) return;
    const phase = viewedPhase(project);
    const question = activeQuickReply(project, phase);
    const { messageId, quickReplyOption: optionId } = answer.dataset;
    if (question?.id !== messageId || !question.quickReply.options.some(option => option.id === optionId)) return;
    const key = phaseKey(project, phase);
    directionDiscussions.delete(key);
    if (selectedQuickOption(key, question)?.id === optionId) quickAnswers.delete(key);
    else quickAnswers.set(key, { messageId, optionId });
    updateComposer(project, phase);
    return;
  }
  const discuss = event.target.closest('[data-concept-discuss]');
  if (discuss) {
    const project = currentProject();
    if (!project || viewedPhase(project) !== 'concept' || elements.chatInput.disabled) return;
    const { messageId, conceptDiscuss: directionId } = discuss.dataset;
    if (!discussionDirection(project, messageId, directionId)) return;
    const key = phaseKey(project, 'concept');
    const previous = directionDiscussions.get(key);
    quickAnswers.delete(key);
    if (previous?.messageId === messageId && previous.directionId === directionId) directionDiscussions.delete(key);
    else directionDiscussions.set(key, { messageId, directionId });
    updateComposer(project, 'concept');
    elements.chatInput.focus({ preventScroll: true });
    return;
  }
  const mode = event.target.closest('[data-concept-mode]');
  if (mode) {
    chooseConceptMode(mode.dataset.conceptMode);
    return;
  }
  const kickoff = event.target.closest('[data-concept-kickoff]');
  if (kickoff) {
    startConceptExploration(kickoff.dataset.conceptKickoff);
    return;
  }
  const direction = event.target.closest('[data-concept-direction]');
  if (direction) {
    applyConceptDirection(direction.dataset.messageId, direction.dataset.conceptDirection);
    return;
  }
  const button = event.target.closest('[data-prompt]');
  if (!button || elements.chatInput.disabled) return;
  elements.chatInput.value = button.dataset.prompt;
  elements.chatInput.dispatchEvent(new Event('input'));
  elements.chatInput.focus();
});
elements.conceptModeToolbar.addEventListener('click', (event) => {
  const button = event.target.closest('[data-concept-switch]');
  if (button) chooseConceptMode(button.dataset.conceptSwitch);
});
elements.conceptActionFeedback.addEventListener('click', (event) => {
  if (event.target.closest('[data-concept-draft]')) openConceptDraft();
  if (event.target.closest('[data-concept-undo]')) undoConceptDirection();
});

elements.conceptToggle.addEventListener('click', () => toggleDraft(elements.conceptPanel.hidden));
elements.closeDraft.addEventListener('click', () => toggleDraft(false));
elements.draftChecklist.addEventListener('click', (event) => {
  const button = event.target.closest('[data-draft-field]');
  const project = currentProject();
  if (!button || !project || elements.conceptPanel.hidden) return;
  phases[viewedPhase(project)]?.fields[button.dataset.draftField]?.focus();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && compactLayout.matches && !elements.conceptPanel.hidden &&
      !elements.conversationArea.hidden && !document.querySelector('dialog[open]')) toggleDraft(false);
});
elements.chatMessages.addEventListener('scroll', updateChatLatest, { passive: true });
window.addEventListener('resize', updateChatLatest);
elements.chatLatest.addEventListener('click', () => {
  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
  updateChatLatest();
  if (!elements.chatInput.disabled) elements.chatInput.focus({ preventScroll: true });
});
compactLayout.addEventListener('change', () => {
  const project = currentProject();
  if (project && phases[viewedPhase(project)]) {
    renderDraft(project);
    if (elements.chatArea.inert && elements.chatArea.contains(document.activeElement)) elements.closeDraft.focus({ preventScroll: true });
  }
});
for (const [phase, { fields }] of Object.entries(phases)) {
  for (const [name, field] of Object.entries(fields)) {
    field.addEventListener('input', () => {
      const project = currentProject();
      if (!project || viewedPhase(project) !== phase) return;
      let value = field.value;
      if (name === 'confirmed' || name === 'openQuestions' || name === 'palette') {
        const separator = name === 'palette' ? /[,，、\n]+/ : /\n/;
        value = value.split(separator).map((line) => line.trim()).filter(Boolean);
      }
      editDraftField(project, phase, name, value);
    });
  }
}
elements.saveConceptDraft.addEventListener('click', () => storeDraft('draft'));
elements.conceptForm.addEventListener('submit', (event) => {
  event.preventDefault();
  storeDraft('confirm');
});

loadState();
