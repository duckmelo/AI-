import { createHash } from 'node:crypto';

const designFields = {
  'concept.summary': '一句话概念', 'concept.moment': '代表瞬间', 'concept.scope': '首版范围', 'concept.validation': '首版验证',
  'concept.confirmed': '已定设计约束',
  'gameplay.loop': '核心循环', 'gameplay.controls': '玩家操作', 'gameplay.winCondition': '胜利条件', 'gameplay.loseCondition': '失败条件',
  'art.style': '画面风格', 'art.scene': '场景设计', 'art.highlight': '核心动作表现', 'art.palette': '色板', 'art.notes': '美术制作备注',
  'type.genre': '游戏类型', 'type.perspective': '镜头视角', 'type.platform': '目标平台', 'type.notes': '类型与规模备注',
  'engine.id': '引擎', 'engine.notes': '引擎选择依据',
};
const baseConcept = ['concept.summary', 'concept.moment', 'concept.scope', 'concept.confirmed'];
const behavior = ['gameplay.loop', 'gameplay.controls', 'gameplay.winCondition', 'gameplay.loseCondition'];
const stageInputs = {
  gameplay: baseConcept,
  art: [...baseConcept, ...behavior],
  type: ['concept.summary', 'concept.scope', 'gameplay.loop', 'gameplay.controls'],
  engine: ['type.perspective', 'type.platform'],
};
const stageOutputs = {
  gameplay: behavior,
  art: ['art.style', 'art.scene', 'art.highlight', 'art.palette'],
  type: ['type.genre', 'type.perspective', 'type.platform'],
  engine: ['engine.id'],
};
const docLabels = { design: '策划案补充', art: '美术设计稿补充', technical: '技术方案补充' };

function currentDesign(project) {
  return {
    concept: project.concept, gameplay: project.gameplay?.draft, art: project.artReview?.draft || project.production?.art,
    type: project.production?.type, engine: project.production?.engine,
  };
}

function value(design, key) {
  const [group, name] = key.split('.');
  const item = design?.[group]?.[name];
  return Array.isArray(item) ? item.join('、') : typeof item === 'string' ? item.trim() : '';
}

function facts(design, keys) {
  return Object.fromEntries(keys.map(key => [key, value(design, key)]));
}

function compare(before, after, keys) {
  return keys.filter(key => before[key] !== after[key]).map(key => ({ label: designFields[key],
    before: before[key] || '', after: after[key] || '' }));
}

function approved(project, stage) {
  return stage === 'gameplay' ? project.gameplay?.step === 'done'
    : stage === 'art' ? project.artReview?.step === 'done' : Boolean(project.production?.[stage]);
}

export function captureWorkflowBaseline(project, stage) {
  project.workflowBaselines ??= {};
  project.workflowBaselines[stage] = facts(currentDesign(project), stageInputs[stage]);
}

export function initializeWorkflowBaselines(project) {
  const live = currentDesign(project);
  let changed = false;
  const builds = project.production?.builds || [];
  const prior = [...builds].sort((first, second) => Number(second.id === project.production?.activeBuildId) - Number(first.id === project.production?.activeBuildId));
  const pendingInputs = project.step !== 'done' || project.gameplay?.step !== 'done' || project.artReview?.step !== 'done';
  for (const [stage, inputs] of Object.entries(stageInputs)) {
    if (!approved(project, stage) || project.workflowBaselines?.[stage]) continue;
    const outputs = stageOutputs[stage];
    const snapshot = pendingInputs && prior.find(build => build.design && outputs.every(key => value(build.design, key) === value(live, key)))?.design;
    project.workflowBaselines ??= {};
    project.workflowBaselines[stage] = facts(snapshot || live, inputs);
    changed = true;
  }
  return changed;
}

export function staleWorkflowStages(project) {
  const live = currentDesign(project);
  const stages = {};
  for (const [stage, keys] of Object.entries(stageInputs)) {
    const baseline = project.workflowBaselines?.[stage];
    if (!baseline) continue;
    const changes = compare(baseline, facts(live, keys), keys);
    if (changes.length) stages[stage] = { changes };
  }
  return stages;
}

export function workflowDocumentFingerprints(project) {
  return Object.fromEntries(Object.keys(docLabels).map(kind => {
    const entries = Object.entries(project.documentRecords?.[kind]?.sections || {}).sort(([first], [second]) => first.localeCompare(second));
    return [kind, createHash('sha256').update(JSON.stringify(entries)).digest('hex')];
  }));
}

export function workflowImpact(project) {
  const stages = staleWorkflowStages(project);
  const pending = project.step !== 'done' || project.gameplay?.step !== 'done' || project.artReview?.step !== 'done' ||
    !project.production?.type || !project.production?.engine || Boolean(Object.keys(stages).length);
  const live = currentDesign(project);
  const docs = workflowDocumentFingerprints(project);
  const builds = {};
  for (const build of project.production?.builds || []) {
    if (!build.design) continue;
    const keys = Object.keys(designFields).filter(key => build.design[key.split('.')[0]]);
    const changes = compare(facts(build.design, keys), facts(live, keys), keys);
    for (const [kind, label] of Object.entries(docLabels)) {
      const used = build.design.documentSupplementFingerprints?.[kind];
      if (used && used !== docs[kind]) changes.push({ label, before: '构建时的补充', after: '当前补充已有修改' });
    }
    if (changes.length || pending) builds[build.id] = { changes, pending };
  }
  return { stages, builds };
}
