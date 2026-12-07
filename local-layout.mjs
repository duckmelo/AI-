import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink } from 'node:fs/promises';
import { extname, isAbsolute, join, parse, posix, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const windows = process.platform === 'win32';
const execute = promisify(execFile);
const maxEntries = 750;
const maxTextBytes = 256 * 1024;
const maxImageBytes = 2 * 1024 * 1024;
const imageReaders = {
  '.png': ['image/png', bytes => bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))],
  '.jpg': ['image/jpeg', bytes => bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))],
  '.jpeg': ['image/jpeg', bytes => bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))],
  '.gif': ['image/gif', bytes => /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))],
  '.webp': ['image/webp', bytes => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'],
};
const actionKinds = new Set(['create-file', 'create-directory', 'move', 'rename']);
const invalidName = /[<>:"|?*\u0000-\u001f]|[ .]$|^(?:con|conin\$|conout\$|clock\$|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i;
const windowsMove = Buffer.from("$ErrorActionPreference='Stop'; if ($env:WORKBENCH_LAYOUT_KIND -eq 'directory') { [IO.Directory]::Move($env:WORKBENCH_LAYOUT_FROM,$env:WORKBENCH_LAYOUT_TO) } else { [IO.File]::Move($env:WORKBENCH_LAYOUT_FROM,$env:WORKBENCH_LAYOUT_TO) }", 'utf16le').toString('base64');

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

const missing = error => error.code === 'ENOENT';
const info = file => lstat(file, { bigint: true }).catch(error => { if (missing(error)) return null; throw error; });
const samePath = (first, second) => windows ? first.toLowerCase() === second.toLowerCase() : first === second;
const identity = meta => meta ? { dev: String(meta.dev), ino: String(meta.ino) } : null;
const sameIdentity = (first, second) => first?.dev === second?.dev && first?.ino === second?.ino;
const version = meta => meta && [meta.dev, meta.ino, meta.mtimeNs, meta.ctimeNs, meta.size].join('/');

function within(root, item) {
  const delta = relative(root, item);
  return delta !== '..' && !delta.startsWith(`..${sep}`) && !isAbsolute(delta);
}

function layoutPath(value, allowRoot = false) {
  if (typeof value !== 'string' || value.length > 1024) throw fail(400, '请选择有效的项目内路径。');
  const path = value.replaceAll('\\', '/');
  if (!path && allowRoot) return '';
  if (path.split('/').some(part => !part || part.length > 255 || invalidName.test(part))) {
    throw fail(400, '名称或路径无效。请使用项目内的目录和有效文件名。');
  }
  return path;
}

function parentOf(path) {
  const parent = posix.dirname(path);
  return parent === '.' ? '' : parent;
}

function entryKind(meta) {
  if (meta.isSymbolicLink()) return 'link';
  if (meta.isDirectory()) return 'directory';
  if (meta.isFile()) return 'file';
  return 'other';
}

function entryDetails(path, meta) {
  const kind = entryKind(meta);
  return { name: posix.basename(path), path, kind, size: kind === 'file' ? Number(meta.size) : null,
    modifiedAt: new Date(Number(meta.mtimeMs)).toISOString() };
}

async function verifiedDirectory(path, expected) {
  const meta = await info(path);
  if (!meta) return null;
  if (entryKind(meta) !== 'directory' || !samePath(await realpath(path), expected)) {
    throw fail(409, '这个位置已变化或指向链接，请检查项目目录。');
  }
  return meta;
}

async function directoryAt(root, path) {
  let current = root;
  let meta = await verifiedDirectory(root, root);
  if (path) {
    for (const part of path.split('/')) {
      if (!meta) return null;
      current = join(current, part);
      meta = await verifiedDirectory(current, current);
    }
  }
  return meta && { path: current, meta };
}

async function itemAt(root, path) {
  const parent = await directoryAt(root, parentOf(path));
  if (!parent) return null;
  const target = join(parent.path, posix.basename(path));
  const meta = await info(target);
  if (!meta) return null;
  const kind = entryKind(meta);
  if (kind !== 'link' && !samePath(await realpath(target), target)) throw fail(409, '这个位置指向链接，请重新选择。');
  return { target, meta, kind, parent };
}

async function previewFile(item, path) {
  const unavailable = reason => ({ kind: 'none', reason });
  if (item.kind !== 'file' || item.meta.nlink !== 1n) return unavailable('这个条目只显示文件信息。');
  const image = imageReaders[extname(path).toLowerCase()];
  const limit = image ? maxImageBytes : maxTextBytes;
  if (item.meta.size > BigInt(limit)) return unavailable('这个文件超过预览大小，可以在电脑上打开查看。');
  const file = await open(item.target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    if (version(await file.stat({ bigint: true })) !== version(item.meta)) throw fail(409, '文件在预览前已变化，请刷新。');
    const buffer = Buffer.alloc(Number(item.meta.size));
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== buffer.length || version(await file.stat({ bigint: true })) !== version(item.meta)) {
      throw fail(409, '文件在预览时已变化，请刷新。');
    }
    if (image) return image[1](buffer) ? { kind: 'image', dataUrl: `data:${image[0]};base64,${buffer.toString('base64')}` }
      : unavailable('这个图片无法在工作台预览。');
    if (buffer.includes(0)) return unavailable('这个文件只显示文件信息。');
    try { return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(buffer) }; }
    catch { return unavailable('这个文件只显示文件信息。'); }
  } finally { await file.close(); }
}

async function moveExclusive(source, destination, kind, caseOnly) {
  if (windows) {
    if (caseOnly && kind === 'directory') return rename(source, destination);
    const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    await execute(powershell, ['-NoProfile', '-NoLogo', '-NonInteractive', '-EncodedCommand', windowsMove], {
      env: { ...process.env, WORKBENCH_LAYOUT_FROM: source, WORKBENCH_LAYOUT_TO: destination, WORKBENCH_LAYOUT_KIND: kind }, windowsHide: true,
    });
    return;
  }
  if (kind === 'file') {
    await link(source, destination);
    try { await unlink(source); }
    catch (error) { await unlink(destination); throw error; }
    return;
  }
  await mkdir(destination);
  const reservation = identity(await info(destination));
  try { await rename(source, destination); }
  catch (error) {
    if (sameIdentity(reservation, identity(await info(destination)))) await rmdir(destination);
    throw error;
  }
}

async function createFileExclusive(path, content) {
  const temporary = join(parse(path).dir, `.workbench-create-${randomUUID()}.tmp`);
  const file = await open(temporary, 'wx');
  try {
    try { await file.writeFile(content); } finally { await file.close(); }
    await moveExclusive(temporary, path, 'file', false);
  } catch (error) {
    await unlink(temporary).catch(cleanup => { if (!missing(cleanup)) throw cleanup; });
    throw error;
  }
}

export function createLocalLayout({ dataDir }) {
  const privateDirectory = resolve(dataDir);
  const base = join(privateDirectory, 'local-workspaces');
  const pending = new Map();
  const bindingFor = project => project.localWorkspaceRevision ?? project.localWorkspace?.boundAt ?? project.localWorkspace?.path ?? null;

  function rootFor(project) {
    if (typeof project.id !== 'string' || !/^[\da-z-]{1,80}$/i.test(project.id)) throw fail(400, '这个项目无法访问本地目录。');
    return project.localWorkspace?.path || join(base, project.id);
  }

  async function inspectRoot(project, input) {
    rootFor(project);
    if (typeof input?.path !== 'string' || input.path.length > 2048) throw fail(400, '请填写电脑上的完整项目目录。');
    const requested = input.path.trim();
    if (!requested) return null;
    if (!isAbsolute(requested) || /^[\\/]{2}/.test(requested) || /[\u0000-\u001f]/.test(requested) ||
      (windows && !/^[a-z]:[\\/]/i.test(requested))) throw fail(400, '请填写电脑上的完整项目目录，例如 D:\\Games\\MyProject。');
    const absolute = resolve(requested);
    if (windows && absolute.slice(3).split(sep).filter(Boolean).some(part => invalidName.test(part))) {
      throw fail(400, '项目文件夹路径包含无效的 Windows 名称。');
    }
    const actualPrivate = await realpath(privateDirectory).catch(error => { if (missing(error)) return null; throw error; });
    if (samePath(parse(absolute).root, absolute) || [privateDirectory, actualPrivate].filter(Boolean)
      .some(folder => within(folder, absolute) || within(absolute, folder))) throw fail(400, '请选择具体的项目文件夹。');
    const meta = await verifiedDirectory(absolute, absolute);
    if (!meta) throw fail(404, '电脑上找不到这个项目文件夹。');
    return { path: await realpath(absolute), ...identity(meta) };
  }

  async function verifyWorkspaceRoot(project, { create = false } = {}) {
    const workspace = rootFor(project);
    if (project.localWorkspace) {
      const meta = await verifiedDirectory(workspace, workspace);
      if (!meta || !sameIdentity(identity(meta), project.localWorkspace)) throw fail(409, '绑定的项目目录已变化，请重新绑定。');
      return workspace;
    }
    if (create) await mkdir(privateDirectory, { recursive: true, mode: 0o700 });
    const directory = await realpath(privateDirectory).catch(error => { if (missing(error)) return null; throw error; });
    if (!directory) return null;
    const baseRoot = join(directory, 'local-workspaces');
    if (create) await mkdir(baseRoot, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if (!await verifiedDirectory(baseRoot, baseRoot)) return null;
    const root = join(baseRoot, project.id);
    if (create) await mkdir(root, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    return await verifiedDirectory(root, root) ? root : null;
  }

  async function workspaceOp(operation) {
    try { return await operation(); }
    catch (error) {
      if (error.status) throw error;
      if (missing(error)) throw fail(404, '这个条目已移动或改名，请刷新目录。');
      if (['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw fail(409, '电脑暂时无法访问或修改这个条目，请检查权限和占用情况。');
      if (error.code === 'EXDEV') throw fail(409, '这个条目和目标位置在不同磁盘上，请选择同一磁盘内的目录。');
      throw error;
    }
  }

  function browse(project, input = '') {
    return workspaceOp(async () => {
      const path = layoutPath(input, true);
      const root = await verifyWorkspaceRoot(project);
      const summary = { root: root || rootFor(project), bound: Boolean(project.localWorkspace), path, parent: path ? parentOf(path) : null };
      if (!root && !path) return { ...summary, exists: false, entries: [], truncated: false };
      const folder = root && await directoryAt(root, path);
      if (!folder) throw fail(404, '找不到这个目录，请刷新项目文件。');
      const files = await readdir(folder.path, { withFileTypes: true });
      files.sort((first, second) => Number(second.isDirectory()) - Number(first.isDirectory()) || first.name.localeCompare(second.name, 'zh-CN', { numeric: true }));
      const entries = await Promise.all(files.slice(0, maxEntries).map(async item => {
        const meta = await info(join(folder.path, item.name));
        return meta && entryDetails(path ? `${path}/${item.name}` : item.name, meta);
      }));
      return { ...summary, exists: true, entries: entries.filter(Boolean), truncated: files.length > maxEntries };
    });
  }

  function read(project, input) {
    return workspaceOp(async () => {
      const path = layoutPath(input);
      const root = await verifyWorkspaceRoot(project);
      const item = root && await itemAt(root, path);
      if (!item) throw fail(404, '找不到这个条目，请刷新项目文件。');
      return { entry: entryDetails(path, item.meta), preview: await previewFile(item, path) };
    });
  }

  async function operationState(project, action, path, destination) {
    const root = await verifyWorkspaceRoot(project);
    const rootMeta = root && await info(root);
    const from = path && root ? await itemAt(root, path) : null;
    if (path && (!from || !['file', 'directory'].includes(from.kind))) throw fail(409, '请选择可以调整的文件或目录。');
    const toParentPath = parentOf(destination);
    const to = root && await directoryAt(root, toParentPath);
    if (!to && (root || toParentPath)) throw fail(409, '目标目录不存在，请先创建或重新选择。');
    if (from?.kind === 'directory' && within(from.target, (to || { path: root }).path)) {
      throw fail(400, '不能把目录移动到它自身或子目录里。');
    }
    const target = join(to?.path || rootFor(project), posix.basename(destination));
    const existing = to && await info(target);
    const caseOnly = Boolean(windows && action === 'rename' && from && existing && from.target !== target &&
      samePath(from.target, target) && sameIdentity(identity(existing), identity(from.meta)));
    if (existing && !caseOnly) throw fail(409, '目标位置已有同名文件或目录。');
    return { root, rootMeta, from, to, target, caseOnly };
  }

  function plan(project, body) {
    return workspaceOp(async () => {
      const { action } = body || {};
      if (!actionKinds.has(action)) throw fail(400, '请选择可用的文件操作。');
      const creating = action.startsWith('create-');
      const path = creating ? '' : layoutPath(body.path);
      const destination = layoutPath(body.destination);
      if (path === destination || (action === 'rename' && parentOf(path) !== parentOf(destination))) {
        throw fail(400, '请填写新名称，或选择要移动到的目录。');
      }
      const content = body.content ?? '';
      if (typeof content !== 'string' || Buffer.byteLength(content) > maxTextBytes) throw fail(400, '初始文本超过可写入的大小。');
      const { rootMeta, from, to } = await operationState(project, action, path, destination);
      const entryKind = from?.kind || (action === 'create-directory' ? 'directory' : 'file');
      const preview = { id: randomUUID(), action, path, destination, entryKind };
      pending.set(project.id, { preview, content, binding: bindingFor(project),
        root: identity(rootMeta), source: version(from?.meta), parent: identity(to?.meta) });
      return { plan: preview };
    });
  }

  function apply(project, body) {
    return workspaceOp(async () => {
      const saved = pending.get(project.id);
      if (!saved || body?.planId !== saved.preview.id) throw fail(409, '操作预览已更新，请重新核对。');
      pending.delete(project.id);
      if (saved.binding !== bindingFor(project)) {
        throw fail(409, '项目目录已切换，请重新预览操作。');
      }
      const { action, path, destination, entryKind } = saved.preview;
      const verified = await operationState(project, action, path, destination);
      if (!sameIdentity(saved.root, identity(verified.rootMeta)) || saved.source !== version(verified.from?.meta) ||
        !sameIdentity(saved.parent, identity(verified.to?.meta))) throw fail(409, '电脑上的文件或目录已变化，请刷新并重新预览。');
      const actual = verified.root ? verified : await verifyWorkspaceRoot(project, { create: true })
        .then(() => operationState(project, action, path, destination));
      try {
        if (action === 'create-directory') await mkdir(actual.target);
        else if (action === 'create-file') await createFileExclusive(actual.target, saved.content);
        else await moveExclusive(actual.from.target, actual.target, entryKind, actual.caseOnly);
      } catch (error) {
        if (!actual.caseOnly && (error.code === 'EEXIST' || await info(actual.target))) throw fail(409, '目标位置已有同名文件或目录。');
        if (windows && error.stderr) throw fail(409, '电脑暂时无法移动这个条目，请检查权限和占用情况。');
        throw error;
      }
      const { id, ...change } = saved.preview;
      try { return { change, listing: await browse(project, parentOf(destination)) }; }
      catch { return { change, listing: null, warning: '操作已完成，请刷新查看目录。' }; }
    });
  }

  return { rootFor, inspectRoot, verifyWorkspaceRoot, browse, read, plan, apply };
}
