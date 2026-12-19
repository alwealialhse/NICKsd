import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders as supabaseSdkCorsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const PROJECT_REF = new URL(SUPABASE_URL || 'https://invalid.local').hostname.split('.')[0];
const BUCKET = 'anmessa-files';
const OWNER_EMAIL = 'alwealialhse@gmail.com';
const MAX_WALLET_BALANCE = 1_000_000_000;
const CATALOG_COLLECTIONS = new Set([
  'anime', 'manga', 'seasons', 'news', 'events', 'groups', 'characters', 'companies',
  'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff', 'support_faqs', 'store_items'
]);
const CATALOG_FIELDS: Record<string, string[]> = {
  anime: ['title', 'description', 'summary', 'imageUrl', 'imageMediaId', 'status', 'year', 'seasonId', 'genres', 'rating', 'airingStatus'],
  manga: ['title', 'description', 'summary', 'imageUrl', 'imageMediaId', 'status', 'year', 'genres', 'rating', 'publicationStatus'],
  seasons: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'year', 'period', 'startDate', 'endDate'],
  news: ['title', 'content', 'summary', 'imageUrl', 'imageMediaId', 'status', 'publishedAt', 'category'],
  events: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'startsAt', 'endsAt', 'location'],
  groups: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'privacy', 'staffOnly'],
  characters: ['title', 'description', 'summary', 'imageUrl', 'imageMediaId', 'status', 'animeTitle', 'role', 'voiceActor'],
  companies: ['title', 'description', 'summary', 'imageUrl', 'imageMediaId', 'status', 'country', 'website'],
  people: ['title', 'description', 'summary', 'imageUrl', 'imageMediaId', 'status', 'handle', 'bio', 'category'],
  quotes: ['title', 'text', 'imageUrl', 'imageMediaId', 'status', 'author', 'source', 'category'],
  promotions: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'targetUrl', 'startsAt', 'endsAt', 'position'],
  home_banners: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'targetUrl', 'position'],
  stories: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'authorName', 'targetUrl', 'endsAt'],
  staff: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'role', 'handle', 'contact'],
  support_faqs: ['title', 'answer', 'imageUrl', 'imageMediaId', 'status', 'category', 'order'],
  store_items: ['title', 'description', 'imageUrl', 'imageMediaId', 'status', 'cost', 'icon']
};

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Supabase Edge Function environment is missing required project configuration.');
}
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }
});

class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function fail(code: string, message: string, status = 400): never {
  throw new ApiError(code, message, status);
}

const edgeFunctionAllowedHeaders = [
  ...String(supabaseSdkCorsHeaders['Access-Control-Allow-Headers'] || '').split(',').map(header => header.trim()).filter(Boolean),
  'x-region'
].filter((header, index, headers) => headers.findIndex(candidate => candidate.toLowerCase() === header.toLowerCase()) === index).join(', ');

function corsHeaders(request: Request) {
  const origin = request.headers.get('origin') || '';
  let allowedOrigin = '';
  try {
    const parsed = new URL(origin);
    const local = ['localhost', '127.0.0.1'].includes(parsed.hostname);
    const vercel = parsed.protocol === 'https:' && parsed.hostname.endsWith('.vercel.app');
    const arenaPreview = parsed.protocol === 'https:' && /^\d+-[a-z0-9-]+\.e2b\.app$/i.test(parsed.hostname);
    if (local || vercel || arenaPreview) allowedOrigin = origin;
  } catch { /* non-browser requests do not need an origin */ }
  return {
    ...supabaseSdkCorsHeaders,
    'Access-Control-Allow-Origin': allowedOrigin || 'https://nic-ksd.vercel.app',
    'Access-Control-Allow-Headers': edgeFunctionAllowedHeaders,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8'
  };
}

function cleanString(value: unknown, field: string, max: number, required = false): string | undefined {
  if (value == null && !required) return undefined;
  if (typeof value !== 'string') fail('invalid-argument', `الحقل ${field} يجب أن يكون نصًا.`);
  const text = value.trim();
  if (required && !text) fail('invalid-argument', `الحقل ${field} مطلوب.`);
  if (text.length > max) fail('invalid-argument', `الحقل ${field} أطول من المسموح.`);
  return text;
}

function asDate(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

function safeDocumentId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 1500
    && !value.includes('/') && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validRole(value: unknown): string {
  return ['guest', 'member', 'moderator', 'admin', 'owner'].includes(String(value)) ? String(value) : 'member';
}

function getGoogleProvider(user: any): boolean {
  const providers = Array.isArray(user?.app_metadata?.providers) ? user.app_metadata.providers : [];
  const identities = Array.isArray(user?.identities) ? user.identities : [];
  return user?.app_metadata?.provider === 'google' || providers.includes('google') || identities.some((identity: any) => identity?.provider === 'google');
}

function isVerifiedGoogleUser(user: any): boolean {
  return Boolean(user?.email && user?.email_confirmed_at && getGoogleProvider(user));
}

function profileName(user: any): string {
  const metadata = user?.user_metadata || {};
  return String(metadata.full_name || metadata.name || metadata.display_name || '').trim().slice(0, 60);
}

function profilePhoto(user: any): string {
  const metadata = user?.user_metadata || {};
  return String(metadata.avatar_url || metadata.picture || metadata.photo_url || '').trim().slice(0, 2048);
}

async function getUser(request: Request): Promise<any | null> {
  const token = String(request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) fail('unauthenticated', 'انتهت جلسة الدخول؛ سجّل الدخول مجددًا.', 401);
  return data.user;
}

async function ensureProfile(user: any): Promise<any> {
  if (!user?.email) fail('permission-denied', 'يلزم تسجيل الدخول ببريد إلكتروني صالح.', 403);
  if (!user.email_confirmed_at) fail('email-not-confirmed', 'تحقق من بريدك الإلكتروني قبل استخدام التطبيق.', 403);
  const { data, error } = await admin.rpc('bootstrap_profile', {
    p_auth_user_id: user.id,
    p_email: user.email || null,
    p_display_name: profileName(user),
    p_photo_url: profilePhoto(user),
    p_email_verified: Boolean(user.email_confirmed_at)
  });
  if (error) throw error;
  return data;
}

async function getActor(user: any, allowedRoles: string[] = ['member', 'moderator', 'admin', 'owner']): Promise<any> {
  if (!user) fail('unauthenticated', 'تسجيل الدخول مطلوب.', 401);
  const profile = await ensureProfile(user);
  if (profile.disabled) fail('permission-denied', 'تم تعطيل هذا الحساب.', 403);
  let role = validRole(profile.role);
  if (role === 'owner') {
    const { data: ownerSetting, error } = await admin.from('system_settings').select('value').eq('key', 'project_owner').maybeSingle();
    if (error) throw error;
    const configuredUid = ownerSetting?.value?.uid;
    if (configuredUid !== profile.uid || String(user.email || '').trim().toLowerCase() !== OWNER_EMAIL || !isVerifiedGoogleUser(user)) role = 'member';
  }
  if (!allowedRoles.includes(role)) fail('permission-denied', 'لا تملك صلاحية تنفيذ هذه العملية.', 403);
  return { uid: profile.uid, authUserId: user.id, email: profile.email || user.email || '', role, profile, user };
}

async function requireUid(user: any): Promise<any> {
  if (!user) fail('unauthenticated', 'تسجيل الدخول مطلوب.', 401);
  const profile = await ensureProfile(user);
  if (profile.disabled) fail('permission-denied', 'تم تعطيل هذا الحساب.', 403);
  return { uid: profile.uid, profile, user };
}

function isOwner(actor: any): boolean {
  return actor?.role === 'owner' && String(actor.email || '').toLowerCase() === OWNER_EMAIL && isVerifiedGoogleUser(actor.user);
}

function logEntry(actor: any, action: string, resourceType: string, resourceId: string, details: Record<string, unknown> = {}) {
  return {
    id: crypto.randomUUID(), actor_uid: actor.uid, actor_role: actor.role, action,
    resource_type: resourceType, resource_id: String(resourceId || ''), details,
    request_id: crypto.randomUUID(), created_at: new Date().toISOString()
  };
}

async function writeLog(actor: any, action: string, resourceType: string, resourceId: string, details: Record<string, unknown> = {}) {
  const { error } = await admin.from('admin_logs').insert(logEntry(actor, action, resourceType, resourceId, details));
  if (error) throw error;
}

function postRow(row: any) {
  return {
    ...(row.post_data || {}), id: row.id, ownerUid: row.owner_uid || '', text: row.text || '',
    mentions: row.mentions || [], links: row.links || [], visibility: row.visibility,
    status: row.status, mediaId: row.media_id || '', mediaPath: row.media_path || '',
    mediaUrl: row.media_url || '', mediaKind: row.media_kind || '', likeCount: row.like_count,
    commentCount: row.comment_count, createdAt: row.created_at, updatedAt: row.updated_at
  };
}

function commentRow(row: any) {
  return {
    ...(row.comment_data || {}), id: row.id, ownerUid: row.owner_uid || '', postId: row.post_id,
    text: row.text || '', status: row.status, visibility: row.visibility,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

function groupRow(row: any) {
  const data = row.group_data || {};
  return {
    ...data, id: row.id, title: row.title, name: data.name || row.title,
    description: row.description || '', status: row.status, privacy: row.privacy,
    staffOnly: row.staff_only, memberCount: row.member_count, count: row.member_count,
    ownerUid: row.owner_uid || '', createdByUid: row.created_by_uid || '',
    imageMediaId: row.image_media_id || '', imageUrl: row.image_url || '',
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

function catalogRow(row: any) {
  return {
    ...(row.data || {}), id: row.id, title: row.title || row.data?.title || '',
    status: row.status, imageMediaId: row.image_media_id || row.data?.imageMediaId || '',
    position: row.position ?? row.data?.position ?? row.data?.order ?? 0,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

function adminRow(collection: string, row: any) {
  if (collection === 'posts') return postRow(row);
  if (collection === 'comments') return commentRow(row);
  if (collection === 'groups') return groupRow(row);
  if (collection === 'reports') return {
    ...(row.report_data || {}), id: row.id, reporterUid: row.reporter_uid || '', targetType: row.target_type,
    targetId: row.target_id, reason: row.reason, details: row.details, status: row.status,
    resolution: row.resolution, reviewedBy: row.reviewed_by || '', reviewedAt: row.reviewed_at,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
  if (collection === 'admin_logs') return {
    id: row.id, actorUid: row.actor_uid || '', actorRole: row.actor_role, action: row.action,
    resourceType: row.resource_type, resourceId: row.resource_id, details: row.details,
    requestId: row.request_id, createdAt: row.created_at
  };
  return row;
}

async function listAdminRecords(actor: any, collection: string, recent: boolean) {
  const allowed = new Set(['groups', 'posts', 'comments', 'reports', 'admin_logs', 'system_settings', ...[...CATALOG_COLLECTIONS].filter(name => name !== 'groups')]);
  if (!allowed.has(collection)) fail('invalid-argument', 'قسم البيانات غير مدعوم.');
  if (collection === 'groups') {
    let query = admin.from('groups').select('*');
    if (recent) query = query.order('created_at', { ascending: false });
    query = query.limit(100);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map(groupRow);
  }
  if (CATALOG_COLLECTIONS.has(collection) && collection !== 'groups') {
    let query = admin.from('catalog_items').select('*').eq('collection_name', collection);
    if (recent) query = query.order('updated_at', { ascending: false });
    query = query.limit(100);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map(catalogRow);
  }
  if (collection === 'system_settings') {
    const { data, error } = await admin.from('system_settings').select('*').order('key').limit(100);
    if (error) throw error;
    return (data || []).map((row: any) => ({ id: row.key, value: row.value, updatedBy: row.updated_by, updatedAt: row.updated_at }));
  }
  const table = collection;
  let query = admin.from(table).select('*');
  if (recent) query = query.order('created_at', { ascending: false });
  query = query.limit(100);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map((row: any) => adminRow(collection, row));
}

async function countRows(table: string, column?: string, value?: string) {
  let query = admin.from(table).select('*', { count: 'exact', head: true });
  if (column && value !== undefined) query = query.eq(column, value);
  const { count, error } = await query;
  if (error) throw error;
  return Number(count || 0);
}

async function getMedia(mediaId: string) {
  const { data, error } = await admin.from('media_objects').select('*').eq('media_id', mediaId).maybeSingle();
  if (error) throw error;
  return data;
}

async function mediaSummary(media: any) {
  return {
    mediaId: media.media_id, bucket: BUCKET, path: media.path, canonicalUrl: media.canonical_url,
    purpose: media.purpose, contentType: media.content_type, size: Number(media.size_bytes),
    mediaKind: media.media_kind, fileName: media.file_name || ''
  };
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function safePathSegment(value: string): Promise<string> {
  if (/^[A-Za-z0-9_-]{1,128}$/.test(value)) return value;
  return (await sha256(value)).slice(0, 32);
}

const MEDIA_TYPES: Record<string, { extension: string; kind: string }> = {
  'image/jpeg': { extension: 'jpg', kind: 'image' }, 'image/png': { extension: 'png', kind: 'image' },
  'image/webp': { extension: 'webp', kind: 'image' }, 'image/gif': { extension: 'gif', kind: 'image' },
  'image/avif': { extension: 'avif', kind: 'image' }, 'video/mp4': { extension: 'mp4', kind: 'video' },
  'video/webm': { extension: 'webm', kind: 'video' }, 'application/pdf': { extension: 'pdf', kind: 'file' },
  'text/plain': { extension: 'txt', kind: 'file' }, 'application/zip': { extension: 'zip', kind: 'file' }
};
const CATALOG_MEDIA_COLLECTIONS = new Set([...CATALOG_COLLECTIONS]);

function mediaPolicy(input: any, actor: any) {
  const purpose = String(input.purpose || '');
  const type = String(input.contentType || '').split(';', 1)[0].trim().toLowerCase();
  const size = Number(input.size);
  const typeInfo = MEDIA_TYPES[type];
  if (!['profile-avatar', 'profile-cover', 'post-media', 'chat-media', 'admin-asset', 'group-image'].includes(purpose)) fail('invalid-argument', 'نوع رفع الملف غير مدعوم.');
  if (!typeInfo) fail('invalid-argument', 'نوع الملف غير مسموح.');
  if (['profile-avatar', 'profile-cover', 'admin-asset', 'group-image'].includes(purpose) && typeInfo.kind !== 'image') fail('invalid-argument', 'يجب اختيار صورة صالحة.');
  if (purpose === 'post-media' && typeInfo.kind === 'file') fail('invalid-argument', 'المنشورات تقبل الصور أو الفيديو فقط.');
  if (purpose === 'admin-asset' && (!['admin', 'owner'].includes(actor.role) || !CATALOG_MEDIA_COLLECTIONS.has(input.collectionName) || !safeDocumentId(input.recordId))) fail('permission-denied', 'رفع ملفات لوحة الإدارة يتطلب رتبة مدير وهدفًا صالحًا.');
  if (purpose === 'group-image' && !safeDocumentId(input.conversationId)) fail('invalid-argument', 'معرّف المجموعة غير صالح.');
  if (purpose === 'chat-media' && input.conversationId && !safeDocumentId(input.conversationId)) fail('invalid-argument', 'معرّف المحادثة غير صالح.');
  const maxBytes = typeInfo.kind === 'image' ? 10 * 1024 * 1024 : typeInfo.kind === 'video' ? 50 * 1024 * 1024 : purpose === 'chat-media' ? 25 * 1024 * 1024 : 0;
  if (!Number.isSafeInteger(size) || size <= 0 || !maxBytes || size > maxBytes) fail('invalid-argument', 'حجم الملف غير صالح أو يتجاوز الحد المسموح.');
  if (purpose === 'chat-media' && size > 50 * 1024 * 1024) fail('invalid-argument', 'حجم الملف غير صالح أو يتجاوز الحد المسموح.');
  return { purpose, contentType: type, size, extension: typeInfo.extension, mediaKind: typeInfo.kind, maxBytes };
}

function mediaPath(uid: string, purpose: string, mediaId: string, extension: string, collectionName = '', recordId = '', conversationId = ''): Promise<string> {
  return (async () => {
    const user = await safePathSegment(uid);
    if (purpose === 'profile-avatar') return `profiles/${user}/avatars/${mediaId}.${extension}`;
    if (purpose === 'profile-cover') return `profiles/${user}/covers/${mediaId}.${extension}`;
    if (purpose === 'post-media') return `posts/${user}/${mediaId}.${extension}`;
    if (purpose === 'chat-media') return `chat-media/${user}/${await safePathSegment(conversationId || 'local')}/${mediaId}.${extension}`;
    if (purpose === 'group-image') return `group-media/${user}/${await safePathSegment(conversationId || 'local')}/${mediaId}.${extension}`;
    if (purpose === 'admin-asset' && CATALOG_MEDIA_COLLECTIONS.has(collectionName) && safeDocumentId(recordId)) return `admin-assets/${collectionName}/${await safePathSegment(recordId)}/${user}/${mediaId}.${extension}`;
    fail('invalid-argument', 'تعذر إنشاء مسار آمن للملف.');
  })();
}

function safeMediaPath(path: unknown): boolean {
  return typeof path === 'string' && path.length > 0 && path.length <= 700 && !path.startsWith('/')
    && !path.includes('\\') && !path.includes('\0') && !/%2f|%5c/i.test(path)
    && !path.split('/').some(segment => !segment || segment === '.' || segment === '..')
    && /^[A-Za-z0-9_./-]+$/.test(path);
}

async function canReadMedia(media: any, viewer: any): Promise<boolean> {
  if (!media || media.status !== 'complete' || media.bucket !== BUCKET || !safeMediaPath(media.path)) return false;
  if (media.purpose === 'chat-media') {
    if (!viewer?.uid) return false;
    try {
      const access = await getConversationMembership(viewer, String(media.conversation_id || ''));
      return Boolean(access);
    } catch {
      return false;
    }
  }
  if (viewer?.uid && media.owner_uid === viewer.uid) return true;
  if (['admin', 'owner'].includes(viewer?.role)) return true;
  if (['profile-avatar', 'profile-cover'].includes(media.purpose)) {
    const field = media.purpose === 'profile-avatar' ? 'avatar_media_id' : 'cover_media_id';
    const { data, error } = await admin.from('profiles').select('visibility,avatar_media_id,cover_media_id').eq('id', media.owner_uid).maybeSingle();
    if (error || !data || data.visibility === 'private') return false;
    return String(data[field] || '') === media.media_id;
  }
  if (media.purpose === 'post-media' && media.record_type === 'post') {
    const { data, error } = await admin.from('posts').select('media_id,status,visibility').eq('id', media.record_id).maybeSingle();
    return Boolean(!error && data && data.media_id === media.media_id && data.status === 'published' && data.visibility === 'public');
  }
  if (media.purpose === 'admin-asset' && media.record_type === 'catalog' && CATALOG_COLLECTIONS.has(media.collection_name)) {
    if (media.collection_name === 'groups') {
      const { data, error } = await admin.from('groups').select('image_media_id,status,privacy').eq('id', media.record_id).maybeSingle();
      return Boolean(!error && data && data.image_media_id === media.media_id && data.status === 'published' && data.privacy === 'public');
    }
    const { data, error } = await admin.from('catalog_items').select('image_media_id,status').eq('collection_name', media.collection_name).eq('id', media.record_id).maybeSingle();
    return Boolean(!error && data && data.image_media_id === media.media_id && data.status === 'published');
  }
  if (media.purpose === 'group-image' && media.record_type === 'group') {
    const { data, error } = await admin.from('groups').select('image_media_id,status,privacy,owner_uid,created_by_uid').eq('id', media.record_id).maybeSingle();
    if (error || !data || data.image_media_id !== media.media_id) return false;
    if (data.status === 'published' && data.privacy === 'public') return true;
    if (!viewer?.uid) return false;
    if (data.owner_uid === viewer.uid || data.created_by_uid === viewer.uid) return true;
    const { data: member, error: memberError } = await admin.from('group_members').select('user_uid').eq('group_id', media.record_id).eq('user_uid', viewer.uid).maybeSingle();
    return !memberError && Boolean(member);
  }
  return false;
}

async function cleanupDetachedMedia(media: any) {
  if (!media?.path || !safeMediaPath(media.path) || media.bucket !== BUCKET || media.record_type) return;
  const { error: storageError } = await admin.storage.from(BUCKET).remove([media.path]);
  if (storageError && !['NotFound', 'NoSuchKey'].includes(String((storageError as any).error || storageError.name))) throw storageError;
  const { error } = await admin.from('media_objects').update({ status: 'deleted', updated_at: new Date().toISOString() }).eq('media_id', media.media_id).eq('status', 'deleting');
  if (error) throw error;
}

async function deliverWebPush(notifications: any[]) {
  const publicKey = Deno.env.get('WEB_PUSH_PUBLIC_KEY') || '';
  const privateKey = Deno.env.get('WEB_PUSH_PRIVATE_KEY') || '';
  const subject = Deno.env.get('WEB_PUSH_SUBJECT') || '';
  if (!publicKey || !privateKey || !/^(mailto:|https:\/\/)/i.test(subject)) {
    return { configured: false, attempted: 0, sent: 0, failed: 0 };
  }
  let webpush: any;
  try {
    const module = await import('npm:web-push@3.6.7');
    webpush = (module as any).default || module;
    webpush.setVapidDetails(subject, publicKey, privateKey);
  } catch (error) {
    const errorName = (error as { name?: string } | null)?.name;
    console.warn('Web Push sender could not initialize; in-app notifications remain available.', errorName || 'push-init-error');
    return { configured: false, attempted: 0, sent: 0, failed: 0 };
  }

  const notificationByUid = new Map(notifications.map(row => [row.recipient_uid, row]));
  const userUids = [...notificationByUid.keys()];
  const subscriptions: any[] = [];
  try {
    for (let userOffset = 0; userOffset < userUids.length; userOffset += 500) {
      const userBatch = userUids.slice(userOffset, userOffset + 500);
      for (let offset = 0; offset < 10000; offset += 1000) {
        const { data, error } = await admin.from('push_subscriptions').select('id,owner_uid,subscription')
          .eq('enabled', true).in('owner_uid', userBatch).range(offset, offset + 999);
        if (error) throw error;
        subscriptions.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
    }
  } catch (error) {
    const errorCode = (error as { code?: string } | null)?.code;
    console.warn('Web Push subscriptions could not be loaded; in-app notifications remain available.', errorCode || 'push-query-error');
    return { configured: true, attempted: 0, sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;
  for (let offset = 0; offset < subscriptions.length; offset += 20) {
    const batch = subscriptions.slice(offset, offset + 20);
    const results = await Promise.all(batch.map(async row => {
      const notification = notificationByUid.get(row.owner_uid);
      if (!notification || !row.subscription?.endpoint || !row.subscription?.keys?.p256dh || !row.subscription?.keys?.auth) return 'failed';
      try {
        await webpush.sendNotification(row.subscription, JSON.stringify({
          id: notification.id, title: notification.title, body: notification.body, data: notification.data
        }), { TTL: 60, urgency: 'normal' });
        return 'sent';
      } catch (error) {
        const pushError = error as { statusCode?: number; status?: number } | null;
        const status = Number(pushError?.statusCode || pushError?.status || 0);
        if (status === 404 || status === 410) {
          await admin.from('push_subscriptions').update({ enabled: false, updated_at: new Date().toISOString() }).eq('id', row.id);
        }
        return 'failed';
      }
    }));
    sent += results.filter(result => result === 'sent').length;
    failed += results.filter(result => result === 'failed').length;
  }
  return { configured: true, attempted: subscriptions.length, sent, failed };
}

async function groupChatConversationId(groupId: string): Promise<string> {
  return `group-${(await sha256(groupId)).slice(0, 48)}`;
}

async function ensureDirectConversation(actor: any, targetUid: string) {
  if (!safeDocumentId(targetUid) || targetUid === actor.uid) fail('invalid-argument', 'معرّف عضو المحادثة غير صالح.');
  const { data: target, error: targetError } = await admin.from('profiles')
    .select('id').eq('id', targetUid).eq('disabled', false).maybeSingle();
  if (targetError) throw targetError;
  if (!target) fail('not-found', 'الحساب غير موجود أو غير متاح.', 404);

  const participants = [actor.uid, targetUid].sort();
  const directKey = await sha256(participants.join(':'));
  const { data: existing, error: existingError } = await admin.from('chat_conversations')
    .select('id').eq('direct_key', directKey).maybeSingle();
  if (existingError) throw existingError;
  const conversationId = existing?.id || crypto.randomUUID();
  if (!existing) {
    const { error } = await admin.from('chat_conversations').upsert({
      id: conversationId, kind: 'direct', direct_key: directKey, group_id: null,
      title: '', created_by: actor.uid, updated_at: new Date().toISOString()
    }, { onConflict: 'direct_key', ignoreDuplicates: true });
    if (error) throw error;
  }
  const { data: conversation, error: conversationError } = await admin.from('chat_conversations')
    .select('id,kind,group_id').eq('direct_key', directKey).maybeSingle();
  if (conversationError) throw conversationError;
  if (!conversation || conversation.kind !== 'direct') fail('internal', 'تعذر إنشاء المحادثة.', 500);
  const { error: memberError } = await admin.from('chat_members').upsert(
    participants.map(userUid => ({ conversation_id: conversation.id, user_uid: userUid, role: 'member' })),
    { onConflict: 'conversation_id,user_uid', ignoreDuplicates: true }
  );
  if (memberError) throw memberError;
  return { id: conversation.id, kind: 'direct', existing: Boolean(existing) };
}

async function ensureGroupConversation(actor: any, groupId: string) {
  if (!safeDocumentId(groupId)) fail('invalid-argument', 'معرّف المجموعة غير صالح.');
  const { data: group, error: groupError } = await admin.from('groups')
    .select('id,title,status,privacy,owner_uid,created_by_uid').eq('id', groupId).maybeSingle();
  if (groupError) throw groupError;
  if (!group) fail('not-found', 'لم يتم العثور على المجموعة.', 404);
  if (group.status !== 'published') fail('failed-precondition', 'هذه المجموعة غير متاحة للمحادثة.', 409);

  const actorIsOwner = group.owner_uid === actor.uid || group.created_by_uid === actor.uid;
  let { data: actorMembership, error: actorMembershipError } = await admin.from('group_members')
    .select('user_uid,role').eq('group_id', groupId).eq('user_uid', actor.uid).maybeSingle();
  if (actorMembershipError) throw actorMembershipError;
  if (!actorMembership && actorIsOwner) {
    const { error } = await admin.rpc('join_public_group', { p_user_uid: actor.uid, p_group_id: groupId });
    if (error) throw error;
    ({ data: actorMembership, error: actorMembershipError } = await admin.from('group_members')
      .select('user_uid,role').eq('group_id', groupId).eq('user_uid', actor.uid).maybeSingle());
    if (actorMembershipError) throw actorMembershipError;
  }
  if (!actorMembership) fail('permission-denied', 'انضم إلى المجموعة قبل فتح محادثتها.', 403);

  const memberRows: any[] = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const { data, error } = await admin.from('group_members').select('user_uid,role')
      .eq('group_id', groupId).order('joined_at', { ascending: true }).order('user_uid', { ascending: true })
      .range(offset, offset + 999);
    if (error) throw error;
    memberRows.push(...(data || []));
    if (!data || data.length < 1000) break;
    if (offset === 9000) fail('resource-exhausted', 'تجاوز عدد أعضاء المجموعة حد المزامنة.', 409);
  }

  const conversationId = await groupChatConversationId(groupId);
  const now = new Date().toISOString();
  const { error: conversationError } = await admin.from('chat_conversations').upsert({
    id: conversationId, kind: 'group', direct_key: null, group_id: groupId,
    title: String(group.title || '').slice(0, 150), created_by: group.owner_uid || group.created_by_uid || actor.uid,
    updated_at: now
  }, { onConflict: 'id' });
  if (conversationError) throw conversationError;

  const memberUids = [...new Set(memberRows.map((member: any) => String(member.user_uid || '')).filter(Boolean))];
  const activeProfiles: string[] = [];
  for (let offset = 0; offset < memberUids.length; offset += 500) {
    const batch = memberUids.slice(offset, offset + 500);
    const { data, error } = await admin.from('profiles').select('id').in('id', batch).eq('disabled', false);
    if (error) throw error;
    activeProfiles.push(...(data || []).map((profile: any) => String(profile.id)));
  }
  const activeSet = new Set(activeProfiles);
  const chatMemberRows = memberRows
    .filter((member: any) => activeSet.has(String(member.user_uid)))
    .map((member: any) => ({
      conversation_id: conversationId,
      user_uid: String(member.user_uid),
      role: ['member', 'moderator', 'admin', 'owner'].includes(member.role) ? member.role : 'member'
    }));
  const { error: upsertError } = await admin.from('chat_members').upsert(chatMemberRows, {
    onConflict: 'conversation_id,user_uid'
  });
  if (upsertError) throw upsertError;

  const desiredMemberUids = new Set(chatMemberRows.map((member: any) => member.user_uid));
  const existingChatMemberUids: string[] = [];
  for (let offset = 0; offset < 10000; offset += 1000) {
    const { data, error } = await admin.from('chat_members').select('user_uid')
      .eq('conversation_id', conversationId).order('user_uid', { ascending: true }).range(offset, offset + 999);
    if (error) throw error;
    existingChatMemberUids.push(...(data || []).map((member: any) => String(member.user_uid || '')));
    if (!data || data.length < 1000) break;
    if (offset === 9000) fail('resource-exhausted', 'تجاوز عدد أعضاء المحادثة حد المزامنة.', 409);
  }
  const staleMemberUids = existingChatMemberUids.filter(uid => uid && !desiredMemberUids.has(uid));
  for (let offset = 0; offset < staleMemberUids.length; offset += 500) {
    const { error } = await admin.from('chat_members').delete().eq('conversation_id', conversationId)
      .in('user_uid', staleMemberUids.slice(offset, offset + 500));
    if (error) throw error;
  }
  return { id: conversationId, kind: 'group', groupId, existing: false };
}

async function getConversationMembership(actor: any, conversationId: string) {
  const { data: conversation, error: conversationError } = await admin.from('chat_conversations')
    .select('id,kind,group_id').eq('id', conversationId).maybeSingle();
  if (conversationError) throw conversationError;
  if (!conversation) fail('not-found', 'لم يتم العثور على المحادثة.', 404);

  if (conversation.kind === 'group') {
    const groupId = String(conversation.group_id || '');
    if (!groupId || await groupChatConversationId(groupId) !== conversationId) {
      fail('not-found', 'لم يتم العثور على محادثة المجموعة.', 404);
    }
    const { data: group, error: groupError } = await admin.from('groups')
      .select('id,status,owner_uid,created_by_uid,staff_only').eq('id', groupId).maybeSingle();
    if (groupError) throw groupError;
    if (!group || group.status !== 'published') fail('failed-precondition', 'هذه المجموعة غير متاحة للمحادثة.', 409);

    let { data: groupMember, error: groupMemberError } = await admin.from('group_members')
      .select('user_uid,role').eq('group_id', groupId).eq('user_uid', actor.uid).maybeSingle();
    if (groupMemberError) throw groupMemberError;
    if (!groupMember && (group.owner_uid === actor.uid || group.created_by_uid === actor.uid)) {
      const { error } = await admin.rpc('join_public_group', { p_user_uid: actor.uid, p_group_id: groupId });
      if (error) throw error;
      ({ data: groupMember, error: groupMemberError } = await admin.from('group_members')
        .select('user_uid,role').eq('group_id', groupId).eq('user_uid', actor.uid).maybeSingle());
      if (groupMemberError) throw groupMemberError;
    }
    if (!groupMember) {
      const { error } = await admin.from('chat_members').delete()
        .eq('conversation_id', conversationId).eq('user_uid', actor.uid);
      if (error) throw error;
      fail('permission-denied', 'لا تملك صلاحية الوصول إلى هذه المجموعة.', 403);
    }

    const role = ['member', 'moderator', 'admin', 'owner'].includes(groupMember.role)
      ? groupMember.role : 'member';
    const { data: chatMember, error: chatMemberError } = await admin.from('chat_members')
      .select('role').eq('conversation_id', conversationId).eq('user_uid', actor.uid).maybeSingle();
    if (chatMemberError) throw chatMemberError;
    if (!chatMember || chatMember.role !== role) {
      const { error } = await admin.from('chat_members').upsert({
        conversation_id: conversationId, user_uid: actor.uid, role
      }, { onConflict: 'conversation_id,user_uid' });
      if (error) throw error;
    }
    return { conversation, group, member: { role } };
  }

  const { data: member, error: memberError } = await admin.from('chat_members')
    .select('role,blocked').eq('conversation_id', conversationId).eq('user_uid', actor.uid).maybeSingle();
  if (memberError) throw memberError;
  if (!member) fail('permission-denied', 'لا تملك صلاحية الوصول إلى هذه المحادثة.', 403);
  return { conversation, group: null, member };
}

function validationError(error: any): ApiError {
  if (error instanceof ApiError) return error;
  const message = String(error?.message || 'تعذر إتمام العملية. حاول مجددًا.');
  if (/JWT|invalid token|unauthorized/i.test(message)) return new ApiError('unauthenticated', 'انتهت جلسة الدخول؛ سجّل الدخول مجددًا.', 401);
  if (/owner_only|designated_google_owner_required|permission|42501/i.test(message)) return new ApiError('permission-denied', 'لا تملك صلاحية تنفيذ هذه العملية.', 403);
  if (/not_found|P0002|no rows/i.test(message)) return new ApiError('not-found', 'لم يتم العثور على السجل المطلوب.', 404);
  if (/insufficient_wallet_balance/i.test(message)) return new ApiError('failed-precondition', 'رصيدك لا يكفي لإتمام العملية.', 409);
  if (/wallet_balance_limit/i.test(message)) return new ApiError('failed-precondition', 'ستتجاوز العملية الحد الأعلى لرصيد المحفظة.', 409);
  if (/grant_request_conflict|23505/i.test(message)) return new ApiError('already-exists', 'استُخدم معرّف الطلب لعملية مختلفة.', 409);
  if (/invalid|22023/i.test(message)) return new ApiError('invalid-argument', 'تحقق من البيانات المدخلة ثم أعد المحاولة.', 400);
  if (error?.code === '23514') return new ApiError('failed-precondition', 'تعذر تنفيذ العملية بسبب قيود بيانات الحساب.', 409);
  return new ApiError('internal', 'تعذر إتمام العملية الآن. حاول مجددًا.', 500);
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers });
}

async function handle(action: string, payload: any, user: any): Promise<any> {
  if (!action || typeof action !== 'string') fail('invalid-argument', 'لم يتم تحديد العملية المطلوبة.');
  if (action === 'ensureUserProfile' || action === 'getCurrentUserRole') {
    if (!user) fail('unauthenticated', 'تسجيل الدخول مطلوب.', 401);
    const profile = await ensureProfile(user);
    if (profile.disabled) fail('permission-denied', 'تم تعطيل هذا الحساب.', 403);
    if (action === 'getCurrentUserRole') return { role: profile.role || 'member', uid: profile.uid };
    return profile;
  }
  if (action === 'claimProjectOwner') {
    const { uid, profile, user: currentUser } = await requireUid(user);
    const verified = isVerifiedGoogleUser(currentUser) && String(currentUser.email || '').trim().toLowerCase() === OWNER_EMAIL;
    const { data, error } = await admin.rpc('claim_project_owner', { p_user_uid: uid, p_verified_google: verified });
    if (error) throw error;
    return data;
  }
  if (action === 'ensureUserProfile') return await ensureProfile(user);

  if (action === 'getPublicAppConfig') {
    await requireUid(user);
    const { data, error } = await admin.from('system_settings').select('value').eq('key', 'app_config').maybeSingle();
    if (error) throw error;
    const value = data?.value && typeof data.value === 'object' ? data.value : {};
    const announcementUrl = typeof value.announcementUrl === 'string' && /^https:\/\//i.test(value.announcementUrl) ? value.announcementUrl.slice(0, 2048) : '';
    return { announcement: typeof value.announcement === 'string' ? value.announcement.slice(0, 500) : '', announcementUrl };
  }

  if (action === 'getWallet') {
    const actor = await getActor(user);
    const isDesignatedOwner = String(user.email || '').trim().toLowerCase() === OWNER_EMAIL && isVerifiedGoogleUser(user);
    const { data, error } = await admin.rpc('get_or_create_wallet', { p_user_uid: actor.uid, p_initial_grant: isDesignatedOwner });
    if (error) throw error;
    const { data: purchases, error: purchaseError } = await admin.from('store_purchases').select('item_id').eq('wallet_uid', actor.uid).limit(500);
    if (purchaseError) throw purchaseError;
    return { ...data, purchasedItemIds: (purchases || []).map((row: any) => row.item_id) };
  }
  if (action === 'getAdminWallet') {
    const actor = await getActor(user, ['owner']);
    if (!isOwner(actor)) fail('permission-denied', 'عرض محافظ المستخدمين متاح لمالك المشروع فقط.', 403);
    const uid = cleanString(payload.uid, 'uid', 128, true)!;
    if (uid.includes('/')) fail('invalid-argument', 'معرّف المستخدم غير صالح.');
    const { data: profile, error: profileError } = await admin.from('profiles')
      .select('id,email,display_name,role').eq('id', uid).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) fail('not-found', 'لم يتم العثور على حساب المستخدم.', 404);
    const [walletResult, transactionResult] = await Promise.all([
      admin.from('wallets').select('balance,updated_at').eq('user_uid', uid).maybeSingle(),
      admin.from('wallet_transactions')
        .select('id,type,amount,balance_before,balance_after,reason,created_by_role,created_at')
        .eq('wallet_uid', uid).order('created_at', { ascending: false }).limit(25)
    ]);
    if (walletResult.error) throw walletResult.error;
    if (transactionResult.error) throw transactionResult.error;
    return {
      uid: profile.id, email: profile.email || '', displayName: profile.display_name || '', role: validRole(profile.role),
      wallet: walletResult.data ? { balance: Number(walletResult.data.balance) || 0, updatedAt: walletResult.data.updated_at } : null,
      transactions: (transactionResult.data || []).map((row: any) => ({
        id: row.id, type: row.type, amount: Number(row.amount) || 0,
        balanceBefore: Number(row.balance_before) || 0, balanceAfter: Number(row.balance_after) || 0,
        reason: row.reason || '', actorRole: row.created_by_role || '', createdAt: row.created_at
      }))
    };
  }
  if (action === 'grantWalletCoins') {
    const actor = await getActor(user, ['owner']);
    if (!isOwner(actor)) fail('permission-denied', 'منح العملات متاح لمالك المشروع فقط.', 403);
    const uid = cleanString(payload.uid, 'uid', 128, true)!;
    const amount = payload.amount;
    const reason = cleanString(payload.reason, 'reason', 200, true)!;
    const requestId = cleanString(payload.requestId, 'requestId', 36, true)!;
    if (uid.includes('/') || !Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000 || reason.length < 5 || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) fail('invalid-argument', 'بيانات منحة العملات غير صالحة.');
    const { data, error } = await admin.rpc('grant_wallet_coins', { p_actor_uid: actor.uid, p_target_uid: uid, p_amount: amount, p_reason: reason, p_request_id: requestId });
    if (error) throw error;
    return data;
  }
  if (action === 'purchaseStoreItem') {
    const actor = await getActor(user);
    const itemId = cleanString(payload.itemId, 'itemId', 1500, true)!;
    if (!safeDocumentId(itemId)) fail('invalid-argument', 'معرّف العنصر غير صالح.');
    const { data, error } = await admin.rpc('purchase_store_item', { p_user_uid: actor.uid, p_item_id: itemId });
    if (error) throw error;
    return data;
  }
  if (action === 'createPaidGroup') {
    const actor = await getActor(user);
    const name = cleanString(payload.name, 'name', 50, true)!;
    const description = cleanString(payload.description ?? '', 'description', 1000) || '';
    const requestId = cleanString(payload.requestId, 'requestId', 36, true)!;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) fail('invalid-argument', 'معرّف طلب إنشاء المجموعة غير صالح.');
    const { data, error } = await admin.rpc('create_paid_group', { p_user_uid: actor.uid, p_name: name, p_description: description, p_request_id: requestId });
    if (error) throw error;
    let chat = null;
    if (data?.group?.id) {
      try { chat = await ensureGroupConversation(actor, String(data.group.id)); }
      catch (chatError: any) {
        console.warn('Group was created but its chat could not be initialized.', chatError?.code || 'group-chat-init-error');
      }
    }
    return { ...data, conversationId: chat?.id || '', chatReady: Boolean(chat?.id) };
  }

  if (action === 'getMediaDownloadUrls') {
    if (!Array.isArray(payload.mediaIds) || payload.mediaIds.length > 100) fail('invalid-argument', 'قائمة الملفات المطلوبة غير صالحة.');
    const viewer = user ? await getActor(user).catch(() => null) : { uid: '', role: 'guest' };
    const mediaIds: string[] = [...new Set<string>(payload.mediaIds
      .map((value: unknown) => String(value || '').trim())
      .filter((value: string) => Boolean(value)))];
    if (mediaIds.some((id: string) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) fail('invalid-argument', 'تتضمن القائمة معرّف ملف غير صالح.');
    const urls: Record<string, any> = {};
    for (const id of mediaIds) {
      const media = await getMedia(id);
      if (!media || !await canReadMedia(media, viewer)) continue;
      const download = payload.download === true || media.media_kind === 'file';
      const options = download ? { download: media.file_name || true } : undefined;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(media.path, 3600, options as any);
      if (!error && data?.signedUrl) urls[id] = {
        url: data.signedUrl, expiresAt: Date.now() + 3600 * 1000,
        mediaKind: media.media_kind, fileName: media.file_name || ''
      };
    }
    return { urls };
  }

  if (action === 'createMediaUpload') {
    const actor = await getActor(user);
    const purpose = String(payload.purpose || '');
    const collectionName = String(payload.collectionName || '');
    const recordId = String(payload.recordId || '');
    const conversationId = String(payload.conversationId || '');
    let conversationKind = 'local';
    const validated = mediaPolicy(payload, actor);
    if (purpose === 'chat-media') {
      if (!safeDocumentId(conversationId)) fail('invalid-argument', 'معرّف المحادثة مطلوب وغير صالح.');
      const access = await getConversationMembership(actor, conversationId);
      conversationKind = access.conversation.kind;
    }
    if (purpose === 'group-image') {
      const { data: group } = await admin.from('groups').select('owner_uid,created_by_uid').eq('id', conversationId).maybeSingle();
      if (!group || (group.owner_uid !== actor.uid && group.created_by_uid !== actor.uid && !['admin', 'owner'].includes(actor.role))) fail('permission-denied', 'تعيين أيقونة المجموعة متاح لمالك المجموعة أو مدير التطبيق.', 403);
    }
    const mediaId = crypto.randomUUID();
    const path = await mediaPath(actor.uid, purpose, mediaId, validated.extension, collectionName, recordId, conversationId);
    const fileName = typeof payload.fileName === 'string' ? payload.fileName.replace(/[^\p{L}\p{N}_. -]/gu, '_').trim().slice(-120) : '';
    const canonicalUrl = `https://${PROJECT_REF}.supabase.co/storage/v1/object/authenticated/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
    const { error: insertError } = await admin.from('media_objects').insert({
      media_id: mediaId, owner_uid: actor.uid, purpose, bucket: BUCKET, path, canonical_url: canonicalUrl,
      content_type: validated.contentType, media_kind: validated.mediaKind, size_bytes: validated.size,
      max_bytes: validated.maxBytes, file_name: fileName,
      collection_name: purpose === 'admin-asset' ? collectionName : '',
      record_id: purpose === 'admin-asset' ? recordId : '',
      conversation_id: ['chat-media', 'group-image'].includes(purpose) ? conversationId : '',
      conversation_kind: purpose === 'chat-media' ? conversationKind : '', status: 'pending',
      expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString()
    });
    if (insertError) throw insertError;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
    if (error || !data?.token) {
      await admin.from('media_objects').update({ status: 'failed' }).eq('media_id', mediaId);
      throw error || new Error('Could not create signed upload token.');
    }
    return { mediaId, bucket: BUCKET, path, canonicalUrl, purpose, contentType: validated.contentType, size: validated.size, mediaKind: validated.mediaKind, fileName, token: data.token };
  }

  if (action === 'completeMediaUpload') {
    const actor = await getActor(user);
    const mediaId = cleanString(payload.mediaId, 'mediaId', 64, true)!;
    const media = await getMedia(mediaId);
    if (!media) fail('not-found', 'لم يتم العثور على طلب رفع الملف.', 404);
    if (media.owner_uid !== actor.uid) fail('permission-denied', 'لا تملك صلاحية إكمال هذا الرفع.', 403);
    if (media.status === 'complete') return await mediaSummary(media);
    if (media.status !== 'pending' || !safeMediaPath(media.path) || media.bucket !== BUCKET) fail('failed-precondition', 'حالة رفع الملف غير صالحة.', 409);
    if (media.expires_at && new Date(media.expires_at).getTime() < Date.now()) {
      await admin.from('media_objects').update({ status: 'expired', updated_at: new Date().toISOString() }).eq('media_id', mediaId);
      fail('deadline-exceeded', 'انتهت صلاحية طلب رفع الملف؛ ابدأ الرفع من جديد.', 409);
    }
    const { data: info, error } = await admin.storage.from(BUCKET).info(media.path);
    if (error || !info) fail('failed-precondition', 'لم يظهر الملف في Supabase Storage بعد الرفع.', 409);
    const actualSize = Number(info.size);
    const actualContentType = String(info.contentType || '').split(';', 1)[0].trim().toLowerCase();
    if (!Number.isSafeInteger(actualSize) || actualSize <= 0 || actualSize > Number(media.max_bytes) || actualSize !== Number(media.size_bytes) || actualContentType !== media.content_type) {
      await admin.storage.from(BUCKET).remove([media.path]);
      await admin.from('media_objects').update({ status: 'rejected', updated_at: new Date().toISOString() }).eq('media_id', mediaId);
      fail('invalid-argument', 'حجم الملف أو نوعه الفعلي لا يطابق بيانات الرفع المصرح بها.');
    }
    const { data: updated, error: updateError } = await admin.from('media_objects').update({
      size_bytes: actualSize, content_type: actualContentType, status: 'complete', completed_at: new Date().toISOString(), updated_at: new Date().toISOString()
    }).eq('media_id', mediaId).select('*').single();
    if (updateError) throw updateError;
    return await mediaSummary(updated);
  }

  if (action === 'deleteMediaObject') {
    const actor = await getActor(user);
    const mediaId = cleanString(payload.mediaId, 'mediaId', 64, true)!;
    const media = await getMedia(mediaId);
    if (!media) return { mediaId, deleted: true };
    if (media.owner_uid !== actor.uid && !['admin', 'owner'].includes(actor.role)) fail('permission-denied', 'لا تملك صلاحية حذف هذا الملف.', 403);
    if (media.record_type) fail('failed-precondition', 'أزل مرجع الملف من بياناته أولًا قبل حذفه.', 409);
    if (media.status === 'deleted') return { mediaId, deleted: true };
    if (!safeMediaPath(media.path) || media.bucket !== BUCKET) fail('failed-precondition', 'مسار الملف المسجل غير صالح.', 409);
    const { error: markError } = await admin.from('media_objects').update({ status: 'deleting', updated_at: new Date().toISOString() }).eq('media_id', mediaId);
    if (markError) throw markError;
    const { error } = await admin.storage.from(BUCKET).remove([media.path]);
    if (error && !['NotFound', 'NoSuchKey'].includes(String((error as any).error || error.name))) throw error;
    const { error: updateError } = await admin.from('media_objects').update({ status: 'deleted', updated_at: new Date().toISOString() }).eq('media_id', mediaId);
    if (updateError) throw updateError;
    return { mediaId, deleted: true };
  }

  if (action === 'setGroupImage') {
    const actor = await getActor(user);
    const groupId = cleanString(payload.groupId, 'groupId', 1500, true)!;
    const mediaId = cleanString(payload.mediaId, 'mediaId', 64, true)!;
    if (!safeDocumentId(groupId)) fail('invalid-argument', 'معرّف المجموعة غير صالح.');
    const [{ data: group, error: groupError }, { data: media, error: mediaError }] = await Promise.all([
      admin.from('groups').select('*').eq('id', groupId).maybeSingle(), getMedia(mediaId).then(data => ({ data, error: null }))
    ]);
    if (groupError) throw groupError;
    if (mediaError) throw mediaError;
    if (!group) fail('not-found', 'لم يتم العثور على المجموعة.', 404);
    if (group.owner_uid !== actor.uid && group.created_by_uid !== actor.uid && !['admin', 'owner'].includes(actor.role)) fail('permission-denied', 'تغيير أيقونة المجموعة متاح لمالكها أو مدير التطبيق.', 403);
    if (!media || media.owner_uid !== actor.uid || media.status !== 'complete' || media.purpose !== 'group-image' || media.conversation_id !== groupId || media.bucket !== BUCKET || media.media_kind !== 'image' || !safeMediaPath(media.path)) fail('permission-denied', 'لا تملك صلاحية ربط هذه الصورة بالمجموعة.', 403);
    if (media.record_type && !(media.record_type === 'group' && media.record_id === groupId)) fail('failed-precondition', 'هذه الصورة مرتبطة بسجل آخر ولا يمكن إعادة استخدامها.', 409);
    const oldMediaId = group.image_media_id;
    const { error } = await admin.from('groups').update({ image_media_id: mediaId, image_url: media.canonical_url, updated_by: actor.uid, updated_at: new Date().toISOString() }).eq('id', groupId);
    if (error) throw error;
    const { error: mediaUpdateError } = await admin.from('media_objects').update({ record_type: 'group', record_id: groupId, record_field: 'image_media_id', updated_at: new Date().toISOString() }).eq('media_id', mediaId);
    if (mediaUpdateError) throw mediaUpdateError;
    if (oldMediaId && oldMediaId !== mediaId) {
      const oldMedia = await getMedia(oldMediaId);
      if (oldMedia?.record_type === 'group' && oldMedia.record_id === groupId) {
        await admin.from('media_objects').update({ record_type: '', record_id: '', record_field: '', status: 'deleting', updated_at: new Date().toISOString() }).eq('media_id', oldMediaId);
        await cleanupDetachedMedia({ ...oldMedia, status: 'deleting', record_type: '' }).catch(() => {});
      }
    }
    return { groupId, imageMediaId: mediaId };
  }

  if (action === 'updateUserProfile') {
    const actor = await getActor(user);
    const displayName = cleanString(payload.displayName, 'displayName', 60, true)!;
    const bio = cleanString(payload.bio || '', 'bio', 180) || '';
    const visibility = payload.visibility;
    const coverMediaId = Object.hasOwn(payload, 'coverMediaId') ? String(payload.coverMediaId || '') : undefined;
    const avatarMediaId = Object.hasOwn(payload, 'avatarMediaId') ? String(payload.avatarMediaId || '') : undefined;
    if (visibility !== undefined && !['public', 'private'].includes(visibility)) fail('invalid-argument', 'خصوصية الملف الشخصي غير صالحة.');
    if (payload.coverURL) fail('invalid-argument', 'استخدم معرّف صورة Supabase بدل رابط التخزين القديم.');
    const oldProfile = actor.profile;
    const changes: any = { display_name: displayName, bio, updated_at: new Date().toISOString() };
    if (visibility !== undefined) changes.visibility = visibility;
    for (const [id, purpose, column] of [[avatarMediaId, 'profile-avatar', 'avatar_media_id'], [coverMediaId, 'profile-cover', 'cover_media_id']] as any) {
      if (id === undefined) continue;
      if (id) {
        const media = await getMedia(id);
        if (!media || media.owner_uid !== actor.uid || media.status !== 'complete' || media.purpose !== purpose || media.bucket !== BUCKET || !safeMediaPath(media.path)) fail('permission-denied', 'لا تملك صلاحية ربط هذا الملف بالملف الشخصي.', 403);
        changes[column] = id;
        if (column === 'cover_media_id') changes.cover_url = media.canonical_url;
      } else {
        changes[column] = null;
        if (column === 'cover_media_id') changes.cover_url = '';
      }
    }
    const { data: saved, error } = await admin.from('profiles').update(changes).eq('id', actor.uid).select('*').single();
    if (error) throw error;
    const metadata = { ...(user.user_metadata || {}), full_name: displayName };
    const { error: authError } = await admin.auth.admin.updateUserById(user.id, { user_metadata: metadata });
    if (authError) throw authError;
    for (const [id, column] of [[avatarMediaId, 'avatar_media_id'], [coverMediaId, 'cover_media_id']] as any) {
      if (!id || id === undefined) continue;
      await admin.from('media_objects').update({ record_type: 'profile', record_id: actor.uid, record_field: column, updated_at: new Date().toISOString() }).eq('media_id', id);
    }
    const oldIds = [oldProfile.avatarMediaId, oldProfile.coverMediaId];
    const nextIds = [saved.avatar_media_id, saved.cover_media_id];
    for (let index = 0; index < oldIds.length; index++) {
      if (oldIds[index] && oldIds[index] !== nextIds[index]) {
        const oldMedia = await getMedia(oldIds[index]);
        if (oldMedia?.owner_uid === actor.uid && oldMedia.record_type === 'profile' && oldMedia.record_id === actor.uid) {
          await admin.from('media_objects').update({ record_type: '', record_id: '', record_field: '', status: 'deleting', updated_at: new Date().toISOString() }).eq('media_id', oldIds[index]);
          await cleanupDetachedMedia({ ...oldMedia, status: 'deleting', record_type: '' }).catch(() => {});
        }
      }
    }
    return { uid: saved.id, displayName: saved.display_name, bio: saved.bio, visibility: saved.visibility, avatarMediaId: saved.avatar_media_id || '', coverMediaId: saved.cover_media_id || '', coverURL: saved.cover_url || '' };
  }

  if (action === 'createPost') {
    const actor = await getActor(user);
    const text = cleanString(payload.text, 'text', 12000, true)!;
    const mentionIds: string[] = Array.isArray(payload.mentions)
      ? [...new Set<string>(payload.mentions.map((id: unknown) => String(id || '').trim()))]
      : [];
    if (mentionIds.length > 10 || mentionIds.some((id: string) => !id || id.includes('/'))) fail('invalid-argument', 'قائمة الإشارات غير صالحة.');
    const { data: mentionRows, error: mentionError } = mentionIds.length
      ? await admin.from('public_profiles').select('id,display_name,photo_url,visibility').in('id', mentionIds)
      : { data: [], error: null };
    if (mentionError) throw mentionError;
    if ((mentionRows || []).length !== mentionIds.length) fail('permission-denied', 'لا يمكن ذكر ملف شخصي غير متاح للعامة.', 403);
    const mentions = mentionIds.map((id: string) => {
      const profile = (mentionRows || []).find((row: any) => row.id === id);
      const name = String(profile?.display_name || 'عضو انميسا').trim().slice(0, 60);
      if (!text.includes(`@${name}`)) fail('invalid-argument', 'يجب أن يظهر اسم كل شخص مذكور في نص المنشور.');
      return { uid: id, name };
    });
    const rawLinks = Array.isArray(payload.links) ? payload.links : [];
    if (rawLinks.length > 5) fail('invalid-argument', 'يمكن إضافة ما يصل إلى 5 روابط داخلية للمنشور.');
    const links = [];
    for (const link of rawLinks) {
      if (!link || !['profile', 'post', 'group'].includes(link.type) || !safeDocumentId(String(link.id || ''))) fail('invalid-argument', 'أحد روابط المنشور غير صالح.');
      let target: any = null;
      if (link.type === 'profile') {
        const { data, error } = await admin.from('public_profiles').select('id,display_name,photo_url,visibility').eq('id', link.id).maybeSingle();
        if (error) throw error;
        target = data ? { ...data, title: data.display_name, image: data.photo_url } : null;
      } else if (link.type === 'post') {
        const { data, error } = await admin.from('posts').select('id,text,status,visibility').eq('id', link.id).maybeSingle();
        if (error) throw error;
        target = data;
      } else {
        const { data, error } = await admin.from('groups').select('id,title,description,status,privacy,image_url').eq('id', link.id).maybeSingle();
        if (error) throw error;
        target = data;
      }
      if (!target) fail('not-found', 'لم يتم العثور على أحد الروابط المضافة.', 404);
      if ((link.type === 'post' && (target.status !== 'published' || target.visibility !== 'public')) || (link.type === 'group' && (target.status !== 'published' || target.privacy !== 'public'))) fail('permission-denied', 'لا يمكن مشاركة رابط خاص أو غير منشور.', 403);
      links.push({ type: link.type, id: link.id, title: String(target.title || target.text || 'عنصر').trim().slice(0, 120), subtitle: link.type === 'profile' ? 'ملف شخصي' : link.type === 'post' ? 'منشور عام' : String(target.description || 'مجموعة عامة').slice(0, 160), imageUrl: String(target.image || target.image_url || '').slice(0, 2048) });
    }
    const mediaId = payload.mediaId ? cleanString(payload.mediaId, 'mediaId', 64, true)! : '';
    let media: any = null;
    if (mediaId) {
      media = await getMedia(mediaId);
      if (!media || media.owner_uid !== actor.uid || media.status !== 'complete' || media.purpose !== 'post-media' || media.record_type || media.bucket !== BUCKET || !safeMediaPath(media.path)) fail('permission-denied', 'لا تملك صلاحية إرفاق هذا الملف بالمنشور.', 403);
    }
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const row = { id, owner_uid: actor.uid, text, mentions, links, visibility: 'public', status: 'published', media_id: media?.media_id || null, media_path: media?.path || '', media_url: media?.canonical_url || '', media_kind: media?.media_kind || null, created_at: createdAt, updated_at: createdAt };
    const { error } = await admin.from('posts').insert(row);
    if (error) throw error;
    if (media) await admin.from('media_objects').update({ record_type: 'post', record_id: id, record_field: 'media_id', updated_at: createdAt }).eq('media_id', mediaId);
    const displayName = String(actor.profile.displayName || profileName(user) || String(user.email || '').split('@')[0] || 'عضو انميسا');
    return { ...postRow({ ...row, post_data: {} }), name: displayName, handle: '', avatar: actor.profile.photoURL || profilePhoto(user), likes: 0, comments: 0, time: 'الآن', cloud: true };
  }

  if (action === 'addComment') {
    const actor = await getActor(user);
    const postId = cleanString(payload.postId, 'postId', 1500, true)!;
    const text = cleanString(payload.text, 'text', 4000, true)!;
    if (!safeDocumentId(postId)) fail('invalid-argument', 'معرّف المنشور غير صالح.');
    const { data, error } = await admin.rpc('add_post_comment', { p_user_uid: actor.uid, p_post_id: postId, p_text: text });
    if (error) throw error;
    return data;
  }
  if (action === 'togglePostLike') {
    const actor = await getActor(user);
    const postId = cleanString(payload.postId, 'postId', 1500, true)!;
    if (!safeDocumentId(postId)) fail('invalid-argument', 'معرّف المنشور غير صالح.');
    const { data, error } = await admin.rpc('toggle_post_like', { p_user_uid: actor.uid, p_post_id: postId });
    if (error) throw error;
    return data;
  }
  if (action === 'toggleFollow') {
    const actor = await getActor(user);
    const targetUid = cleanString(payload.targetUid, 'targetUid', 128, true)!;
    if (targetUid === actor.uid || targetUid.includes('/')) fail('invalid-argument', 'الحساب المستهدف غير صالح.');
    const { data, error } = await admin.rpc('toggle_follow', { p_follower_uid: actor.uid, p_following_uid: targetUid });
    if (error) throw error;
    return data;
  }
  if (action === 'getFollowCounts') {
    const profileId = cleanString(payload.targetUid, 'targetUid', 128, true)!;
    const { data: target, error: profileError } = await admin.from('profiles').select('id,visibility').eq('id', profileId).maybeSingle();
    if (profileError) throw profileError;
    if (!target) fail('not-found', 'لم يتم العثور على الملف الشخصي.', 404);
    const viewer = user ? await requireUid(user) : null;
    if (target.visibility === 'private' && viewer?.uid !== profileId) fail('not-found', 'الملف الشخصي غير متاح للعامة.', 404);
    if (viewer) {
      const actor = await getActor(user);
      if (!actor) fail('permission-denied', 'الحساب غير متاح.', 403);
    }
    const [followers, following] = await Promise.all([
      admin.from('follows').select('id', { count: 'exact', head: true }).eq('following_uid', profileId),
      admin.from('follows').select('id', { count: 'exact', head: true }).eq('follower_uid', profileId)
    ]);
    if (followers.error) throw followers.error;
    if (following.error) throw following.error;
    return { targetUid: profileId, followers: followers.count || 0, following: following.count || 0 };
  }
  if (action === 'getFollowList') {
    const targetUid = cleanString(payload.targetUid, 'targetUid', 128, true)!;
    const kind = payload.kind;
    if (!['followers', 'following'].includes(kind)) fail('invalid-argument', 'نوع قائمة المتابعة غير صالح.');
    const { data: target, error: profileError } = await admin.from('profiles').select('id,visibility').eq('id', targetUid).maybeSingle();
    if (profileError) throw profileError;
    if (!target) fail('not-found', 'لم يتم العثور على الملف الشخصي.', 404);
    const viewer = user ? await requireUid(user) : null;
    if (target.visibility === 'private' && viewer?.uid !== targetUid) fail('not-found', 'الملف الشخصي غير متاح للعامة.', 404);
    const field = kind === 'followers' ? 'following_uid' : 'follower_uid';
    const memberField = kind === 'followers' ? 'follower_uid' : 'following_uid';
    const { data: rows, error } = await admin.from('follows').select('follower_uid,following_uid').eq(field, targetUid).limit(500);
    if (error) throw error;
    const ids = [...new Set((rows || []).map((row: any) => row[memberField]).filter((id: string) => id && id !== targetUid))];
    const { data: profiles, error: peopleError } = ids.length
      ? await admin.from('profiles').select('id,display_name,photo_url,avatar_media_id,visibility').in('id', ids)
      : { data: [], error: null };
    if (peopleError) throw peopleError;
    const byId = new Map((profiles || []).map((profile: any) => [profile.id, profile]));
    const ownsTarget = viewer?.uid === targetUid;
    const people = ids.flatMap(id => {
      const profile = byId.get(id) as any;
      if (!profile) return ownsTarget ? [{ name: 'عضو انميسا', photoURL: '', avatarMediaId: '' }] : [];
      if (profile.visibility === 'private') return ownsTarget ? [{ name: 'حساب خاص', photoURL: '', avatarMediaId: '' }] : [];
      return [{
        name: String(profile.display_name || 'عضو انميسا').trim().slice(0, 60),
        photoURL: String(profile.photo_url || '').slice(0, 2048),
        avatarMediaId: String(profile.avatar_media_id || '')
      }];
    });
    return { targetUid, kind, people };
  }

  if (action === 'createReport') {
    const actor = await getActor(user);
    const targetType = payload.targetType;
    const targetId = cleanString(payload.targetId, 'targetId', 1500, true)!;
    const reason = cleanString(payload.reason, 'reason', 120, true)!;
    const details = cleanString(payload.details || '', 'details', 1200) || '';
    if (!['post', 'comment', 'user', 'group'].includes(targetType) || !safeDocumentId(targetId)) fail('invalid-argument', 'البلاغ غير صالح.');
    const tables: Record<string, string> = { post: 'posts', comment: 'comments', user: 'profiles', group: 'groups' };
    const { data: target, error: targetError } = await admin.from(tables[targetType]).select('id').eq('id', targetId).maybeSingle();
    if (targetError) throw targetError;
    if (!target) fail('not-found', 'العنصر المُبلّغ عنه غير موجود.', 404);
    const id = crypto.randomUUID();
    const { error } = await admin.from('reports').insert({ id, reporter_uid: actor.uid, target_type: targetType, target_id: targetId, reason, details, status: 'open' });
    if (error) throw error;
    return { id, status: 'open' };
  }
  if (action === 'moderateContent') {
    const actor = await getActor(user, ['moderator', 'admin', 'owner']);
    const collection = payload.collection;
    const id = cleanString(payload.id, 'id', 1500, true)!;
    const moderationAction = payload.action;
    if (!['posts', 'comments'].includes(collection) || !['hide', 'restore', 'archive'].includes(moderationAction)) fail('invalid-argument', 'عملية الإشراف غير صالحة.');
    if (moderationAction === 'archive' && !['admin', 'owner'].includes(actor.role)) fail('permission-denied', 'الأرشفة متاحة للمدير والمالك فقط.', 403);
    const nextStatus = moderationAction === 'hide' ? 'hidden' : moderationAction === 'restore' ? 'published' : 'archived';
    const { data, error } = await admin.from(collection).update({ status: nextStatus, moderation: { action: moderationAction, by: actor.uid, role: actor.role, at: new Date().toISOString() }, updated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle();
    if (error) throw error;
    if (!data) fail('not-found', 'لم يتم العثور على المحتوى.', 404);
    await writeLog(actor, `content.${moderationAction}`, collection, id);
    return { id, status: nextStatus };
  }
  if (action === 'resolveReport') {
    const actor = await getActor(user, ['moderator', 'admin', 'owner']);
    const id = cleanString(payload.id, 'id', 1500, true)!;
    const status = payload.status;
    const resolution = cleanString(payload.resolution || '', 'resolution', 1200) || '';
    if (!['reviewed', 'dismissed', 'actioned'].includes(status)) fail('invalid-argument', 'حالة البلاغ غير صالحة.');
    const { data, error } = await admin.from('reports').update({ status, resolution, reviewed_by: actor.uid, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle();
    if (error) throw error;
    if (!data) fail('not-found', 'لم يتم العثور على البلاغ.', 404);
    await writeLog(actor, 'report.review', 'reports', id, { status });
    return { id, status };
  }

  if (action === 'upsertCatalogItem') {
    const actor = await getActor(user, ['admin', 'owner']);
    const collection = payload.collection;
    if (!CATALOG_COLLECTIONS.has(collection)) fail('invalid-argument', 'القسم المطلوب غير مدعوم.');
    const id = payload.id ? cleanString(payload.id, 'id', 1500, true)! : crypto.randomUUID();
    if (!safeDocumentId(id)) fail('invalid-argument', 'معرّف العنصر غير صالح.');
    const input = payload.data;
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid-argument', 'بيانات العنصر غير صالحة.');
    const allowed = new Set(CATALOG_FIELDS[collection]);
    if (Object.keys(input).some(key => !allowed.has(key))) fail('invalid-argument', 'تتضمن بيانات العنصر حقولًا غير مدعومة.');
    const data: any = {};
    for (const key of CATALOG_FIELDS[collection]) {
      if (!(key in input)) continue;
      const value = input[key];
      if (['title','summary','description','content','text','answer','period','startDate','endDate','publishedAt','startsAt','endsAt','location','seasonId','category','role','author','source','handle','bio','country','animeTitle','voiceActor','authorName','position','icon','contact','publicationStatus'].includes(key)) {
        const max = ['content','description','text','answer','bio'].includes(key) ? 20000 : ['summary','location','contact'].includes(key) ? 4000 : 500;
        data[key] = cleanString(value, key, max, key === 'title');
      } else if (key === 'imageUrl') {
        const url = cleanString(value, key, 2048);
        if (url && !url.startsWith('https://')) fail('invalid-argument', 'استخدم معرّف صورة Supabase بدل رابط خارجي.');
        if (url !== undefined) data[key] = url;
      } else if (key === 'imageMediaId') {
        const mediaId = cleanString(value, key, 64) || '';
        if (mediaId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(mediaId)) fail('invalid-argument', 'معرّف صورة الكتالوج غير صالح.');
        data[key] = mediaId;
      } else if (key === 'website' || key === 'targetUrl') {
        const url = cleanString(value, key, 2048);
        if (url && !/^https:\/\//i.test(url)) fail('invalid-argument', 'يجب أن يبدأ الرابط بـ HTTPS.');
        if (url) data[key] = url;
      } else if (key === 'status') {
        if (!['draft','published','archived'].includes(value)) fail('invalid-argument', 'حالة العنصر غير صالحة.');
        data[key] = value;
      } else if (key === 'airingStatus') {
        if (!['upcoming','ongoing','finished'].includes(value)) fail('invalid-argument', 'حالة عرض الأنمي غير صالحة.');
        data[key] = value;
      } else if (key === 'year') {
        const number = Number(value); if (!Number.isInteger(number) || number < 1900 || number > 2200) fail('invalid-argument', 'السنة غير صالحة.'); data[key] = number;
      } else if (key === 'rating') {
        const number = Number(value); if (!Number.isFinite(number) || number < 0 || number > 10) fail('invalid-argument', 'التقييم غير صالح.'); data[key] = number;
      } else if (key === 'cost' || key === 'order' || key === 'position') {
        const number = Number(value); if (!Number.isInteger(number) || number < 0 || number > 1_000_000) fail('invalid-argument', `قيمة ${key} غير صالحة.`); data[key] = number;
      } else if (key === 'genres') {
        if (!Array.isArray(value) || value.length > 30 || value.some((item: unknown) => typeof item !== 'string' || item.length > 80)) fail('invalid-argument', 'قائمة التصنيفات غير صالحة.');
        data[key] = value.map((item: string) => item.trim()).filter(Boolean);
      } else if (key === 'privacy') {
        if (!['public','private'].includes(value)) fail('invalid-argument', 'نوع المجموعة غير صالح.'); data[key] = value;
      } else if (key === 'staffOnly') {
        if (typeof value !== 'boolean') fail('invalid-argument', 'قيمة صلاحية المجموعة غير صالحة.'); data[key] = value;
      }
    }
    if (!data.title || new TextEncoder().encode(JSON.stringify(data)).length > 30000) fail('invalid-argument', 'عنوان العنصر أو حجم البيانات غير صالح.');
    const removeImage = payload.removeImage === true;
    if (removeImage && data.imageMediaId) fail('invalid-argument', 'اختر حذف الصورة أو ربط صورة جديدة، وليس كليهما.');
    if (removeImage) { data.imageMediaId = ''; data.imageUrl = ''; }
    if (data.imageMediaId && data.imageUrl) fail('invalid-argument', 'أرسل معرّف الملف فقط عند ربط صورة Supabase.');
    const table = collection === 'groups' ? 'groups' : 'catalog_items';
    const { data: existing, error: existingError } = collection === 'groups'
      ? await admin.from('groups').select('*').eq('id', id).maybeSingle()
      : await admin.from('catalog_items').select('*').eq('collection_name', collection).eq('id', id).maybeSingle();
    if (existingError) throw existingError;
    const oldMediaId = collection === 'groups' ? existing?.image_media_id : existing?.image_media_id;
    const nextMediaId = data.imageMediaId === undefined ? oldMediaId : data.imageMediaId || null;
    let media = null;
    if (data.imageMediaId) {
      media = await getMedia(data.imageMediaId);
      if (!media || media.owner_uid !== actor.uid || media.status !== 'complete' || media.purpose !== 'admin-asset' || media.bucket !== BUCKET || media.media_kind !== 'image' || media.collection_name !== collection || media.record_id !== id || !safeMediaPath(media.path)) fail('permission-denied', 'لا تملك صلاحية ربط هذه الصورة بعنصر لوحة الإدارة.', 403);
      if (media.record_type && !(media.record_type === 'catalog' && media.collection_name === collection && media.record_id === id)) fail('failed-precondition', 'هذه الصورة مرتبطة بسجل آخر ولا يمكن إعادة استخدامها.', 409);
      data.imageUrl = media.canonical_url;
    } else if (data.imageMediaId === '' || removeImage) data.imageUrl = '';
    const now = new Date().toISOString();
    if (collection === 'groups') {
      const values: any = {
        title: data.title, description: data.description || '', status: data.status || 'published',
        privacy: data.privacy || 'public', staff_only: data.staffOnly === true,
        image_media_id: nextMediaId || null, image_url: data.imageUrl || (nextMediaId ? existing?.image_url || '' : ''),
        group_data: { ...(existing?.group_data || {}), ...data }, updated_by: actor.uid, updated_at: now
      };
      if (!existing) Object.assign(values, { created_by: actor.uid, created_at: now });
      const { error } = await admin.from(table).upsert({ id, ...values }, { onConflict: 'id' });
      if (error) throw error;
    } else {
      const values: any = {
        collection_name: collection, id, title: data.title, status: data.status || existing?.status || 'published',
        position: Number.isInteger(data.position) ? data.position : Number.isInteger(data.order) ? data.order : existing?.position ?? null,
        image_media_id: nextMediaId || null, data: { ...(existing?.data || {}), ...data }, updated_by: actor.uid, updated_at: now
      };
      if (!existing) Object.assign(values, { created_by: actor.uid, created_at: now });
      const { error } = await admin.from(table).upsert(values, { onConflict: 'collection_name,id' });
      if (error) throw error;
    }
    if (media) await admin.from('media_objects').update({ record_type: 'catalog', record_id: id, record_field: 'image_media_id', collection_name: collection, updated_at: now }).eq('media_id', media.media_id);
    if (oldMediaId && oldMediaId !== nextMediaId) {
      const oldMedia = await getMedia(oldMediaId);
      const bound = oldMedia && ((oldMedia.record_type === 'catalog' && oldMedia.collection_name === collection && oldMedia.record_id === id) || (collection === 'groups' && oldMedia.record_type === 'group' && oldMedia.record_id === id));
      if (bound) {
        await admin.from('media_objects').update({ record_type: '', record_id: '', record_field: '', status: 'deleting', updated_at: now }).eq('media_id', oldMediaId);
        await cleanupDetachedMedia({ ...oldMedia, record_type: '' }).catch(() => {});
      }
    }
    await writeLog(actor, existing ? 'catalog.update' : 'catalog.create', collection, id);
    return { id, created: !existing };
  }

  if (action === 'updateSystemSetting') {
    const actor = await getActor(user, ['owner']);
    if (!isOwner(actor)) fail('permission-denied', 'المالك المحدد وحده يمكنه تغيير إعدادات النظام.', 403);
    const key = cleanString(payload.key, 'key', 100, true)!;
    if (!/^[A-Za-z0-9_-]+$/.test(key) || key === 'project_owner') fail('invalid-argument', 'اسم الإعداد غير صالح أو محمي.');
    let value = payload.value;
    if (value === undefined || new TextEncoder().encode(JSON.stringify(value)).length > 20000) fail('invalid-argument', 'قيمة الإعداد غير صالحة.');
    if (key === 'app_config') {
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(field => !['announcement','announcementUrl'].includes(field))) fail('invalid-argument', 'إعدادات الواجهة غير صالحة.');
      const { data: previous, error } = await admin.from('system_settings').select('value').eq('key', key).maybeSingle();
      if (error) throw error;
      value = { ...(previous?.value || {}), ...value };
      value.announcement = String(value.announcement || '').trim().slice(0, 500);
      value.announcementUrl = String(value.announcementUrl || '').trim();
      if (value.announcementUrl && !/^https:\/\//i.test(value.announcementUrl)) fail('invalid-argument', 'يجب أن يبدأ رابط الإعلان بـ HTTPS.');
    }
    const { error } = await admin.from('system_settings').upsert({ key, value, updated_by: actor.uid, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) throw error;
    await writeLog(actor, 'system.setting.update', 'system_settings', key);
    return { key, updated: true };
  }
  if (action === 'getAdminOverview') {
    const actor = await getActor(user, ['moderator', 'admin', 'owner']);
    const names = actor.role === 'moderator' ? ['reports', 'posts', 'comments'] : ['users','posts','comments','reports','groups', ...[...CATALOG_COLLECTIONS].filter(name => name !== 'groups')];
    const counts: Record<string, number> = {};
    await Promise.all(names.map(async name => {
      if (name === 'users') counts[name] = await countRows('profiles');
      else if (name === 'groups') counts[name] = await countRows('groups');
      else if (CATALOG_COLLECTIONS.has(name)) counts[name] = await countRows('catalog_items', 'collection_name', name);
      else counts[name] = await countRows(name);
    }));
    return { role: actor.role, counts, generatedAt: new Date().toISOString() };
  }
  if (action === 'listAdminUsers') {
    const actor = await getActor(user, ['admin', 'owner']);
    const pageSize = Math.min(100, Math.max(1, Number(payload.pageSize) || 100));
    const offset = Math.max(0, Math.min(100000, Number(payload.pageToken) || 0));
    const search = String(payload.search || '').trim().replace(/[%,()]/g, '').slice(0, 100);
    let query = admin.from('profiles').select('id,auth_user_id,email,display_name,photo_url,disabled,role,created_at,last_sign_in_at').order('created_at', { ascending: false });
    if (search) query = query.or(`id.ilike.%${search}%,email.ilike.%${search}%,display_name.ilike.%${search}%`);
    const { data, error, count } = await query.range(offset, offset + pageSize - 1);
    if (error) throw error;
    const users = (data || []).map((profile: any) => ({
      uid: profile.id, email: profile.email || '', displayName: profile.display_name || '', photoURL: profile.photo_url || '',
      disabled: Boolean(profile.disabled), role: validRole(profile.role), createdAt: profile.created_at || '', lastSignInAt: profile.last_sign_in_at || ''
    }));
    const next = users.length === pageSize ? String(offset + users.length) : null;
    return { users, nextPageToken: next, actorRole: actor.role, total: count ?? null };
  }
  if (action === 'listAdminRecords') {
    const actor = await getActor(user, ['moderator', 'admin', 'owner']);
    const collection = String(payload.collection || '');
    const moderatorOnly = ['posts', 'comments', 'reports'];
    if (actor.role === 'moderator' && !moderatorOnly.includes(collection)) fail('permission-denied', 'لا تملك صلاحية قراءة هذا القسم.', 403);
    return { records: await listAdminRecords(actor, collection, payload.recent === true) };
  }

  if (action === 'setUserRole') {
    const actor = await getActor(user, ['owner', 'admin']);
    const targetUid = cleanString(payload.uid, 'uid', 128, true)!;
    const nextRole = payload.role;
    if (!['guest','member','moderator','admin'].includes(nextRole) || targetUid === actor.uid && nextRole !== actor.role) fail('invalid-argument', 'لا يمكن تعيين هذه الرتبة.');
    const { data: target, error } = await admin.from('profiles').select('*').eq('id', targetUid).maybeSingle();
    if (error) throw error;
    if (!target) fail('not-found', 'لم يتم العثور على حساب المستخدم.', 404);
    if (targetUid === (await admin.from('system_settings').select('value').eq('key','project_owner').maybeSingle()).data?.value?.uid || String(target.email || '').toLowerCase() === OWNER_EMAIL) fail('permission-denied', 'رتبة المالك المحدد ثابتة ولا تُعدّل من إدارة الرتب.', 403);
    const prior = validRole(target.role);
    if (prior === 'owner' || (actor.role === 'admin' && (prior === 'admin' || nextRole === 'admin'))) fail('permission-denied', 'لا تسمح الصلاحيات بتغيير رتبة هذا المستخدم.', 403);
    const { error: updateError } = await admin.from('profiles').update({ role: nextRole, updated_at: new Date().toISOString() }).eq('id', targetUid);
    if (updateError) throw updateError;
    await writeLog(actor, 'user.role.change', 'profiles', targetUid, { from: prior, to: nextRole });
    return { uid: targetUid, role: nextRole, previousRole: prior };
  }
  if (action === 'transferProjectOwner') {
    const actor = await getActor(user, ['owner']);
    if (!isOwner(actor)) fail('permission-denied', 'نقل الملكية متاح للمالك المحدد فقط.', 403);
    const targetUid = cleanString(payload.uid, 'uid', 128, true)!;
    if (targetUid === actor.uid) fail('invalid-argument', 'هذا الحساب هو المالك بالفعل.');
    const { data: target, error } = await admin.from('profiles').select('*').eq('id', targetUid).maybeSingle();
    if (error) throw error;
    if (!target || !target.auth_user_id) fail('not-found', 'لم يتم العثور على الحساب الجديد.', 404);
    if (target.disabled || String(target.email || '').toLowerCase() !== OWNER_EMAIL) fail('permission-denied', `تبقى ملكية المشروع مرتبطة بالحساب المحدد ${OWNER_EMAIL}.`, 403);
    const { data: nextAuth, error: authError } = await admin.auth.admin.getUserById(target.auth_user_id);
    if (authError || !isVerifiedGoogleUser(nextAuth.user)) fail('failed-precondition', 'يجب أن يكون الحساب الجديد نشطًا وموثقًا عبر Google.', 409);
    await admin.from('profiles').update({ role: 'admin', updated_at: new Date().toISOString() }).eq('id', actor.uid);
    await admin.from('profiles').update({ role: 'owner', updated_at: new Date().toISOString() }).eq('id', targetUid);
    await admin.from('system_settings').upsert({ key: 'project_owner', value: { uid: targetUid, email: OWNER_EMAIL }, updated_by: actor.uid, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    await writeLog(actor, 'owner.transfer', 'system_settings', 'project_owner', { targetUid });
    return { previousOwnerUid: actor.uid, ownerUid: targetUid };
  }
  if (action === 'setUserDisabled') {
    const actor = await getActor(user, ['owner', 'admin']);
    const targetUid = cleanString(payload.uid, 'uid', 128, true)!;
    if (typeof payload.disabled !== 'boolean' || targetUid === actor.uid) fail('invalid-argument', 'تحديث حالة الحساب غير صالح.');
    const { data: target, error } = await admin.from('profiles').select('*').eq('id', targetUid).maybeSingle();
    if (error) throw error;
    if (!target) fail('not-found', 'لم يتم العثور على حساب المستخدم.', 404);
    const ownerSetting = await admin.from('system_settings').select('value').eq('key', 'project_owner').maybeSingle();
    if (ownerSetting.data?.value?.uid === targetUid || String(target.email || '').toLowerCase() === OWNER_EMAIL || (actor.role === 'admin' && ['admin','owner'].includes(target.role))) fail('permission-denied', 'لا تسمح صلاحياتك بتعطيل هذا الحساب.', 403);
    const now = new Date().toISOString();
    const { error: updateError } = await admin.from('profiles').update({ disabled: payload.disabled, updated_at: now }).eq('id', targetUid);
    if (updateError) throw updateError;
    if (target.auth_user_id) {
      const { error: authError } = await admin.auth.admin.updateUserById(target.auth_user_id, { ban_duration: payload.disabled ? '876000h' : 'none' });
      if (authError) console.warn('Could not sync auth ban status; profile access remains blocked.', authError.message);
    }
    if (payload.disabled) await admin.from('push_subscriptions').update({ enabled: false, updated_at: now }).eq('owner_uid', targetUid);
    await writeLog(actor, payload.disabled ? 'user.disable' : 'user.enable', 'profiles', targetUid);
    return { uid: targetUid, disabled: payload.disabled };
  }

  if (action === 'registerDeviceToken') {
    const actor = await getActor(user);
    const input = payload.subscription;
    if (!input || typeof input !== 'object' || typeof input.endpoint !== 'string' || !/^https:\/\//i.test(input.endpoint)) fail('invalid-argument', 'اشتراك الإشعارات غير صالح.');
    const endpointHash = await sha256(input.endpoint);
    const id = endpointHash.slice(0, 36);
    const platform = ['web','android','ios'].includes(payload.platform) ? payload.platform : 'web';
    const { error } = await admin.from('push_subscriptions').upsert({ id, owner_uid: actor.uid, endpoint_hash: endpointHash, subscription: input, platform, enabled: true, updated_at: new Date().toISOString() }, { onConflict: 'endpoint_hash' });
    if (error) throw error;
    return { registered: true };
  }
  if (action === 'unregisterDeviceToken') {
    const actor = await getActor(user);
    const endpoint = String(payload.endpoint || '');
    if (!endpoint) return { unregistered: true };
    const endpointHash = await sha256(endpoint);
    const { error } = await admin.from('push_subscriptions').update({ enabled: false, updated_at: new Date().toISOString() }).eq('owner_uid', actor.uid).eq('endpoint_hash', endpointHash);
    if (error) throw error;
    return { unregistered: true };
  }
  if (action === 'sendAdminNotification') {
    const actor = await getActor(user, ['admin','owner']);
    const title = cleanString(payload.title, 'title', 120, true)!;
    const body = cleanString(payload.body, 'body', 1500, true)!;
    const audience = payload.audience || 'all';
    if (!['all','members','moderators','admins'].includes(audience)) fail('invalid-argument', 'الجمهور المحدد غير صالح.');
    const people: any[] = [];
    for (let offset = 0; offset < 100000; offset += 500) {
      let query = admin.from('profiles').select('id,role').eq('disabled', false).order('id').range(offset, offset + 499);
      if (audience === 'members') query = query.eq('role', 'member');
      if (audience === 'moderators') query = query.eq('role', 'moderator');
      if (audience === 'admins') query = query.in('role', ['admin','owner']);
      const { data: page, error } = await query;
      if (error) throw error;
      people.push(...(page || []));
      if (!page || page.length < 500) break;
    }
    const createdAt = new Date().toISOString();
    const notifications = people.map((person: any) => ({
      id: crypto.randomUUID(), recipient_uid: person.id, actor_uid: actor.uid,
      notification_type: 'admin-announcement', title, body, data: { audience, url: '/' }, created_at: createdAt
    }));
    for (let offset = 0; offset < notifications.length; offset += 500) {
      const { error: insertError } = await admin.from('notifications').insert(notifications.slice(offset, offset + 500));
      if (insertError) throw insertError;
    }
    const pushResult = await deliverWebPush(notifications);
    await writeLog(actor, 'notification.send', 'notifications', audience, {
      recipients: notifications.length, pushAttempted: pushResult.attempted, pushSent: pushResult.sent,
      pushFailed: pushResult.failed, pushConfigured: pushResult.configured, audience, title
    });
    return {
      sent: notifications.length,
      attempted: notifications.length,
      pushConfigured: pushResult.configured,
      pushAttempted: pushResult.attempted,
      pushSent: pushResult.sent,
      pushFailed: pushResult.failed
    };
  }

  if (action === 'loadUserPreferences') {
    const actor = await getActor(user);
    if (payload.expectedUid !== undefined && String(payload.expectedUid) !== actor.uid) fail('failed-precondition', 'تغيّر الحساب النشط قبل تحميل بياناته.', 409);
    const { data, error } = await admin.from('user_preferences').select('data,updated_at').eq('user_uid', actor.uid).maybeSingle();
    if (error) throw error;
    return { data: data?.data || null, updatedAt: data?.updated_at || null };
  }
  if (action === 'saveUserPreferences') {
    const actor = await getActor(user);
    if (payload.expectedUid !== undefined && String(payload.expectedUid) !== actor.uid) fail('failed-precondition', 'تغيّر الحساب النشط قبل حفظ بياناته.', 409);
    const input = payload.data;
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid-argument', 'بيانات الحفظ غير صالحة.');
    const serialized = JSON.stringify(input);
    if (new TextEncoder().encode(serialized).length > 256 * 1024) fail('invalid-argument', 'حجم بيانات الحساب يتجاوز الحد المسموح.');
    const now = new Date().toISOString();
    const { error } = await admin.from('user_preferences').upsert({ user_uid: actor.uid, data: input, updated_at: now }, { onConflict: 'user_uid' });
    if (error) throw error;
    return { saved: true, updatedAt: now };
  }

  if (action === 'listNotifications') {
    const actor = await getActor(user);
    if (payload.expectedUid !== undefined && String(payload.expectedUid) !== actor.uid) fail('failed-precondition', 'تغيّر الحساب النشط قبل تحميل الإشعارات.', 409);
    const { data, error } = await admin.from('notifications').select('*').eq('recipient_uid', actor.uid).order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    return { notifications: (data || []).map((row: any) => ({ id: row.id, title: row.title, body: row.body, readAt: row.read_at, createdAt: row.created_at, type: row.notification_type, data: row.data })) };
  }
  if (action === 'markNotificationRead') {
    const actor = await getActor(user);
    if (payload.expectedUid !== undefined && String(payload.expectedUid) !== actor.uid) fail('failed-precondition', 'تغيّر الحساب النشط قبل تحديث الإشعار.', 409);
    const id = cleanString(payload.id, 'id', 1500, true)!;
    const { error } = await admin.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).eq('recipient_uid', actor.uid);
    if (error) throw error;
    return { id, read: true };
  }

  if (action === 'createChatConversation') {
    const actor = await getActor(user);
    const kind = payload.kind === 'group' ? 'group' : 'direct';
    if (kind === 'group') {
      const groupId = cleanString(payload.groupId, 'groupId', 1500, true)!;
      return await ensureGroupConversation(actor, groupId);
    }
    const peers: string[] = [...new Set<string>((Array.isArray(payload.memberUids) ? payload.memberUids : [])
      .map((value: unknown) => String(value || '').trim()).filter((value: string) => Boolean(value)))]
      .filter((uid: string) => uid !== actor.uid);
    if (peers.length !== 1) fail('invalid-argument', 'اختر عضوًا واحدًا لبدء محادثة مباشرة.');
    return await ensureDirectConversation(actor, peers[0]);
  }
  if (action === 'joinGroup') {
    const actor = await getActor(user);
    const groupId = cleanString(payload.groupId, 'groupId', 1500, true)!;
    const { data, error } = await admin.rpc('join_public_group', { p_user_uid: actor.uid, p_group_id: groupId });
    if (error) throw error;
    const conversation = await ensureGroupConversation(actor, groupId);
    return { ...data, conversationId: conversation.id };
  }
  if (action === 'listGroupMembers') {
    const actor = await getActor(user);
    const groupId = cleanString(payload.groupId, 'groupId', 1500, true)!;
    const { data: group, error: groupError } = await admin.from('groups')
      .select('id,privacy,owner_uid,created_by_uid').eq('id', groupId).maybeSingle();
    if (groupError) throw groupError;
    if (!group) fail('not-found', 'لم يتم العثور على المجموعة.', 404);
    const { data: ownMembership, error: ownError } = await admin.from('group_members')
      .select('user_uid').eq('group_id', groupId).eq('user_uid', actor.uid).maybeSingle();
    if (ownError) throw ownError;
    if (!ownMembership && group.owner_uid !== actor.uid && group.created_by_uid !== actor.uid) {
      fail('permission-denied', 'انضم إلى المجموعة قبل عرض أعضائها.', 403);
    }
    const { data: memberRows, error: membersError } = await admin.from('group_members')
      .select('user_uid,role,joined_at').eq('group_id', groupId).order('joined_at', { ascending: true }).limit(500);
    if (membersError) throw membersError;
    const ids = [...new Set((memberRows || []).map((row: any) => String(row.user_uid || '')).filter(Boolean))];
    const profileRows: any[] = [];
    for (let offset = 0; offset < ids.length; offset += 500) {
      const { data, error } = await admin.from('profiles')
        .select('id,display_name,photo_url,avatar_media_id,visibility,disabled').in('id', ids.slice(offset, offset + 500));
      if (error) throw error;
      profileRows.push(...(data || []));
    }
    const profiles = new Map(profileRows.map((row: any) => [row.id, row]));
    const members = (memberRows || []).flatMap((row: any) => {
      const profile: any = profiles.get(row.user_uid);
      if (!profile || profile.disabled) return [];
      const visible = profile.visibility === 'public' || row.user_uid === actor.uid;
      return [{
        uid: row.user_uid,
        name: visible ? String(profile.display_name || '').slice(0, 60) : 'حساب خاص',
        photoURL: visible ? String(profile.photo_url || '').slice(0, 2048) : '',
        avatarMediaId: visible ? String(profile.avatar_media_id || '') : '',
        role: row.role,
        joinedAt: row.joined_at
      }];
    });
    return { groupId, members };
  }
  if (action === 'listChatConversations') {
    const actor = await getActor(user);
    const { data: ownMemberships, error: membershipError } = await admin.from('chat_members')
      .select('conversation_id,muted,blocked').eq('user_uid', actor.uid).order('joined_at', { ascending: false }).limit(300);
    if (membershipError) throw membershipError;
    const directIds = [...new Set((ownMemberships || []).map((row: any) => String(row.conversation_id || '')).filter(Boolean))];
    const directRows: any[] = [];
    if (directIds.length) {
      const { data, error } = await admin.from('chat_conversations')
        .select('id,kind,group_id,title,last_message_at,created_at,updated_at')
        .in('id', directIds).eq('kind', 'direct').order('last_message_at', { ascending: false, nullsFirst: false }).limit(200);
      if (error) throw error;
      directRows.push(...(data || []));
    }
    const directConversationIds = directRows.map((row: any) => String(row.id));
    const directMembers: any[] = [];
    if (directConversationIds.length) {
      const { data, error } = await admin.from('chat_members').select('conversation_id,user_uid,muted,blocked')
        .in('conversation_id', directConversationIds).limit(600);
      if (error) throw error;
      directMembers.push(...(data || []));
    }
    const peerIds = [...new Set(directMembers.map((row: any) => String(row.user_uid || '')).filter((uid: string) => uid && uid !== actor.uid))];
    const peerProfiles: any[] = [];
    for (let offset = 0; offset < peerIds.length; offset += 500) {
      const { data, error } = await admin.from('profiles')
        .select('id,display_name,photo_url,avatar_media_id,visibility,disabled')
        .in('id', peerIds.slice(offset, offset + 500));
      if (error) throw error;
      peerProfiles.push(...(data || []));
    }
    const peerById = new Map(peerProfiles.map((row: any) => [row.id, row]));
    const latestMessages: any[] = [];
    if (directConversationIds.length) {
      const { data, error } = await admin.from('chat_messages').select('id,conversation_id,message_type,body,created_at')
        .in('conversation_id', directConversationIds).is('deleted_at', null)
        .order('created_at', { ascending: false }).limit(3000);
      if (error) throw error;
      latestMessages.push(...(data || []));
    }
    const latestByConversation = new Map<string, any>();
    for (const row of latestMessages) if (!latestByConversation.has(row.conversation_id)) latestByConversation.set(row.conversation_id, row);
    const ownByConversation = new Map((ownMemberships || []).map((row: any) => [row.conversation_id, row]));
    const conversations = directRows.map((row: any) => {
      const peer = directMembers.find((member: any) => member.conversation_id === row.id && member.user_uid !== actor.uid);
      const profile: any = peer ? peerById.get(peer.user_uid) : null;
      const visible = profile?.visibility === 'public';
      const latest = latestByConversation.get(row.id);
      const own: any = ownByConversation.get(row.id) || {};
      return {
        id: row.id,
        conversationId: row.id,
        kind: 'direct',
        name: profile && !profile.disabled ? (visible ? String(profile.display_name || '').slice(0, 60) || 'عضو انميسا' : 'حساب خاص') : 'عضو انميسا',
        userUid: peer?.user_uid || '',
        userHandle: '',
        img: profile && visible && !profile.disabled ? String(profile.photo_url || '').slice(0, 2048) : '',
        avatarMediaId: profile && visible && !profile.disabled ? String(profile.avatar_media_id || '') : '',
        lastMessage: latest?.message_type === 'text' ? String(latest.body || '').slice(0, 180)
          : latest?.message_type === 'sticker' ? 'ملصق'
            : latest?.message_type === 'voice' ? 'رسالة صوتية' : latest ? 'مرفق' : '',
        lastMessageAt: latest?.created_at || row.last_message_at || row.updated_at,
        muted: own.muted === true,
        blocked: own.blocked === true,
        createdAt: row.created_at
      };
    });

    const { data: groupMemberships, error: groupMembershipError } = await admin.from('group_members')
      .select('group_id,role,joined_at').eq('user_uid', actor.uid).order('joined_at', { ascending: false }).limit(300);
    if (groupMembershipError) throw groupMembershipError;
    const groupIds = [...new Set((groupMemberships || []).map((row: any) => String(row.group_id || '')).filter(Boolean))];
    const groupRows: any[] = [];
    if (groupIds.length) {
      const { data, error } = await admin.from('groups')
        .select('id,title,description,status,privacy,staff_only,member_count,owner_uid,created_by_uid,image_media_id,image_url,created_at,updated_at')
        .in('id', groupIds);
      if (error) throw error;
      groupRows.push(...(data || []));
    }
    const groupConversationIds = await Promise.all(groupRows.map((row: any) => groupChatConversationId(String(row.id))));
    const existingGroupConversations: any[] = [];
    if (groupConversationIds.length) {
      const { data, error } = await admin.from('chat_conversations')
        .select('id,group_id,last_message_at,updated_at').in('id', groupConversationIds);
      if (error) throw error;
      existingGroupConversations.push(...(data || []));
    }
    const groupConversationByGroup = new Map(existingGroupConversations.map((row: any) => [row.group_id, row]));
    const groupConversationIdsForMessages = existingGroupConversations.map((row: any) => String(row.id));
    const groupLatestMessages: any[] = [];
    if (groupConversationIdsForMessages.length) {
      const { data, error } = await admin.from('chat_messages').select('id,conversation_id,message_type,body,created_at')
        .in('conversation_id', groupConversationIdsForMessages).is('deleted_at', null)
        .order('created_at', { ascending: false }).limit(3000);
      if (error) throw error;
      groupLatestMessages.push(...(data || []));
    }
    const groupLatestByConversation = new Map<string, any>();
    for (const row of groupLatestMessages) if (!groupLatestByConversation.has(row.conversation_id)) groupLatestByConversation.set(row.conversation_id, row);
    const groups = groupRows.filter((row: any) => row.status === 'published').map((row: any) => {
      const conversation: any = groupConversationByGroup.get(row.id) || null;
      const conversationId = conversation?.id || '';
      const latest = conversation ? groupLatestByConversation.get(conversation.id) : null;
      return {
        id: row.id,
        conversationId,
        kind: 'group',
        name: String(row.title || 'مجموعة انميسا').slice(0, 150),
        title: String(row.description || 'مجموعة مجتمعية').slice(0, 500),
        description: String(row.description || '').slice(0, 1000),
        status: row.status,
        privacy: row.privacy,
        staffOnly: row.staff_only === true,
        memberCount: Number(row.member_count || 0),
        count: Number(row.member_count || 0),
        members: String(row.member_count || 0),
        ownerUid: row.owner_uid || row.created_by_uid || '',
        createdByUid: row.created_by_uid || '',
        imageMediaId: row.image_media_id || '',
        imageUrl: row.image_url || '',
        img: '',
        lastMessage: latest?.message_type === 'text' ? String(latest.body || '').slice(0, 180)
          : latest?.message_type === 'sticker' ? 'ملصق'
            : latest?.message_type === 'voice' ? 'رسالة صوتية' : latest ? 'مرفق' : '',
        lastMessageAt: latest?.created_at || conversation?.last_message_at || row.updated_at,
        createdAt: row.created_at
      };
    });
    return { conversations, groups };
  }
  if (action === 'listChatMessages') {
    const actor = await getActor(user);
    const conversationId = cleanString(payload.conversationId, 'conversationId', 1500, true)!;
    await getConversationMembership(actor, conversationId);
    const { data, error } = await admin.from('chat_messages').select('*').eq('conversation_id', conversationId)
      .is('deleted_at', null).order('created_at', { ascending: false }).limit(300);
    if (error) throw error;
    return { messages: (data || []).reverse() };
  }
  if (action === 'sendChatMessage') {
    const actor = await getActor(user);
    const conversationId = cleanString(payload.conversationId, 'conversationId', 1500, true)!;
    const messageType = typeof payload.messageType === 'string' ? payload.messageType : 'text';
    if (!['text', 'sticker', 'voice', 'image', 'video', 'file'].includes(messageType)) {
      fail('invalid-argument', 'نوع الرسالة غير مدعوم.');
    }
    const body = cleanString(payload.body || '', 'body', 12000) || '';
    const clientId = cleanString(payload.id, 'id', 150) || crypto.randomUUID();
    if (!safeDocumentId(clientId) || !body && !payload.mediaId && messageType !== 'sticker' && messageType !== 'voice') fail('invalid-argument', 'محتوى الرسالة غير صالح.');
    if (messageType === 'sticker' && !/^chat-sticker-(?:white|hijabi)-[1-4]$/.test(body)) fail('invalid-argument', 'الملصق غير مدعوم.');
    const access = await getConversationMembership(actor, conversationId);
    if (access.group?.staff_only === true && !['owner', 'admin', 'moderator'].includes(String(access.member.role))
      && !['admin', 'owner'].includes(actor.role)) fail('permission-denied', 'الإرسال متاح لطاقم المجموعة فقط.', 403);
    const payloadData = payload.payload && typeof payload.payload === 'object' && !Array.isArray(payload.payload) ? payload.payload : {};
    if (new TextEncoder().encode(JSON.stringify(payloadData)).byteLength > 4096) fail('invalid-argument', 'بيانات الرسالة الإضافية أكبر من المسموح.');
    const mediaId = payload.mediaId ? cleanString(payload.mediaId, 'mediaId', 64, true)! : null;
    if (mediaId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(mediaId)) fail('invalid-argument', 'معرّف المرفق غير صالح.');
    if (['image', 'video', 'file'].includes(messageType) && !mediaId) fail('invalid-argument', 'ارفع المرفق قبل إرسال الرسالة.');
    if (mediaId) {
      const media = await getMedia(mediaId);
      if (!media || media.owner_uid !== actor.uid || media.status !== 'complete' || media.purpose !== 'chat-media'
        || media.bucket !== BUCKET || !safeMediaPath(media.path) || media.record_type
        || media.conversation_id !== conversationId || media.conversation_kind !== access.conversation.kind
        || media.media_kind !== messageType) fail('permission-denied', 'مرفق الرسالة غير صالح.', 403);
    }

    const { data: existing, error: existingError } = await admin.from('chat_messages')
      .select('*').eq('id', clientId).maybeSingle();
    if (existingError) throw existingError;
    const matchesExisting = (row: any) => row && row.conversation_id === conversationId && row.sender_uid === actor.uid
      && row.message_type === messageType && row.body === body && (row.media_id || null) === mediaId
      && JSON.stringify(row.payload || {}) === JSON.stringify(payloadData);
    if (existing && !matchesExisting(existing)) fail('already-exists', 'معرّف الرسالة مستخدم لرسالة أخرى.', 409);
    if (existing?.deleted_at) fail('failed-precondition', 'حُذفت هذه الرسالة بالفعل.', 409);

    let message = existing;
    if (!message) {
      const createdAt = new Date().toISOString();
      const { data, error } = await admin.from('chat_messages').insert({
        id: clientId, conversation_id: conversationId, sender_uid: actor.uid, message_type: messageType,
        body, media_id: mediaId, payload: payloadData, created_at: createdAt
      }).select('*').single();
      if (error) {
        if (error.code !== '23505') throw error;
        const { data: duplicate, error: duplicateError } = await admin.from('chat_messages')
          .select('*').eq('id', clientId).maybeSingle();
        if (duplicateError) throw duplicateError;
        if (!matchesExisting(duplicate)) fail('already-exists', 'معرّف الرسالة مستخدم لرسالة أخرى.', 409);
        if (duplicate.deleted_at) fail('failed-precondition', 'حُذفت هذه الرسالة بالفعل.', 409);
        message = duplicate;
      } else message = data;
    }
    const { data: latestMessage, error: latestMessageError } = await admin.from('chat_messages')
      .select('created_at').eq('conversation_id', conversationId).is('deleted_at', null)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (latestMessageError) console.warn('Chat message was saved but the conversation preview could not be refreshed.', latestMessageError.code || 'latest-message-query-error');
    const messageTime = String(latestMessage?.created_at || message.created_at || new Date().toISOString());
    const { error: updateError } = await admin.from('chat_conversations')
      .update({ last_message_at: messageTime, updated_at: messageTime }).eq('id', conversationId);
    if (updateError) console.warn('Chat message was saved but conversation timestamp could not be updated.', updateError.code || 'conversation-update-error');
    return { ...message, mine: true, time: 'الآن' };
  }
  if (action === 'deleteChatMessage') {
    const actor = await getActor(user);
    const messageId = cleanString(payload.messageId, 'messageId', 1500, true)!;
    const { data: message, error: messageError } = await admin.from('chat_messages')
      .select('id,conversation_id,sender_uid,media_id,deleted_at').eq('id', messageId).maybeSingle();
    if (messageError) throw messageError;
    if (!message) return { messageId, deleted: true };
    await getConversationMembership(actor, message.conversation_id);
    if (message.sender_uid !== actor.uid && !['admin', 'owner'].includes(actor.role)) fail('permission-denied', 'يمكنك حذف رسائلك فقط.', 403);

    const deletedAt = String(message.deleted_at || new Date().toISOString());
    const media = message.media_id ? await getMedia(message.media_id) : null;
    const canDeleteMedia = Boolean(media && media.owner_uid === message.sender_uid && !media.record_type
      && media.bucket === BUCKET && safeMediaPath(media.path) && media.purpose === 'chat-media'
      && media.conversation_id === message.conversation_id);
    if (canDeleteMedia && media.status !== 'deleted') {
      const { error: markError } = await admin.from('media_objects').update({
        status: 'deleting', updated_at: deletedAt
      }).eq('media_id', message.media_id);
      if (markError) throw markError;
    }

    if (!message.deleted_at) {
      const { error: updateError } = await admin.from('chat_messages').update({
        deleted_at: deletedAt, body: '', payload: {}
      }).eq('id', messageId).eq('conversation_id', message.conversation_id).is('deleted_at', null);
      if (updateError) throw updateError;
    }

    if (canDeleteMedia && media.status !== 'deleted') {
      const { error: storageError } = await admin.storage.from(BUCKET).remove([media.path]);
      if (storageError && !['NotFound', 'NoSuchKey'].includes(String((storageError as any).error || storageError.name))) throw storageError;
      const { error: mediaUpdateError } = await admin.from('media_objects').update({
        status: 'deleted', updated_at: new Date().toISOString()
      }).eq('media_id', message.media_id);
      if (mediaUpdateError) throw mediaUpdateError;
    }
    if (message.media_id) {
      const { error: detachError } = await admin.from('chat_messages').update({ media_id: null })
        .eq('id', messageId).eq('conversation_id', message.conversation_id);
      if (detachError) throw detachError;
    }

    const { data: latest, error: latestError } = await admin.from('chat_messages').select('created_at')
      .eq('conversation_id', message.conversation_id).is('deleted_at', null)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (latestError) throw latestError;
    const { error: conversationUpdateError } = await admin.from('chat_conversations').update({
      last_message_at: latest?.created_at || null, updated_at: new Date().toISOString()
    }).eq('id', message.conversation_id);
    if (conversationUpdateError) throw conversationUpdateError;
    return { messageId, conversationId: message.conversation_id, deleted: true };
  }
  fail('not-found', `العملية ${action} غير متاحة في واجهة Supabase بعد.`, 404);
}

Deno.serve(async (request: Request) => {
  const headers = corsHeaders(request);
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return jsonResponse({ error: { code: 'method-not-allowed', message: 'استخدم POST.' } }, 405, headers);
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('invalid-argument', 'الطلب غير صالح.');
    const action = String(body.action || '');
    const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {};
    const user = await getUser(request);
    if (!user) fail('unauthenticated', 'تسجيل الدخول مطلوب.', 401);
    const result = await handle(action, payload, user);
    return jsonResponse({ data: result }, 200, headers);
  } catch (rawError: any) {
    const error = validationError(rawError);
    if (error.status >= 500) console.error('Supabase application action failed:', error.code, rawError?.message || rawError);
    return jsonResponse({ error: { code: error.code, message: error.message } }, error.status, headers);
  }
});
