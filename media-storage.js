import { auth, callAppApi, supabase } from './supabase-client.js';

const BUCKET_NAME = 'anmessa-files';
const SIGNED_URL_CACHE = new Map();
let SIGNED_URL_CACHE_GENERATION = 0;

function getSupabaseClient() {
  return supabase;
}

function validateFile(file) {
  if (!(typeof Blob !== 'undefined' && file instanceof Blob) || !Number.isSafeInteger(file.size) || file.size <= 0) {
    throw new Error('اختر ملفًا صالحًا قبل الرفع.');
  }
  const contentType = String(file.type || '').split(';', 1)[0].trim().toLowerCase();
  if (!contentType) throw new Error('تعذر تحديد نوع الملف. اختر ملفًا بصيغة مدعومة.');
  return contentType;
}

export async function uploadMediaFile(file, purpose, context = {}) {
  const user = auth.currentUser;
  if (!user?.uid) throw new Error('تسجيل الدخول مطلوب لرفع الملفات.');
  const contentType = validateFile(file);
  const storageClient = getSupabaseClient();
  const request = await callAppApi('createMediaUpload', {
    purpose,
    contentType,
    size: file.size,
    fileName: String(file.name || 'media').slice(0, 200),
    ...(context.collectionName ? { collectionName: String(context.collectionName) } : {}),
    ...(context.recordId ? { recordId: String(context.recordId) } : {}),
    ...(context.conversationId ? { conversationId: String(context.conversationId) } : {}),
    ...(context.conversationKind ? { conversationKind: String(context.conversationKind) } : {})
  });
  if (!request?.mediaId || request.bucket !== BUCKET_NAME || !request.path || !request.token) {
    throw new Error('لم تصدر خدمة Supabase تصريح رفع صالحًا.');
  }

  try {
    const { error: uploadError } = await storageClient
      .storage
      .from(BUCKET_NAME)
      .uploadToSignedUrl(request.path, request.token, file, {
        contentType,
        cacheControl: '3600',
        upsert: false
      });
    if (uploadError) throw uploadError;
  } catch (uploadError) {
    await callAppApi('deleteMediaObject', { mediaId: request.mediaId }).catch(() => {});
    throw new Error(`تعذر رفع الملف إلى Supabase Storage: ${uploadError?.message || 'خطأ غير معروف.'}`);
  }

  try {
    const completed = await callAppApi('completeMediaUpload', { mediaId: request.mediaId });
    clearResolvedMediaUrlCache(request.mediaId);
    return completed;
  } catch (error) {
    await callAppApi('deleteMediaObject', { mediaId: request.mediaId }).catch(() => {});
    throw error;
  }
}

export async function resolveMediaUrls(mediaIds, { download = false, forceRefresh = false } = {}) {
  const ids = [...new Set((Array.isArray(mediaIds) ? mediaIds : [mediaIds])
    .map(id => String(id || '').trim())
    .filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)))];
  if (!ids.length) return {};
  const cacheGeneration = SIGNED_URL_CACHE_GENERATION;
  const now = Date.now();
  const result = {};
  const missing = [];
  for (const id of ids) {
    const cached = SIGNED_URL_CACHE.get(`${id}:${Boolean(download)}`);
    if (!forceRefresh && cached && cached.expiresAt > now + 30_000) result[id] = cached.url;
    else missing.push(id);
  }
  for (let offset = 0; offset < missing.length; offset += 80) {
    const mediaIdsBatch = missing.slice(offset, offset + 80);
    const response = await callAppApi('getMediaDownloadUrls', {
      mediaIds: mediaIdsBatch,
      download: Boolean(download)
    });
    const entries = response?.urls && typeof response.urls === 'object' ? response.urls : {};
    for (const id of mediaIdsBatch) {
      const entry = entries[id];
      if (!entry || typeof entry.url !== 'string' || !entry.url.startsWith('https://')) continue;
      const expiresAt = Number(entry.expiresAt) || now + 55 * 60 * 1000;
      if (cacheGeneration === SIGNED_URL_CACHE_GENERATION) {
        SIGNED_URL_CACHE.set(`${id}:${Boolean(download)}`, { url: entry.url, expiresAt });
      }
      result[id] = entry.url;
    }
  }
  return result;
}

export async function resolveMediaUrl(mediaId, options = {}) {
  const id = String(mediaId || '').trim();
  if (!id) return '';
  const urls = await resolveMediaUrls([id], options);
  return urls[id] || '';
}

export async function deleteMediaObject(mediaId) {
  const id = String(mediaId || '').trim();
  if (!id) return { deleted: false };
  const result = await callAppApi('deleteMediaObject', { mediaId: id });
  clearResolvedMediaUrlCache(id);
  return result;
}

export function clearResolvedMediaUrlCache(mediaId = '') {
  SIGNED_URL_CACHE_GENERATION += 1;
  if (!mediaId) {
    SIGNED_URL_CACHE.clear();
    return;
  }
  SIGNED_URL_CACHE.delete(`${mediaId}:false`);
  SIGNED_URL_CACHE.delete(`${mediaId}:true`);
}
