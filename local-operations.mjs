import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { runBuildChecks } from './engine.mjs';
import { runFootballChecks } from './football.mjs';
import { runScratchChecks } from './scratch-engine.mjs';
import { documentContext } from './project-documents.mjs';
import { stageRole, stageRoleInstructions } from './project-role-skills.mjs';

const execute = promisify(execFile);
const editable = new Set(['.js', '.mjs', '.cjs', '.json', '.html', '.css', '.md', '.txt']);
const script = new Set(['.js', '.mjs', '.cjs']);
const maxFileBytes = 96 * 1024;
const maxFiles = 6;
const string = { type: 'string' };
const planSchema = {
  type: 'object', additionalProperties: false, required: ['summary', 'files', 'checkFiles', 'buildId'],
  properties: {
    summary: string, checkFiles: { type: 'boolean' }, buildId: string,
    files: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['path', 'reason', 'content'],
      properties: { path: string, reason: string, content: string },
    } },
  },
};

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function text(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function hash(bytes) {
  return bytes ? createHash('sha256').update(bytes).digest('hex') : null;
}

function sourcePath(value) {
  const path = text(value, 150).replaceAll('\\', '/');
  const parts = path.split('/');
  if (path.length > 140 || parts.length > 5 || !editable.has(extname(path).toLowerCase()) ||
      parts.some(part => !/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,63}$/u.test(part) || /[ .]$/.test(part) ||
        /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part))) {
    throw fail(400, '操作方案包含工作区不支持的文件路径。');
  }
  return path;
}

export function canFocusLocalFile({ entry, preview }) {
  if (preview.kind !== 'text' || entry.size > maxFileBytes) return false;
  try { return sourcePath(entry.path) === entry.path; }
  catch { return false; }
}

const missing = error => error.code === 'ENOENT';
const info = path => lstat(path).catch(error => { if (missing(error)) return null; throw error; });

async function directory(path, create = false) {
  let meta = await info(path);
  if (!meta && create) {
    await mkdir(path, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    meta = await info(path);
  }
  if (!meta) return false;
  if (meta.isSymbolicLink() || !meta.isDirectory()) throw fail(409, '工作区目录发生变化，请核对后重新生成操作方案。');
  return true;
}

async function ownedPath(root, path, create = false) {
  if (!root) return null;
  const parts = path.split('/');
  let parent = root;
  for (const part of parts.slice(0, -1)) {
    parent = join(parent, part);
    if (!await directory(parent, create)) return null;
  }
  const actual = await realpath(parent);
  const fromRoot = relative(root, actual);
  if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || resolve(root, fromRoot) !== actual) throw fail(409, '文件已离开项目工作区。');
  return join(actual, parts.at(-1));
}

async function currentSource(workspace, path) {
  const target = await ownedPath(workspace, path);
  const stat = target && await info(target);
  if (!stat) return null;
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || stat.size > maxFileBytes) {
    throw fail(409, '工作区里的文件无法安全读取，请核对后重新生成方案。');
  }
  const bytes = await readFile(target);
  if (bytes.length > maxFileBytes) throw fail(409, '工作区文件超出了本次可处理的大小。');
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch {
    throw fail(409, '工作区里有无法读取的文本编码。请使用 UTF-8 文件。');
  }
  return bytes;
}

async function availableFiles(workspace) {
  if (!workspace) return [];
  const items = [];
  let visited = 0;
  async function walk(dir, prefix = '', depth = 0) {
    if (visited++ >= 48) return;
    const contents = await readdir(dir, { withFileTypes: true });
    for (const item of contents.slice(0, 160)) {
      if (items.length >= 45) return;
      if (item.name.startsWith('.') || item.name === 'node_modules' || item.isSymbolicLink()) continue;
      const path = prefix + item.name;
      if (item.isDirectory() && depth < 4) await walk(join(dir, item.name), `${path}/`, depth + 1);
      if (!item.isFile() || !editable.has(extname(path).toLowerCase())) continue;
      try { items.push(sourcePath(path)); } catch { /* Ignore unsupported names in the inventory. */ }
    }
  }
  await walk(workspace);
  return items.sort();
}

async function atomicWrite(path, content, create = false) {
  const temp = join(dirname(path), `.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, content, { flag: 'wx', mode: 0o600 });
    if (create) await copyFile(temp, path, constants.COPYFILE_EXCL);
    else await rename(temp, path);
  } finally {
    await unlink(temp).catch(error => { if (!missing(error)) throw error; });
  }
}

function checkLabel(path) {
  return `${path} · ${script.has(extname(path).toLowerCase()) ? 'JavaScript 语法' : 'JSON 解析'}`;
}

async function inspectFile(workspace, path) {
  const label = checkLabel(path);
  try {
    const bytes = await currentSource(workspace, path);
    if (!bytes) return { label, passed: false, detail: '找不到这个文件。' };
    if (extname(path).toLowerCase() === '.json') JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    else await execute(process.execPath, ['--check', await ownedPath(workspace, path)], {
      timeout: 7000, maxBuffer: 12 * 1024, windowsHide: true, cwd: workspace, env: { ...process.env, NODE_OPTIONS: '' },
    });
    return { label, passed: true, detail: '检查通过。' };
  } catch (error) {
    return { label, passed: false, detail: text(error.stderr || error.message, 500) };
  }
}

function buildChecks(build) {
  const runChecks = { 'webgl-football': runFootballChecks, scratch2d: runScratchChecks }[build.engine] || runBuildChecks;
  const checks = runChecks(build.manifest);
  return checks.map(check => ({ label: `${build.label || '试玩版本'} · ${check.label}`, passed: check.passed, detail: check.detail || '' }));
}

export function createLocalOperations({ dataDir, getStructuredReply, localLayout }) {
  const records = join(dataDir, 'local-operation-records');
  const busy = new Set();
  const record = (project, taskId) => join(records, `${project.id}${taskId ? `--${taskId}` : ''}.json`);
  const safeProject = project => {
    if (!/^[\da-z-]{1,80}$/i.test(project.id)) throw fail(400, '这个项目无法使用本地操作。');
  };

  async function read(project, taskId = '') {
    safeProject(project);
    if (taskId && !/^[\da-z-]{1,80}$/i.test(taskId)) throw fail(400, '找不到这个任务的本地执行记录。');
    if (!await directory(records)) return {};
    const file = record(project, taskId);
    const meta = await info(file);
    if (!meta) return {};
    if (meta.isSymbolicLink() || !meta.isFile() || meta.nlink !== 1) throw fail(409, '找不到可用的操作记录。');
    return JSON.parse(await readFile(file, 'utf8'));
  }

  async function save(project, value, taskId = '') {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await directory(records, true);
    await atomicWrite(record(project, taskId), JSON.stringify(value));
  }

  function currentPlan(project, value) {
    const plan = value.plan;
    return plan && (plan.workspaceRevision ?? null) === (project.localWorkspaceRevision ?? null) ? plan : null;
  }

  function state(project, value) {
    const run = (value.run?.workspaceRevision ?? null) === (project.localWorkspaceRevision ?? null) ? value.run : null;
    return { workspace: localLayout.rootFor(project), plan: currentPlan(project, value),
      run: run?.status === 'running' && !busy.has(project.id) ? { ...run, status: 'interrupted', detail: '工作台中断，请检查工作区后重新生成操作方案。' } : run || null };
  }

  async function exclusive(project, task) {
    safeProject(project);
    if (busy.has(project.id)) throw fail(409, '这个项目已有本地操作正在处理。');
    busy.add(project.id);
    try { return await task(); } finally { busy.delete(project.id); }
  }

  return {
    async get(project, taskId = '') { return state(project, await read(project, taskId)); },

    async plan(project, connection, body, signal, featureTask) {
      return exclusive(project, async () => {
        const request = text(body.text, 6001);
        if (!request || request.length > 6000) throw fail(400, '请用 6000 字以内描述要做的本地操作。');
        const taskId = featureTask?.id || '';
        const previous = await read(project, taskId);
        let workspace = await localLayout.verifyWorkspaceRoot(project);
        const focus = body.focusPath ? sourcePath(body.focusPath) : '';
        if (focus && focus !== body.focusPath) throw fail(400, '请在「项目文件」中重新选择要交给 AI 的文件。');
        const existing = focus ? [focus] : project.localWorkspace ? [] : await availableFiles(workspace);
        const snippets = {};
        for (const file of existing.slice(0, 12)) {
          const bytes = await currentSource(workspace, file);
          if (focus && !bytes) throw fail(404, '找不到选中的文件，请在项目文件里刷新后重试。');
          if (bytes) snippets[file] = focus ? bytes.toString('utf8') : bytes.toString('utf8').slice(0, 2500);
        }
        const builds = project.production?.builds || [];
        const base = featureTask?.baseBuildId && builds.find(build => build.id === featureTask.baseBuildId);
        const feature = featureTask && { title: featureTask.title, brief: featureTask.brief,
          base: base && { id: base.id, label: base.label, engine: base.engine, manifest: base.manifest },
          planning: featureTask.stages.planning.approved?.fields, art: featureTask.stages.art.approved?.fields,
          technical: featureTask.stages.technical.approved?.fields };
        const phase = text(body.phase, 25);
        const role = !featureTask && ['tests', 'issues'].includes(phase) ? phase : 'build';
        const conversation = ({ concept: project.messages, gameplay: project.gameplay?.messages, art: project.artReview?.messages })[phase]
          || (Object.hasOwn(project.stageChats || {}, phase) ? project.stageChats[phase] : []);
        const context = { phase, title: project.title, concept: project.concept,
          gameplay: project.gameplay?.draft, art: project.artReview?.draft, type: project.production?.type, engine: project.production?.engine,
          recentTests: project.production?.tests?.slice(0, 4).map(({ buildId, passed, mode, notes }) => ({ buildId, passed, mode, notes })),
          recentConversation: Array.isArray(conversation) ? conversation.slice(-6).map(({ role, text: content }) => ({ role, text: text(content, 900) })) : [],
          versions: builds.slice(0, 12).map(({ id, label, summary }) => ({ id, label, summary })),
          documents: featureTask ? base?.design?.documents || {} : documentContext(project), existing, snippets, feature };
        let result;
        const scope = [project.localWorkspace && '这个项目关联了用户的电脑目录。只有明确选中的文件才会提供内容，也只有该现有文件可以修改。可以提议新建文件。',
          feature && '这是已经确认的系统任务。以 feature 中的策划、美术和技术交付及验收标准为本次执行范围。基线运行配置只用于设计对照。'].filter(Boolean).join(' ');
        try {
          result = await getStructuredReply(connection, { schema: planSchema, signal,
            instructions: `${stageRoleInstructions(role)}\n\n本轮交付可由用户审阅的本地操作方案和拟写入的文件全文。文件最多 ${maxFiles} 个，使用工作区相对路径和 UTF-8 文本，支持 HTML、CSS、JavaScript、JSON、Markdown、TXT。沿用适用的已有代码。${scope} 工作台能检查 JavaScript 语法、JSON 解析和已有试玩版本配置。checkFiles 表示检查拟变更的文件，纯核查时检查工作区已有文件。核查已有试玩版本时，在 buildId 填真实版本 ID，无此项就填空串。summary 说明实际提议和仍待验证的内容。没有可提议的操作时说明原因，返回空文件和检查。`,
            request: `${request}\n\n项目资料\n${JSON.stringify(context)}` });
        } catch (error) {
          throw fail(502, error.message);
        }
        signal?.throwIfAborted();
        workspace = await localLayout.verifyWorkspaceRoot(project);
        if (focus && (await currentSource(workspace, focus))?.toString('utf8') !== snippets[focus]) {
          throw fail(409, '选中的文件已在生成方案时被修改，请刷新后重试。');
        }
        if (!Array.isArray(result?.files) || result.files.length > maxFiles || !text(result.summary, 700)) throw fail(502, 'AI 未返回完整的文件操作方案。');
        const seen = new Set();
        const files = [];
        for (const item of result.files) {
          const path = sourcePath(item?.path);
          const key = path.toLowerCase();
          if (seen.has(key) || [...seen].some(other => other.startsWith(`${key}/`) || key.startsWith(`${other}/`)) ||
              typeof item.content !== 'string' || Buffer.byteLength(item.content) > maxFileBytes) {
            throw fail(502, 'AI 返回了重复、冲突或过大的操作文件，请调整范围后重试。');
          }
          seen.add(key);
          const before = await currentSource(workspace, path);
          if (before && project.localWorkspace && path !== focus) throw fail(409, '请先在「项目文件」中选中要修改的现有文件，再交给 AI 生成方案。');
          if (focus === path && before?.toString('utf8') !== snippets[focus]) throw fail(409, '选中的文件已在生成方案时被修改，请刷新后重试。');
          if (before?.equals(Buffer.from(item.content))) continue;
          files.push({ path, reason: text(item.reason, 260), content: item.content, before: before?.toString('utf8') ?? null, hash: hash(before) });
        }
        const buildId = text(result.buildId, 100);
        const build = builds.find(item => item.id === buildId);
        if (buildId && !build) throw fail(502, 'AI 选择了项目里不存在的试玩版本。');
        const checkPaths = (result.checkFiles === true ? (files.length ? files.map(file => file.path) : existing) : [])
          .filter(path => script.has(extname(path).toLowerCase()) || extname(path).toLowerCase() === '.json').slice(0, 12);
        const plan = { id: randomUUID(), workspaceRevision: project.localWorkspaceRevision ?? null, summary: text(result.summary, 700), files, checkPaths,
          roleSkill: stageRole(role),
          ...(featureTask && { featureTaskId: taskId, featureTaskRevision: featureTask.revision }),
          ...(build && { buildId, buildLabel: build.label }), source: connection.name || connection.type };
        const next = { ...previous, plan };
        await save(project, next, taskId);
        return state(project, next);
      });
    },

    async approve(project, body) {
      return exclusive(project, async () => {
        const taskId = body.featureTaskId || '';
        const previous = await read(project, taskId);
        const plan = currentPlan(project, previous);
        if (!plan || plan.id !== body.planId) throw fail(409, '操作方案已更新，请重新核对。');
        if (!plan.files.length && !plan.checkPaths.length && !plan.buildId) throw fail(400, '这次没有可执行的文件操作或检查。');
        const workspace = await localLayout.verifyWorkspaceRoot(project);
        const build = plan.buildId && project.production?.builds?.find(item => item.id === plan.buildId);
        if (plan.buildId && !build) throw fail(409, '操作方案中的试玩版本已更新，请重新核对。');
        const before = new Map();
        for (const file of plan.files) {
          const bytes = await currentSource(workspace, sourcePath(file.path));
          if (hash(bytes) !== file.hash) throw fail(409, `${file.path} 已变化，请重新生成操作方案。`);
          before.set(file.path, bytes);
        }
        const run = { id: plan.id, workspaceRevision: plan.workspaceRevision ?? null, summary: plan.summary, status: 'running',
          ...(plan.featureTaskId && { featureTaskId: plan.featureTaskId, featureTaskRevision: plan.featureTaskRevision }),
          files: [], checks: [], startedAt: new Date().toISOString() };
        await save(project, { plan: null, run }, taskId);
        try {
          for (const file of plan.files) {
            const writable = await localLayout.verifyWorkspaceRoot(project, { create: true });
            if (hash(await currentSource(writable, file.path)) !== file.hash) {
              throw fail(409, '文件在执行前发生了变化。');
            }
            const target = await ownedPath(writable, file.path, true);
            await atomicWrite(target, file.content, file.hash === null);
            run.files.push({ path: file.path, action: before.get(file.path) ? '已修改' : '已创建' });
          }
        } catch {
          const retained = [];
          for (const file of [...run.files].reverse()) {
            try {
              const writable = await localLayout.verifyWorkspaceRoot(project);
              const written = plan.files.find(item => item.path === file.path);
              if (hash(await currentSource(writable, file.path)) !== hash(Buffer.from(written.content))) throw fail(409, '文件已被另一个操作更新。');
              const target = await ownedPath(writable, file.path);
              const original = before.get(file.path);
              if (original) await atomicWrite(target, original);
              else await unlink(target);
            } catch { retained.push(file); }
          }
          run.files = retained;
          run.status = 'failed';
          run.detail = retained.length ? '写入中断，有文件仍需核对。' : '写入中断，已经恢复本次操作前的文件。';
          await save(project, { plan: null, run }, taskId);
          return state(project, { plan: null, run });
        }
        for (const path of plan.checkPaths) {
          try { run.checks.push(await inspectFile(await localLayout.verifyWorkspaceRoot(project), path)); }
          catch (error) { run.checks.push({ label: checkLabel(path), passed: false, detail: text(error.message, 500) }); }
        }
        if (build) {
          try { run.checks.push(...buildChecks(build)); }
          catch { run.checks.push({ label: plan.buildLabel || '试玩版本检查', passed: false, detail: '无法读取可检查的版本配置。' }); }
        }
        run.status = run.checks.some(check => !check.passed) ? 'check-failed' : 'done';
        run.finishedAt = new Date().toISOString();
        await save(project, { plan: null, run }, taskId);
        return state(project, { plan: null, run });
      });
    },

    async discard(project, body) {
      return exclusive(project, async () => {
        const taskId = body.featureTaskId || '';
        const previous = await read(project, taskId);
        if (currentPlan(project, previous)?.id !== body.planId || !body.planId) throw fail(409, '操作方案已更新。');
        const next = { ...previous, plan: null };
        await save(project, next, taskId);
        return state(project, next);
      });
    },
  };
}
