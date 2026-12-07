import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { staleWorkflowStages } from './workflow-impact.mjs';
import { supportsScratchProduction } from './scratch-engine.mjs';

const definitions = {
  design: { title: '游戏策划案', filename: '游戏策划案.md', description: '确定玩家体验、玩法系统、首版内容与验收标准。' },
  art: { title: '美术设计稿', filename: '美术设计稿.md', description: '确定视觉语言、资产规格及画面和动效的验收标准。' },
  technical: { title: '技术方案', filename: '技术方案.md', description: '确定工程架构、运行与数据约定、测试和交付方式。' },
};
const kinds = Object.keys(definitions);
const maxSectionLength = 6000;
const revisionPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function content(value, limit = maxSectionLength) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function hasSupplement(value) {
  return Boolean(value && !/^(?:待定|待核对|待确认|待补齐|待补充|暂无|暂无记录|未提供|未确定|未知|稍后补充)[。.!！…\s]*$/.test(value));
}

function fingerprint(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function fields(...entries) {
  return entries.filter(([, value]) => Array.isArray(value) ? value.length : content(value))
    .map(([label, value]) => Array.isArray(value) ? `**${label}**\n${value.map(item => `- ${item}`).join('\n')}` : `**${label}** ${value}`)
    .join('\n\n');
}

function section(id, title, linked = '', { editable = false, required = true, needsSupplement = false } = {}) {
  return { id, title, linked, editable, required, needsSupplement };
}

const editable = { editable: true };
const optional = { editable: true, required: false };
const supplement = { editable: true, needsSupplement: true };

function designSections(project) {
  const concept = project.concept || {};
  const gameplay = project.gameplay?.draft || {};
  return [
    section('overview', '项目概述与目标玩家', fields(['一句话概念', concept.summary]), supplement),
    section('experience', '核心体验与设计支柱', fields(['代表瞬间', concept.moment], ['已定设计', concept.confirmed]), editable),
    section('loop', '核心循环与一局流程', fields(['核心循环', gameplay.loop]), editable),
    section('controls', '玩家操作、反馈与无障碍', fields(['操作方式', gameplay.controls]), editable),
    section('rules', '目标、胜负与结算', fields(['胜利条件', gameplay.winCondition], ['失败条件', gameplay.loseCondition]), editable),
    section('systems', '玩法系统与内容规格', '', editable),
    section('scope', '首版范围与制作里程碑', fields(['首版范围', concept.scope]), editable),
    section('acceptance', '试玩与验收标准', fields(['首版验证', concept.validation]), supplement),
    section('risks', '风险与待定事项', fields(['概念待定', concept.openQuestions], ['玩法待核对', gameplay.openQuestions]), optional),
  ];
}

function artSections(project) {
  const art = project.artReview?.draft || project.production?.art || {};
  const type = project.production?.type || {};
  const match = art.style && art.scene && art.highlight && project.visualStyleRun?.options?.find(option =>
    option.draft?.style === art.style && option.draft?.scene === art.scene && option.draft?.highlight === art.highlight);
  return [
    section('direction', '视觉目标与风格基准', fields(['画面风格', art.style]), editable),
    section('camera', '镜头、场景与空间构图', fields(['场景设计', art.scene], ['镜头视角', type.perspective]), editable),
    section('characters', '角色、道具与界面视觉', '', editable),
    section('palette', '色板、材质与光照', fields(['项目色板', art.palette]), editable),
    section('effects', '动画、特效与操作反馈', fields(['核心动作表现', art.highlight]), editable),
    section('references', '视觉参考与取舍', match ? fields(['采用方向', match.title], ['方向说明', match.summary]) : '', optional),
    section('assets', '资产清单、规格与命名', '', editable),
    section('acceptance', '制作交付与视觉验收', fields(['制作备注', art.notes], ['待核对事项', art.openQuestions]), supplement),
  ];
}

function engineView(engineId) {
  if (engineId === 'scratch2d') return {
    name: 'Canvas 2D · 桌面刮票',
    architecture: '票面画层逐步擦除涂层，达到面积阈值时提交一格。规则状态独立处理风险估算、兑奖、踩雷、阶段结算和升级。',
    data: '试玩配置锁定舞台构图、纸张色板、开局已揭格、擦除阈值、阶段目标和票数。构建记录带上美术参考与规则检查。',
  };
  if (engineId === 'canvas2d') return {
    name: 'Canvas 2D', architecture: '浏览器页面加载选中版本的关卡配置。棋盘运行器负责移动、碰撞和目标判定，浏览器负责绘制、输入和状态展示。',
    data: '关卡配置包含网格、对象、移动速度、目标、失败条件和色板。',
  };
  if (engineId === 'webgl-football') return {
    name: 'WebGL 3D 足球', architecture: '浏览器页面加载选中版本的比赛配置。比赛运行逻辑负责球员、球、回合与结算，渲染器负责三维场景、镜头与界面呈现。',
    data: '比赛配置包含双方、人数、时间、比分目标、难度、配色和射门强度。',
  };
  return {};
}

function versionFacts(production) {
  const versions = production.builds || [];
  const active = versions.find(build => build.id === production.activeBuildId);
  const stable = versions.find(build => build.id === production.stableBuildId);
  const list = versions.slice(0, 6).map(build => {
    const passed = build.checks?.filter(check => check.passed).length || 0;
    const checks = build.checks?.length ? ` · 配置检查 ${passed}/${build.checks.length}` : '';
    return `${build.label || build.id}${build.id === active?.id ? ' · 当前版' : ''}${build.id === stable?.id ? ' · 稳定版' : ''}${checks}${build.summary ? ` · ${build.summary}` : ''}`;
  });
  return fields(['版本数', versions.length ? String(versions.length) : ''], ['最近构建', list]);
}

function verificationFacts(production) {
  const versions = production.builds || [];
  const label = id => versions.find(item => item.id === id)?.label || '对应版本';
  const tests = production.tests?.slice(0, 6).map(test => {
    const repair = test.repair?.status ? ` · 修复 ${repairStatus[test.repair.status] || test.repair.status}` : '';
    return `${label(test.buildId)} · ${test.mode === 'auto' ? '配置检查' : '人工试玩'}${test.passed ? '通过' : '未通过'}${repair}${test.notes ? ` · ${content(test.notes, 360)}` : ''}`;
  });
  const issues = production.issues?.slice(0, 6).map(issue => `${issue.title} · ${issueStates[issue.state] || '待处理'}${issue.actual ? ` · ${content(issue.actual, 200)}` : ''}`);
  return fields(['近期测试', tests], ['近期问题', issues]);
}

const repairStatus = { queued: '排队中', running: '生成中', ready: '候选待复测', failed: '生成失败' };
const issueStates = { open: '待处理', candidate: '候选待复测', closed: '已关闭' };

function operationFacts(operation) {
  if (!operation) return '';
  const files = operation.files?.map(file => `${file.path} · ${file.action}`);
  const checks = operation.checks?.map(check => `${check.label} · ${check.passed ? '通过' : '未通过'}`);
  return fields(['最近本地操作', operation.summary], ['涉及文件', files], ['执行检查', checks]);
}

function technicalSections(project) {
  const production = project.production || {};
  const engine = engineView(supportsScratchProduction(project) ? 'scratch2d' : production.engine?.id);
  const type = production.type || {};
  return [
    section('scope', '技术范围、平台与引擎', fields(['目标平台', type.platform], ['类型', type.genre], ['镜头', type.perspective], ['引擎', engine.name], ['引擎选择依据', production.engine?.notes], ['首版范围', project.concept?.scope]), editable),
    section('architecture', '架构、模块边界与实现流程', engine.architecture || '', editable),
    section('interfaces', '数据、输入与资源接口', fields(['运行配置', engine.data], ['游戏操作', project.gameplay?.draft?.controls]), editable),
    section('quality', '性能、兼容与异常处理', '', editable),
    section('builds', '构建、版本管理与交付', versionFacts(production), supplement),
    section('validation', '测试分层与工程验收', fields(['玩法验证点', project.concept?.validation]), supplement),
    section('iteration', '实现计划、依赖与风险', '', editable),
    section('log', '构建变更、问题与操作记录', [verificationFacts(production), operationFacts(project.latestLocalOperation)].filter(Boolean).join('\n\n'), optional),
  ];
}

const makers = { design: designSections, art: artSections, technical: technicalSections };

function prerequisites(project, kind) {
  const missing = [];
  const stale = staleWorkflowStages(project);
  if (project.step !== 'done') missing.push('确认概念稿');
  if (project.gameplay?.step !== 'done' || stale.gameplay) missing.push(stale.gameplay ? '复核玩法稿' : '确认玩法稿');
  if (kind !== 'design' && (project.artReview?.step !== 'done' || stale.art)) missing.push(stale.art ? '复核阶段美术稿' : '确认阶段美术稿');
  if (kind === 'technical' && (!project.production?.type || stale.type)) missing.push(stale.type ? '复核游戏类型' : '确认游戏类型');
  if (kind === 'technical' && (!project.production?.engine || stale.engine)) missing.push(stale.engine ? '复核引擎' : '确认引擎');
  return missing;
}

function currentDocument(project, kind) {
  const record = project.documentRecords?.[kind];
  const sections = makers[kind](project).map(entry => {
    const value = content(record?.sections?.[entry.id]);
    return { ...entry, value, complete: hasSupplement(value) || Boolean(!entry.needsSupplement && entry.linked) };
  });
  const phaseMissing = prerequisites(project, kind);
  const missing = [...phaseMissing, ...sections.filter(item => item.required && !item.complete).map(item => `补齐${item.title}`)];
  const revision = record?.history?.at(-1) || null;
  const approved = record?.approvedRevisionId;
  const status = approved && approved === revision?.id && !missing.length ? 'confirmed'
    : approved ? 'outdated' : missing.length ? 'draft' : 'review';
  return { kind, ...definitions[kind], status, revision, history: (record?.history || []).slice().reverse(),
    sections, missing, phaseMissing, approvedRevisionId: approved || null, approvedAt: record?.approvedAt || null };
}

function documentKind(kind) {
  if (!Object.hasOwn(definitions, kind)) throw fail(404, '找不到这份项目文档。');
}

export function documentRevisionIds(project) {
  return Object.fromEntries(kinds.map(kind => [kind, project.documentRecords?.[kind]?.history?.at(-1)?.id]).filter(([, id]) => id));
}

export function documentContext(project, selected = kinds) {
  return Object.fromEntries(selected.filter(kind => Object.hasOwn(definitions, kind)).map(kind => {
    const doc = currentDocument(project, kind);
    return [kind, { title: doc.title, revisionId: doc.revision?.id, revisionNumber: doc.revision?.number, status: doc.status,
      approvedRevisionId: doc.approvedRevisionId, phaseMissing: doc.phaseMissing, missing: doc.missing,
      stageMaterial: Object.fromEntries(doc.sections.filter(item => item.linked).map(item => [item.title, content(item.linked, 3200)])),
      sections: Object.fromEntries(doc.sections.filter(item => item.value).map(item => [item.title, content(item.value, 1100)])),
      supplementsStatus: doc.status === 'confirmed' ? 'confirmed' : 'review' }];
  }));
}

function markdown(project, doc, revision) {
  const lines = [`# ${doc.title}`, '', `**项目** ${project.title || '未命名游戏'}`,
    `**文档版本** r${revision.number}`, `**记录时间** ${revision.at}`, ''];
  if (doc.phaseMissing.length) lines.push(`**阶段前提** ${doc.phaseMissing.join('、')}`, '');
  for (const [index, item] of doc.sections.entries()) {
    lines.push(`## ${index + 1}. ${item.title}`, '', [item.linked, item.value].filter(Boolean).join('\n\n') || (item.required ? '待补齐。' : '暂无记录。'), '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export function createProjectDocuments({ dataDir }) {
  const folder = join(dataDir, 'project-documents');

  function filePath(project, kind, id) {
    if (!/^[\w-]{1,100}$/.test(project.id) || !revisionPattern.test(id)) throw fail(404, '找不到这份文档版本。');
    return join(folder, project.id, kind, `${id}.md`);
  }

  async function writeVersion(path, value) {
    const temp = `${path}.${randomUUID()}.tmp`;
    await mkdir(dirname(path), { recursive: true });
    try {
      await writeFile(temp, value, { mode: 0o600, flag: 'wx' });
      await rename(temp, path);
    } finally {
      await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }

  async function sync(project) {
    project.documentRecords ??= {};
    let changed = false;
    for (const kind of kinds) {
      const doc = currentDocument(project, kind);
      const record = project.documentRecords[kind] ??= { sections: {}, history: [] };
      const sectionHashes = Object.fromEntries(doc.sections.map(item => [item.id, fingerprint(item)]));
      const phaseHash = fingerprint(doc.phaseMissing);
      const titleHash = fingerprint(project.title || '');
      const signature = fingerprint([sectionHashes, phaseHash, titleHash]);
      if (record.signature === signature && doc.revision) continue;
      const descriptions = doc.sections.filter(item => record.sectionHashes?.[item.id] !== sectionHashes[item.id] && item.complete).map(item => item.title);
      if (doc.revision) {
        descriptions.push(...doc.sections.filter(item => !item.complete && record.sectionHashes?.[item.id] !== sectionHashes[item.id]).map(item => item.title));
        if (record.phaseHash !== phaseHash) descriptions.push('阶段确认状态');
        if (record.titleHash !== titleHash) descriptions.push('项目名称');
      }
      const revision = { id: randomUUID(), number: (doc.revision?.number || 0) + 1, at: new Date().toISOString(),
        changedSections: descriptions.length ? descriptions : ['建立文档结构'] };
      await writeVersion(filePath(project, kind, revision.id), markdown(project, doc, revision));
      Object.assign(record, { signature, sectionHashes, phaseHash, titleHash });
      record.history.push(revision);
      changed = true;
    }
    return changed;
  }

  function requireRevision(project, kind, id) {
    documentKind(kind);
    const doc = currentDocument(project, kind);
    if (!id || doc.revision?.id !== id) throw fail(409, '文档已产生新版本，请刷新后核对本次修改。');
    return doc;
  }

  return {
    sync,
    get: project => ({ documents: kinds.map(kind => currentDocument(project, kind)) }),
    update(project, kind, { sections, baseRevisionId }) {
      const doc = requireRevision(project, kind, baseRevisionId);
      if (!sections || typeof sections !== 'object' || Array.isArray(sections)) throw fail(400, '请填写可编辑的文档补充。');
      const valid = new Set(doc.sections.filter(item => item.editable).map(item => item.id));
      const answers = Object.entries(sections);
      if (answers.some(([id, value]) => !valid.has(id) || typeof value !== 'string' || value.length > maxSectionLength)) {
        throw fail(400, '有文档章节不可编辑，或超过单章节长度限制。');
      }
      const record = project.documentRecords[kind];
      for (const [id, value] of answers) {
        const cleaned = content(value);
        if (cleaned) record.sections[id] = cleaned;
        else delete record.sections[id];
      }
    },
    confirm(project, kind, { baseRevisionId }) {
      const doc = requireRevision(project, kind, baseRevisionId);
      if (doc.missing.length) throw fail(409, '还有章节或阶段决定待核对，请补齐后再确认文档。');
      const record = project.documentRecords[kind];
      if (record.approvedRevisionId === baseRevisionId) return;
      record.approvedRevisionId = baseRevisionId;
      record.approvedAt = new Date().toISOString();
      record.history.at(-1).approvedAt = record.approvedAt;
    },
    async download(project, kind, id) {
      documentKind(kind);
      const doc = currentDocument(project, kind);
      const revision = id === undefined ? doc.revision : doc.history.find(item => item.id === id);
      if (!revision) throw fail(404, '找不到这份文档版本。');
      const value = await readFile(filePath(project, kind, revision.id), 'utf8').catch(error => {
        if (error.code === 'ENOENT') {
          if (revision.id === doc.revision?.id) return markdown(project, doc, revision);
          throw fail(404, '找不到这份文档文件。');
        }
        throw error;
      });
      return { filename: doc.filename.replace(/\.md$/, `-r${revision.number}.md`), markdown: value };
    },
  };
}
