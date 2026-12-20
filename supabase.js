import { createClient } from '@supabase/supabase-js';

const env = import.meta.env || {};
const configuredUrl = String(env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
const configuredKey = String(env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
const hasConfig = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(configuredUrl) && Boolean(configuredKey);
const clientUrl = hasConfig ? configuredUrl : 'https://not-configured.supabase.co';
const clientKey = hasConfig ? configuredKey : 'supabase-project-not-configured';

export const supabase = createClient(clientUrl, clientKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    flowType: 'pkce'
  },
  global: { headers: { 'X-Client-Info': 'nick-sd-web' } }
});

export function ensureSupabaseConfigured() {
  if (hasConfig) return;
  const error = new Error('أضف VITE_SUPABASE_URL وVITE_SUPABASE_PUBLISHABLE_KEY (أو VITE_SUPABASE_ANON_KEY) إلى إعدادات التشغيل أولًا.');
  error.code = 'supabase/config-missing';
  throw error;
}

export const auth = { currentUser: null };

function normalizeUser(user) {
  if (!user) return null;
  const metadata = user.user_metadata || {};
  const email = String(user.email || '');
  const normalized = {
    uid: user.id,
    id: user.id,
    email,
    emailVerified: Boolean(user.email_confirmed_at || user.confirmed_at),
    displayName: String(metadata.full_name || metadata.name || metadata.display_name || email.split('@')[0] || ''),
    photoURL: String(metadata.avatar_url || metadata.picture || metadata.photo_url || ''),
    getIdToken: async forceRefresh => {
      ensureSupabaseConfigured();
      const result = forceRefresh
        ? await supabase.auth.refreshSession()
        : await supabase.auth.getSession();
      if (result.error) throw result.error;
      return result.data.session?.access_token || '';
    }
  };
  return normalized;
}

export function onAuthStateChanged(_auth, callback) {
  if (!hasConfig) {
    auth.currentUser = null;
    queueMicrotask(() => callback(null));
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    const user = normalizeUser(session?.user || null);
    auth.currentUser = user;
    callback(user);
  });
  return () => data.subscription.unsubscribe();
}

export async function signInWithProvider(providerName, options = {}) {
  ensureSupabaseConfigured();
  if (providerName !== 'google') {
    const error = new Error('تسجيل الدخول متاح عبر Google فقط.');
    error.code = 'auth/operation-not-allowed';
    throw error;
  }
  if (typeof window === 'undefined') throw new Error('تسجيل الدخول متاح من المتصفح فقط.');
  const queryParams = {};
  if (options.selectAccount) queryParams.prompt = 'select_account';
  if (typeof options.loginHint === 'string' && options.loginHint.trim()) {
    queryParams.login_hint = options.loginHint.trim().slice(0, 254);
  }
  const redirectTo = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      ...(Object.keys(queryParams).length ? { queryParams } : {})
    }
  });
  if (error) throw error;
}

export async function signOutCurrentUser() {
  ensureSupabaseConfigured();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  auth.currentUser = null;
}

export async function updateCurrentUserProfile(displayName) {
  ensureSupabaseConfigured();
  if (!auth.currentUser) {
    const error = new Error('سجّل الدخول لتحديث الملف الشخصي.');
    error.code = 'auth/no-current-user';
    throw error;
  }
  const { data, error } = await supabase.auth.updateUser({
    data: { full_name: String(displayName || '').trim(), name: String(displayName || '').trim() }
  });
  if (error) throw error;
  const normalized = normalizeUser(data.user);
  if (normalized) {
    normalized.getIdToken = auth.currentUser.getIdToken;
    auth.currentUser = normalized;
  }
  return normalized;
}

export async function getCurrentUserRole(user = auth.currentUser) {
  if (!user) return 'guest';
  ensureSupabaseConfigured();
  const { data, error } = await supabase.rpc('current_profile_role');
  if (error) throw error;
  return ['guest', 'member', 'moderator', 'admin', 'owner'].includes(data) ? data : 'guest';
}

export async function callBackend(name, payload = {}) {
  ensureSupabaseConfigured();
  const data = payload || {};
  let rpcName;
  let args = {};
  switch (String(name)) {
    case 'ensureUserProfile': rpcName = 'app_bootstrap_profile'; break;
    case 'updateUsername': rpcName = 'app_update_username'; args = { p_handle: String(data.handle || '') }; break;
    case 'claimProjectOwner': rpcName = 'app_claim_project_owner'; break;
    case 'getWallet': rpcName = 'app_get_wallet'; break;
    case 'purchaseStoreItem': rpcName = 'app_purchase_store_item'; args = { p_item_id: String(data.itemId || '') }; break;
    case 'createPaidGroup': rpcName = 'app_create_paid_group'; args = {
      p_name: String(data.name || ''), p_description: String(data.description || ''), p_request_id: String(data.requestId || '')
    }; break;
    case 'searchChatProfiles': rpcName = 'app_search_chat_profiles'; args = {
      p_query: String(data.query || ''), p_limit: Math.min(20, Math.max(1, Number(data.limit) || 12))
    }; break;
    case 'openDirectChat': rpcName = 'app_open_direct_chat'; args = { p_target_uid: String(data.targetUid || '') }; break;
    case 'joinChatGroup': rpcName = 'app_join_chat_group'; args = { p_group_id: String(data.groupId || '') }; break;
    case 'listChatConversations': rpcName = 'app_list_chat_conversations'; break;
    case 'listChatGroupMembers': rpcName = 'app_list_chat_group_members'; args = { p_group_id: String(data.groupId || '') }; break;
    case 'listChatMessages': rpcName = 'app_list_chat_messages'; args = {
      p_conversation_id: String(data.conversationId || ''),
      p_before: data.before ? String(data.before) : null,
      p_limit: Math.min(100, Math.max(1, Number(data.limit) || 80))
    }; break;
    case 'sendChatMessage': rpcName = 'app_send_chat_message'; args = {
      p_conversation_id: String(data.conversationId || ''),
      p_message_type: String(data.messageType || ''),
      p_body: String(data.body || ''),
      p_payload: data.payload && typeof data.payload === 'object' && !Array.isArray(data.payload) ? data.payload : {},
      p_media_id: data.mediaId ? String(data.mediaId) : null
    }; break;
    case 'setChatPreferences': rpcName = 'app_set_chat_preferences'; args = {
      p_conversation_id: String(data.conversationId || ''),
      p_muted: typeof data.muted === 'boolean' ? data.muted : null,
      p_blocked: typeof data.blocked === 'boolean' ? data.blocked : null,
      p_pinned: typeof data.pinned === 'boolean' ? data.pinned : null
    }; break;
    case 'clearChatHistory': rpcName = 'app_clear_chat_history'; args = { p_conversation_id: String(data.conversationId || '') }; break;
    case 'archiveChat': rpcName = 'app_archive_chat'; args = { p_conversation_id: String(data.conversationId || '') }; break;
    case 'prepareChatMedia': rpcName = 'app_prepare_chat_media'; args = {
      p_conversation_id: String(data.conversationId || ''),
      p_media_kind: String(data.mediaKind || ''),
      p_content_type: String(data.contentType || ''),
      p_size_bytes: Number(data.sizeBytes) || 0,
      p_file_name: String(data.fileName || '')
    }; break;
    case 'completeChatMedia': rpcName = 'app_complete_chat_media'; args = { p_media_id: String(data.mediaId || '') }; break;
    case 'updateUserProfile': rpcName = 'app_update_profile'; args = {
      p_display_name: String(data.displayName ?? auth.currentUser?.displayName ?? ''),
      p_bio: String(data.bio || ''),
      p_cover_url: data.coverURL == null ? null : String(data.coverURL),
      p_visibility: data.visibility == null ? null : String(data.visibility),
      p_avatar_url: data.avatarURL == null ? null : String(data.avatarURL),
      p_clear_cover: data.clearCover === true,
      p_clear_avatar: data.clearAvatar === true,
      p_location: data.location == null ? null : String(data.location),
      p_birth_date: data.birthDate == null ? null : String(data.birthDate),
      p_avatar_effect: data.avatarEffect == null ? null : String(data.avatarEffect),
      p_cover_effect: data.coverEffect == null ? null : String(data.coverEffect)
    }; break;
    case 'createPost': rpcName = 'app_create_post'; args = {
      p_text: String(data.text || ''),
      p_mentions: Array.isArray(data.mentions) ? data.mentions : [],
      p_links: Array.isArray(data.links) ? data.links.map(link => ({ type: String(link?.type || ''), id: String(link?.id || '') })) : [],
      p_visibility: String(data.visibility || 'public')
    }; break;
    case 'addComment': rpcName = 'app_add_post_comment'; args = { p_post_id: String(data.postId || ''), p_text: String(data.text || '') }; break;
    case 'togglePostLike': rpcName = 'app_toggle_post_like'; args = { p_post_id: String(data.postId || '') }; break;
    case 'toggleFollow': rpcName = 'app_toggle_follow'; args = { p_target_uid: String(data.targetUid || '') }; break;
    case 'getFollowCounts': rpcName = 'app_get_follow_counts'; args = { p_target_uid: String(data.targetUid || '') }; break;
    case 'getFollowList': rpcName = 'app_get_follow_list'; args = {
      p_target_uid: String(data.targetUid || ''), p_kind: data.kind === 'following' ? 'following' : 'followers'
    }; break;
    case 'createReport': rpcName = 'app_create_report'; args = {
      p_target_type: String(data.targetType || ''), p_target_id: String(data.targetId || ''),
      p_reason: String(data.reason || ''), p_details: String(data.details || '')
    }; break;
    case 'moderateContent': rpcName = 'app_admin_moderate_content'; args = {
      p_collection: String(data.collection || ''), p_id: String(data.id || ''), p_action: String(data.action || '')
    }; break;
    case 'resolveReport': rpcName = 'app_admin_resolve_report'; args = {
      p_id: String(data.id || ''), p_status: String(data.status || ''), p_resolution: String(data.resolution || '')
    }; break;
    case 'upsertCatalogItem': rpcName = 'app_admin_upsert_catalog_item'; args = {
      p_collection: String(data.collection || ''), p_id: data.id == null ? null : String(data.id), p_data: data.data || {}
    }; break;
    case 'getPublicAppConfig': rpcName = 'app_get_public_app_config'; break;
    case 'updateSystemSetting': rpcName = 'app_admin_update_system_setting'; args = {
      p_key: String(data.key || ''), p_value: data.value ?? null
    }; break;
    case 'getAdminOverview': rpcName = 'app_admin_overview'; break;
    case 'listAdminUsers': rpcName = 'app_admin_list_users'; args = {
      p_search: String(data.search || ''), p_page_size: Number(data.pageSize) || 100,
      p_page_token: data.pageToken == null ? null : String(data.pageToken)
    }; break;
    case 'searchWalletUsers': rpcName = 'app_admin_search_wallet_users'; args = {
      p_search: String(data.search || ''), p_page_size: Number(data.pageSize) || 25,
      p_page_token: data.pageToken == null ? null : String(data.pageToken)
    }; break;
    case 'adjustWallet': rpcName = 'app_admin_adjust_wallet'; args = {
      p_target_uid: String(data.uid || ''),
      p_action: String(data.action || ''),
      p_amount: Number(data.amount),
      p_reason: String(data.reason || ''),
      p_request_id: String(data.requestId || '')
    }; break;
    case 'adminReadCollection': rpcName = 'app_admin_read_collection'; args = {
      p_collection: String(data.collection || ''), p_limit: Number(data.limit) || 100
    }; break;
    case 'setUserRole': rpcName = 'app_admin_set_user_role'; args = {
      p_target_uid: String(data.uid || ''), p_role: String(data.role || '')
    }; break;
    case 'setUserDisabled': rpcName = 'app_admin_set_user_disabled'; args = {
      p_target_uid: String(data.uid || ''), p_disabled: data.disabled === true
    }; break;
    case 'transferProjectOwner': rpcName = 'app_admin_transfer_owner'; args = { p_target_uid: String(data.uid || '') }; break;
    case 'sendAdminNotification': rpcName = 'app_admin_send_notification'; args = {
      p_title: String(data.title || ''), p_body: String(data.body || ''), p_audience: String(data.audience || 'all')
    }; break;
    default: {
      const error = new Error(`عملية الخادم غير معروفة: ${String(name)}`);
      error.code = 'supabase/unknown-operation';
      throw error;
    }
  }
  const { data: result, error } = await supabase.rpc(rpcName, args);
  if (error) throw error;
  return result;
}

const signedUrlCache = new Map();
export async function getSignedMediaUrl(value, expiresIn = 3600) {
  const url = String(value || '').trim();
  const match = /^supabase-storage:\/\/([a-z0-9_-]+)\/(.+)$/i.exec(url);
  if (!match) return url;
  ensureSupabaseConfigured();
  const [, bucket, path] = match;
  if (bucket !== 'anmessa-files' || !path || path.split('/').some(part => !part || part === '.' || part === '..')) return '';
  const cached = signedUrlCache.get(url);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.signedUrl;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
  if (error) throw error;
  const signedUrl = String(data?.signedUrl || '');
  signedUrlCache.set(url, { signedUrl, expiresAt: Date.now() + Math.max(60, expiresIn) * 1000 });
  return signedUrl;
}

export async function enableAppNotifications() {
  ensureSupabaseConfigured();
  if (typeof window === 'undefined' || !('Notification' in window)) {
    const error = new Error('إشعارات المتصفح غير مدعومة هنا.');
    error.code = 'notifications/unsupported';
    throw error;
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    const error = new Error('لم يتم منح إذن الإشعارات لهذا الموقع.');
    error.code = 'notifications/permission-denied';
    throw error;
  }
  return true;
}

export async function disableAppNotifications() {
  return true;
}

export async function listenForAppNotifications(callback) {
  ensureSupabaseConfigured();
  const uid = auth.currentUser?.uid;
  if (typeof callback !== 'function' || !uid) return () => {};
  const channelId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const channel = supabase.channel(`notifications-${uid}-${channelId}`)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_uid=eq.${uid}`
    }, change => callback({ notification: { title: change.new?.title || '', body: change.new?.body || '' }, data: change.new?.data || {} }))
    .subscribe(status => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn('Supabase Realtime subscription failed:', status);
      }
    });
  return () => { void supabase.removeChannel(channel); };
}

export function listenForChatMessages(callback) {
  ensureSupabaseConfigured();
  const uid = auth.currentUser?.uid;
  if (typeof callback !== 'function' || !uid) return () => {};
  const channelId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const channel = supabase.channel(`chat-messages-${uid}-${channelId}`)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'chat_messages'
    }, change => {
      const message = change.new || {};
      if (message.conversation_id) callback(message);
    })
    .subscribe(status => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn('Supabase chat Realtime subscription failed:', status);
      }
    });
  return () => { void supabase.removeChannel(channel); };
}

export function authErrorMessage(error) {
  const code = String(error?.code || error?.status || '');
  const messages = {
    'auth/no-current-user': 'سجّل الدخول مجددًا ثم حاول تحديث الملف الشخصي.',
    'auth/operation-not-allowed': 'تسجيل الدخول عبر Google غير مفعّل في إعدادات Supabase Auth.',
    'supabase/config-missing': 'لم تُضبط بيانات اتصال Supabase لهذا التشغيل بعد.',
    'notifications/unsupported': 'إشعارات المتصفح غير مدعومة هنا.',
    'notifications/permission-denied': 'لم يتم منح إذن الإشعارات لهذا الموقع.',
    '42501': 'لا تملك الصلاحية اللازمة لتنفيذ هذا الإجراء أو أن الحساب غير متاح.',
    'P0002': 'العنصر المطلوب غير موجود أو لم يعد متاحًا.',
    '22023': 'تحقق من البيانات المدخلة ثم أعد المحاولة.',
    '23514': 'تعذر إتمام العملية بسبب قيود البيانات أو الرصيد.',
    'supabase/unknown-operation': 'العملية المطلوبة غير مدعومة في الخدمة الجديدة.'
  };
  if (messages[code]) return messages[code];
  const raw = String(error?.message || '');
  if (/provider.*disabled|unsupported provider/i.test(raw)) return messages['auth/operation-not-allowed'];
  if (/network|fetch/i.test(raw)) return 'تعذر الاتصال بخدمة Supabase؛ تحقق من الإنترنت وحاول مجددًا.';
  return raw && raw.length <= 180 && /[\u0600-\u06FF]/.test(raw) ? raw : 'تعذر إتمام العملية. تحقق من إعدادات Supabase وحاول مجددًا.';
}
