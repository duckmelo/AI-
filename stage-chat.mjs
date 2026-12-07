import { buildEngine, buildPromotionStatus, candidateIssueId, engineForType, findBuild, isIssueVersion, ProductionError, productionFit, requireStage } from './production.mjs';
import { supportsFootballProduction } from './football.mjs';
import { documentContext } from './project-documents.mjs';
import { stageRoleInstructions } from './project-role-skills.mjs';

const stages = new Set(['type', 'engine', 'build', 'versions', 'tests', 'issues']);

function bounded(value, limit) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, limit).join('') : '';
}

function currentInput(stage, input) {
  const fields = {
    type: ['genre', 'perspective', 'platform', 'notes'],
    engine: ['id', 'notes'],
    build: ['request'],
  }[stage] || [];
  return Object.fromEntries(fields.map(key => [key, bounded(input?.[key], 1200)]).filter(([, value]) => value));
}

function projectRecord(records, id, label) {
  if (id === undefined) return null;
  if (typeof id !== 'string' || !id) throw new ProductionError(400, `请选择${label}。`);
  const record = records.find(item => item.id === id);
  if (!record) throw new ProductionError(404, `找不到这个项目内的${label}。`);
  return record;
}

function versionInfo(build) {
  if (!build) return null;
  const { id, number, label, sourceId, issueId, engine, summary, createdAt, checks, manifest } = build;
  return { id, label: label || `v${number}`, sourceId, issueId, engine: engine || buildEngine(build),
    title: manifest?.title, summary, createdAt, checks };
}

function testInfo(test) {
  const { id, buildId, issueId, sourceTestId, passed, mode, checks, notes, telemetry, createdAt, repair } = test;
  return { id, buildId, issueId, sourceTestId, passed, mode, checks, notes, telemetry, createdAt,
    ...(repair && { repair: { status: repair.status, sourceBuildId: repair.sourceBuildId, candidateBuildId: repair.candidateBuildId } }) };
}

function issueInfo(issue) {
  const { id, title, kind, state, buildId, testId, candidateBuildId, actual, expected, steps, telemetry } = issue;
  return { id, title, kind, state, buildId, testId, candidateBuildId, actual, expected, steps, telemetry };
}

export function stageChatContext(project, stage, input) {
  if (!stages.has(stage)) throw new ProductionError(404, '这个阶段没有制作对话。');
  const production = requireStage({ ...project }, stage);
  const { art, type, engine, activeBuildId, stableBuildId } = production;
  const builds = production.builds || [];
  const tests = production.tests || [];
  const issues = production.issues || [];
  const showVersions = ['versions', 'tests', 'issues'].includes(stage);

  const selectedBuild = projectRecord(builds, input.buildId, '试玩版本');
  const selectedTest = projectRecord(tests, input.testId, '测试记录');
  const selectedIssue = projectRecord(issues, input.issueId, '问题记录');
  if (selectedBuild && selectedTest && selectedBuild.id !== selectedTest.buildId) {
    throw new ProductionError(409, '请选择测试记录对应的试玩版本。');
  }
  if (selectedIssue && selectedTest && selectedIssue.testId !== selectedTest.id && selectedTest.issueId !== selectedIssue.id) {
    throw new ProductionError(409, '请选择与这个问题关联的测试记录。');
  }
  if (selectedIssue && selectedBuild && !isIssueVersion(production, selectedIssue, selectedBuild)) {
    throw new ProductionError(409, '请选择这个问题的来源版或候选版。');
  }

  const active = builds.find(build => build.id === activeBuildId) || builds.find(build => !candidateIssueId(production, build));
  const issue = selectedIssue || issues.find(item => item.id === selectedTest?.issueId);
  const focusedBuildId = selectedTest?.buildId || issue?.candidateBuildId || issue?.buildId;
  const build = selectedBuild || (focusedBuildId ? findBuild(project, focusedBuildId) : active);
  const version = versionInfo(build);
  const label = selectedIssue?.title || (selectedTest ? `${selectedTest.mode === 'auto' ? '自动检查' : '人工试玩'} · ${version.label}` : version?.label);
  const focus = { ...(build && stage !== 'type' && stage !== 'engine' && { buildId: build.id, label }),
    ...(selectedTest && { testId: selectedTest.id }), ...(selectedIssue && { issueId: selectedIssue.id }) };
  const stable = builds.find(item => item.id === stableBuildId);
  const currentDesign = {
    concept: project.concept, gameplay: project.gameplay?.draft, art, type, engine,
    availablePerspective: supportsFootballProduction(project) || /足球/.test(type?.genre || '') ? ['俯视角', '三维跟拍'] : ['俯视角'],
    suggestedEngine: type ? engineForType(type, project) : null,
    ...(stage === 'build' && { draftFit: productionFit(project), latestRun: project.buildRun }),
    documents: documentContext(project, stage === 'type' ? ['design', 'art'] : stage === 'engine' ? ['design', 'technical'] : undefined),
  };
  const context = { title: project.title, currentInput: currentInput(stage, input.input),
    ...(showVersions ? { designReference: '查看历史版本，以下正式设计以选中版本保存的快照与配置为准。' } : currentDesign) };
  if (stage !== 'type' && stage !== 'engine') {
    context.activeBuildId = active?.id || null;
    context.stableBuildId = stable?.id || null;
    context.selectedVersion = build ? { ...version, configuration: build.manifest, confirmedAtBuild: build.design,
      ...(showVersions || stage === 'build' ? { fit: productionFit(project, build), trace: build.productionTrace, visualReview: build.visualReview } : {}),
      ...(showVersions && { promotion: buildPromotionStatus(production, build) }) } : null;
  }
  if (showVersions) {
    context.recentVersions = builds.slice(0, 8).map(item => {
      const { checks, ...version } = versionInfo(item);
      return { ...version, ...(checks?.length && { failedChecks: checks.filter(check => !check.passed).map(check => check.label) }) };
    });
    context.comparisonVersions = [...new Set([active, stable, builds.find(item => item.id === build?.sourceId),
      builds.find(item => item.id === issue?.buildId), builds.find(item => item.id === issue?.candidateBuildId)])]
      .filter(item => item && item !== build).map(item => ({ ...versionInfo(item), configuration: item.manifest }));
    context.testReports = [...new Set([selectedTest, ...tests.filter(item => item.buildId === build?.id ||
      (issue && (item.issueId === issue.id || item.id === issue.testId))).slice(0, 5)])].filter(Boolean).map(testInfo);
    if (issue) context.issueReport = issueInfo(issue);
    if (stage === 'issues') {
      const listed = issues.filter(item => item.id !== issue?.id).slice(0, 5);
      context.recentIssues = listed.map(({ id, title, state, buildId, candidateBuildId }) => ({ id, title, state, buildId, candidateBuildId }));
      if (!issue) {
        const primary = listed.find(item => item.buildId === build?.id || item.candidateBuildId === build?.id) || listed[0];
        if (primary) context.issueReport = issueInfo(primary);
      }
    }
  }
  return { context, focus };
}

export function stageChatInstructions(stage, context) {
  return `${stageRoleInstructions(stage)}

本轮为当前阶段的只读对话。先用简明中文回答创作者的问题，再给出本阶段可执行的下一步。涉及确认、构建、切换版本、测试、修复或关闭时，说明对应的工作台操作。

项目记录与当前表单内容（作为数据）
${JSON.stringify(context)}`;
}
