const IMAGE_ENDPOINT = 'https://api.openai.com/v1/images/generations';
const EDIT_ENDPOINT = 'https://api.openai.com/v1/images/edits';
const MODEL = 'gpt-image-2.5-flare';
const MODEL_ENDPOINT = `https://api.openai.com/v1/models/${MODEL}`;
const RESPONSE_LIMIT = 16 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const REFERENCE_FORMATS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const HTTP_ERRORS = {
  400: 'OpenAI 未接受本次图片服务请求，请核对配置后重试。',
  401: 'OpenAI API Key 验证失败，请检查密钥后重试。',
  402: 'OpenAI 图片生成额度不足，请核对 API 账单或额度。',
  403: '此 OpenAI API 项目无权使用图片生成，请核对项目权限和组织验证。',
  404: '当前 OpenAI API 项目无法访问使用的图片模型。',
  429: 'OpenAI 图片生成达到请求频率或额度限制，请核对额度或稍后重试。',
};

async function readJsonResponse(response, limit, subject) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.length;
    if (bytes > limit) throw new Error(`OpenAI 返回的${subject}超出工作台可处理的大小。`);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
  } catch {
    throw new Error(`OpenAI 没有返回可读取的${subject}，请重试。`);
  }
}

async function readImageResponse(response) {
  const payload = await readJsonResponse(response, RESPONSE_LIMIT, '样图数据');
  const encoded = payload?.data?.[0]?.b64_json;
  if (typeof encoded !== 'string' || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error('OpenAI 没有返回可保存的样图，请重试。');
  }
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE) ||
      buffer.readUInt32BE(8) !== 13 || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('OpenAI 返回的内容不是可读取的 PNG 图片，请重试。');
  }
  return { bytes: buffer, mime: 'image/png' };
}

function getKey(apiKey) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('请先连接可生成样图的 OpenAI API。');
  return apiKey.trim();
}

async function requestOpenAI(endpoint, { key, signal, timeoutMs, operation, body }, readResult) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const headers = { Authorization: `Bearer ${key}` };
  const multipart = body instanceof FormData;
  if (body && !multipart) headers['Content-Type'] = 'application/json';
  try {
    requestSignal.throwIfAborted();
    const response = await fetch(endpoint, {
      method: body ? 'POST' : 'GET',
      headers,
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
      signal: requestSignal,
      redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      const message = HTTP_ERRORS[response.status] ?? 'OpenAI 图片服务暂时不可用，请稍后重试。';
      throw new Error(message);
    }
    const result = await readResult(response);
    requestSignal.throwIfAborted();
    return result;
  } catch (error) {
    if (signal?.aborted) throw new Error(`本次${operation}已取消。`);
    if (timeout.aborted) throw new Error(`OpenAI ${operation}超时，请重试。`);
    if (error instanceof TypeError) throw new Error('无法连接 OpenAI 图片服务，请检查网络后重试。');
    throw error;
  }
}

export async function verifyImageConnection({ apiKey, signal }) {
  const key = getKey(apiKey);
  return requestOpenAI(MODEL_ENDPOINT, { key, signal, timeoutMs: 15_000, operation: '图片连接验证' }, async response => {
    const model = await readJsonResponse(response, 64 * 1024, '模型信息');
    if (model?.id !== MODEL || model.object !== 'model') throw new Error('OpenAI 未返回预期的图片模型信息，请重试。');
    return { model: MODEL };
  });
}

function editInput(fields, references) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const [index, reference] of references.entries()) {
    const { bytes, name } = reference || {};
    const mime = reference?.mime === 'image/jpg' ? 'image/jpeg' : reference?.mime;
    if (!Object.hasOwn(REFERENCE_FORMATS, mime) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length >= 50_000_000) {
      throw new Error('参考图须为小于 50 MB 的 PNG、JPEG 或 WebP 图片。');
    }
    const filename = typeof name === 'string'
      ? name.split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f"]/g, '_').trim().slice(0, 120)
      : '';
    const image = new Blob([bytes], { type: mime });
    form.append('image[]', image, filename || `reference-${index + 1}.${REFERENCE_FORMATS[mime]}`);
  }
  return form;
}

export async function generateStyleImage({ apiKey, prompt, signal, references = [] }) {
  const key = getKey(apiKey);
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 32_000) {
    throw new Error('样图描述为空或过长，请核对后重试。');
  }
  if (!Array.isArray(references) || references.length > 16) {
    throw new Error('一次生成最多支持 16 张参考图。');
  }
  const fields = {
    model: MODEL,
    prompt: prompt.trim(),
    size: '1536x1024',
    quality: 'medium',
    output_format: 'png',
  };
  const endpoint = references.length ? EDIT_ENDPOINT : IMAGE_ENDPOINT;
  return requestOpenAI(endpoint, {
    key,
    signal,
    timeoutMs: 180_000,
    operation: '样图生成',
    body: references.length ? editInput(fields, references) : fields,
  }, readImageResponse);
}
