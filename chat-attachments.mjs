import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const extensions = new Map([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp']]);
const imageId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const maxFileBytes = 10 * 1024 * 1024;
export const maxChatAttachmentBytes = 30 * 1024 * 1024;
const maxChatAttachments = 4;

export class ChatAttachmentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function hasImageSignature(bytes, mime) {
  if (mime === 'image/png') {
    return bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
      bytes.toString('ascii', 12, 16) === 'IHDR';
  }
  if (mime === 'image/jpeg') {
    return bytes.length >= 8 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  }
  return mime === 'image/webp' && bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP';
}

export async function readChatImage(req, fileName) {
  const mime = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (!extensions.has(mime)) throw new ChatAttachmentError(415, '请选择 PNG、JPG 或 WebP 图片。');
  if (Number(req.headers['content-length']) > maxFileBytes) throw new ChatAttachmentError(413, '单张图片须在 10 MB 以内。');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxFileBytes) throw new ChatAttachmentError(413, '单张图片须在 10 MB 以内。');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, size);
  if (!hasImageSignature(bytes, mime)) throw new ChatAttachmentError(400, '图片内容与格式不匹配，请重新导出后上传。');
  const leaf = fileName?.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, '').trim() || '';
  const name = Array.from(leaf).slice(0, 120).join('') || `图片.${extensions.get(mime)}`;
  return { bytes, record: { id: randomUUID(), name, mime, size, createdAt: new Date().toISOString() } };
}

export function chatImagePath(directory, { id, mime }) {
  if (!imageId.test(id) || !extensions.has(mime)) throw new ChatAttachmentError(404, '找不到这张项目图片。');
  return join(directory, `${id}.${extensions.get(mime)}`);
}

export function chatImageRecord(project, id) {
  const image = typeof id === 'string' && imageId.test(id) && project.chatAttachments?.find(item => item.id === id);
  if (!image) throw new ChatAttachmentError(404, '找不到这张项目图片，请重新上传。');
  return image;
}

export function chatImagePreview(projectId, { id, name, mime, size }) {
  return { id, name, mime, size, url: `/api/projects/${encodeURIComponent(projectId)}/chat-attachments/${id}` };
}

export function resolveChatImageRecords(project, ids) {
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || ids.length > maxChatAttachments || new Set(ids).size !== ids.length) {
    throw new ChatAttachmentError(400, '每轮可发送至多 4 张不同的图片。');
  }
  const images = ids.map(id => chatImageRecord(project, id));
  if (images.reduce((total, image) => total + image.size, 0) > maxChatAttachmentBytes) {
    throw new ChatAttachmentError(413, '本轮图片合计须在 30 MB 以内。');
  }
  return images;
}
