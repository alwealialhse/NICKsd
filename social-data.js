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
  if (!date) return 'الآن';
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

export async function loadPublicCatalog() {
  const [anime, seasons, news, events, groups] = await Promise.all([
    readPublished('anime'),
    readPublished('seasons'),
    readPublished('news'),
    readPublished('events'),
    readPublished('groups', true)
  ]);
  const byNewest = (field, rows) => rows.sort((first, second) => (asDate(second[field])?.getTime() || 0) - (asDate(first[field])?.getTime() || 0));
  return {
    anime,
    seasons: seasons.sort((first, second) => Number(second.year || 0) - Number(first.year || 0)),
    news: byNewest('publishedAt', news),
    events: byNewest('startsAt', events),
    groups
  };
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
    return {
      ...post,
      name: profile.displayName || 'عضو أنميستا',
      handle: '',
      avatar: profile.photoURL || 'avatar-mazn.webp',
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
        name: profile.displayName || 'عضو أنميستا',
        img: profile.photoURL || 'avatar-mazn.webp',
        time: formatTime(comment.createdAt)
      };
    });
}

export function createCommunityPost(text) {
  return callFirebaseFunction('createPost', { text: String(text || '').trim(), visibility: 'public' });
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
