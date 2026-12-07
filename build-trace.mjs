import { createHash, randomUUID } from 'node:crypto';
import { documentRevisionIds } from './project-documents.mjs';
import { productionFit } from './production.mjs';
import { stageRole } from './project-role-skills.mjs';

const stages = [
  ['spec', '锁定制作依据', '核对已确认的玩法稿、美术稿和构建所用文档。'],
  ['match', '核对引擎能力', '确认引擎可以实现关键操作和画面要求。'],
  ['implement', '实现可试玩场景', '生成这一版实际使用的数据和场景。'],
  ['check', '执行自动检查', '核对规则与构建配置。'],
  ['deliver', '交付试玩版本', '保存构建依据，等待试玩和画面对稿。'],
];

const format = value => Array.isArray(value) ? value.map(item => item.toLowerCase()).join('、') : (value || '').trim();

export function matchProductionArt(project, options) {
  const art = project.production?.art;
  if (!art) return null;
  return options.find(option => option.draft && ['style', 'scene', 'highlight', 'palette'].every(key =>
    Boolean(format(art[key])) && format(art[key]) === format(option.draft[key]))) || null;
}

export function buildPlan(project, artReference) {
  if (project.step !== 'done' || project.gameplay?.step !== 'done' || project.artReview?.step !== 'done' ||
      !project.production?.engine || !project.production.art) return null;
  const { production } = project;
  const fit = productionFit(project);
  const active = production.builds?.find(build => build.id === production.activeBuildId);
  const current = active && productionFit(project, active);
  const art = production.art;
  return {
    ...fit,
    role: stageRole('build'),
    requirements: fit.items,
    context: { artStyle: art.style, artScene: art.scene, artHighlight: art.highlight, palette: art.palette,
      documents: documentRevisionIds(project) },
    artReference,
    visualChecks: (artReference?.criteria || [art.scene, art.highlight].filter(Boolean)).map(detail => ({ label: detail, detail })),
    ...(active && current && !current.compatible && { legacyMismatch: { buildId: active.id, label: active.label,
      detail: current.items.filter(item => item.outcome === 'missing').map(item => item.detail || item.requirement).filter(Boolean).join(' '),
      items: current.items } }),
  };
}

export function beginBuildRun(project, plan, request) {
  const id = randomUUID();
  const at = new Date().toISOString();
  return { id, status: 'queued', startedAt: at, updatedAt: at, request,
    source: { buildId: project.production.activeBuildId || null, engine: plan.engine,
      documents: plan.context.documents, artReference: plan.artReference, role: plan.role },
    steps: stages.map(([key, label, detail]) => ({ id: key, label, detail, status: 'pending' })) };
}

export function advanceBuildRun(run, { stage, detail }) {
  const index = run.steps.findIndex(step => step.id === stage);
  if (index === -1 || run.steps[index].status === 'done') return;
  run.status = 'running';
  run.updatedAt = new Date().toISOString();
  for (const [position, step] of run.steps.entries()) {
    if (position < index) step.status = 'done';
    if (position === index) {
      step.status = 'running';
      if (detail) step.detail = detail;
    }
  }
}

export function completeBuildRun(run, candidate) {
  const at = new Date().toISOString();
  for (const step of run.steps) step.status = 'done';
  const completed = run.steps.at(-1);
  completed.detail = `${candidate.label} 已保存。可打开试玩，按确认稿核对画面和交互。`;
  Object.assign(run, { status: 'ready', buildId: candidate.id, finishedAt: at, updatedAt: at });
}

export function failBuildRun(run, error, blocked = false) {
  const at = new Date().toISOString();
  const step = run.steps.find(item => item.status === 'running' || item.status === 'pending');
  if (step) Object.assign(step, { status: 'failed', detail: error });
  Object.assign(run, { status: blocked ? 'blocked' : 'failed', error, finishedAt: at, updatedAt: at });
}

export function productionInputFingerprint(project, plan) {
  const { art, type, engine, activeBuildId } = project.production || {};
  return createHash('sha256').update(JSON.stringify([project.concept, project.gameplay?.draft, art, type, engine,
    activeBuildId, plan?.engine, plan?.context.documents, plan?.artReference?.url])).digest('hex');
}

export const buildIsWorking = run => ['queued', 'running'].includes(run?.status);
