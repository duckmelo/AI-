'use strict';

const chatImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const chatImageExtensions = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const chatImageCount = 4;
const chatImageBytes = 10 * 1024 * 1024;
const chatTurnImageBytes = 30 * 1024 * 1024;
const chatImageUnsupported = '当前 AI 无法查看图片。请选择支持图片的 AI。';

function chatImagesSupported(connection) {
  return Boolean(connection && (connection.supportsChatImages ?? connection.type === 'codex'));
}

function chatAttachmentElement(tag, className, value) {
  const element = document.createElement(tag);
  element.className = className;
  if (value) element.textContent = value;
  return element;
}

function chatImageUrl(value) {
  try {
    const url = new URL(value, location.href);
    if (url.origin !== location.origin) return '';
    if (url.protocol === 'blob:' || /^\/api\/projects\/[^/]+\/chat-attachments\/[^/]+$/.test(url.pathname)) return url.href;
  } catch {
    return '';
  }
  return '';
}

function chatImageLink(file, className) {
  const source = chatImageUrl(file.url);
  if (!source) return null;
  const link = chatAttachmentElement('a', className);
  const image = chatAttachmentElement('img', '');
  const name = file.name || '图片';
  image.src = source;
  image.alt = name;
  image.loading = 'lazy';
  image.decoding = 'async';
  link.href = source;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', `在新窗口查看${name}`);
  link.append(image, chatAttachmentElement('span', 'chat-attachment-name', name));
  return link;
}

function renderChatImages(files) {
  if (!files?.length) return null;
  const gallery = chatAttachmentElement('div', 'chat-message-attachments');
  for (const file of files) {
    const link = chatImageLink(file, 'chat-message-image');
    if (link) gallery.append(link);
  }
  return gallery.childElementCount ? gallery : null;
}

function createChatAttachmentUI({ composer, input, trigger, list, error, request, onChange }) {
  const drafts = new Map();
  let current;
  let pickerContext;
  let drawnSignature = '';
  let entryId = 0;

  function items(key) {
    return drafts.get(key)?.entries || [];
  }

  function summaries(key) {
    return items(key).map(entry => ({ name: entry.file.name, url: entry.preview }));
  }

  function ids(key) {
    return items(key).map(entry => entry.attachment?.id).filter(Boolean);
  }

  function hasReady(key, supportsImages) {
    const entries = items(key);
    return entries.length > 0 && supportsImages && entries.every(entry => entry.status === 'ready');
  }

  function blocked(key, supportsImages) {
    return items(key).length > 0 && !hasReady(key, supportsImages);
  }

  function endpoint(projectId, attachmentId = '') {
    return `/api/projects/${encodeURIComponent(projectId)}/chat-attachments${attachmentId ? `/${encodeURIComponent(attachmentId)}` : ''}`;
  }

  function changed(key) {
    if (current?.key === key) onChange();
  }

  function stateFor(key) {
    if (!drafts.has(key)) drafts.set(key, { entries: [], error: '' });
    return drafts.get(key);
  }

  async function discard(projectId, attachment) {
    if (!attachment?.id) return;
    await request(endpoint(projectId, attachment.id), 'DELETE').catch(() => {});
  }

  async function upload(key, projectId, entry) {
    entry.status = 'uploading';
    entry.error = '';
    changed(key);
    try {
      const result = await request(`${endpoint(projectId)}?name=${encodeURIComponent(entry.file.name)}`, 'POST', entry.file);
      if (!result.attachment?.id) throw new Error('工作台没有返回图片编号。');
      if (!items(key).includes(entry)) {
        await discard(projectId, result.attachment);
        return;
      }
      entry.attachment = result.attachment;
      entry.status = 'ready';
    } catch (failure) {
      entry.error = failure.message || '图片上传失败。';
      entry.status = 'failed';
    }
    changed(key);
  }

  function add(files, context) {
    if (!context || context.disabled || !files.length) return;
    const { key, projectId, supportsImages } = context;
    const state = stateFor(key);
    if (!supportsImages) {
      state.error = chatImageUnsupported;
      changed(key);
      return;
    }
    state.error = '';
    const added = [];
    let totalBytes = state.entries.reduce((total, entry) => total + entry.file.size, 0);
    for (const file of files) {
      if (state.entries.length >= chatImageCount) {
        state.error = '每条消息最多添加 4 张图片。';
        break;
      }
      const extension = file.name.split('.').pop()?.toLowerCase();
      const mime = file.type || chatImageExtensions[extension];
      if (!chatImageTypes.has(mime)) {
        state.error = '请选择 PNG、JPEG 或 WebP 图片。';
        continue;
      }
      if (!file.size || file.size > chatImageBytes) {
        state.error = '单张图片应小于或等于 10 MB，且不能为空。';
        continue;
      }
      if (totalBytes + file.size > chatTurnImageBytes) {
        state.error = '本轮图片合计最多 30 MB。';
        continue;
      }
      const usableFile = file.type && file.name ? file : new File([file], file.name || `粘贴的图片.${mime.split('/')[1]}`, { type: mime });
      const entry = { id: ++entryId, file: usableFile, preview: URL.createObjectURL(usableFile), status: 'uploading' };
      totalBytes += file.size;
      state.entries.push(entry);
      added.push(entry);
    }
    changed(key);
    for (const entry of added) void upload(key, projectId, entry);
  }

  function clear(key) {
    for (const entry of items(key)) URL.revokeObjectURL(entry.preview);
    drafts.delete(key);
  }

  function remove(key, projectId, entry) {
    if (current?.key !== key || current.disabled) return;
    const state = stateFor(key);
    state.entries = state.entries.filter(candidate => candidate !== entry);
    state.error = '';
    URL.revokeObjectURL(entry.preview);
    void discard(projectId, entry.attachment);
    changed(key);
    trigger.focus({ preventScroll: true });
  }

  function card(entry, context) {
    const row = chatAttachmentElement('li', 'chat-attachment-item');
    row.dataset.status = entry.status;
    const link = chatImageLink({ name: entry.file.name, url: entry.preview }, 'chat-attachment-preview');
    if (link) row.append(link);
    if (entry.status !== 'ready') {
      const status = chatAttachmentElement('span', 'chat-attachment-status', entry.status === 'uploading' ? '正在上传' : '上传失败');
      status.setAttribute('role', 'status');
      if (entry.error) status.title = entry.error;
      row.append(status);
    }
    const actions = chatAttachmentElement('div', 'chat-attachment-item-actions');
    if (entry.status === 'failed') {
      const retry = chatAttachmentElement('button', 'chat-attachment-retry', '重试');
      retry.type = 'button';
      retry.disabled = context.disabled || !context.supportsImages;
      retry.addEventListener('click', () => {
        if (current?.key === context.key && !current.disabled && current.supportsImages) void upload(context.key, context.projectId, entry);
      });
      actions.append(retry);
    }
    const removeButton = chatAttachmentElement('button', 'chat-attachment-remove', '×');
    removeButton.type = 'button';
    removeButton.disabled = context.disabled;
    removeButton.setAttribute('aria-label', `移除${entry.file.name}`);
    removeButton.addEventListener('click', () => remove(context.key, context.projectId, entry));
    actions.append(removeButton);
    row.append(actions);
    return row;
  }

  function sync(context) {
    current = context;
    trigger.disabled = !context || context.disabled;
    input.disabled = !context || context.disabled || !context.supportsImages;
    trigger.title = context?.supportsImages ? '添加图片或在输入框粘贴截图' : chatImageUnsupported;
    const state = context && drafts.get(context.key);
    if (context?.supportsImages && state?.error === chatImageUnsupported) state.error = '';
    const entries = context && !context.sending ? items(context.key) : [];
    const uploadError = entries.find(entry => entry.status === 'failed')?.error;
    const message = context?.sending ? '' : entries.length && !context.supportsImages ? chatImageUnsupported : state?.error || uploadError || '';
    list.hidden = !entries.length;
    error.textContent = message;
    error.hidden = !message;
    const signature = JSON.stringify([context?.key, context?.disabled, context?.supportsImages, entries.map(entry => [entry.id, entry.status])]);
    if (signature === drawnSignature) return;
    drawnSignature = signature;
    list.replaceChildren(...entries.map(entry => card(entry, context)));
  }

  trigger.addEventListener('click', () => {
    if (!current || current.disabled) return;
    if (current.supportsImages) {
      pickerContext = current;
      input.click();
    } else {
      stateFor(current.key).error = chatImageUnsupported;
      changed(current.key);
    }
  });
  input.addEventListener('change', () => {
    const files = Array.from(input.files || []);
    const context = pickerContext || current;
    pickerContext = null;
    input.value = '';
    add(files, context);
  });
  input.addEventListener('cancel', () => { pickerContext = null; });
  composer.addEventListener('paste', event => {
    const clipboard = event.clipboardData;
    if (!clipboard || !current || current.disabled) return;
    let files = Array.from(clipboard.files || []).filter(file => file.type.startsWith('image/'));
    if (!files.length) files = Array.from(clipboard.items || []).filter(item => item.kind === 'file' && item.type.startsWith('image/'))
      .map(item => item.getAsFile()).filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    add(files, current);
  });

  return { sync, summaries, ids, hasReady, blocked, clear };
}
