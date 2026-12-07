import { randomUUID } from 'node:crypto';
import { buildSchema, normalizeBuild, runBuildChecks } from './engine.mjs';
import { getStructuredReply, supportsChatImages } from './providers.mjs';
import { footballSchema, normalizeFootball, runFootballChecks, supportsFootballProduction } from './football.mjs';
import { createScratchManifest, runScratchChecks, scratchEngineId, supportsScratchProduction } from './scratch-engine.mjs';
import { documentContext, documentRevisionIds } from './project-documents.mjs';
import { staleWorkflowStages, workflowDocumentFingerprints } from './workflow-impact.mjs';
import { stageRole, stageRoleInstructions } from './project-role-skills.mjs';

const stageFields = {
  art: { style: { type: 'string' }, palette: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' } },
  type: { genre: { type: 'string' }, perspective: { type: 'string' }, platform: { type: 'string' }, notes: { type: 'string' } },
  engine: { id: { type: 'string' }, notes: { type: 'string' } },
};
const paletteSlots = ['background', 'ground', 'player', 'obstacle', 'collectible', 'hazard', 'exit'];
const footballPaletteSlots = ['fieldColor', 'homeColor', 'awayColor', 'accentColor'];
const AI_ACTIONS = new Set(['suggest', 'build', 'fix']);
const historicalStages = new Set(['versions', 'tests', 'issues', 'stable', 'restore', 'auto-test', 'manual-test', 'issue', 'fix',
  'repair-test', 'review-test', 'review-issue', 'close-issue', 'visual-review']);

export class ProductionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function ensureProduction(project) {
  project.production ??= {
    art: null,
    type: null,
    engine: null,
    builds: [],
    activeBuildId: null,
    stableBuildId: null,
    tests: [],
    issues: [],
  };
  return project.production;
}

export const needsProductionAI = action => AI_ACTIONS.has(action);

export const supportsProductionFeedbackAI = action => ['manual-test', 'issue', 'review-test', 'review-issue'].includes(action);

function recordText(value, limit = 1200) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, limit).join('') : '';
}

function requiredText(value, label, limit) {
  const result = recordText(value, limit);
  if (!result) throw new ProductionError(400, `请填写${label}。`);
  return result;
}

function reportText(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new ProductionError(400, `请填写${label}。`);
  if (Array.from(value).length > 1200) throw new ProductionError(400, `${label}最多 1200 个字符。`);
  return value;
}

function strictObject(properties) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
}

export function engineForType(type, project) {
  if (supportsScratchProduction(project)) return scratchEngineId;
  return type?.perspective === '三维跟拍' ? 'webgl-football' : 'canvas2d';
}

function stageDraft(stage, input, project) {
  const notes = recordText(input?.notes);
  if (stage === 'art') {
    const style = requiredText(input?.style, '美术风格', 120);
    const palette = input?.palette;
    if (!Array.isArray(palette) || palette.length < 3 || palette.length > 7 ||
        !palette.every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))) {
      throw new ProductionError(400, '请填写 3 到 7 个色值，例如 #8f72c6。');
    }
    return { style, palette: palette.map(color => color.toLowerCase()), notes };
  }
  if (stage === 'type') {
    const genre = requiredText(input?.genre, '游戏类型', 100);
    const { perspective, platform } = input || {};
    if (!['俯视角', '三维跟拍'].includes(perspective) || platform !== '浏览器') {
      throw new ProductionError(400, '请选择浏览器以及俯视角或三维跟拍。');
    }
    if (perspective === '三维跟拍' && !supportsFootballProduction(project) && !/足球/.test(genre)) {
      throw new ProductionError(400, '三维跟拍目前适用于足球短比赛。');
    }
    return { genre, perspective, platform, notes };
  }
  const id = engineForType(project.production.type, project);
  if (input?.id !== id) {
    const label = id === scratchEngineId ? '桌面刮卡 · Canvas 2D' : id === 'webgl-football' ? 'WebGL 3D 足球' : 'Canvas 2D';
    throw new ProductionError(400, `这个游戏类型请使用 ${label} 引擎。`);
  }
  return { id, notes };
}

export function requireStage(project, stage) {
  if (historicalStages.has(stage)) {
    if (!project.production?.builds?.length) throw new ProductionError(409, '请先生成一个可试玩的版本。');
    return project.production;
  }
  if (project.step !== 'done' || project.gameplay?.step !== 'done') {
    throw new ProductionError(409, '请先确认概念和玩法稿。');
  }
  const stale = staleWorkflowStages(project);
  if (stale.gameplay) throw new ProductionError(409, '上游设计有更新，请先核对并重新确认玩法稿。');
  const production = ensureProduction(project);
  if (stage !== 'art' && (!production.art || (project.artReview && project.artReview.step !== 'done') || stale.art)) {
    throw new ProductionError(409, '请先确认美术风格。');
  }
  if (!['art', 'type'].includes(stage) && (!production.type || stale.type)) {
    throw new ProductionError(409, '请先确认游戏类型。');
  }
  if (!['art', 'type', 'engine'].includes(stage) && (!production.engine || stale.engine)) {
    throw new ProductionError(409, '请先确认制作引擎。');
  }
  return production;
}

export function findBuild(project, id) {
  const build = project.production?.builds?.find(item => item.id === id);
  if (!build) throw new ProductionError(404, '找不到这个试玩版本。');
  return build;
}

function findIssue(production, id) {
  const issue = production.issues.find(item => item.id === id);
  if (!issue) throw new ProductionError(404, '找不到这个问题。');
  return issue;
}

export function candidateIssueId(production, build) {
  return build.issueId || production.issues?.find(issue => issue.candidateBuildId === build.id)?.id ||
    production.tests?.find(test => test.repair?.candidateBuildId === build.id)?.repair?.issueId || null;
}

export function isIssueVersion(production, issue, build) {
  return build.id === issue.buildId || candidateIssueId(production, build) === issue.id;
}

function candidateSourceTestId(production, build, issueId = candidateIssueId(production, build)) {
  if (!issueId) return null;
  const tests = production.tests || [];
  if (tests.some(test => test.id === build.sourceTestId)) return build.sourceTestId;
  const repairedTest = tests.find(test => test.repair?.candidateBuildId === build.id && test.repair.issueId === issueId);
  if (repairedTest) return repairedTest.id;
  const linked = production.issues?.find(issue => issue.id === issueId)?.testId;
  return tests.some(test => test.id === linked) ? linked : null;
}

function latestManualTest(production, buildId, issueId) {
  return production.tests?.find(test => test.mode === 'manual' && test.buildId === buildId &&
    (issueId === undefined || test.issueId === issueId));
}

export function buildPromotionStatus(production, build) {
  const issueId = candidateIssueId(production, build);
  const featureTaskId = build.featureTaskId;
  const sourceTestId = candidateSourceTestId(production, build, issueId);
  const latestManual = latestManualTest(production, build.id);
  const requiredManual = issueId ? latestManualTest(production, build.id, issueId) : latestManual;
  const mismatch = buildEngine(build) !== scratchEngineId && supportsScratchProduction(build.design);
  let stableBlockedReason = '';
  if (mismatch) stableBlockedReason = '该历史版本缺少策划确认的拖擦揭晓。制作阶段可以生成刮票候选。';
  else if (featureTaskId && build.featureTaskSuperseded) stableBlockedReason = '这个候选已经退回技术，请使用任务下一次提交的候选。';
  else if (issueId && !requiredManual) stableBlockedReason = '请先完成这个候选版对关联问题的人工复测。';
  else if (issueId && requiredManual.passed !== true) stableBlockedReason = '这个候选版最近一次关联人工复测未通过。';
  else if (sourceTestId && requiredManual.sourceTestId !== sourceTestId) stableBlockedReason = '请针对候选版的原始失败记录完成人工复测。';
  else if (featureTaskId && !latestManual) stableBlockedReason = '请先在这个任务候选上按验收标准记录人工试玩。';
  else if (!latestManual) stableBlockedReason = '请先为这个版本记录通过的人工试玩。';
  else if (latestManual.passed !== true) stableBlockedReason = '这个版本最近一次人工试玩未通过。';
  else if (build.productionCandidate && build.visualReview?.passed !== true) stableBlockedReason = build.visualReview?.passed === false
    ? '这个候选最近一次美术对稿未通过。' : '请核对这个候选的实际画面并记录美术对稿结果。';
  const restoreBlockedReason = issueId || featureTaskId || build.productionCandidate || mismatch ? stableBlockedReason : '';
  return { candidate: Boolean(issueId || featureTaskId || build.productionCandidate), ...(issueId && { issueId }), ...(sourceTestId && { sourceTestId }),
    ...(featureTaskId && { featureTaskId }),
    canRestore: !restoreBlockedReason, canMarkStable: !stableBlockedReason,
    latestManualTestId: requiredManual?.id || null, latestManualPassed: requiredManual?.passed ?? null,
    latestBuildManualTestId: latestManual?.id || null, latestBuildManualPassed: latestManual?.passed ?? null,
    restoreBlockedReason, stableBlockedReason };
}

function designSnapshot(project) {
  const { art, type, engine } = project.production;
  return { concept: project.concept, gameplay: project.gameplay.draft, art, type, engine,
    documents: documentContext(project), documentRevisionIds: documentRevisionIds(project),
    documentSupplementFingerprints: workflowDocumentFingerprints(project) };
}

async function ask(connection, request, instructions, schema, signal, images) {
  try {
    return await getStructuredReply(connection, { instructions, request, schema, signal, images });
  } catch (error) {
    throw new ProductionError(502, error.message || 'AI 请求失败，请重试。');
  }
}

async function suggest(project, stage, input, connection, signal) {
  if (!Object.hasOwn(stageFields, stage)) throw new ProductionError(400, '请选择一个可建议的制作环节。');
  requireStage(project, stage);
  const engineId = engineForType(project.production.type, project);
  const scratch = engineId === scratchEngineId;
  const football = !scratch && (supportsFootballProduction(project) || engineId === 'webgl-football');
  const instructions = {
    art: scratch
      ? '给固定桌面的刮卡游戏设计票面、刮片、涂层、兑奖按钮和风险提示。palette 的六项依次用于纸张、朱红、金币、阴影、升级牌和兑奖按钮。'
      : football
      ? '给原创 3D 足球短比赛拟定美术风格。palette 给出四个 #RRGGBB 色值，依次是球场、主队、客队和必杀高光。两队配色要能一眼区分。notes 说明草皮、原创球衣和射门特效。'
      : '给这个项目拟一套有具体用途的美术风格。palette 给出 3 至 7 个 #RRGGBB 色值，前三个依次为远景背景、地面、主角，后续依次为障碍、物品、危险和目标。notes 说明场景、角色和反馈如何体现在 2D 短关卡中。',
    type: `根据概念和玩法给出 genre 主类型和 notes 内容规模。perspective 必须是“${football ? '三维跟拍' : '俯视角'}”，platform 必须是“浏览器”。`,
    engine: `用 id="${engineId}"。notes 解释当前引擎如何承载核心体验，给出首版制作约束。`,
  }[stage];
  const form = Object.fromEntries(Object.keys(stageFields[stage]).map(field => [field, field === 'palette' && Array.isArray(input?.palette)
    ? input.palette.slice(0, 7).map(color => recordText(color, 16)) : recordText(input?.[field])]));
  const candidate = await ask(connection, `根据项目已有决定，给我一份可以继续编辑的建议稿。\n${JSON.stringify({ design: designSnapshot(project), form })}`,
    `${stageRoleInstructions(stage)}\n\n${instructions}\n优先回应表单中已经填入的方向和备注，在 notes 中说明建议保留或调整的内容及依据。以中文输出可编辑建议稿。`,
    strictObject(stageFields[stage]), signal);
  try {
    return stageDraft(stage, candidate, project);
  } catch {
    throw new ProductionError(502, 'AI 建议里的字段不完整，请重试或直接编辑。');
  }
}

function applyPalette(manifest, palette) {
  const colors = { ...manifest.palette };
  palette.forEach((color, index) => { colors[paletteSlots[index]] = color; });
  return { ...manifest, palette: colors };
}

function applyFootballPalette(manifest, palette) {
  const colors = {};
  for (const [index, color] of palette.slice(0, footballPaletteSlots.length).entries()) {
    colors[footballPaletteSlots[index]] = color;
  }
  return { ...manifest, ...colors };
}

export function buildEngine(build) {
  return build?.engine || build?.design?.engine?.id || 'canvas2d';
}

function unsupportedGameplayOperation(gameplay) {
  const operations = /实时联机|多人联机|自由跳跃|第一人称射击|物理搭建|自由建造|鼠标拖动|鼠标拖拽|触屏拖拽|双击鼠标/;
  const clauses = [gameplay.controls, gameplay.loop].filter(Boolean).join('。').split(/[。；\n]/u);
  for (const clause of clauses) {
    const operation = clause.match(operations);
    if (operation && !/(?:不需要|无需|不做|暂不|不支持|没有|不启用|不包含)[^，。；\n]{0,12}$/u.test(clause.slice(0, operation.index))) return operation[0];
  }
  return '';
}

export function productionFit(project, build) {
  const design = build?.design || { concept: project.concept, gameplay: project.gameplay?.draft, art: project.production?.art || project.artReview?.draft,
    type: project.production?.type, engine: project.production?.engine };
  const scratch = supportsScratchProduction(design) || buildEngine(build) === scratchEngineId;
  const engine = scratch ? scratchEngineId : design.engine?.id || engineForType(design.type);
  const gameplay = design.gameplay || {};
  const art = design.art || {};
  if (scratch) {
    const usesScratch = !build || buildEngine(build) === scratchEngineId;
    const rule = (label, requirement, matched, fallback) => ({ source: '策划案', label, requirement,
      outcome: usesScratch ? 'covered' : 'missing', detail: usesScratch ? matched : fallback });
    return { engine, capability: '桌面刮卡 · Canvas 2D', compatible: usesScratch, items: [
      rule('按住拖擦与松手暂停', gameplay.controls || '逐步擦除，并仅结算当前格。',
        '逐步擦除涂层，达到面积阈值才揭晓。同一格可暂停并继续。', '当前版本只支持方向键移动，踩格就结算。'),
      rule('风险、兑奖与踩雷', '按已知格更新风险，可收手兑奖；踩雷只清空当张奖金。',
        '风险来自票种和已揭结果，兑奖收取待领奖金，最后安全格自动兑奖。', '当前版本按固定地图放置雷和兑奖点。'),
      rule('多票、阶段与局内升级', [gameplay.winCondition, gameplay.loseCondition].filter(Boolean).join(' '),
        '阶段有票数和金币目标，达标即进阶，升级改变后续票。', '当前版本只有一次走格收集与交付。'),
      { source: '美术稿', label: '桌面票面与道具', requirement: art.scene || '固定桌面构图、分层纸张和对照道具。',
        outcome: usesScratch ? 'review' : 'missing', detail: usesScratch ? '用实际开场画面逐项核对构图、票面、道具和读数。' : '当前版本只在棋盘格上套用了色板。' },
      { source: '美术稿', label: '色板、网点与套印', requirement: [art.style, art.notes].filter(Boolean).join(' '),
        outcome: 'review', detail: '核对常用显示尺寸下的网点、套印边、奖金与格界。' },
      ...(build?.productionRequest ? [{ source: '制作补充说明', label: '本轮补充要求', requirement: build.productionRequest,
        outcome: 'review', detail: '候选按已确认的任务稿执行。验收时核对这条补充要求。' }] : []),
    ] };
  }
  const missingOperation = unsupportedGameplayOperation(gameplay);
  const blocked = Boolean(missingOperation);
  const explanation = blocked ? `已确认要求需要「${missingOperation}」，当前内置运行器无法实现这项操作。可转为本地开发。` : '';
  return { engine, capability: engine === 'webgl-football' ? 'WebGL 3D 足球' : 'Canvas 2D 俯视关卡', compatible: !blocked,
    ...(blocked && { explanation }),
    items: [
      { source: '策划案', label: '操作与核心循环', requirement: [gameplay.controls, gameplay.loop].filter(Boolean).join(' '),
        outcome: blocked ? 'missing' : 'review', detail: explanation || '运行器配置生成后，按策划稿试玩核对。' },
      { source: '美术稿', label: '布局和画面规范', requirement: [art.style, art.scene, art.highlight].filter(Boolean).join(' '),
        outcome: 'review', detail: '色板应用和配置检查完成后，仍需用实际画面核对构图与表现。' },
    ] };
}

function runChecks(engine, manifest) {
  if (engine === 'scratch2d') return runScratchChecks(manifest);
  return engine === 'webgl-football' ? runFootballChecks(manifest) : runBuildChecks(manifest);
}

function nextStep(kind, label, build, issue = null, test = null) {
  return { kind, label, buildId: build.id, ...(issue && { issueId: issue.id }), ...(test && { testId: test.id }) };
}

function workbenchFeedback(summary, evidence, guidance, nextSteps) {
  return { source: 'workbench', summary, evidence, guidance, nextSteps };
}

function planningFeedback(stage, draft, project) {
  if (stage === 'type') {
    const id = engineForType(draft, project);
    const engine = id === scratchEngineId ? '桌面刮卡 · Canvas 2D' : id === 'webgl-football' ? 'WebGL 3D 足球' : 'Canvas 2D';
    return workbenchFeedback(`已确认${draft.genre}，采用${draft.perspective}，在${draft.platform}运行。`, [],
      `这套视角可以进入 ${engine} 的首版制作流程。下一步核对引擎。`, []);
  }
  if (stage === 'engine') {
    if (draft.id === scratchEngineId) return workbenchFeedback('已选择桌面刮卡运行器。', [],
      '用于桌面票面、按住拖擦、即时兑奖、多票阶段和局内升级。下一步对照策划与美术稿制作。', []);
    const isFootball = draft.id === 'webgl-football';
    return workbenchFeedback(`已确定使用 ${isFootball ? 'WebGL 3D 足球' : 'Canvas 2D'}。`, [],
      isFootball ? '首版可实现浏览器内的短比赛、弧线射门和跟拍。下一步提交首版制作要求。'
        : '首版可实现浏览器内的俯视角关卡和基础交互。下一步提交首版制作要求。', []);
  }
  return workbenchFeedback(`「${draft.style}」和这次确认的色板会用于制作。`, [], '下一步核对游戏类型。', []);
}

function buildLabel(build) {
  return build.label || (build.number ? `v${build.number}` : '当前记录对应的版本');
}

function reportExcerpt(value) {
  const characters = Array.from(typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '');
  return `${characters.slice(0, 130).join('')}${characters.length > 130 ? '…' : ''}`;
}

function researchRequested(record) {
  const input = [record.notes, record.actual, record.expected, record.steps].filter(Boolean).join('\n');
  return /(?:网上查|上网查|网页搜索|查公开资料|查官方资料|\bfind sources\b)/i.test(input) ||
    (/(?:查(?:一下|找|阅|证|资料)|(?:找|搜)(?:一下|一找|资料)|搜索|检索|调研|\bresearch\b|\blook up\b)/i.test(input) &&
      /(?:原作|原版|复刻|官方|官网|网上|公开|参考作品|行业|业界|来源|《[^》]+》|\b(?:original|official|public|reference|website)\b)/i.test(input));
}

function beginFeedbackReview(record, connection) {
  const research = connection.type === 'codex' && researchRequested(record);
  record.feedback = { ...record.feedback, reviewStatus: 'pending', ...(research && { reviewMode: 'research' }) };
  delete record.feedback.reviewNote;
  if (!research) delete record.feedback.reviewMode;
}

function checkEvidence(check) {
  return `${check.passed ? '通过' : '未通过'} · ${check.label}${check.detail ? ` · ${check.detail}` : ''}`;
}

function buildFeedback(build, base, issue, sourceTest) {
  const evidence = [build.summary, ...build.checks.map(checkEvidence)].filter(Boolean);
  const failed = build.checks.filter(check => !check.passed);
  if (failed.length) {
    return workbenchFeedback(`${buildLabel(build)} 有 ${failed.length} 项检查未通过。`, evidence,
      '先查看具体检查项，再决定是否继续试玩。', [nextStep('start-test', '查看这个版本的测试', build)]);
  }
  if (issue) {
    return workbenchFeedback(`已从 ${buildLabel(base)} 生成 ${buildLabel(build)}，可以验证「${issue.title}」。`, evidence,
      '用原问题的复现步骤试玩候选版，并记录实际结果。', [
        nextStep('play-build', '打开候选版试玩', build, issue),
        nextStep('retest', '在候选版上复测', build, issue, sourceTest),
      ]);
  }
  return workbenchFeedback(`${buildLabel(build)} 已生成，${build.checks.length} 项自动检查通过。`, evidence,
    '先试玩核心玩法，再记录实际体验。', [
      nextStep('play-build', '打开新版本试玩', build),
      nextStep('start-test', '测试这个版本', build),
    ]);
}

function featureTaskInputs(task) {
  return {
    title: task.title, brief: task.brief, sourceVersion: task.baseBuildLabel,
    approved: Object.fromEntries(['planning', 'art', 'technical'].map(stage => [stage, task.stages?.[stage]?.approved?.fields])),
  };
}

function productionDocuments(design, handoffDocuments) {
  const documents = {};
  const audit = [];
  for (const kind of ['design', 'art', 'technical']) {
    const snapshot = design.documents?.[kind];
    const revisionId = design.documentRevisionIds?.[kind] || snapshot?.revisionId;
    const supplied = handoffDocuments?.[kind];
    const exact = revisionId && supplied?.revisionId === revisionId && typeof supplied.markdown === 'string';
    const record = exact ? supplied : snapshot;
    if (!record) continue;
    const { title, status, revisionNumber, approvedRevisionId } = record;
    const delivery = exact ? 'markdown' : 'snapshot';
    documents[kind] = { ...record, supplementsStatus: revisionId && revisionId === approvedRevisionId ? 'confirmed' : 'review' };
    audit.push({ kind, title, revisionId, revisionNumber, status, approvedRevisionId, delivery });
  }
  return { documents, audit };
}

function productionHandoff(stage, design, { connection, artReference, referenceImages, handoffDocuments, runtime = false } = {}) {
  const { documents, audit } = productionDocuments(design, handoffDocuments);
  const images = !runtime && artReference && connection && supportsChatImages(connection) && Array.isArray(referenceImages) ? referenceImages : [];
  const usesRuntimeArtwork = runtime && artReference?.layout === 'screenprint-ticket-v1' && supportsScratchProduction(design);
  const referenceMode = artReference ? (usesRuntimeArtwork ? 'runtime' : images.length ? 'image' : 'text') : 'none';
  const reference = artReference && { title: artReference.title, criteria: artReference.criteria || [], layout: artReference.layout, mode: referenceMode };
  const handoff = { role: stageRole(stage), execution: runtime ? 'runtime' : 'model', documents: audit, referenceMode,
    ...(!runtime && connection && { model: { provider: connection.type, name: connection.name, id: connection.model || '' } }) };
  return { documents, reference, handoff, images };
}

const evidenceSchema = { type: 'array', items: strictObject({
  id: { type: 'string' }, result: { type: 'string', enum: ['configured', 'review', 'gap'] },
  fields: { type: 'array', items: { type: 'string' } }, detail: { type: 'string' },
}) };

function productionRequirements(design, engine, { issue, featureTask }) {
  const football = engine === 'webgl-football';
  const gameplay = design.gameplay || {};
  const art = design.art || {};
  const loopFields = football ? ['runtime-controls', 'playersPerTeam', 'scoreTarget', 'durationSeconds', 'curveStrength', 'difficulty']
    : ['runtime-controls', 'layout', 'objective', 'interactionSeconds', 'playerSpeed'];
  const visualFields = football ? ['fieldColor', 'homeColor', 'awayColor', 'accentColor', 'runtime-framing']
    : ['layout', 'palette', 'runtime-framing'];
  const rule = (id, label, requirement, fields = loopFields) => ({ id, label, requirement: recordText(requirement, 4000), fields, reviewAllowed: false });
  const visual = (id, label, requirement, fields = visualFields) => ({ ...rule(id, label, requirement, fields), reviewAllowed: true });
  const items = [
    rule('controls', '策划稿 · 核心操作', gameplay.controls, football ? ['runtime-controls', 'curveStrength']
      : ['runtime-controls', 'interactionSeconds', 'playerSpeed']),
    rule('loop', '策划稿 · 核心循环', gameplay.loop),
    rule('win', '策划稿 · 胜利条件', gameplay.winCondition, football ? ['scoreTarget', 'durationSeconds'] : ['objective']),
    rule('lose', '策划稿 · 失败条件', gameplay.loseCondition, football ? ['scoreTarget', 'durationSeconds'] : ['objective']),
    visual('art-style', '美术稿 · 视觉语言与颜色', [art.style, art.palette?.join('、'), art.notes].filter(Boolean).join('\n')),
    visual('art-scene', '美术稿 · 场景构图与动作', [art.scene, art.highlight].filter(Boolean).join('\n'),
      football ? ['runtime-framing', 'curveStrength'] : ['layout', 'runtime-framing']),
    ...(featureTask ? [rule('task', '工单 · 验收条件', featureTask.stages.planning.approved.fields.acceptance || featureTask.brief,
      [...new Set([...loopFields, ...visualFields, 'labels', 'powerShotLabel', 'homeName', 'awayName'])].filter(field =>
        field.startsWith('runtime-') || Object.hasOwn((football ? footballSchema : buildSchema).properties, field)))] : []),
    ...(issue ? [rule('repair', '修复单 · 预期与复现', [issue.expected, issue.steps, issue.actual].filter(Boolean).join('\n'),
      [...new Set([...loopFields, ...visualFields, ...(football ? ['powerShotLabel', 'homeName', 'awayName'] : ['labels'])])])] : []),
  ];
  return items.filter(item => item.requirement);
}

function checkProductionEvidence(coverage, requirements, manifest) {
  if (!Array.isArray(coverage) || coverage.length !== requirements.length) throw new Error('交付回执缺少已确认要求的逐项对应结果');
  return requirements.map(requirement => {
    const entries = coverage.filter(item => item?.id === requirement.id);
    const { result, detail, fields } = entries.length === 1 ? entries[0] : {};
    const reason = recordText(detail, 260);
    if (result === 'gap') throw new Error(`${requirement.label}存在未实现的差距${reason ? `（${reason}）` : ''}`);
    if ((result !== 'configured' && !(result === 'review' && requirement.reviewAllowed)) || !reason || !Array.isArray(fields)) {
      throw new Error(`${requirement.label}没有可核对的实现回执`);
    }
    const actualFields = [...new Set(fields)];
    if ((result === 'configured' && !actualFields.length) || actualFields.some(field => !requirement.fields.includes(field) ||
        (!field.startsWith('runtime-') && !Object.hasOwn(manifest, field)))) {
      throw new Error(`${requirement.label}列出的配置证据不适用或不存在`);
    }
    return { id: requirement.id, label: requirement.label, result, detail: reason, fields: actualFields };
  });
}

export async function buildFeatureTask(project, task, connection, signal, options) {
  if (!task.baseBuildId) throw new ProductionError(409, '内置执行需要一个基础试玩版。可以先完成首版制作，或在本地工程中实现这个工单。');
  const base = findBuild(project, task.baseBuildId);
  if (!['canvas2d', 'webgl-football'].includes(buildEngine(base))) {
    throw new ProductionError(422, '这个基础版本的引擎需通过本地工程执行。');
  }
  const { approved } = featureTaskInputs(task);
  if (Object.values(approved).some(fields => !fields)) throw new ProductionError(409, '请先确认策划、美术和技术的交付件。');
  const build = await authorBuild(project, { request: `基于 ${buildLabel(base)} 执行「${task.title}」，生成独立候选供人工验收。` },
    connection, signal, { ...options, featureTask: task, commit: false });
  return { ...build, featureTaskId: task.id, featureTaskExecutionId: task.execution?.id,
    featureTaskSnapshot: { title: task.title, acceptance: approved.planning.acceptance, taskRevision: task.revision } };
}

async function authorBuild(project, body, connection, signal, {
  issue, repairSourceId, featureTask, commit = true, onProgress, artReference, handoffDocuments, referenceImages,
} = {}) {
  const production = project.production;
  const sourceId = featureTask?.baseBuildId || repairSourceId || (issue ? issue.candidateBuildId || issue.buildId : production.activeBuildId);
  const base = sourceId ? findBuild(project, sourceId) : null;
  const request = recordText(body.request, 1500);
  const pinned = issue || featureTask;
  const design = pinned ? (base?.design || { engine: { id: buildEngine(base) } }) : designSnapshot(project);
  const engine = pinned ? buildEngine(base) : design.engine.id;
  const roleStage = issue ? 'issues' : 'build';
  const reference = (pinned && base?.artReference) || artReference;
  const handoffOptions = { connection, artReference: reference, handoffDocuments, referenceImages };
  if (pinned) {
    const scope = featureTask ? [featureTask.stages.planning.approved.fields.scope, featureTask.stages.technical.approved.fields.implementation].filter(Boolean).join('。')
      : issue?.kind === 'design' ? issue.expected : '';
    const missingOperation = unsupportedGameplayOperation({ loop: scope });
    if (missingOperation) throw new ProductionError(422, `该交付要求需要「${missingOperation}」，基础版运行器无法实现。可转为本地开发。`);
  }
  if (!pinned) {
    await onProgress?.({ stage: 'spec', detail: '已锁定当前策划、美术稿与对应文档修订。' });
    const fit = productionFit(project);
    if (!fit.compatible) throw new ProductionError(422, fit.explanation || '已确认的关键操作超出了当前运行器。请核对制作依据并改用本地开发。');
    if (fit.engine === scratchEngineId) {
      await onProgress?.({ stage: 'match', detail: '玩法要求按住拖擦。已选择桌面刮卡运行器。' });
      await onProgress?.({ stage: 'implement', detail: '接入擦除遮罩、兑奖与踩雷规则、多票阶段、升级和套印票面。' });
      const manifest = createScratchManifest(design, artReference?.title);
      if (signal?.aborted) throw new ProductionError(408, '制作已取消。');
      const build = { id: randomUUID(), sourceId, issueId: null, engine: scratchEngineId, manifest, productionCandidate: true,
        design: structuredClone({ ...design, runtime: scratchEngineId }),
        ...(artReference && { artReference: structuredClone(artReference) }),
        ...(request && { productionRequest: request }),
        summary: '桌面实刮候选，包含六格票、拖擦揭晓、可兑现奖金、踩雷清盘、多票阶段和局内升级。候选使用稿件色板与票面构图。阶段金币和票数为本次试玩参数，触感和画面需要按稿验收。',
        createdAt: new Date().toISOString(), checks: runScratchChecks(manifest),
      };
      const scratchFields = [['layout'], ['layout'], ['stages'], ['art', 'layout'], ['palette'], []];
      build.productionTrace = {
        handoff: productionHandoff(roleStage, design, { ...handoffOptions, runtime: true }).handoff,
        evidence: productionFit(project, build).items.map((item, index) => ({ id: `scratch-${index + 1}`, label: item.label,
          result: item.outcome === 'covered' ? 'configured' : 'review', detail: item.detail, fields: scratchFields[index] || [] })),
      };
      if (base && buildEngine(base) === 'canvas2d') {
        build.changes = [
          { label: '主要操作', before: '方向键控制角色在地图格子中移动', after: '按住拖擦，面积达标后才揭晓并结算' },
          { label: '结算与进度', before: '按棋盘关卡的目标与结束条件结算', after: '当票兑奖、踩雷仅清空待领奖金，阶段金币分别累计' },
          { label: '实际画面', before: '俯视棋盘和通用地图图标', after: '固定桌面近景，六格网点票、铃铛、升级牌与薄荷绿兑奖键' },
        ];
      }
      await onProgress?.({ stage: 'check', detail: `运行了 ${build.checks.length} 项票面数据和规则检查。` });
      if (build.checks.some(check => !check.passed)) throw new ProductionError(422, '刮卡版本未通过规则检查，暂未保存候选。');
      nameBuild(production, build);
      build.feedback = workbenchFeedback(`${build.label} 已生成，可试玩拖擦并打开美术对稿。`, build.checks.map(checkEvidence),
        '本次通过的是配置和状态规则检查。请核对拖擦手感、赔率提示、票面构图和纸张网点后，再决定是否采用。',
        [nextStep('play-build', '试玩刮卡候选', build), nextStep('start-test', '核对候选测试', build)]);
      await onProgress?.({ stage: 'deliver', detail: `${build.label} 候选已准备写入，等待人工试玩和美术对稿。` });
      production.builds.unshift(build);
      return build;
    }
    await onProgress?.({ stage: 'match', detail: `已核对${fit.capability}的适用范围。` });
    await onProgress?.({ stage: 'implement', detail: '按已确认的设计生成本版运行配置。' });
  } else if (engine === scratchEngineId || supportsScratchProduction(design)) {
    throw new ProductionError(422, '刮票系统的专项改动需使用本地代码或改用制作阶段的桌面刮卡候选。');
  }
  const football = engine === 'webgl-football';
  const manifestSchema = football ? footballSchema : buildSchema;
  const packageSchema = strictObject({ summary: { type: 'string' }, manifest: { anyOf: [manifestSchema, { type: 'null' }] },
    supported: { type: 'boolean' }, blocker: { type: 'string' }, coverage: evidenceSchema });
  const linkedTests = issue ? production.tests.filter(test => test.issueId === issue.id || test.id === issue.testId) : [];
  if (issue && body.testId && !linkedTests.some(test => test.id === body.testId)) {
    throw new ProductionError(409, '请选择与这个问题关联的原始测试。');
  }
  const latestTest = linkedTests.find(test => test.id === body.testId) ||
    linkedTests.find(test => test.buildId === base?.id && !test.passed) || linkedTests[0] || null;
  const { documents, handoff, images, reference: referenceInput } = productionHandoff(roleStage, design, handoffOptions);
  const { documents: _documents, ...approvedDesign } = design;
  const requirements = productionRequirements(design, engine, { issue, featureTask });
  const context = { design: approvedDesign, documents, engine, requirements, reference: referenceInput,
    base: base && buildEngine(base) === engine ? { id: base.id, label: buildLabel(base), manifest: base.manifest } : null,
    issue, latestTest, ...(featureTask && { feature: featureTaskInputs(featureTask) }) };
  const task = featureTask
    ? '仅实现本工单已交付的功能，锁定基础版引擎，照抄不受影响的配置，并逐条核对工单验收条件。'
    : issue
      ? '针对问题制作候选修订版。用预期、实际和复现步骤定位修改，尽量局部修改基础版本。缺陷按规则修复，体验调整按本次预期改变。'
      : '逐项落实已确认的核心操作、胜负和必要的画面结构。按交付要求构造可独立试玩的候选。';
  const engineInstructions = football
    ? '用 WebGL 3D 足球短比赛引擎生成 manifest。比赛 30 至 180 秒，每队 2 或 3 人含门将，scoreTarget 为 0 到 5（0 只在时间结束时结算）。difficulty 用 easy/normal/hard，curveStrength 为 0.2 到 1，颜色为 #RRGGBB。支持原地或带球跑动、对手逼抢、普通射门、禁区外弧线必杀和跟球镜头。请原创比赛标题、球队名称、球衣配色与必杀名称，定下可试玩的首版参数。具体说明设置如何贴合创作者的核心体验。为修复做改动时保留原版能用的参数。'
    : `只能用工作台的单人俯视角 Canvas 2D 引擎生成 manifest。用 9 到 15 列、7 到 12 行的等宽字符串关卡。地图字符 # 墙、. 地面、P 起点（恰好一个）、C 可拿取物、H 危险、E 目标、送达点或交互点。留出安全的可行路径。palette 为 #RRGGBB。playerSpeed 2 到 8 格/秒，interactionSeconds 最少 0.25、最多 8。用 labels 为对象命名，全部必填。
objective.kind 选 collect（收集 target 件）、reach（到 E）、deliver（把 target 件物品带到 E）、interact（在 E 按住互动）、explore（走过 target 个地格，0 表示自由探索）。reach/interact 的 target 固定为 1。timeLimit 是 0 或至多 300 的整秒。failure 选 none、hazard、timeout、both，timeout/both 需要正的 timeLimit。实际控制是方向键或 WASD 移动、空格或 E 互动、触屏按钮。支持固定墙体、收集物、目标点与危险地格。遵照确认稿中有无胜负的决定。首版严格保证目标可达，危险区域可绕开。`;
  const instructions = `${stageRoleInstructions(roleStage)}

${task}

${engineInstructions}
按用户信息中的已确认阶段稿与工单交付执行。documents 是本次锁定的文档版本；supplementsStatus 为 review 的补充只作待核对资料。reference.mode 为 image 时才依据附件像素。只接受当前运行器能够承载的功能。任何必需行为无法通过当前运行器实现时，填写 supported=false、manifest=null，并在 blocker 写明原要求、差距与下一步。成功时 blocker 为空。用中文填写标题、对象名字、summary 和逐项证据，只陈述候选中的实际配置和待人工核对事项。
coverage 为 requirements 中每个 id 给出唯一 result。configured 需要 fields 引用该项允许的已设置字段，并在 detail 说明如何对应原要求；review 只可用于 reviewAllowed 项。gap 表示已确认的要求未覆盖。字段名 runtime-controls 和 runtime-framing 指运行器内置的输入或镜头，无需加入 manifest。`;

  let previousError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await ask(connection, JSON.stringify({ request: request || '制作可试玩候选。', ...context }),
      previousError ? `${instructions}\n上次校验发现的问题：${previousError}。请修正。` : instructions,
      packageSchema, signal, images);
    if (signal?.aborted) throw new ProductionError(408, '制作已取消。');
    if (result?.supported === false || recordText(result?.blocker, 400)) {
      throw new ProductionError(422, `内置制作受阻。${recordText(result.blocker, 400) || '已确认的要求需要扩展游戏代码。'}可以转为本地开发。`);
    }
    try {
      if (result?.supported !== true) throw new Error('交付回执没有说明当前运行器能否落实已确认的要求');
      if (!result?.manifest || (!football && !result.manifest.palette)) throw new Error('缺少完整的试玩数据');
      const paletteForBuild = football ? applyFootballPalette : applyPalette;
      const withProjectPalette = pinned ? { ...result.manifest, ...(football && base?.manifest?.playStyle && { playStyle: base.manifest.playStyle }) }
        : paletteForBuild(result.manifest, design.art.palette);
      const manifest = football ? normalizeFootball(withProjectPalette) : normalizeBuild(withProjectPalette);
      const evidence = checkProductionEvidence(result.coverage, requirements, manifest);
      const summary = recordText(result.summary, 400);
      if (!summary) throw new Error('候选缺少实际配置和试玩目标的说明');
      const checks = runChecks(engine, manifest);
      const failures = checks.filter(check => !check.passed);
      if (failures.length) throw new Error(failures.map(check => `${check.label}：${check.detail}`).join('；'));
      if (issue && base && JSON.stringify(manifest) === JSON.stringify(base.manifest)) {
        throw new Error('候选关卡内容与基础版本完全相同');
      }
      if (featureTask && !configChanges(base.manifest, manifest).length) throw new Error('候选配置与基础版本相同');
      const build = {
        id: randomUUID(),
        sourceId, issueId: issue?.id ?? null, engine, manifest, design: structuredClone(design),
        ...(!pinned && { productionCandidate: true }),
        ...(reference && { artReference: structuredClone(reference) }),
        productionTrace: { handoff, evidence },
        summary, checks, createdAt: new Date().toISOString(),
      };
      if (!commit) return build;
      if (!pinned) await onProgress?.({ stage: 'check', detail: `完成 ${checks.length} 项运行配置检查。视觉效果待人工对稿。` });
      if (issue) {
        recordRepairCandidate(production, issue, base, build, { sourceTest: latestTest });
      } else {
        nameBuild(production, build);
        build.feedback = buildFeedback(build, base);
        if (!pinned) await onProgress?.({ stage: 'deliver', detail: `${build.label} 已准备写入版本记录。` });
        production.builds.unshift(build);
      }
      return build;
    } catch (error) {
      previousError = error.message;
    }
  }
  if (featureTask) throw new ProductionError(422, `内置执行未生成有效候选。${previousError}。请核对技术方案或转为本地开发。`);
  throw new ProductionError(422, `制作受阻。${previousError}。请核对制作要求后重试，或转为本地开发。`);
}

const arcadeRepairChanges = [
  { label: '主动抢断', before: '无球时贴近持球对手，自动争球。', after: '近身按 F 主动抢断。命中、落空及恢复有反馈。' },
  { label: '队友回传', before: 'K 只在持球时向队友传球。', after: '先按 K 传给队友，再按 K 发出回传指令，场上显示执行反馈。' },
  { label: '弧线必杀', before: '禁区外持球按 E 直接尝试必杀。', after: '接到队友回传后，在禁区外横向带球进入短暂出脚窗口，再按 E。跟拍结束后回到操作视角。' },
];

export function testRepairPlan(project, test) {
  if (test.passed !== false) return null;
  const build = project.production?.builds?.find(item => item.id === test.buildId);
  if (!build) return null;
  const guidance = test.feedback?.guidance || '';
  const intent = `${test.notes || ''}\n${guidance}`;
  const arcadeSource = buildEngine(build) === 'webgl-football' && !build.manifest.playStyle &&
    build.manifest.playersPerTeam === 3 && build.manifest.durationSeconds === 90;
  const isArcade = arcadeSource && /抢断|铲抢|铲球/.test(intent) && /回传|回做/.test(intent) && /窗口|出脚时机|触发时机/.test(intent);
  const awaitingReview = arcadeSource && !isArcade && test.feedback?.reviewStatus === 'pending';
  const label = buildLabel(build);
  const review = test.feedback?.reviewStatus === 'complete' && test.feedback?.references?.length;
  return {
    sourceBuildId: build.id,
    mode: isArcade ? 'arcade' : 'configuration',
    ...(awaitingReview && { awaitingReview: true }),
    steps: [
      { label: '锁定失败记录和来源版本', state: 'pending', detail: `${label} · ${test.mode === 'auto' ? '自动检查' : '人工试玩'}${review ? ' · 已有公开资料对照' : ''}` },
      { label: '生成独立修复候选', state: 'pending', detail: isArcade ? '保留 3 对 3、90 秒、球队和配色，调整三个对抗环节。' : `从 ${label} 的版本配置出发，按这条反馈局部调整。` },
      { label: '核对实际改动和自动检查', state: 'pending', detail: '候选通过配置检查后可按原失败条件复测。' },
    ],
    changes: isArcade ? arcadeRepairChanges : [{
      label: '这次要处理的问题',
      before: reportExcerpt(test.notes) || test.checks?.filter(check => !check.passed).map(check => check.label).join('、') || '这次测试未通过。',
      after: guidance.split('\n').find(Boolean)?.slice(0, 220) || '根据失败现象修改候选，在同一条件下复测。',
    }],
  };
}

export function prepareTestRepair(project, testId, connection) {
  const production = requireStage(project, 'repair-test');
  const test = production.tests.find(item => item.id === testId);
  if (!test) throw new ProductionError(404, '找不到可修复的测试记录。');
  const base = findBuild(project, test.buildId);
  if (buildEngine(base) === scratchEngineId || supportsScratchProduction(base.design)) {
    throw new ProductionError(422, '刮票玩法或画面的专项修订需要改动代码。可以用本地工程执行，或回到制作重新对照确认稿。');
  }
  const plan = testRepairPlan(project, test);
  if (!plan) throw new ProductionError(409, '请从未通过的测试发起修复，并确认来源版本仍可打开。');
  if (['queued', 'running', 'ready'].includes(test.repair?.status)) return { test, started: false };
  if (plan.awaitingReview) throw new ProductionError(409, '正在核对原报告的处理范围。分析完成后可生成修复候选。');
  if (!connection && plan.mode !== 'arcade') throw new ProductionError(409, '当前修复需要一个可用的 AI 连接。');
  const existing = production.issues.find(issue => issue.id === (test.repair?.issueId || test.issueId)) ||
    production.issues.find(issue => issue.testId === test.id && issue.buildId === base.id);
  if (existing?.state === 'closed') throw new ProductionError(409, '关联问题已经通过复测并关闭。');
  const issue = existing || recordIssue(project, production, {
    buildId: base.id, testId: test.id, kind: test.mode === 'auto' ? 'bug' : 'design',
    title: plan.mode === 'arcade' ? '补足主动抢断、队友回传和必杀时机' : `处理 ${buildLabel(base)} 未通过的${test.mode === 'auto' ? '自动检查' : '试玩'}`,
    expected: plan.changes.map(change => `${change.label}：${change.after}`).join('\n'),
    actual: test.notes || (test.checks || []).filter(check => !check.passed).map(checkEvidence).join('\n').slice(0, 1200) || '本次测试未通过。',
  }, null);
  test.repair = { ...plan, testId, status: 'queued', issueId: issue.id, checks: [] };
  return { test, started: true };
}

export async function buildTestRepair(project, testId, connection, signal, options) {
  const test = project.production.tests.find(item => item.id === testId);
  const { issueId, sourceBuildId, mode } = test.repair;
  const issue = findIssue(project.production, issueId);
  const base = findBuild(project, sourceBuildId);
  if (mode !== 'arcade') {
    const advice = recordText(test.feedback?.guidance, 1000);
    const request = `从 ${buildLabel(base)} 开始处理关联测试记录。只修改与失败有关的配置，保留其它规则。${advice ? `参考分析：${advice}` : ''}`;
    return authorBuild(project, { testId, request }, connection, signal, { ...options, issue, repairSourceId: base.id, commit: false });
  }
  signal?.throwIfAborted();
  return {
    id: randomUUID(), sourceId: base.id, issueId, engine: buildEngine(base),
    manifest: normalizeFootball({ ...base.manifest, playStyle: 'classic-arcade' }),
    design: structuredClone(base.design),
    ...(base.artReference && { artReference: structuredClone(base.artReference) }),
    productionTrace: { handoff: productionHandoff('issues', base.design || {}, {
      ...options, artReference: base.artReference, runtime: true,
    }).handoff, evidence: arcadeRepairChanges.map((item, index) => ({ id: `repair-arcade-${index + 1}`, label: item.label,
      result: 'configured', detail: item.after, fields: ['playStyle'] })) },
    summary: '在原比赛上增加主动抢断、回传指令与弧线必杀的出脚时机。', createdAt: new Date().toISOString(),
  };
}

const configLabels = {
  title: '名称', durationSeconds: '比赛时长', playersPerTeam: '每队人数', homeName: '主队', awayName: '客队', homeColor: '主队配色',
  awayColor: '客队配色', fieldColor: '草皮配色', accentColor: '强调色', difficulty: '对手难度', scoreTarget: '提前获胜球数',
  powerShotLabel: '必杀名称', curveStrength: '弧线强度', layout: '关卡布局', objective: '关卡规则',
  palette: '关卡色板', labels: '对象名称', playerSpeed: '移动速度', interactionSeconds: '互动所需时长',
};

function displayConfig(value) {
  if (Array.isArray(value)) return value.join('\n');
  return value && typeof value === 'object' ? JSON.stringify(value) : String(value ?? '未设置');
}

function configChanges(before, after) {
  return Object.entries(configLabels).filter(([key]) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map(([key, label]) => ({ label, before: displayConfig(before[key]), after: displayConfig(after[key]) }));
}

function nameBuild(production, build) {
  const number = Math.max(0, ...production.builds.map(item => item.number || Number(item.label?.match(/^v(\d+)$/)?.[1]) || 0)) + 1;
  Object.assign(build, { label: `v${number}`, number });
}

export function commitFeatureTaskBuild(project, task, candidate) {
  const production = project.production;
  const base = findBuild(project, task.baseBuildId);
  const engine = buildEngine(base);
  if (candidate.featureTaskId !== task.id || candidate.sourceId !== base.id || candidate.engine !== engine ||
      candidate.featureTaskExecutionId !== task.execution?.id || production.builds.some(build => build.id === candidate.id)) {
    throw new ProductionError(409, '工单或基础版本已变化，请重新开始技术执行。');
  }
  const checks = runChecks(engine, candidate.manifest);
  const changes = configChanges(base.manifest, candidate.manifest);
  if (!changes.length || checks.some(check => !check.passed)) {
    throw new ProductionError(422, '候选需要有实际改动并通过配置检查。请核对技术方案后重试。');
  }
  nameBuild(production, candidate);
  candidate.checks = checks;
  candidate.changes = changes;
  candidate.feedback = workbenchFeedback(`「${task.title}」已从 ${buildLabel(base)} 生成 ${buildLabel(candidate)}。`,
    [candidate.summary, ...changes.map(change => `${change.label} · ${change.before} → ${change.after}`), ...checks.map(checkEvidence)].filter(Boolean),
    '请按任务的验收标准进行人工试玩。', [nextStep('play-build', '打开任务候选试玩', candidate), nextStep('start-test', '测试这个任务候选', candidate)]);
  production.builds.unshift(candidate);
  return candidate;
}

function recordRepairCandidate(production, issue, base, candidate, { mode, sourceTest } = {}) {
  const checks = runChecks(buildEngine(base), candidate.manifest);
  const changes = mode === 'arcade' && candidate.manifest.playStyle === 'classic-arcade' ? arcadeRepairChanges :
    configChanges(base.manifest, candidate.manifest);
  if (!changes.length || checks.some(check => !check.passed)) {
    throw new ProductionError(422, '候选没有实际改动，或未通过配置检查。可以按原反馈重试。');
  }
  nameBuild(production, candidate);
  candidate.checks = checks;
  if (sourceTest) candidate.sourceTestId = sourceTest.id;
  candidate.feedback = buildFeedback(candidate, base, issue, sourceTest);
  candidate.changes = changes;
  production.builds.unshift(candidate);
  issue.candidateBuildId = candidate.id;
  issue.state = 'candidate';
  return candidate;
}

export function commitTestRepair(project, testId, candidate) {
  const production = project.production;
  const test = production.tests.find(item => item.id === testId);
  const { repair } = test;
  const base = findBuild(project, repair.sourceBuildId);
  const issue = findIssue(production, repair.issueId);
  const saved = recordRepairCandidate(production, issue, base, candidate, { mode: repair.mode, sourceTest: test });
  return Object.assign(repair, { status: 'ready', changes: saved.changes, checks: saved.checks, candidateBuildId: saved.id });
}

function automaticTestFeedback(build, issue, test) {
  const { checks } = test;
  const version = buildLabel(build);
  const evidence = checks.map(checkEvidence);
  const failures = checks.filter(check => !check.passed);
  if (failures.length) {
    const labels = failures.map(check => check.label).join('、');
    const linkedFix = issue && issue.state !== 'closed' && (!issue.candidateBuildId || build.id === issue.candidateBuildId);
    return workbenchFeedback(`${version} 有 ${failures.length} 项检查未通过，涉及${labels}。`, evidence,
      failures[0].detail || '先定位未通过的检查，再使用同一版本复测。', [linkedFix
        ? nextStep('fix', '为关联问题生成修订版', build, issue, test)
        : nextStep('report-issue', '把未通过的检查转为问题', build, null, test)]);
  }
  return workbenchFeedback(`${version} 的 ${checks.length} 项自动检查均通过。`, evidence,
    buildEngine(build) === 'webgl-football'
      ? '这些检查覆盖比赛配置。操作手感、跟拍和射门表现需要实际试玩。'
      : buildEngine(build) === scratchEngineId ? '这些检查覆盖刮卡规则。拖擦反馈与画面表现需要实际试玩和对稿。'
        : '这些检查覆盖关卡配置和规则。操作手感与画面表现需要实际试玩。', [
      nextStep('play-build', '打开此版本试玩', build, issue, test),
      nextStep('retest', issue ? '记录人工复测' : '补充人工试玩结果', build, issue, test),
    ]);
}

function manualTestFeedback(production, build, issue, test, reopened) {
  const version = buildLabel(build);
  const evidence = [`试玩者标记${test.passed ? '通过' : '未通过'}`, `本次记录写到“${reportExcerpt(test.notes)}”`];
  const automatic = production.tests.find(item => item.buildId === build.id && item.mode === 'auto');
  if (automatic) evidence.push(`该版本最近一次自动测试${automatic.passed ? '通过' : '未通过'}`);
  if (issue) evidence.push(`本次测试关联「${issue.title}」`);
  const source = production.tests.find(item => item.id === test.sourceTestId);
  if (source) {
    const original = production.builds.find(item => item.id === source.buildId);
    evidence.push(`来源记录 ${original ? buildLabel(original) : '相关版本'} · ${source.mode === 'auto' ? '自动检查' : '人工试玩'}`);
  }
  const isCandidate = issue?.candidateBuildId === build.id;
  const originalTestId = isCandidate && candidateSourceTestId(production, build, issue.id);
  if (test.passed && isCandidate && issue.state !== 'closed') {
    if (originalTestId && test.sourceTestId !== originalTestId) {
      const originalTest = production.tests.find(item => item.id === originalTestId);
      return workbenchFeedback(`${version} 的本次人工试玩通过。`, evidence,
        '这个候选还有一条原始失败记录待核对。从原记录打开候选并记录关联复测，再关闭问题。',
        [nextStep('retest', '按原始记录复测候选', build, issue, originalTest)]);
    }
    return workbenchFeedback(`${version} 的人工复测通过，可以关闭「${issue.title}」。`, evidence,
      '确认本次复测覆盖原问题的复现步骤和预期结果。', [nextStep('close-issue', '关闭已通过复测的问题', build, issue, test)]);
  }
  if (test.passed) {
    return workbenchFeedback(`${version} 通过了本次人工试玩。`, evidence,
      '这条结论适用于试玩记录里的操作和场景。', [nextStep('play-build', '继续试玩此版本', build, issue, test)]);
  }
  if (issue && issue.state !== 'closed') {
    const candidate = !isCandidate && production.builds.find(item => item.id === issue.candidateBuildId);
    const next = candidate
      ? nextStep('retest', '到当前候选版按原步骤复测', candidate, issue, test)
      : nextStep('fix', '按问题和此次结果生成修订版', build, issue, test);
    return workbenchFeedback(reopened
      ? `${version} 复测未通过，「${issue.title}」已重新打开。`
      : `${version} 的表现仍未达到「${issue.title}」的预期。`, evidence,
      '用相同操作和触发条件复测，比较记录中的实际结果与问题预期。', [next]);
  }
  return workbenchFeedback(`${version} 的人工试玩未通过，已记录观察到的现象。`, evidence,
    '把这条观察转成问题时，补充触发操作、你期望发生的事和实际发生的事。', [
      nextStep('report-issue', '用这次试玩记录创建问题', build, null, test),
      nextStep('play-build', '重新试玩确认触发条件', build, issue, test),
    ]);
}

function recordTest(project, production, action, body, connection) {
  const build = findBuild(project, body.buildId);
  const issue = body.issueId ? findIssue(production, body.issueId) : null;
  if (issue && !isIssueVersion(production, issue, build)) {
    throw new ProductionError(400, '这条测试需要关联问题的原版或该问题的候选版。');
  }
  const sourceTest = body.sourceTestId === undefined ? null : production.tests.find(item => item.id === body.sourceTestId);
  if (body.sourceTestId !== undefined && (!sourceTest || (issue
    ? sourceTest.issueId !== issue.id && sourceTest.id !== issue.testId && sourceTest.repair?.issueId !== issue.id
    : sourceTest.buildId !== build.id))) {
    throw new ProductionError(400, '请选择与本次复测有关的来源记录。');
  }
  const originalTestId = issue && candidateSourceTestId(production, build);
  if (sourceTest && originalTestId && sourceTest.id !== originalTestId) {
    throw new ProductionError(409, '这个候选版需要关联自己的原始失败记录。');
  }
  const automated = action === 'auto-test';
  if (!automated && typeof body.passed !== 'boolean') {
    throw new ProductionError(400, '请选择通过或未通过。');
  }
  const checks = automated ? runChecks(buildEngine(build), build.manifest) : [];
  const test = {
    id: randomUUID(), buildId: build.id, issueId: issue?.id ?? null,
    ...(sourceTest && { sourceTestId: sourceTest.id }),
    mode: automated ? 'auto' : 'manual', checks,
    passed: automated ? checks.every(check => check.passed) : body.passed,
    notes: automated ? '' : reportText(body.notes, '试玩记录'),
    createdAt: new Date().toISOString(),
  };
  if (!automated && body.telemetry !== undefined) test.telemetry = cleanTelemetry(body.telemetry);
  const reopened = !automated && issue?.state === 'closed' && build.id === issue.candidateBuildId && !body.passed;
  if (reopened) {
    issue.state = 'candidate';
    delete issue.closedAt;
  }
  test.feedback = automated
    ? automaticTestFeedback(build, issue, test)
    : manualTestFeedback(production, build, issue, test, reopened);
  if (!automated && connection) beginFeedbackReview(test, connection);
  production.tests.unshift(test);
  return test;
}

function cleanTelemetry(input) {
  if (typeof input === 'string') return recordText(input, 240);
  const { state, position, objective, secondsRemaining, result: matchResult, score } = input || {};
  const x = position?.column ?? input?.x;
  const y = position?.row ?? input?.y;
  const count = objective?.current ?? input?.count;
  const result = {};
  if (['ready', 'playing', 'won', 'lost', 'error'].includes(state)) result.state = state;
  if (['won', 'lost', 'draw'].includes(matchResult)) result.result = matchResult;
  if ([score?.home, score?.away].every(value => Number.isInteger(value) && value >= 0 && value <= 100)) {
    result.score = { home: score.home, away: score.away };
  }
  for (const [key, value] of Object.entries({ x, y, count, secondsRemaining })) {
    if (Number.isFinite(value) && Math.abs(value) <= 1000) result[key] = Math.round(value * 10) / 10;
  }
  return Object.keys(result).length ? result : null;
}

function recordIssue(project, production, body, connection) {
  const build = findBuild(project, body.buildId);
  if (!['bug', 'design'].includes(body.kind)) throw new ProductionError(400, '请选择缺陷或体验调整。');
  const sourceTest = body.testId ? production.tests.find(test => test.id === body.testId && test.buildId === build.id) : null;
  if (body.testId && !sourceTest) throw new ProductionError(400, '请选择此版本已有的测试记录。');
  const issue = {
    id: randomUUID(), buildId: build.id, kind: body.kind,
    ...(sourceTest && { testId: sourceTest.id }),
    title: requiredText(body.title, '问题标题', 100),
    expected: reportText(body.expected, '预期结果'),
    actual: reportText(body.actual, '实际结果'),
    steps: typeof body.steps === 'string' && body.steps.trim() ? reportText(body.steps, '复现步骤') : '',
    telemetry: cleanTelemetry(body.telemetry) || sourceTest?.telemetry || null,
    state: 'open', candidateBuildId: null, createdAt: new Date().toISOString(),
  };
  issue.feedback = issueFeedback(issue, build, sourceTest);
  if (connection) beginFeedbackReview(issue, connection);
  production.issues.unshift(issue);
  return issue;
}

function issueFeedback(issue, build, sourceTest) {
  const version = buildLabel(build);
  const evidence = [`来源版本 ${version}`, `预期“${reportExcerpt(issue.expected)}”`, `实际“${reportExcerpt(issue.actual)}”`];
  if (sourceTest) evidence.push(`相关${sourceTest.mode === 'auto' ? '自动检查' : '人工试玩'}记录${sourceTest.passed ? '通过' : '未通过'}`);
  if (issue.steps) evidence.push(`复现步骤“${reportExcerpt(issue.steps)}”`);
  const next = nextStep('fix', '为这个问题生成修订版', build, issue);
  return workbenchFeedback(
    issue.kind === 'bug' ? `已根据 ${version} 的预期和实际结果整理「${issue.title}」。` : `已明确 ${version} 上「${issue.title}」要调整的体验。`,
    evidence,
    issue.steps ? '制作候选后按这份步骤复测，以预期结果作为通过条件。' : '生成修订版时可以使用现有记录。先在原版确认触发问题的具体操作，复测时更容易对照。',
    issue.steps ? [next] : [nextStep('play-build', '回原版确认触发条件', build, issue), next],
  );
}

function boundedAnalysis(value, limit) {
  const result = recordText(value, limit + 1);
  if (Array.from(result).length <= limit) return result;
  const clipped = recordText(result, limit);
  return clipped.match(/^[\s\S]*[。！？]/)?.[0] || `${clipped}…`;
}

export function fillHistoricalFeedback(project) {
  const production = project.production;
  if (!production) return;
  const tests = production.tests || [];
  const builds = new Map((production.builds || []).map(build => [build.id, build]));
  const issues = new Map((production.issues || []).map(issue => [issue.id, issue]));
  for (const build of builds.values()) {
    if (!Array.isArray(build.checks)) build.checks = runChecks(buildEngine(build), build.manifest);
    const base = builds.get(build.sourceId);
    if (!build.feedback) build.feedback = buildFeedback(build, base, base && issues.get(build.issueId));
  }
  for (const test of tests) {
    const build = builds.get(test.buildId);
    if (test.feedback || !build) continue;
    const issue = issues.get(test.issueId);
    if (!Array.isArray(test.checks)) test.checks = test.mode === 'auto' ? runChecks(buildEngine(build), build.manifest) : [];
    test.feedback = test.mode === 'auto' ? automaticTestFeedback(build, issue, test)
      : manualTestFeedback(production, build, issue, test, false);
  }
  for (const issue of issues.values()) {
    const build = builds.get(issue.buildId);
    if (!issue.feedback && build) issue.feedback = issueFeedback(issue, build, tests.find(test => test.id === issue.testId));
  }
  for (const record of [...tests, ...issues.values()]) {
    const feedback = record.feedback;
    if (feedback?.reviewMode !== 'research' || feedback.reviewStatus !== 'complete') continue;
    for (const [field, previousLimit] of [['summary', 280], ['guidance', 450]]) {
      const value = feedback[field];
      if (typeof value === 'string' && Array.from(value).length === previousLimit && !/[。！？.!?…]$/.test(value)) {
        feedback[field] = boundedAnalysis(`${value}…`, previousLimit);
      }
    }
  }
}

function closeIssue(production, issueId) {
  const issue = findIssue(production, issueId);
  const latest = latestManualTest(production, issue.candidateBuildId, issue.id);
  const candidate = production.builds.find(build => build.id === issue.candidateBuildId);
  if (issue.state !== 'closed') {
    if (!latest?.passed) throw new ProductionError(409, '请先在当前修订版上复测，并为此问题记录通过结果。');
    const sourceTestId = candidate && candidateSourceTestId(production, candidate, issue.id);
    if (sourceTestId && latest.sourceTestId !== sourceTestId) throw new ProductionError(409, '请用候选版的原始记录完成人工复测，再关闭问题。');
    issue.state = 'closed';
    issue.closedAt = new Date().toISOString();
  }
  return workbenchFeedback(`「${issue.title}」已关闭。`,
    latest?.passed ? [`${candidate ? buildLabel(candidate) : '修订版'}人工复测通过`, `复测记录“${reportExcerpt(latest.notes)}”`] : [],
    '如果在同一候选版上再次观察到问题，可在关联复测中将结果标为未通过。', candidate ? [
      nextStep('play-build', '查看通过复测的版本', candidate, issue, latest),
    ] : []);
}

const reviewSchema = strictObject({ summary: { type: 'string' }, guidance: { type: 'string' } });
const researchReviewSchema = strictObject({ ...reviewSchema.properties, references: {
  type: 'array', items: strictObject({ title: { type: 'string' }, url: { type: 'string' } }),
} });

function researchReferences(value) {
  if (!Array.isArray(value)) return [];
  const links = new Map();
  for (const item of value) {
    const title = recordText(item?.title, 130);
    try {
      const url = new URL(recordText(item?.url, 1000));
      if (title && url.protocol === 'https:' && !url.username && !url.password && !links.has(url.href)) {
        links.set(url.href, { title, url: url.href });
      }
    } catch { /* Ignore incomplete links in the AI response. */ }
    if (links.size === 4) break;
  }
  return [...links.values()];
}

export async function reviewProductionFeedback(project, review, connection, signal) {
  const production = project.production;
  const test = review?.kind === 'test' ? production?.tests.find(item => item.id === review.id && item.mode === 'manual') : null;
  const issue = review?.kind === 'issue' ? production?.issues.find(item => item.id === review.id) :
    production?.issues.find(item => item.id === test?.issueId);
  const record = review?.kind === 'test' ? test : issue;
  if (record?.feedback?.reviewStatus !== 'pending') return null;
  const feedback = record.feedback;
  const research = feedback.reviewMode === 'research';
  const unavailable = { ...feedback, reviewStatus: 'unavailable', ...(research && {
    reviewNote: '这次未取得可核对的公开资料。可以重试查证，或按当前版本反馈继续。',
  }) };
  const build = production.builds.find(item => item.id === record.buildId);
  if (!connection || !build) return unavailable;

  const timeout = AbortSignal.timeout(research ? 80_000 : 45_000);
  const reviewSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const currentChecks = production.tests.find(item => item.buildId === build.id && item.mode === 'auto')?.checks || build.checks || [];
  const relatedTest = test || production.tests.find(item => item.id === issue?.testId);
  const { design, manifest } = build;
  const roleStage = test ? 'tests' : 'issues';
  const context = {
    kind: test ? 'manual-test' : 'issue',
    version: { label: buildLabel(build), engine: buildEngine(build), design, configuration: manifest, checks: currentChecks },
    test: relatedTest && { mode: relatedTest.mode, passed: relatedTest.passed, notes: relatedTest.notes, checks: relatedTest.checks, telemetry: relatedTest.telemetry },
    issue: issue && { kind: issue.kind, title: issue.title, expected: issue.expected, actual: issue.actual, steps: issue.steps, telemetry: issue.telemetry },
    knownSummary: feedback.summary,
  };
  try {
    reviewSignal.throwIfAborted();
    const researchInstructions = research
      ? '这条报告明确要求查找公开资料。必须实际调用网页搜索，优先打开产品官方介绍、发行商资料或原始说明书；只把报告中的公开作品名称与查证主题放入搜索词。先说从资料中确认的玩法，再对照当前配置给出该保留的体验和具体的原创改进。姓名、私有项目、试玩原文和任何项目数据都不发送到网页搜索。不要把资料查找交回给试玩者。只在 references 中列实际读到、能支持答复的网页，无法核实的点明确写待核对。'
      : '直接回应记录里提出的问题或比较要求。涉及当前资料不能核实的外部结论时说明哪些点还待查证。';
    const response = await getStructuredReply(connection, {
      request: `结合本条报告与这个具体版本，返回一份可用于下一次复测或修订的分析。\n${JSON.stringify(context)}`,
      instructions: `${stageRoleInstructions(roleStage)}\n\n用中文输出 JSON 的 summary 和 guidance。用完整短句，summary 尽量在 240 字内，guidance 尽量在 450 字内。summary 写明本条记录可确认的具体对象、动作或场景。原因假设需标为待验证。guidance 给出对应改进或复测方法、观察点和通过标准。${researchInstructions}`,
      schema: research ? researchReviewSchema : reviewSchema,
      signal: reviewSignal,
      ...(research && { webSearch: 'live' }),
    });
    reviewSignal.throwIfAborted();
    const summary = boundedAnalysis(response?.summary, research ? 650 : 350);
    const guidance = boundedAnalysis(response?.guidance, research ? 1200 : 550);
    if (!summary || !guidance) return unavailable;
    const references = research ? researchReferences(response?.references) : [];
    if (research && !references.length) return unavailable;
    return { ...feedback, summary, guidance, source: 'ai', role: stageRole(roleStage), reviewStatus: 'complete', ...(references.length && { references }) };
  } catch {
    return unavailable;
  }
}

export async function executeProductionAction(project, action, body, connection, signal, options) {
  if (action === 'suggest') {
    const draft = await suggest(project, body.stage, body.input, connection, signal);
    return { draft, feedback: { source: 'ai', role: stageRole(body.stage), summary: draft.notes || '已根据项目和当前表单给出建议。', guidance: '核对填入的草稿，可以继续修改再确认。' } };
  }
  const production = requireStage(project, action);
  let feedback;
  let review;
  if (Object.hasOwn(stageFields, action)) {
    production[action] = stageDraft(action, body, project);
    if (action === 'type' && production.engine && production.engine.id !== engineForType(production.type, project)) {
      production.engine = null;
    }
    feedback = planningFeedback(action, production[action], project);
  } else if (action === 'build') {
    ({ feedback } = await authorBuild(project, body, connection, signal, options));
  } else if (action === 'fix') {
    const issue = findIssue(production, body.issueId);
    if (issue.state === 'closed') throw new ProductionError(409, '这个问题已经复测关闭。');
    ({ feedback } = await authorBuild(project, body, connection, signal, { ...options, issue }));
  } else if (action === 'visual-review') {
    const build = findBuild(project, body.buildId);
    if (!build.productionCandidate) throw new ProductionError(400, '请选择这次制作生成的候选。');
    if (typeof body.passed !== 'boolean') throw new ProductionError(400, '请选择画面对稿结果。');
    build.visualReview = { passed: body.passed, notes: reportText(body.notes, '对稿说明'), at: new Date().toISOString() };
    feedback = workbenchFeedback(`${buildLabel(build)} 美术对稿${body.passed ? '通过' : '未通过'}。`, [build.visualReview.notes],
      body.passed ? '核对本候选的人工试玩，完成后可以选择版本。' : '保留这个候选的比较结论，可按稿件继续制作下一版。', [
        nextStep('play-build', '核对候选画面', build), nextStep('start-test', '查看候选的试玩验收', build),
      ]);
  } else if (action === 'stable' || action === 'restore') {
    const build = findBuild(project, body.buildId);
    const eligibility = buildPromotionStatus(production, build);
    const blocked = action === 'stable' ? eligibility.stableBlockedReason : eligibility.restoreBlockedReason;
    if (blocked) throw new ProductionError(409, blocked);
    production[action === 'stable' ? 'stableBuildId' : 'activeBuildId'] = build.id;
    feedback = workbenchFeedback(action === 'stable' ? `${buildLabel(build)} 现在是稳定版。` : `${buildLabel(build)} 现在是当前制作版本。`,
      [build.manifest?.title, build.summary].filter(Boolean), action === 'stable' ? '可试玩和核对这个发布基准。' : '后续制作会以这个版本为基础。',
      [nextStep('play-build', '打开这个版本试玩', build), nextStep('start-test', '测试这个版本', build)]);
  } else if (action === 'auto-test' || action === 'manual-test') {
    const test = recordTest(project, production, action, body, connection);
    ({ feedback } = test);
    if (feedback.reviewStatus === 'pending') review = { kind: 'test', id: test.id };
  } else if (action === 'issue') {
    const issue = recordIssue(project, production, body, connection);
    ({ feedback } = issue);
    if (feedback.reviewStatus === 'pending') review = { kind: 'issue', id: issue.id };
  } else if (action === 'review-test' || action === 'review-issue') {
    const kind = action === 'review-test' ? 'test' : 'issue';
    const record = kind === 'test' ? production.tests.find(test => test.id === body.testId && test.mode === 'manual')
      : production.issues.find(issue => issue.id === body.issueId);
    if (!record?.feedback) throw new ProductionError(404, '找不到可分析的试玩结果或问题。');
    if (!connection) throw new ProductionError(409, '请选择一个可用于分析的 AI。');
    if (record.feedback.reviewStatus !== 'complete' || (body.force === true && researchRequested(record) && connection.type === 'codex' && !record.feedback.references?.length)) {
      beginFeedbackReview(record, connection);
      review = { kind, id: record.id };
    }
    feedback = record.feedback;
  } else if (action === 'close-issue') {
    feedback = closeIssue(production, body.issueId);
  } else {
    throw new ProductionError(404, '找不到这个制作操作。');
  }
  return { project, ...(feedback && { feedback }), ...(review && { review }) };
}
