import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where
} from 'firebase/firestore';
import { auth, callFirebaseFunction, db } from './firebase.js';

function asDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const parsed = new Date(value);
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

async function readPublished(name, groupOnly = false) {
  const filters = [where('status', '==', 'published')];
  if (groupOnly) filters.push(where('privacy', '==', 'public'));
  const snapshot = await getDocs(query(collection(db, name), ...filters, limit(100)));
  return snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
}

export function loadPublicAppConfig() {
  return callFirebaseFunction('getPublicAppConfig');
}

export async function loadOwnWallet() {
  if (!auth.currentUser) throw new Error('تسجيل الدخول مطلوب لقراءة المحفظة.');
  const result = await callFirebaseFunction('getWallet');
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
  const result = await callFirebaseFunction('purchaseStoreItem', { itemId: String(itemId || '') });
  if (!Number.isSafeInteger(result?.balance) || result.balance < 0) throw new Error('استجابة رصيد المحفظة غير صالحة.');
  return result;
}

export async function createPaidGroup({ name, description, requestId }) {
  const result = await callFirebaseFunction('createPaidGroup', {
    name: String(name || ''),
    description: String(description || ''),
    requestId: String(requestId || '')
  });
  if (!Number.isSafeInteger(result?.balance) || result.balance < 0 || !result.group?.id) {
    throw new Error('استجابة إنشاء المجموعة غير صالحة.');
  }
  return result;
}

export async function loadPublicCatalog() {
  const names = [
    'anime', 'manga', 'seasons', 'news', 'events', 'groups', 'characters', 'companies',
    'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff', 'support_faqs', 'store_items'
  ];
  const collections = await Promise.all(names.map(name => readPublished(name, name === 'groups')));
  const catalog = Object.fromEntries(names.map((name, index) => [name, collections[index]]));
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

export async function loadCommunityData() {
  const user = auth.currentUser;
  const postsQuery = query(
    collection(db, 'posts'),
    where('status', '==', 'published'),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  const [postSnapshot, likeSnapshot, followSnapshot] = await Promise.all([
    getDocs(postsQuery),
    user ? getDocs(query(collection(db, 'likes'), where('userUid', '==', user.uid), limit(500))) : Promise.resolve(null),
    user ? getDocs(query(collection(db, 'follows'), where('followerUid', '==', user.uid), limit(500))) : Promise.resolve(null)
  ]);
  const rows = postSnapshot.docs.map(snapshot => ({ id: snapshot.id, ...snapshot.data() }));
  const ownerIds = [...new Set(rows.map(post => post.ownerUid).filter(Boolean))];
  const profiles = await Promise.all(ownerIds.map(async uid => {
    try {
      const snapshot = await getDoc(doc(db, 'users', uid));
      return [uid, snapshot.exists() ? snapshot.data() : null];
    } catch { return [uid, null]; }
  }));
  const profileMap = new Map(profiles);
  const posts = rows.map(post => {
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
    likedPostIds: new Set((likeSnapshot?.docs || []).map(snapshot => snapshot.data().postId).filter(Boolean)),
    followedUserIds: new Set((followSnapshot?.docs || []).map(snapshot => snapshot.data().followingUid).filter(Boolean))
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
    publicProfilesCachePromise = getDocs(query(
      collection(db, 'users'),
      where('visibility', '==', 'public'),
      limit(150)
    )).then(snapshot => snapshot.docs.map(document => {
      const profile = document.data();
      return {
        uid: document.id,
        name: String(profile.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'عضو انميسا',
        avatar: String(profile.photoURL || '')
      };
    })).catch(error => {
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
  return readPublished('groups', true);
}

export async function loadFollowCounts(uid) {
  const profileId = String(uid || '').trim();
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  const result = await callFirebaseFunction('getFollowCounts', { targetUid: profileId });
  const followers = Number(result?.followers);
  const following = Number(result?.following);
  if (!Number.isFinite(followers) || !Number.isFinite(following)) throw new Error('تعذر التحقق من أعداد المتابعة.');
  return {
    followers: Math.max(0, Math.trunc(followers)),
    following: Math.max(0, Math.trunc(following))
  };
}

export async function loadOwnFollowList(uid, kind = 'followers') {
  const profileId = String(uid || '').trim();
  const direction = kind === 'following' ? 'following' : 'followers';
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  if (!auth.currentUser || auth.currentUser.uid !== profileId) throw new Error('قائمة المتابعة متاحة لصاحب الحساب فقط.');

  const queryField = direction === 'followers' ? 'followingUid' : 'followerUid';
  const memberField = direction === 'followers' ? 'followerUid' : 'followingUid';
  const relationships = await getDocs(query(collection(db, 'follows'), where(queryField, '==', profileId), limit(500)));
  const memberUids = [...new Set(relationships.docs
    .map(snapshot => String(snapshot.data()?.[memberField] || '').trim())
    .filter(memberUid => memberUid && memberUid !== profileId))];

  return Promise.all(memberUids.map(async memberUid => {
    try {
      const profileSnapshot = await getDoc(doc(db, 'users', memberUid));
      if (!profileSnapshot.exists()) return { name: 'عضو انميسا', photoURL: '' };
      const profile = profileSnapshot.data();
      if (profile.visibility === 'private') return { name: 'حساب خاص', photoURL: '' };
      return {
        name: String(profile.displayName || '').trim() || 'عضو انميسا',
        photoURL: String(profile.photoURL || '').trim()
      };
    } catch {
      return { name: 'حساب خاص', photoURL: '' };
    }
  }));
}

export async function loadFollowList(uid, kind = 'followers') {
  const profileId = String(uid || '').trim();
  const direction = kind === 'following' ? 'following' : 'followers';
  if (!profileId || profileId.includes('/')) throw new Error('معرّف الملف الشخصي غير صالح.');
  if (auth.currentUser?.uid === profileId) return loadOwnFollowList(profileId, direction);

  const result = await callFirebaseFunction('getFollowList', { targetUid: profileId, kind: direction });
  if (result?.targetUid !== profileId || !Array.isArray(result.people)) throw new Error('تعذر التحقق من قائمة المتابعة.');
  return result.people.map(person => ({
    name: String(person?.name || '').trim() || 'عضو انميسا',
    photoURL: String(person?.photoURL || '').trim()
  }));
}

export async function loadPublicProfile(uid) {
  const profileId = String(uid || '').trim();
  if (!profileId || profileId.includes('/')) return null;
  const profileSnapshot = await getDoc(doc(db, 'users', profileId));
  if (!profileSnapshot.exists()) return null;
  const profile = profileSnapshot.data();
  if (profile.visibility === 'private') return null;
  const postSnapshot = await getDocs(query(
    collection(db, 'posts'),
    where('ownerUid', '==', profileId),
    where('status', '==', 'published'),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(50)
  ));
  const posts = postSnapshot.docs.map(document => {
    const post = document.data();
    return {
      ...post,
      id: document.id,
      name: profile.displayName || 'عضو انميسا',
      handle: '',
      avatar: profile.photoURL || '',
      likes: Math.max(0, Number(post.likeCount) || 0),
      comments: Math.max(0, Number(post.commentCount) || 0),
      time: formatTime(post.createdAt),
      cloud: true
    };
  });
  return {
    uid: profileId,
    name: profile.displayName || 'عضو انميسا',
    avatar: profile.photoURL || '',
    cover: typeof profile.coverURL === 'string' ? profile.coverURL : '',
    bio: typeof profile.bio === 'string' ? profile.bio : '',
    posts
  };
}

export async function loadPublicPost(postId) {
  const id = String(postId || '').trim();
  if (!id || id.includes('/')) return null;
  const postSnapshot = await getDoc(doc(db, 'posts', id));
  if (!postSnapshot.exists()) return null;
  const post = postSnapshot.data();
  if (post.status !== 'published' || post.visibility !== 'public') return null;
  let profile = {};
  if (post.ownerUid) {
    try {
      const profileSnapshot = await getDoc(doc(db, 'users', post.ownerUid));
      if (profileSnapshot.exists() && profileSnapshot.data().visibility !== 'private') profile = profileSnapshot.data();
    } catch { /* A post remains publicly readable even if its author profile is private. */ }
  }
  return {
    ...post,
    id: postSnapshot.id,
    name: profile.displayName || 'عضو انميسا',
    handle: '',
    avatar: profile.photoURL || '',
    likes: Math.max(0, Number(post.likeCount) || 0),
    comments: Math.max(0, Number(post.commentCount) || 0),
    time: formatTime(post.createdAt),
    cloud: true
  };
}

export async function loadPublicPosts() {
  const snapshot = await getDocs(query(
    collection(db, 'posts'),
    where('status', '==', 'published'),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(50)
  ));
  const rows = snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
  const ownerIds = [...new Set(rows.map(post => post.ownerUid).filter(Boolean))];
  const profiles = await Promise.all(ownerIds.map(async uid => {
    try {
      const profile = await getDoc(doc(db, 'users', uid));
      return [uid, profile.exists() ? profile.data() : null];
    } catch { return [uid, null]; }
  }));
  const profileMap = new Map(profiles);
  return rows.map(post => {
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
}

export async function loadPostComments(postId) {
  const snapshot = await getDocs(query(
    collection(db, 'comments'),
    where('postId', '==', String(postId)),
    where('status', '==', 'published'),
    where('visibility', '==', 'public'),
    limit(100)
  ));
  const rows = snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
  const ownerIds = [...new Set(rows.map(comment => comment.ownerUid).filter(Boolean))];
  const profiles = await Promise.all(ownerIds.map(async uid => {
    try {
      const profile = await getDoc(doc(db, 'users', uid));
      return [uid, profile.exists() ? profile.data() : null];
    } catch { return [uid, null]; }
  }));
  const profileMap = new Map(profiles);
  return rows
    .sort((first, second) => (asDate(second.createdAt)?.getTime() || 0) - (asDate(first.createdAt)?.getTime() || 0))
    .map(comment => {
      const profile = profileMap.get(comment.ownerUid) || {};
      return {
        ...comment,
        name: profile.displayName || 'عضو انميسا',
        img: profile.photoURL || '',
        time: formatTime(comment.createdAt)
      };
    });
}

export function createCommunityPost(text, mentions = [], links = []) {
  return callFirebaseFunction('createPost', {
    text: String(text || '').trim(),
    mentions: Array.isArray(mentions) ? mentions.map(String) : [],
    links: Array.isArray(links) ? links.map(link => ({ type: String(link?.type || ''), id: String(link?.id || '') })) : [],
    visibility: 'public'
  });
}

export function createPostComment(postId, text) {
  return callFirebaseFunction('addComment', { postId: String(postId || ''), text: String(text || '').trim() });
}

export function toggleCloudPostLike(postId) {
  return callFirebaseFunction('togglePostLike', { postId: String(postId || '') });
}

export function toggleCloudFollow(targetUid) {
  if (!auth.currentUser) return Promise.reject(new Error('تسجيل الدخول مطلوب.'));
  return callFirebaseFunction('toggleFollow', { targetUid: String(targetUid || '') });
}

export function submitContentReport(targetType, targetId, reason, details = '') {
  return callFirebaseFunction('createReport', {
    targetType,
    targetId: String(targetId || ''),
    reason: String(reason || '').trim(),
    details: String(details || '').trim()
  });
}
