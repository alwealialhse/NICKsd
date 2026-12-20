import { auth, callBackend, ensureSupabaseConfigured, getSignedMediaUrl, supabase } from './supabase.js';

function asDate(value) {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.valueOf()) ? null : parsed;
}

function formatTime(value) {
  const date = asDate(value);
  if (!date) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'الآن';
  if (seconds < 3600) return `قبل ${Math.floor(seconds / 60)} د`;
  if (seconds < 86400) return `قبل ${Math.floor(seconds / 3600)} س`;
  return date.toLocaleDateString('ar', { day: 'numeric', month: 'short' });
}

async function readProfileRows(ids) {
  const uniqueIds = [...new Set((ids || []).map(value => String(value || '').trim()).filter(Boolean))];
  if (!uniqueIds.length) return new Map();
  ensureSupabaseConfigured();
  const { data, error } = await supabase.from('public_profiles')
    .select('id,display_name,photo_url,bio,visibility,cover_url,created_at,updated_at,location,avatar_effect,cover_effect,handle')
    .in('id', uniqueIds).limit(Math.min(500, uniqueIds.length));
  if (error) throw error;
  return new Map((data || []).map(profile => [profile.id, profile]));
}

async function resolveProfile(profile) {
  if (!profile) return null;
  return {
    uid: profile.id,
    id: profile.id,
    displayName: String(profile.display_name || '').trim() || 'عضو انميسا',
    photoURL: await getSignedMediaUrl(profile.photo_url || ''),
    bio: String(profile.bio || ''),
    visibility: profile.visibility || 'public',
    coverURL: await getSignedMediaUrl(profile.cover_url || ''),
    location: String(profile.location || ''),
    handle: String(profile.handle || '').replace(/^@+/, '').toLowerCase(),
    avatarEffect: profile.avatar_effect === 'animated' ? 'animated' : 'default',
    coverEffect: profile.cover_effect === 'animated' ? 'animated' : 'default',
    createdAt: profile.created_at || '',
    updatedAt: profile.updated_at || ''
  };
}

async function resolveItemImage(item) {
  if (!item || typeof item !== 'object') return item;
  const rawImage = String(item.imageUrl || item.image || item.img || '');
  if (!rawImage.startsWith('supabase-storage://')) return item;
  const imageUrl = await getSignedMediaUrl(rawImage).catch(() => '');
  return { ...item, imageUrl, ...(item.image ? { image: imageUrl } : {}), ...(item.img ? { img: imageUrl } : {}) };
}

function mapPostRow(row, profile = {}) {
  return {
    ...(row.post_data && typeof row.post_data === 'object' ? row.post_data : {}),
    id: row.id,
    ownerUid: row.owner_uid || '',
    text: row.text || '',
    mentions: Array.isArray(row.mentions) ? row.mentions : [],
    links: Array.isArray(row.links) ? row.links : [],
    visibility: row.visibility || 'public',
    status: row.status || 'published',
    mediaId: row.media_id || null,
    mediaPath: row.media_path || '',
    mediaUrl: row.media_url || '',
    mediaKind: row.media_kind || '',
    likeCount: Math.max(0, Number(row.like_count) || 0),
    commentCount: Math.max(0, Number(row.comment_count) || 0),
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || '',
    name: profile.visibility === 'private' ? 'عضو انميسا' : (profile.display_name || 'عضو انميسا'),
    handle: profile.visibility === 'private' || !profile.handle ? '' : `@${String(profile.handle).replace(/^@+/, '').toLowerCase()}`,
    avatar: profile.visibility === 'private' ? '' : (profile.photo_url || ''),
    likes: Math.max(0, Number(row.like_count) || 0),
    comments: Math.max(0, Number(row.comment_count) || 0),
    time: formatTime(row.created_at),
    cloud: true
  };
}

async function resolvePost(post) {
  const mediaUrl = await getSignedMediaUrl(post.mediaUrl || post.mediaPath || '').catch(() => post.mediaUrl || '');
  const links = await Promise.all((post.links || []).map(async link => {
    const imageUrl = await getSignedMediaUrl(link?.imageUrl || '').catch(() => link?.imageUrl || '');
    return { ...link, imageUrl };
  }));
  return { ...post, mediaUrl, links };
}

async function mapPostRows(rows) {
  const profileMap = await readProfileRows((rows || []).map(post => post.owner_uid));
  return Promise.all((rows || []).map(async row => {
    const post = mapPostRow(row, profileMap.get(row.owner_uid) || {});
    return resolvePost(post);
  }));
}

async function readPublicPosts({ ownerUid, postId, limit: pageSize = 50 } = {}) {
  ensureSupabaseConfigured();
  let query = supabase.from('posts')
    .select('id,owner_uid,text,mentions,links,visibility,status,media_id,media_path,media_url,media_kind,like_count,comment_count,created_at,updated_at')
    .eq('status', 'published').eq('visibility', 'public')
    .order('created_at', { ascending: false }).limit(pageSize);
  if (ownerUid) query = query.eq('owner_uid', ownerUid);
  if (postId) query = query.eq('id', postId);
  const { data, error } = await query;
  if (error) throw error;
  return mapPostRows(data || []);
}

export function loadPublicAppConfig() {
  return callBackend('getPublicAppConfig');
}

export async function loadOwnWallet() {
  if (!auth.currentUser) throw new Error('تسجيل الدخول مطلوب لقراءة المحفظة.');
  const result = await callBackend('getWallet');
  if (!Number.isSafeInteger(result?.balance) || result.balance < 0) throw new Error('استجابة رصيد المحفظة غير صالحة.');
  return {
    balance: result.balance,
    granted: result.granted === true,
    purchasedItemIds: Array.isArray(result.purchasedItemIds)
      ? result.purchasedItemIds.filter(itemId => typeof itemId === 'string').slice(0, 500)
      : []
  };
}

export async function purchaseStoreItem(itemId) {
  const result = await callBackend('purchaseStoreItem', { itemId: String(itemId || '') });
  if (!Number.isSafeInteger(result?.balance) || result.balance < 0) throw new Error('استجابة رصيد المحفظة غير صالحة.');
  return result;
}

export async function createPaidGroup({ name, description, requestId }) {
  const result = await callBackend('createPaidGroup', {
    name: String(name || ''), description: String(description || ''), requestId: String(requestId || '')
  });
  if (!Number.isSafeInteger(result?.balance) || result.balance < 0 || !result.group?.id) {
    throw new Error('استجابة إنشاء المجموعة غير صالحة.');
  }
  return result;
}

export async function loadPublicCatalog() {
  ensureSupabaseConfigured();
  const names = [
    'anime', 'manga', 'seasons', 'news', 'events', 'groups', 'characters', 'companies',
    'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff', 'support_faqs', 'store_items'
  ];
  const { data, error } = await supabase.from('catalog_items')
    .select('collection_name,id,title,status,position,data,created_at,updated_at')
    .eq('status', 'published').order('position', { ascending: true, nullsFirst: false })
    .order('updated_at', { ascending: false }).limit(1000);
  if (error) throw error;
  const grouped = Object.fromEntries(names.filter(name => name !== 'groups').map(name => [name, []]));
  for (const row of data || []) {
    if (!Object.hasOwn(grouped, row.collection_name)) continue;
    const item = {
      ...(row.data && typeof row.data === 'object' ? row.data : {}),
      id: row.id,
      title: row.title || '',
      status: row.status,
      position: row.position,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
    grouped[row.collection_name].push(await resolveItemImage(item));
  }
  grouped.groups = await loadPublicGroups();
  const byNewest = (field, rows) => rows.sort((first, second) => (asDate(second[field])?.getTime() || 0) - (asDate(first[field])?.getTime() || 0));
  grouped.seasons.sort((first, second) => Number(second.year || 0) - Number(first.year || 0));
  byNewest('publishedAt', grouped.news);
  byNewest('startsAt', grouped.events);
  byNewest('startsAt', grouped.promotions);
  byNewest('endsAt', grouped.stories);
  for (const name of ['home_banners', 'support_faqs', 'store_items']) {
    grouped[name].sort((first, second) => Number(first.position ?? first.order ?? 0) - Number(second.position ?? second.order ?? 0));
  }
  return grouped;
}

export async function loadCommunityData() {
  const uid = auth.currentUser?.uid || '';
  const [posts, likeRows, followRows] = await Promise.all([
    readPublicPosts({ limit: 50 }),
    uid ? supabase.from('likes').select('post_id').eq('user_uid', uid).limit(500) : Promise.resolve({ data: [], error: null }),
    uid ? supabase.from('follows').select('following_uid').eq('follower_uid', uid).limit(500) : Promise.resolve({ data: [], error: null })
  ]);
  if (likeRows.error) throw likeRows.error;
  if (followRows.error) throw followRows.error;
  return {
    posts,
    likedPostIds: new Set((likeRows.data || []).map(row => row.post_id).filter(Boolean)),
    followedUserIds: new Set((followRows.data || []).map(row => row.following_uid).filter(Boolean))
  };
}

function normalizeDirectoryText(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

let publicProfilesCachePromise = null;
export function clearPublicProfilesCache() {
  publicProfilesCachePromise = null;
}
export async function searchPublicProfiles(term = '') {
  const rawSearch = String(term || '').trim().replace(/^@+/, '').toLowerCase();
  const search = normalizeDirectoryText(rawSearch);
  if (!publicProfilesCachePromise) {
    ensureSupabaseConfigured();
    publicProfilesCachePromise = supabase.from('public_profiles')
      .select('id,display_name,photo_url,visibility,handle').eq('visibility', 'public').limit(150)
      .then(async ({ data, error }) => {
        if (error) throw error;
        const rows = await Promise.all((data || []).map(async profile => {
          const handle = String(profile.handle || '').replace(/^@+/, '').toLowerCase();
          return {
            uid: profile.id,
            name: String(profile.display_name || '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'عضو انميسا',
            handle: handle ? `@${handle}` : '',
            avatar: await getSignedMediaUrl(profile.photo_url || '')
          };
        }));
        return rows;
      }).catch(error => {
        publicProfilesCachePromise = null;
        throw error;
      });
  }
  const profiles = await publicProfilesCachePromise;
  return profiles
    .filter(profile => !search
      || normalizeDirectoryText(profile.name).includes(search)
      || String(profile.handle || '').replace(/^@+/, '').toLowerCase().includes(rawSearch))
    .sort((first, second) => {
      const firstName = normalizeDirectoryText(first.name);
      const secondName = normalizeDirectoryText(second.name);
      const firstHandle = String(first.handle || '').replace(/^@+/, '').toLowerCase();
      const secondHandle = String(second.handle || '').replace(/^@+/, '').toLowerCase();
      const firstMatchesStart = firstName.startsWith(search) || Boolean(rawSearch && firstHandle.startsWith(rawSearch));
      const secondMatchesStart = secondName.startsWith(search) || Boolean(rawSearch && secondHandle.startsWith(rawSearch));
      return Number(!firstMatchesStart) - Number(!secondMatchesStart)
        || first.name.localeCompare(second.name, 'ar');
    })
    .slice(0, 8);
}

export async function loadPublicGroups() {
  ensureSupabaseConfigured();
  const { data, error } = await supabase.from('groups')
    .select('id,title,description,status,privacy,staff_only,member_count,owner_uid,created_by_uid,image_url,created_at,updated_at')
    .eq('status', 'published').eq('privacy', 'public').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return Promise.all((data || []).map(async group => {
    const imageUrl = await getSignedMediaUrl(group.image_url || '').catch(() => group.image_url || '');
    return {
      id: group.id,
      title: group.title || '',
      description: group.description || '',
      status: group.status,
      privacy: group.privacy,
      staffOnly: group.staff_only,
      memberCount: group.member_count,
      ownerUid: group.owner_uid || group.created_by_uid || '',
      createdByUid: group.created_by_uid || '',
      imageUrl,
      img: imageUrl,
      createdAt: group.created_at,
      updatedAt: group.updated_at
    };
  }));
}

export async function loadFollowCounts(uid) {
  const profileId = String(uid || '').trim();
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  const result = await callBackend('getFollowCounts', { targetUid: profileId });
  const followers = Number(result?.followers);
  const following = Number(result?.following);
  if (!Number.isFinite(followers) || !Number.isFinite(following)) throw new Error('تعذر التحقق من أعداد المتابعة.');
  return { followers: Math.max(0, Math.trunc(followers)), following: Math.max(0, Math.trunc(following)) };
}

export async function loadOwnFollowList(uid, kind = 'followers') {
  const profileId = String(uid || '').trim();
  const direction = kind === 'following' ? 'following' : 'followers';
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  if (!auth.currentUser || auth.currentUser.uid !== profileId) throw new Error('قائمة المتابعة متاحة لصاحب الحساب فقط.');
  ensureSupabaseConfigured();
  const queryField = direction === 'followers' ? 'following_uid' : 'follower_uid';
  const memberField = direction === 'followers' ? 'follower_uid' : 'following_uid';
  const { data, error } = await supabase.from('follows').select(`${memberField},created_at`)
    .eq(queryField, profileId).order('created_at', { ascending: false }).limit(500);
  if (error) throw error;
  const memberUids = [...new Set((data || []).map(row => String(row[memberField] || '').trim())
    .filter(memberUid => memberUid && memberUid !== profileId))];
  const profiles = await readProfileRows(memberUids);
  return Promise.all(memberUids.map(async memberUid => {
    const profile = profiles.get(memberUid);
    if (!profile || profile.visibility === 'private') return { name: 'حساب خاص', photoURL: '' };
    return {
      name: String(profile.display_name || '').trim() || 'عضو انميسا',
      photoURL: await getSignedMediaUrl(profile.photo_url || '')
    };
  }));
}

export async function loadFollowList(uid, kind = 'followers') {
  const profileId = String(uid || '').trim();
  const direction = kind === 'following' ? 'following' : 'followers';
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  if (auth.currentUser?.uid === profileId) return loadOwnFollowList(profileId, direction);
  const result = await callBackend('getFollowList', { targetUid: profileId, kind: direction });
  if (result?.targetUid !== profileId || !Array.isArray(result.people)) throw new Error('تعذر التحقق من قائمة المتابعة.');
  return Promise.all(result.people.map(async person => ({
    name: String(person?.name || '').trim() || 'عضو انميسا',
    photoURL: await getSignedMediaUrl(person?.photoURL || '')
  })));
}

export async function loadPublicProfile(uid) {
  const profileId = String(uid || '').trim();
  if (!profileId || profileId.includes('/')) return null;
  const profiles = await readProfileRows([profileId]);
  const rawProfile = profiles.get(profileId);
  if (!rawProfile || rawProfile.visibility === 'private') return null;
  const profile = await resolveProfile(rawProfile);
  const posts = await readPublicPosts({ ownerUid: profileId, limit: 50 });
  return {
    uid: profileId,
    name: profile.displayName || 'عضو انميسا',
    handle: profile.handle ? `@${profile.handle}` : '',
    avatar: profile.photoURL || '',
    cover: profile.coverURL || '',
    bio: profile.bio || '',
    location: profile.location || '',
    avatarEffect: profile.avatarEffect || 'default',
    coverEffect: profile.coverEffect || 'default',
    posts
  };
}

export async function loadPublicPost(postId) {
  const id = String(postId || '').trim();
  if (!id || id.includes('/')) return null;
  const posts = await readPublicPosts({ postId: id, limit: 1 });
  return posts[0] || null;
}

export function loadPublicPosts() {
  return readPublicPosts({ limit: 50 });
}

export async function loadPostComments(postId) {
  ensureSupabaseConfigured();
  const { data, error } = await supabase.from('comments')
    .select('id,post_id,owner_uid,text,status,visibility,created_at,updated_at')
    .eq('post_id', String(postId || '')).eq('status', 'published').eq('visibility', 'public')
    .order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  const rows = data || [];
  const profiles = await readProfileRows(rows.map(comment => comment.owner_uid));
  return Promise.all(rows.map(async comment => {
    const profile = profiles.get(comment.owner_uid) || {};
    return {
      id: comment.id,
      postId: comment.post_id,
      ownerUid: comment.owner_uid || '',
      text: comment.text || '',
      status: comment.status,
      visibility: comment.visibility,
      createdAt: comment.created_at,
      updatedAt: comment.updated_at,
      name: profile.visibility === 'private' ? 'عضو انميسا' : (profile.display_name || 'عضو انميسا'),
      img: profile.visibility === 'private' ? '' : await getSignedMediaUrl(profile.photo_url || ''),
      time: formatTime(comment.created_at)
    };
  }));
}

export async function createCommunityPost(text, mentions = [], links = []) {
  const result = await callBackend('createPost', {
    text: String(text || '').trim(),
    mentions: Array.isArray(mentions) ? mentions.map(String) : [],
    links: Array.isArray(links) ? links.map(link => ({ type: String(link?.type || ''), id: String(link?.id || '') })) : [],
    visibility: 'public'
  });
  const user = auth.currentUser || {};
  return {
    ...result,
    id: String(result?.id || ''),
    name: user.displayName || user.email?.split('@')[0] || 'عضو انميسا',
    handle: '',
    avatar: user.photoURL || '',
    likes: Math.max(0, Number(result?.likeCount) || 0),
    comments: Math.max(0, Number(result?.commentCount) || 0),
    time: 'الآن',
    cloud: true
  };
}

export function createPostComment(postId, text) {
  return callBackend('addComment', { postId: String(postId || ''), text: String(text || '').trim() });
}

export function toggleCloudPostLike(postId) {
  return callBackend('togglePostLike', { postId: String(postId || '') });
}

export function toggleCloudFollow(targetUid) {
  if (!auth.currentUser) return Promise.reject(new Error('تسجيل الدخول مطلوب.'));
  return callBackend('toggleFollow', { targetUid: String(targetUid || '') });
}

export function submitContentReport(targetType, targetId, reason, details = '') {
  return callBackend('createReport', {
    targetType,
    targetId: String(targetId || ''),
    reason: String(reason || '').trim(),
    details: String(details || '').trim()
  });
}

export async function searchChatProfiles(query = '') {
  const text = String(query || '').trim();
  if (text.length < 2) return [];
  const rows = await callBackend('searchChatProfiles', { query: text, limit: 12 });
  if (!Array.isArray(rows)) throw new Error('استجابة البحث عن الأعضاء غير صالحة.');
  const people = await Promise.all(rows.map(async person => ({
    uid: String(person?.uid || ''),
    name: String(person?.name || '').trim() || 'عضو انميسا',
    userHandle: String(person?.userHandle || person?.handle || ''),
    avatar: await getSignedMediaUrl(person?.avatar || '').catch(() => '')
  })));
  return people.filter(person => person.uid);
}

export async function loadChatInbox() {
  const rows = await callBackend('listChatConversations');
  if (!Array.isArray(rows)) throw new Error('استجابة صندوق المحادثات غير صالحة.');
  return Promise.all(rows.map(async row => {
    const kind = row?.kind === 'group' ? 'group' : 'direct';
    const lastMessageAt = row?.lastMessageAt || row?.time || '';
    const avatar = await getSignedMediaUrl(row?.avatar || '').catch(() => '');
    return {
      id: String(row?.id || row?.conversationId || ''),
      conversationId: String(row?.conversationId || row?.id || ''),
      kind,
      groupId: String(row?.groupId || ''),
      targetUid: String(row?.targetUid || ''),
      name: String(row?.name || (kind === 'group' ? 'مجموعة' : 'عضو انميسا')),
      title: String(row?.title || ''),
      description: String(row?.description || ''),
      img: avatar,
      avatar,
      userHandle: String(row?.userHandle || row?.handle || ''),
      preview: String(row?.preview || ''),
      lastMessageAt,
      time: formatTime(lastMessageAt),
      unread: Math.max(0, Math.trunc(Number(row?.unread) || 0)),
      pinned: row?.pinned === true,
      muted: row?.muted === true,
      blocked: row?.blocked === true,
      blockedByOther: row?.blockedByOther === true,
      canSend: row?.canSend !== false,
      staffOnly: row?.staffOnly === true,
      role: String(row?.role || ''),
      members: Math.max(0, Math.trunc(Number(row?.members) || 0))
    };
  })).then(conversations => conversations.filter(chat => chat.id));
}

function formatChatClock(value) {
  const date = asDate(value);
  return date ? date.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' }) : '';
}

export async function loadChatMessages(conversationId, { before = null, limit = 80 } = {}) {
  const id = String(conversationId || '').trim();
  if (!id || id.includes('/')) throw new Error('معرّف المحادثة غير صالح.');
  const result = await callBackend('listChatMessages', { conversationId: id, before, limit });
  const rows = Array.isArray(result) ? result : Array.isArray(result?.messages) ? result.messages : null;
  if (!rows) throw new Error('استجابة رسائل المحادثة غير صالحة.');
  return Promise.all(rows.map(async row => {
    const createdAt = row?.createdAt || row?.created_at || '';
    const mediaURL = await getSignedMediaUrl(row?.mediaURL || row?.mediaUrl || '').catch(() => '');
    const avatar = await getSignedMediaUrl(row?.avatar || row?.img || '').catch(() => '');
    const messageType = String(row?.messageType || row?.message_type || 'text');
    return {
      id: String(row?.id || ''),
      conversationId: String(row?.conversationId || row?.conversation_id || id),
      senderUid: String(row?.senderUid || row?.sender_uid || ''),
      name: String(row?.name || 'عضو انميسا'),
      img: avatar,
      messageType,
      text: String(row?.text || ''),
      sticker: String(row?.sticker || ''),
      voice: row?.voice === true || messageType === 'voice',
      duration: Math.max(0, Math.trunc(Number(row?.duration) || 0)),
      mediaURL,
      mediaType: String(row?.mediaType || row?.media_type || messageType),
      fileName: String(row?.fileName || row?.file_name || ''),
      mine: row?.mine === true,
      createdAt,
      time: formatChatClock(createdAt)
    };
  }));
}

export function openDirectChat(targetUid) {
  return callBackend('openDirectChat', { targetUid: String(targetUid || '') });
}

export function joinChatGroup(groupId) {
  return callBackend('joinChatGroup', { groupId: String(groupId || '') });
}

export async function loadChatGroupMembers(groupId) {
  const rows = await callBackend('listChatGroupMembers', { groupId: String(groupId || '') });
  if (!Array.isArray(rows)) throw new Error('استجابة أعضاء المجموعة غير صالحة.');
  return Promise.all(rows.map(async member => ({
    uid: String(member?.uid || ''),
    name: String(member?.name || '').trim() || 'عضو انميسا',
    handle: '',
    img: await getSignedMediaUrl(member?.avatar || '').catch(() => ''),
    role: String(member?.role || 'member'),
    following: false
  })));
}

export function sendChatMessage({ conversationId, messageType, body = '', payload = {}, mediaId = null }) {
  return callBackend('sendChatMessage', { conversationId, messageType, body, payload, mediaId });
}

export function setChatPreferences(conversationId, preferences = {}) {
  return callBackend('setChatPreferences', { conversationId, ...preferences });
}

export function clearChatHistory(conversationId) {
  return callBackend('clearChatHistory', { conversationId });
}

export function archiveChat(conversationId) {
  return callBackend('archiveChat', { conversationId });
}

export async function uploadChatMedia(conversationId, file, mediaKind) {
  const id = String(conversationId || '').trim();
  if (!id || id.includes('/') || !file || !['image','video','voice'].includes(mediaKind)) {
    throw new Error('تعذر التحقق من المحادثة أو المرفق.');
  }
  const contentType = String(file.type || '').split(';')[0].trim().toLowerCase();
  const prepared = await callBackend('prepareChatMedia', {
    conversationId: id,
    mediaKind,
    contentType,
    sizeBytes: Number(file.size) || 0,
    fileName: String(file.name || (mediaKind === 'voice' ? 'voice-note' : 'مرفق'))
  });
  if (!prepared?.mediaId || !prepared?.path || prepared.contentType !== contentType) {
    throw new Error('تعذر تجهيز المرفق للرفع الآمن.');
  }
  const { error } = await supabase.storage.from('anmessa-files').upload(prepared.path, file, {
    cacheControl: '3600',
    contentType: prepared.contentType,
    upsert: false
  });
  if (error) throw error;
  await callBackend('completeChatMedia', { mediaId: prepared.mediaId });
  return { mediaId: String(prepared.mediaId), path: String(prepared.path), mediaKind };
}
