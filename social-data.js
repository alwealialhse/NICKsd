import { auth, callAppApi, supabase } from './supabase-client.js';
import { resolveMediaUrls } from './media-storage.js';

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

function mapProfile(row) {
  if (!row) return null;
  return {
    uid: row.id,
    displayName: row.display_name || '',
    photoURL: row.photo_url || '',
    visibility: row.visibility || 'public',
    bio: row.bio || '',
    avatarMediaId: row.avatar_media_id || '',
    coverMediaId: row.cover_media_id || '',
    coverURL: row.cover_url || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapCatalog(row) {
  return {
    ...(row?.data && typeof row.data === 'object' ? row.data : {}),
    id: String(row?.id || ''),
    title: String(row?.title || row?.data?.title || ''),
    status: row?.status || row?.data?.status || 'published',
    imageMediaId: row?.image_media_id || row?.data?.imageMediaId || '',
    position: row?.position ?? row?.data?.position ?? row?.data?.order ?? 0,
    createdAt: row?.created_at,
    updatedAt: row?.updated_at
  };
}

function mapGroup(row) {
  const source = row?.group_data && typeof row.group_data === 'object' ? row.group_data : {};
  return {
    ...source,
    id: String(row?.id || ''),
    title: String(row?.title || source.title || ''),
    name: String(source.name || row?.title || ''),
    description: String(row?.description || source.description || ''),
    status: row?.status || source.status || 'published',
    privacy: row?.privacy || source.privacy || 'public',
    staffOnly: row?.staff_only === true || source.staffOnly === true,
    memberCount: Number(row?.member_count ?? source.memberCount ?? source.count ?? 0),
    count: Number(row?.member_count ?? source.memberCount ?? source.count ?? 0),
    ownerUid: String(row?.owner_uid || source.ownerUid || ''),
    createdByUid: String(row?.created_by_uid || source.createdByUid || ''),
    imageMediaId: row?.image_media_id || source.imageMediaId || '',
    imageUrl: row?.image_url || source.imageUrl || '',
    createdAt: row?.created_at || source.createdAt,
    updatedAt: row?.updated_at || source.updatedAt
  };
}

function mapPost(row) {
  return {
    ...(row?.post_data && typeof row.post_data === 'object' ? row.post_data : {}),
    id: String(row?.id || ''),
    ownerUid: String(row?.owner_uid || ''),
    text: String(row?.text || ''),
    mentions: Array.isArray(row?.mentions) ? row.mentions : [],
    links: Array.isArray(row?.links) ? row.links : [],
    visibility: row?.visibility || 'public',
    status: row?.status || 'published',
    mediaId: row?.media_id || '',
    mediaPath: row?.media_path || '',
    mediaUrl: row?.media_url || '',
    mediaKind: row?.media_kind || '',
    likeCount: Math.max(0, Number(row?.like_count) || 0),
    commentCount: Math.max(0, Number(row?.comment_count) || 0),
    createdAt: row?.created_at,
    updatedAt: row?.updated_at
  };
}

function mapComment(row) {
  return {
    ...(row?.comment_data && typeof row.comment_data === 'object' ? row.comment_data : {}),
    id: String(row?.id || ''),
    ownerUid: String(row?.owner_uid || ''),
    postId: String(row?.post_id || ''),
    text: String(row?.text || ''),
    status: row?.status || 'published',
    visibility: row?.visibility || 'public',
    createdAt: row?.created_at,
    updatedAt: row?.updated_at
  };
}

async function readPublished(name, groupOnly = false) {
  if (name === 'groups') {
    let query = supabase.from('groups').select('*').eq('status', 'published');
    if (groupOnly) query = query.eq('privacy', 'public');
    const { data, error } = await query.limit(100);
    if (error) throw error;
    return (data || []).map(mapGroup);
  }
  const { data, error } = await supabase.from('catalog_items')
    .select('*').eq('collection_name', name).eq('status', 'published').limit(100);
  if (error) throw error;
  return (data || []).map(mapCatalog);
}

async function mediaUrlMap(mediaIds, download = false) {
  const uniqueIds = [...new Set((mediaIds || []).filter(value => typeof value === 'string' && value))];
  if (!uniqueIds.length) return {};
  try { return await resolveMediaUrls(uniqueIds, { download }); }
  catch { return {}; }
}

function hydrateProfileRows(profiles, urls) {
  return profiles.map(([uid, profile]) => [uid, profile ? {
    ...profile,
    photoURL: profile.avatarMediaId ? urls[profile.avatarMediaId] || '' : String(profile.photoURL || '')
  } : profile]);
}

function hydratePosts(rows, urls, downloadUrls = {}) {
  return rows.map(post => post.mediaId ? {
    ...post,
    mediaUrl: urls[post.mediaId] || '',
    mediaDownloadUrl: downloadUrls[post.mediaId] || ''
  } : post);
}

async function hydrateCatalogMedia(catalog) {
  const allRows = Object.values(catalog).flat();
  const urls = await mediaUrlMap(allRows.map(item => item.imageMediaId));
  for (const item of allRows) {
    if (item.imageMediaId) item.imageUrl = urls[item.imageMediaId] || '';
  }
  return catalog;
}

async function hydratePostCollection(rows, profileEntries = []) {
  const mediaIds = rows.map(post => post.mediaId);
  const avatarMediaIds = profileEntries.map(([, profile]) => profile?.avatarMediaId);
  const [urls, downloadUrls, profileUrls] = await Promise.all([
    mediaUrlMap(mediaIds), mediaUrlMap(mediaIds, true), mediaUrlMap(avatarMediaIds)
  ]);
  return { posts: hydratePosts(rows, urls, downloadUrls), profiles: hydrateProfileRows(profileEntries, profileUrls) };
}

export function loadPublicAppConfig() {
  return callAppApi('getPublicAppConfig');
}

export async function loadOwnWallet() {
  if (!auth.currentUser) throw new Error('تسجيل الدخول مطلوب لقراءة المحفظة.');
  const result = await callAppApi('getWallet');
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
  const result = await callAppApi('purchaseStoreItem', { itemId: String(itemId || '') });
  if (!Number.isSafeInteger(result?.balance) || result.balance < 0) throw new Error('استجابة رصيد المحفظة غير صالحة.');
  return result;
}

export async function createPaidGroup({ name, description, requestId }) {
  const result = await callAppApi('createPaidGroup', {
    name: String(name || ''), description: String(description || ''), requestId: String(requestId || '')
  });
  if (!Number.isSafeInteger(result?.balance) || result.balance < 0 || !result.group?.id) throw new Error('استجابة إنشاء المجموعة غير صالحة.');
  return result;
}

export async function loadPublicCatalog() {
  const names = [
    'anime', 'manga', 'seasons', 'news', 'events', 'groups', 'characters', 'companies',
    'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff', 'support_faqs', 'store_items'
  ];
  const collections = await Promise.all(names.map(name => readPublished(name, name === 'groups')));
  const catalog = Object.fromEntries(names.map((name, index) => [name, collections[index]]));
  await hydrateCatalogMedia(catalog);
  const byNewest = (field, rows) => rows.sort((first, second) => (asDate(second[field])?.getTime() || 0) - (asDate(first[field])?.getTime() || 0));
  catalog.seasons.sort((first, second) => Number(second.year || 0) - Number(first.year || 0));
  byNewest('publishedAt', catalog.news);
  byNewest('startsAt', catalog.events);
  byNewest('startsAt', catalog.promotions);
  byNewest('endsAt', catalog.stories);
  for (const name of ['home_banners', 'support_faqs', 'store_items']) {
    catalog[name].sort((first, second) => Number(first.position ?? first.order ?? 0) - Number(second.position ?? second.order ?? 0));
  }
  return catalog;
}

async function publicProfilesByIds(ids) {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (!uniqueIds.length) return [];
  const { data, error } = await supabase.from('public_profiles')
    .select('id,display_name,photo_url,visibility,bio,avatar_media_id,cover_media_id,cover_url')
    .in('id', uniqueIds);
  if (error) throw error;
  return (data || []).map(row => [row.id, mapProfile(row)]);
}

export async function loadCommunityData() {
  const user = auth.currentUser;
  const { data: postRows, error: postError } = await supabase.from('posts').select('*')
    .eq('status', 'published').eq('visibility', 'public').order('created_at', { ascending: false }).limit(50);
  if (postError) throw postError;
  const rows = (postRows || []).map(mapPost);
  const ownerIds = [...new Set(rows.map(post => post.ownerUid).filter(Boolean))];
  const [profiles, likeResult, followResult] = await Promise.all([
    publicProfilesByIds(ownerIds),
    user ? supabase.from('likes').select('post_id').eq('user_uid', user.uid).limit(500) : Promise.resolve({ data: [], error: null }),
    user ? supabase.from('follows').select('following_uid').eq('follower_uid', user.uid).limit(500) : Promise.resolve({ data: [], error: null })
  ]);
  if (likeResult.error) throw likeResult.error;
  if (followResult.error) throw followResult.error;
  const hydrated = await hydratePostCollection(rows, profiles);
  const profileMap = new Map(hydrated.profiles);
  const posts = hydrated.posts.map(post => {
    const profile = profileMap.get(post.ownerUid) || {};
    const publicProfile = profile.visibility === 'private' ? {} : profile;
    return {
      ...post,
      name: publicProfile.displayName || 'عضو انميسا',
      handle: '',
      avatar: publicProfile.photoURL || '',
      likes: Math.max(0, Number(post.likeCount) || 0),
      comments: Math.max(0, Number(post.commentCount) || 0),
      time: formatTime(post.createdAt),
      cloud: true
    };
  });
  return {
    posts,
    likedPostIds: new Set((likeResult.data || []).map(row => row.post_id).filter(Boolean)),
    followedUserIds: new Set((followResult.data || []).map(row => row.following_uid).filter(Boolean))
  };
}

function normalizeDirectoryText(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

let publicProfilesCachePromise = null;
export async function searchPublicProfiles(term = '') {
  const search = normalizeDirectoryText(String(term || '').replace(/^@/, ''));
  if (!publicProfilesCachePromise) {
    publicProfilesCachePromise = (async () => {
      const { data, error } = await supabase.from('public_profiles')
        .select('id,display_name,photo_url,avatar_media_id,visibility').eq('visibility', 'public').limit(150);
      if (error) throw error;
      const rows = data || [];
      const urls = await mediaUrlMap(rows.map(row => row.avatar_media_id));
      return rows.map(row => ({
        uid: row.id,
        name: String(row.display_name || '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'عضو انميسا',
        avatar: row.avatar_media_id ? urls[row.avatar_media_id] || '' : String(row.photo_url || '')
      }));
    })().catch(error => {
      publicProfilesCachePromise = null;
      throw error;
    });
  }
  const profiles = await publicProfilesCachePromise;
  return profiles
    .filter(profile => !search || normalizeDirectoryText(profile.name).includes(search))
    .sort((first, second) => {
      const firstName = normalizeDirectoryText(first.name);
      const secondName = normalizeDirectoryText(second.name);
      return Number(!firstName.startsWith(search)) - Number(!secondName.startsWith(search))
        || first.name.localeCompare(second.name, 'ar');
    })
    .slice(0, 8);
}

export async function loadPublicGroups() {
  const groups = await readPublished('groups', true);
  const catalog = await hydrateCatalogMedia({ groups });
  return catalog.groups;
}

export async function loadFollowCounts(uid) {
  const profileId = String(uid || '').trim();
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  const result = await callAppApi('getFollowCounts', { targetUid: profileId });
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
  const result = await callAppApi('getFollowList', { targetUid: profileId, kind: direction });
  if (!Array.isArray(result?.people)) throw new Error('تعذر التحقق من قائمة المتابعة.');
  const urls = await mediaUrlMap(result.people.map(person => person?.avatarMediaId));
  return result.people.map(person => ({
    name: String(person?.name || '').trim() || 'عضو انميسا',
    photoURL: person?.avatarMediaId ? urls[person.avatarMediaId] || '' : String(person?.photoURL || '').trim()
  }));
}

export async function loadFollowList(uid, kind = 'followers') {
  const profileId = String(uid || '').trim();
  const direction = kind === 'following' ? 'following' : 'followers';
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  const result = await callAppApi('getFollowList', { targetUid: profileId, kind: direction });
  if (result?.targetUid !== profileId || !Array.isArray(result.people)) throw new Error('تعذر التحقق من قائمة المتابعة.');
  const urls = await mediaUrlMap(result.people.map(person => person?.avatarMediaId));
  return result.people.map(person => ({
    name: String(person?.name || '').trim() || 'عضو انميسا',
    photoURL: person?.avatarMediaId ? urls[person.avatarMediaId] || '' : String(person?.photoURL || '').trim()
  }));
}

export async function loadPublicProfile(uid) {
  const profileId = String(uid || '').trim();
  if (!profileId || profileId.includes('/')) return null;
  const { data: profileRow, error: profileError } = await supabase.from('public_profiles')
    .select('id,display_name,photo_url,bio,visibility,avatar_media_id,cover_media_id,cover_url')
    .eq('id', profileId).maybeSingle();
  if (profileError) throw profileError;
  if (!profileRow || profileRow.visibility === 'private') return null;
  const { data: postRows, error: postError } = await supabase.from('posts').select('*')
    .eq('owner_uid', profileId).eq('status', 'published').eq('visibility', 'public')
    .order('created_at', { ascending: false }).limit(50);
  if (postError) throw postError;
  const rawProfile = mapProfile(profileRow);
  const rows = (postRows || []).map(mapPost);
  const [profileUrls, hydrated] = await Promise.all([
    mediaUrlMap([rawProfile.avatarMediaId, rawProfile.coverMediaId]),
    hydratePostCollection(rows, [[profileId, rawProfile]])
  ]);
  const profile = {
    ...rawProfile,
    photoURL: rawProfile.avatarMediaId ? profileUrls[rawProfile.avatarMediaId] || '' : rawProfile.photoURL,
    coverURL: rawProfile.coverMediaId ? profileUrls[rawProfile.coverMediaId] || '' : rawProfile.coverURL
  };
  const posts = hydrated.posts.map(post => ({
    ...post, name: profile.displayName || 'عضو انميسا', handle: '', avatar: profile.photoURL || '',
    likes: Math.max(0, Number(post.likeCount) || 0), comments: Math.max(0, Number(post.commentCount) || 0),
    time: formatTime(post.createdAt), cloud: true
  }));
  return { uid: profileId, name: profile.displayName || 'عضو انميسا', avatar: profile.photoURL || '', cover: profile.coverURL, bio: profile.bio, posts };
}

export async function loadPublicPost(postId) {
  const id = String(postId || '').trim();
  if (!id || id.includes('/')) return null;
  const { data: row, error } = await supabase.from('posts').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!row) return null;
  const post = mapPost(row);
  if (post.status !== 'published' || post.visibility !== 'public') return null;
  const profiles = post.ownerUid ? await publicProfilesByIds([post.ownerUid]) : [];
  const rawProfile = profiles[0]?.[1] || {};
  const hydrated = await hydratePostCollection([post], [[post.ownerUid || '', rawProfile]]);
  const publicProfile = hydrated.profiles[0]?.[1] || {};
  return {
    ...hydrated.posts[0], id, name: publicProfile.displayName || 'عضو انميسا', handle: '',
    avatar: publicProfile.photoURL || '', likes: Math.max(0, Number(post.likeCount) || 0),
    comments: Math.max(0, Number(post.commentCount) || 0), time: formatTime(post.createdAt), cloud: true
  };
}

export async function loadPublicPosts() {
  const { data, error } = await supabase.from('posts').select('*').eq('status', 'published')
    .eq('visibility', 'public').order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  const rows = (data || []).map(mapPost);
  const profiles = await publicProfilesByIds(rows.map(post => post.ownerUid));
  const hydrated = await hydratePostCollection(rows, profiles);
  const profileMap = new Map(hydrated.profiles);
  return hydrated.posts.map(post => {
    const profile = profileMap.get(post.ownerUid) || {};
    const publicProfile = profile.visibility === 'private' ? {} : profile;
    return {
      ...post, name: publicProfile.displayName || 'عضو انميسا', handle: '', avatar: publicProfile.photoURL || '',
      likes: Math.max(0, Number(post.likeCount) || 0), comments: Math.max(0, Number(post.commentCount) || 0),
      time: formatTime(post.createdAt), cloud: true
    };
  });
}

export async function loadPostComments(postId) {
  const { data, error } = await supabase.from('comments').select('*').eq('post_id', String(postId))
    .eq('status', 'published').eq('visibility', 'public').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  const rows = (data || []).map(mapComment);
  const profiles = await publicProfilesByIds(rows.map(comment => comment.ownerUid));
  const profileUrls = await mediaUrlMap(profiles.map(([, profile]) => profile?.avatarMediaId));
  const profileMap = new Map(hydrateProfileRows(profiles, profileUrls));
  return rows.map(comment => {
    const profile = profileMap.get(comment.ownerUid) || {};
    return { ...comment, name: profile.displayName || 'عضو انميسا', img: profile.photoURL || '', time: formatTime(comment.createdAt) };
  });
}

export async function createCommunityPost(text, mentions = [], links = [], mediaId = '') {
  const post = await callAppApi('createPost', {
    text: String(text || '').trim(),
    mentions: Array.isArray(mentions) ? mentions.map(String) : [],
    links: Array.isArray(links) ? links.map(link => ({ type: String(link?.type || ''), id: String(link?.id || '') })) : [],
    ...(mediaId ? { mediaId: String(mediaId) } : {}), visibility: 'public'
  });
  if (!post?.mediaId) return post;
  const [urls, downloadUrls] = await Promise.all([mediaUrlMap([post.mediaId]), mediaUrlMap([post.mediaId], true)]);
  return { ...post, mediaUrl: urls[post.mediaId] || '', mediaDownloadUrl: downloadUrls[post.mediaId] || '' };
}

export function createPostComment(postId, text) {
  return callAppApi('addComment', { postId: String(postId || ''), text: String(text || '').trim() });
}

export function toggleCloudPostLike(postId) {
  return callAppApi('togglePostLike', { postId: String(postId || '') });
}

export function toggleCloudFollow(targetUid) {
  if (!auth.currentUser) return Promise.reject(new Error('تسجيل الدخول مطلوب.'));
  return callAppApi('toggleFollow', { targetUid: String(targetUid || '') });
}

export function submitContentReport(targetType, targetId, reason, details = '') {
  return callAppApi('createReport', {
    targetType, targetId: String(targetId || ''), reason: String(reason || '').trim(), details: String(details || '').trim()
  });
}
