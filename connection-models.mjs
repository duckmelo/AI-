import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const deepSeekModelsUrl = 'https://api.deepseek.com/models';
const deepSeekDefaultModel = 'deepseek-flash';
const discoveryTimeout = 12_000;
const maxCodexOutput = 2 * 1024 * 1024;
const modelIdPattern = /^[a-z\d][a-z\d._:/-]{0,99}$/i;

function failure(message, status = 502) {
  return Object.assign(new Error(message), { status });
}

function modelEntry(id, label, description, modalities) {
  if (typeof id !== 'string' || !modelIdPattern.test(id)) return null;
  const displayName = typeof label === 'string' ? label.trim().slice(0, 120) : '';
  const detail = typeof description === 'string' ? description.trim().slice(0, 300) : '';
  return { id, label: displayName || id, ...(detail && { description: detail }),
    ...(Array.isArray(modalities) && { supportsImages: modalities.includes('image') }) };
}

function catalog(entries, defaultModel, label) {
  const models = [...new Map(entries.filter(Boolean).map(model => [model.id, model])).values()];
  if (!models.length) throw failure(`${label} 暂未返回可选的对话模型。`);
  return { models, ...(models.some(model => model.id === defaultModel) && { defaultModel }) };
}

function isDeepSeekChatModel(model) {
  if (!model || (model.object && model.object !== 'model')) return false;
  const { input_modalities: input, output_modalities: output } = model;
  if (Array.isArray(input) && !input.includes('text')) return false;
  if (Array.isArray(output)) return output.includes('text');
  // Older responses may only provide the model ID.
  return !/(?:embedding|rerank|tts|asr|transcription|image[-_.]gen)/i.test(model.id || '');
}

async function listDeepSeekModels(connection, signal) {
  if (!connection.apiKey) throw failure('DeepSeek 连接缺少有效的 API Key，请重新验证连接。', 409);
  const timeout = AbortSignal.timeout(discoveryTimeout);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await fetch(deepSeekModelsUrl, {
      headers: { Authorization: `Bearer ${connection.apiKey}` }, redirect: 'error', signal: requestSignal,
    });
    if (response.status === 401 || response.status === 403) throw failure('DeepSeek API Key 无法读取模型列表，请核对连接。', 403);
    if (response.status === 429) throw failure('DeepSeek 当前限制模型列表请求，请稍后重试。', 429);
    if (!response.ok) throw failure('DeepSeek 暂时无法读取模型列表，请稍后重试。');
    const responseData = await response.json();
    if (!Array.isArray(responseData?.data)) throw failure('DeepSeek 返回的模型列表无法识别。');
    return catalog(responseData.data.filter(isDeepSeekChatModel).map(model =>
      modelEntry(model.id, model.name, null, model.input_modalities)), deepSeekDefaultModel, 'DeepSeek');
  } catch (error) {
    if (signal?.aborted) throw failure('已取消读取模型列表。', 408);
    if (timeout.aborted) throw failure('DeepSeek 模型列表响应超时，请重试。', 504);
    if (error.status) throw error;
    throw failure('无法读取 DeepSeek 模型列表，请检查网络后重试。');
  }
}

function codexDiscoveryFailure(diagnostics) {
  if (/(?:login|log[ -]?in|sign[ -]?in|unauthorized|authentication|\b401\b)/i.test(diagnostics)) {
    return failure('Codex 登录不可用，请在终端完成登录后刷新模型列表。', 409);
  }
  if (/(?:unknown (?:subcommand|method)|method not found|unexpected argument|unrecognized)/i.test(diagnostics)) {
    return failure('当前 Codex CLI 无法列出模型，请更新 CLI 或手动填写模型。');
  }
  return failure('未能从 Codex CLI 读取模型列表，请检查 CLI 和登录后重试。');
}

function listCodexModels({ command, prefix }, signal) {
  if (signal?.aborted) return Promise.reject(failure('已取消读取模型列表。', 408));
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...prefix, 'app-server', '--listen', 'stdio://'], {
      cwd: tmpdir(), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let settled = false;
    let pending = '';
    let diagnostics = '';
    let nextId = 1;
    let expectedId;
    let request;
    let seenOutput = 0;
    let defaultModel;
    const entries = [];
    const cursors = new Set();
    const timer = setTimeout(() => finish(failure('Codex 模型列表响应超时，请重试。', 504)), discoveryTimeout);

    function stop() { finish(failure('已取消读取模型列表。', 408)); }
    function finish(error, result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      child.stdin.end();
      child.kill();
      if (error) reject(error);
      else resolve(result);
    }
    function send(method, params) {
      request = method;
      expectedId = nextId++;
      child.stdin.write(`${JSON.stringify({ method, id: expectedId, params })}\n`);
    }
    function readPage(cursor) {
      send('model/list', { includeHidden: false, limit: 100, ...(cursor && { cursor }) });
    }
    function receive(line) {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message?.method || message?.id !== expectedId) return;
      if (request === 'account/read' && message.error?.code === -32601) {
        readPage();
        return;
      }
      if (message.error) {
        finish(codexDiscoveryFailure(message.error.message || ''));
        return;
      }
      if (request === 'initialize') {
        child.stdin.write(`${JSON.stringify({ method: 'initialized' })}\n`);
        send('account/read', { refreshToken: false });
        return;
      }
      if (request === 'account/read') {
        if (message.result?.requiresOpenaiAuth && !message.result.account) finish(codexDiscoveryFailure('login'));
        else readPage();
        return;
      }
      if (!Array.isArray(message.result?.data)) {
        finish(failure('Codex 返回的模型列表无法识别。'));
        return;
      }
      for (const model of message.result.data) {
        if (!model || model.hidden || (Array.isArray(model.inputModalities) && !model.inputModalities.includes('text'))) continue;
        const entry = modelEntry(model.model || model.id, model.displayName, model.description, model.inputModalities);
        if (entry && model.isDefault) defaultModel = entry.id;
        if (entry) entries.push(entry);
      }
      const cursor = message.result.nextCursor;
      if (typeof cursor === 'string' && cursor) {
        if (cursors.has(cursor)) { finish(failure('Codex 返回的模型列表分页重复。')); return; }
        cursors.add(cursor);
        readPage(cursor);
        return;
      }
      try { finish(null, catalog(entries, defaultModel, 'Codex')); }
      catch (error) { finish(error); }
    }

    child.on('error', (error) => finish(error.code === 'ENOENT'
      ? failure('找不到 Codex CLI，请检查本机安装后重试。') : codexDiscoveryFailure(diagnostics)));
    child.on('close', () => finish(codexDiscoveryFailure(diagnostics)));
    child.stdin.on('error', () => finish(codexDiscoveryFailure(diagnostics)));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4096); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      seenOutput += Buffer.byteLength(chunk);
      if (seenOutput > maxCodexOutput) { finish(failure('Codex 模型列表返回内容过大。')); return; }
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (settled) break;
        receive(line);
      }
    });
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) { stop(); return; }
    send('initialize', { clientInfo: { name: 'ai_game_workbench', title: 'AI Game Workbench', version: '1.0.0' }, capabilities: null });
  });
}

export async function listConnectionModels(connection, { signal, resolveCodexExecutable } = {}) {
  if (connection.type === 'deepseek') return listDeepSeekModels(connection, signal);
  if (connection.type === 'codex') {
    if (typeof resolveCodexExecutable !== 'function') throw failure('无法定位 Codex CLI。');
    return listCodexModels(await resolveCodexExecutable(), signal);
  }
  throw failure('此连接不提供可切换的对话模型。', 400);
}
