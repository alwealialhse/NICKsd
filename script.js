/* Animeista — interactive reconstruction from the supplied mobile screenshots. */
import {
  auth,
  callFirebaseFunction,
  disableFirebaseMessaging,
  enableFirebaseMessaging,
  firebaseAuthErrorMessage,
  getCurrentUserRole,
  listenForFirebaseMessages,
  onAuthStateChanged,
  signOutCurrentUser,
  signInWithProvider,
  updateCurrentUserProfile
} from './firebase.js';
import { adminPageMarkup, mountAdminPanel } from './admin.js';
import {
  createCommunityPost,
  createPostComment,
  loadCommunityData,
  loadPostComments,
  loadPublicCatalog,
  submitContentReport,
  toggleCloudFollow,
  toggleCloudPostLike
} from './social-data.js';

const ASSET = (name) => {
  const value = String(name || '');
  if (/^(?:https?:|data:|blob:)/i.test(value)) return value;
  const path = value.replace(/^\/?assets\//,'');
  return `assets/${/\.(?:webp|png|jpe?g|gif|svg|avif)$/i.test(path) ? path : `${path}.webp`}`;
};
const state = {
  page: 'auth-loading',
  authReady: false,
  authBusy: false,
  authError: '',
  sectionTitle: '',
  sectionQuery: '',
  sectionFilter: 'all',
  openFaqIndex: -1,
  selectedItem: null,
  favoriteItems: [],
  library: { anime: [], manga: [] },
  reviews: [],
  savedPosts: new Set(),
  savedReels: new Set(),
  likedComments: new Set(),
  hiddenPosts: new Set(),
  registeredEvents: new Set(),
  invitedMembers: new Set(),
  mutedUsers: new Set(),
  purchasedItems: new Set(),
  libraryFilter: 'watching',
  coins: 100,
  profileBio: '',
  appSettings: { notifications: false, privateProfile: false, compactMotion: false, lightMode: false },
  returnPage: 'more',
  communityTab: 'trending',
  chatsTab: 'directory',
  profileTab: 'posts',
  profileFilter: 'watching',
  favoriteFilter: 'الأنمي',
  reviewFilter: 'الكل',
  homeAnimeFilter: 'الكل',
  language: 'English',
  groupQuery: '',
  memberQuery: '',
  liked: new Set(['external-video']),
  following: new Set(),
  followed: new Set(),
  modal: null,
  targetUser: null,
  currentGroup: 0,
  currentChat: null,
  currentMessages: [],
  currentGroupData: null,
  currentGroupMessages: [],
  groupMemberQuery: '',
  inviteQuery: '',
  authUser: null,
  userRole: 'guest',
  roleReady: false,
  ownerClaimNotice: '',
  chatDraft: '',
  chatPickerTab: null,
  chatEmojiCategory: 'recent',
  chatMuted: new Set(),
  chatBlocked: new Set(),
  chatBackground: 'pattern',
  recording: false,
  recordingStartedAt: 0,
  showReactionFor: null,
  toastTimer: null,
  customGroups: [],
  userPosts: [],
  cloudPosts: [],
  cloudPostsLoaded: false,
  cloudPostsLoading: false,
  remoteCatalog: { anime: [], seasons: [], news: [], events: [], groups: [] },
  remoteCatalogLoaded: false,
  remoteCatalogLoading: false,
  cloudCommentsLoaded: new Set(),
  cloudCommentsLoading: new Set(),
  followedUids: new Set(),
  comments: {},
  reactionByPost: {},
  chatHistory: {}
};
const USER_DATA_KEY = 'animeista-user-data-v1';
function userStorageKey(uid = state.authUser?.uid) {
  return uid ? `${USER_DATA_KEY}:${uid}` : '';
}
function persistUserData() {
  const key = userStorageKey();
  if (!key || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify({
      liked: [...state.liked], following: [...state.following], followed: [...state.followed], likedComments:[...state.likedComments],
      userPosts: state.userPosts, customGroups: state.customGroups, favoriteItems: state.favoriteItems,
      library: state.library, reviews: state.reviews, savedPosts: [...state.savedPosts],
      savedReels: [...state.savedReels], hiddenPosts: [...state.hiddenPosts],
      registeredEvents: [...state.registeredEvents], invitedMembers: [...state.invitedMembers], mutedUsers: [...state.mutedUsers], purchasedItems: [...state.purchasedItems],
      coins: state.coins, profileBio: state.profileBio, appSettings: state.appSettings,
      chatMuted:[...state.chatMuted], chatBlocked:[...state.chatBlocked], chatBackground:state.chatBackground,
      chatHistory: state.chatHistory, comments: state.comments, reactionByPost: state.reactionByPost,
      language: state.language,
      userCollections: Object.fromEntries(Object.entries(userOwnedCollections).map(([name,items])=>[name,items]))
    }));
  } catch { /* Storage may be disabled or full; keep the current session usable. */ }
}
function restoreUserData(uid) {
  const key = userStorageKey(uid);
  if (!key || typeof localStorage === 'undefined') return;
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    for (const name of ['liked','following','followed','likedComments','savedPosts','savedReels','hiddenPosts','registeredEvents','invitedMembers','mutedUsers','purchasedItems']) {
      if (Array.isArray(data[name])) state[name] = new Set(data[name]);
    }
    for (const name of ['userPosts','customGroups','favoriteItems','reviews']) {
      if (Array.isArray(data[name])) state[name] = data[name];
    }
    if (data.library && typeof data.library === 'object') state.library = { anime: Array.isArray(data.library.anime) ? data.library.anime : [], manga: Array.isArray(data.library.manga) ? data.library.manga : [] };
    if (Number.isFinite(data.coins)) state.coins = Math.max(0, data.coins);
    if (typeof data.profileBio === 'string') state.profileBio = data.profileBio;
    if (data.appSettings && typeof data.appSettings === 'object') state.appSettings = { ...state.appSettings, ...data.appSettings };
    if (state.appSettings.notifications) {
      try { if (!localStorage.getItem('animeira-fcm-token')) state.appSettings.notifications = false; }
      catch { state.appSettings.notifications = false; }
    }
    if (Array.isArray(data.chatMuted)) state.chatMuted = new Set(data.chatMuted);
    if (Array.isArray(data.chatBlocked)) state.chatBlocked = new Set(data.chatBlocked);
    if (typeof data.chatBackground === 'string') state.chatBackground = data.chatBackground;
    if (data.chatHistory && typeof data.chatHistory === 'object') state.chatHistory = data.chatHistory;
    if (data.comments && typeof data.comments === 'object') state.comments = data.comments;
    if (data.reactionByPost && typeof data.reactionByPost === 'object') state.reactionByPost = data.reactionByPost;
    if (typeof data.language === 'string') state.language = data.language;
    if (data.userCollections && typeof data.userCollections === 'object') {
      for (const [name,items] of Object.entries(userOwnedCollections)) {
        if (Array.isArray(data.userCollections[name])) replaceUserCollection(items,data.userCollections[name]);
      }
    }
  } catch { /* Ignore corrupt local cache and continue with a clean account state. */ }
}
function resetUserData() {
  resetUserCollections();
  state.liked = new Set(['external-video']);
  state.following = new Set();
  state.followed = new Set();
  state.userPosts = [];
  state.cloudPosts = [];
  state.cloudPostsLoaded = false;
  state.cloudPostsLoading = false;
  state.remoteCatalog = { anime: [], seasons: [], news: [], events: [], groups: [] };
  state.remoteCatalogLoaded = false;
  state.remoteCatalogLoading = false;
  state.cloudCommentsLoaded = new Set();
  state.cloudCommentsLoading = new Set();
  state.followedUids = new Set();
  state.customGroups = [];
  state.favoriteItems = [];
  state.library = { anime: [], manga: [] };
  state.reviews = [];
  state.savedPosts = new Set();
  state.savedReels = new Set();
  state.likedComments = new Set();
  state.hiddenPosts = new Set();
  state.registeredEvents = new Set();
  state.invitedMembers = new Set();
  state.mutedUsers = new Set();
  state.purchasedItems = new Set();
  state.coins = 100;
  state.profileBio = '';
  state.appSettings = { notifications: false, privateProfile: false, compactMotion: false, lightMode: false };
  state.language = 'English';
  state.chatMuted = new Set();
  state.chatBlocked = new Set();
  state.chatBackground = 'pattern';
  state.chatHistory = {};
  state.comments = {};
  state.reactionByPost = {};
}

const iconPaths = {
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M10 21h4"/>',
  search: '<circle cx="10.8" cy="10.8" r="7.2"/><path d="m16.2 16.2 5 5"/>',
  moon: '<path d="M20.6 14.4A8.5 8.5 0 0 1 9.6 3.3 8.7 8.7 0 1 0 20.6 14.4Z"/><path d="M16.8 3.7v3.2M15.2 5.3h3.2"/>',
  home: '<path d="m3 10 9-7 9 7"/><path d="M5 9.5V21h14V9.5M9 21v-7h6v7"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8Z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/>',
  reel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m10 9 5 3-5 3zM7 4l3 4M14 4l3 4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/>',
  hashtag: '<path d="M5 9h14M4 15h14M10 3 8 21M16 3l-2 18"/>',
  medal: '<circle cx="12" cy="8" r="5"/><path d="m8.5 12-1 9 4.5-2.5 4.5 2.5-1-9M9.5 8h5"/>',
  explore: '<circle cx="12" cy="12" r="9"/><path d="m15.7 8.3-2.5 5-5 2.4 2.4-5z"/>',
  bolt: '<path d="m13 2-3 8h7l-6 12 2-9H6l7-11Z"/>',
  following: '<circle cx="10" cy="8" r="4"/><path d="M2 21v-1a7 7 0 0 1 12.2-4.7M16 19l2 2 4-5"/>',
  heart: '<path d="M20.8 8.7c0 4.5-8.8 10.3-8.8 10.3S3.2 13.2 3.2 8.7A4.7 4.7 0 0 1 12 6.1a4.7 4.7 0 0 1 8.8 2.6Z"/>',
  like: '<path d="M7 10v11H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3ZM7 10l5-8c2 0 3 1.4 2.4 3.2L13 10h5.8a2 2 0 0 1 1.9 2.6l-2.1 7A2 2 0 0 1 16.7 21H7"/>',
  comment: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8Z"/>',
  spark: '<circle cx="12" cy="12" r="2.5"/><ellipse cx="12" cy="12" rx="10" ry="4.5" transform="rotate(30 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4.5" transform="rotate(-30 12 12)"/>',
  share: '<path d="M15 14 21 8l-6-6"/><path d="M21 8h-9a6 6 0 0 0-6 6v7"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  pause: '<path d="M8 5h3v14H8zM15 5h3v14h-3z"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  moreVertical: '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/><path d="M3 5h6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  history: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 7h.01M11 7h.01M15 7h5M3 13h8M3 17h7"/><circle cx="16.5" cy="16.5" r="5"/><path d="M16.5 13.5v3l2 1"/>',
  location: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  crown: '<path d="m2 7 5 4 5-7 5 7 5-4-2 12H4L2 7Z"/><path d="M5 22h14"/>',
  store: '<path d="M3 9h18l-1.5-6h-15L3 9Z"/><path d="M4 9v12h16V9M9 21v-7h6v7"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/>',
  book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H21v17H6.5A2.5 2.5 0 0 0 4 21.5v-17Z"/><path d="M4 17a2.5 2.5 0 0 1 2.5-2.5H21"/>',
  stack: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/><path d="M3 10h2M9 4h2M15 13h2"/>',
  review: '<path d="M4 4h16v13H8l-4 4V4Z"/><path d="m8 9 2 2 5-5M8 14h8"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4V3Z"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
  eyeOff: '<path d="m3 3 18 18M10.6 10.6A2 2 0 0 0 13.4 13.4"/><path d="M9.9 5.2A10.8 10.8 0 0 1 12 5c5.5 0 9 7 9 7a14.7 14.7 0 0 1-3.1 3.8M6.2 6.2C3.9 7.8 3 12 3 12s3.5 7 9 7c1.1 0 2.1-.3 3-.7"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
  work: '<path d="M3 7h18v13H3zM8 7V4h8v3"/><circle cx="12" cy="13" r="2"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  arrow: '<path d="M5 12h14M13 5l7 7-7 7"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  star: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  shieldCheck: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  gift: '<path d="M20 12v10H4V12M2 7h20v5H2zM12 7v15M12 7H7a2.5 2.5 0 1 1 2.5-2.5L12 7ZM12 7h5a2.5 2.5 0 1 0-2.5-2.5L12 7Z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4V5ZM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  notification: '<path d="M18 8a6 6 0 0 0-12 0v4c0 3-2 4-2 5h16c0-1-2-2-2-5V8Z"/><path d="M10 21h4"/>',
  calendarClock: '<rect x="3" y="4" width="14" height="15" rx="2"/><path d="M7 2v4M13 2v4M3 9h14"/><circle cx="17.5" cy="16.5" r="5"/><path d="M17.5 14v2.5l1.5 1"/>',
  bag: '<path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  quote: '<path d="M4 11h6V5H4v6Zm10 0h6V5h-6v6ZM4 11c0 5-1 6-3 8M14 11c0 5-1 6-3 8"/>',
  building: '<path d="M3 21V5l9-3v19M12 8h9v13M7 7h1M7 11h1M7 15h1M16 12h1M16 16h1M3 21h18"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.7-2L20 12M4 12l2.7 5A7 7 0 0 0 18.4 15"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  headphones: '<path d="M3 13v-2a9 9 0 0 1 18 0v2M3 13h4v7H5a2 2 0 0 1-2-2v-5ZM21 13h-4v7h2a2 2 0 0 0 2-2v-5Z"/>',
  paperclip: '<path d="m21.4 11.1-8.8 8.8a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7L9.8 17.1a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 3 4 3 4-3 4-3M9 9h.01M15 9h.01"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  pin: '<path d="m16 3 5 5-5 2-4 7-3-3-7 7 7-7-3-3 7-4z"/><path d="m11 16 7 5"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3"/><path d="M3 7h18"/>',
  flag: '<path d="M5 21V4M5 5h13l-2 5 2 5H5"/>',
  sticker: '<path d="M4 3h16a2 2 0 0 1 2 2v11l-7 7H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M22 16h-5a2 2 0 0 0-2 2v5M7 8h10M7 12h7"/>',
  background: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 15h5l3-4 3 3 2-2 5 5M8 8h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>'
};
function icon(name, className = '') {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.star}</svg>`;
}
function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function avatar(src, alt = '', className = 'avatar') {
  return `<img class="${className}" src="${ASSET(src)}" alt="${esc(alt)}" loading="lazy">`;
}
function currentAccountName() {
  return state.authUser?.displayName || state.authUser?.email?.split('@')[0] || 'عضو أنميستا';
}
function currentAccountHandle() {
  return state.authUser?.email || '@animeista';
}
function currentAccountAvatar() {
  return state.authUser?.photoURL || 'avatar-mazn.webp';
}
function header(title, action = '') {
  return `<div class="section-heading"><h2>${title}</h2>${action ? `<button class="more-link" data-action="toast" data-message="${esc(action)}">${action}</button>` : ''}</div>`;
}
function emptyState(text, kind = 'history') {
  const graphic = kind === 'review'
    ? `<svg viewBox="0 0 110 86" fill="none" stroke="currentColor" stroke-width="4"><path d="M14 11h80a7 7 0 0 1 7 7v48H61L53 79l-9-13H7V18a7 7 0 0 1 7-7Z"/><path d="m32 31 5-10 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2ZM56 31l5-10 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2ZM80 31l5-10 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2Z"/></svg>`
    : icon('calendarClock');
  return `<div class="empty-state ${kind === 'review' ? 'review-empty' : ''}">${graphic}<p>${text}</p></div>`;
}

const stories = [
  { name: 'Taher', src: 'character-gojo.webp', online: true },
  { name: 'أيمن', src: 'character-naruto.webp', online: true },
  { name: 'Farah', src: 'character-eren.webp', online: true },
  { name: 'قاص...', src: 'character-luffy.webp', online: true },
  { name: 'KOROSHI', src: 'avatar-mazn.webp', online: false }
];
const groups = [
  { name: 'Ghayma Min AlWud ♡', title: 'مجموعة Dodo ..', count: '97', img: 'group-ghayma.webp', homeImg: 'group-home-ghayma.webp', color: '#c2a273' },
  { name: 'Arrogant !!♡', title: 'مجموعة ~Arrogant', count: '157', img: 'group-arrogant.webp', homeImg: 'group-home-arrogant.webp', color: '#a3a3a3' },
  { name: 'Checkmate ♟', title: 'مجموعة ♜', count: '193', img: 'group-checkmate.webp', homeImg: 'group-home-checkmate.webp', color: '#ddd' },
  { name: 'Cherry Blossoms', title: 'مجتمع الأنمي', count: '88', img: 'article-kono.webp', color: '#eab5c6' }
];
const posters = [
  { title: 'Tokyo Revengers: Re...', rating: '8.7', year: '2026', type: 'مسلسل', img: 'poster-tokyo.webp' },
  { title: 'Battle Spirits [Re...', rating: 'N/A', year: '2026', type: 'مسلسل', img: 'poster-battle.webp' },
  { title: 'Hitori no Hito...', rating: '10.0', year: '2026', type: 'مسلسل', img: 'poster-hitori.webp' }
];
const topAnime = [
  { title: 'Violet Evergarden', rating: '8.3', year: '2018', type: 'مسلسل', img: 'anime-violet.webp' },
  { title: 'One Piece', rating: '8.7', year: '1999', type: 'مسلسل', img: 'anime-onepiece.webp' },
  { title: 'Traveling Sea...', rating: '8.8', year: '2025', type: 'مسلسل', img: 'anime-demon.webp' }
];
const characters = [
  { title: 'Satoru Gojou', likes: '1,149', img: 'character-gojo.webp' },
  { title: 'Monkey D. Luffy', likes: '1,062', img: 'character-luffy.webp' },
  { title: 'Naruto Uzumaki', likes: '909', img: 'character-naruto.webp' },
  { title: 'Eren Yeager', likes: '830', img: 'character-eren.webp' }
];
const communityPosts = {
  trending: [
    { id: 'aot-edit', name: 'KoroshiteyaruAM', handle: '@KoroshiteyaruAM', time: 'منذ 14 ساعة', avatar: 'character-gojo.webp', text: 'AOT roto style edit/ Jennifer Paige- Crush Goshfather & Jinco X JayKode Edition) (Feat. Lauryn Vyce) #anime #amv #EDIT', media: 'community-aot.webp', likes: 21, comments: 2, mediaKind: 'video', embeddedPlay: true },
    { id: 'tutorial', name: 'Julia Drew', handle: '@julie555', time: 'منذ 4 أيام', avatar: 'character-eren.webp', text: 'I want to share with you the basics of “how to create an anime edit”\n\nFrom choosing the scene to the final color grade. #editing #anime', likes: 3, comments: 0, green: true }
  ],
  explore: [
    { id: 'bella', name: 'Bella', handle: '@L3ON9', time: 'منذ 21 ساعة', avatar: 'character-luffy.webp', text: '@pu_lse You and I will burn but never separate 💜', media: 'reel-background.webp', likes: 7, comments: 3, mediaKind: 'video' }
  ],
  posting: [
    { id: 'yuki', name: 'Yuki ᵕ̈', handle: '@miu', time: 'قبل ساعة', avatar: 'character-naruto.webp', text: '❤️❤️', gallery: ['character-gojo.webp', 'character-luffy.webp', 'character-naruto.webp', 'character-eren.webp'], likes: 4, comments: 2 },
    { id: 'bella-2', name: 'Bella', handle: '@L3ON9', time: 'قبل ساعة', avatar: 'character-luffy.webp', text: 'لقطة جميلة من حلقة اليوم ✨', media: 'anime-violet.webp', likes: 2, comments: 1 }
  ],
  following: [
    { id: 'islam', name: '⚡ برق الإسلام ⚡', handle: '@islam', time: 'قبل 3 ساعات', avatar: 'character-eren.webp', text: 'تقديم أفضل تجربة ممتعة للجميع. قمنا بتقليل حجم معظم الإطارات لتظهر بسرعة وسلاسة أكبر لدى أصحاب الإنترنت البطيء، كما أجرينا تحسينات دقيقة على مظهر وسرعة عدد من الإطارات لتطويرها وتخفيف ثقلها.', media: 'achievement.webp', likes: 3, comments: 1 },
    { id: 'quote-feed', name: 'Taher', handle: '@chad0MRF', time: 'منذ يوم', avatar: 'character-gojo.webp', text: '«قال بعض الحكماء: السعادة ليست في امتلاك كل شيء، بل في الرضا بما لديك.»', likes: 8, comments: 2 }
  ]
};
const publicProfilePosts = [
  { id: 'external-video', name: '《☆R_أوسكار☆》', handle: '@M_H', time: 'قبل شهر', avatar: 'external-avatar.webp', text: '🌙✨ ^_^', media: 'external-post-video.webp', mediaKind: 'video', embeddedPlay: true, likes: 10, comments: 1, followingIcon: true },
  { id: 'external-poem', name: '《☆R_أوسكار☆》', handle: '@M_H', time: 'قبل شهر', avatar: 'external-avatar.webp', text: 'الحياة ليست انتظاراً لانتهاء العاصفة، بل هي تعلم الرقص تحت المطر.. ^_^', red: true, likes: 19, comments: 2, followingIcon: true },
  { id: 'external-quote', name: '《☆R_أوسكار☆》', handle: '@M_H', time: 'قبل شهرين', avatar: 'external-avatar.webp', text: 'لا شيء يستحق أن نخسر بسببه هدوء قلوبنا ✨', likes: 8, comments: 1, followingIcon: true }
];
const chats = [
  { name: '° M °', handle: 'ي', time: '10:55 م', preview: 'تم إرسال ملصق', img: 'character-eren.webp', pinned: true },
  { name: 'الخُفّاشة الفضائية', handle: 'عفواً ليه الشكر مابيننا', time: '01:49 م', img: 'character-luffy.webp', pinned: true },
  { name: 'شينتشي كودو • جدار', handle: 'خذ راحتك', time: '09:10 م', img: 'character-gojo.webp', verified: true, pinned: true },
  { name: '《☆R_أوسكار☆》', handle: 'رسالة صوتية', userHandle: '@M_H', time: '02:39 ص', img: 'external-avatar.webp', voice: true },
  { name: 'أعتزال', handle: 'كيفك', time: '02:38 ص', img: 'character-eren.webp' },
  { name: 'Esmat', handle: 'أرسل لك طلب مراسلة 💬', time: '08:54 م', img: 'character-luffy.webp' },
  { name: '《البحر الهادئ⚓》', handle: 'وين غاطط', time: '06:28 م', img: 'character-gojo.webp', unread: '2', green: true },
  { name: 'Ryomen Sukuna', handle: 'رسالة صوتية', time: '05:35 م', img: 'character-naruto.webp', voice: true }
];
const chatGroups = [
  { id: 'old-friends', name: 'ملتقى الاصدقاء القدامى', title: 'مجموعة جديدة', members: '9', time: '04:25 ص', img: 'group-old-friends.webp', pinned: true, privacy: 'public', staffOnly: false, background: 'pattern' },
  { name: 'الأسبياد', title: '👑🌹 G h o s t ✪ 88 👿', members: '3,615', time: '02:25 ص', unread: '24', img: 'group-ghayma.webp', green: true },
  { name: 'الأميرة راء', title: 'تم حذف هذه الرسالة.', members: '1,157', time: '02:21 ص', unread: '+99', img: 'group-arrogant.webp', green: true },
  { name: 'م. الأميرة راء', title: '😄😄 ✓✓', members: '15', time: '10:03 م', img: 'group-checkmate.webp' },
  { name: 'عشيرة الأوتشيها', title: 'MI ✧ Stadril Yuki ✧ IN', members: '20', time: '01:55 م', img: 'character-naruto.webp' },
  { name: 'سادة الظل', title: 'أسامه اخبارك ي قلبي', members: '87', time: '02:47 ص', img: 'character-eren.webp' },
  { name: 'مملكة انورا', title: 'البنت دي معاها راعي ولا ايه', members: '4', time: '10:51 ص', img: 'character-gojo.webp' }
];
const groupMembers = [
  { id:'mazn', name:'Mazn', handle:'@Mi1', img:'group-member-mazn.webp', role:'owner', following:true },
  { id:'tanjiro', name:'✥Tanjiro✥', handle:'@osama_', img:'group-member-tanjiro.webp', role:'admin', following:true },
  { id:'riyad', name:'Riyad !!', handle:'@Mr_RiYad', img:'group-member-riyad.webp', role:'member', following:true },
  { id:'sea', name:'《البحر الهادئ⚓》', handle:'@jebeieh', img:'group-member-sea.webp', role:'member', following:true },
  { id:'myj', name:'لم يعد يحتمل يا اصدقاء...', handle:'@MYJjHHJ', img:'group-member-myj.webp', role:'member', following:false },
  { id:'rosa', name:'زهرة القد...', handle:'@iws', img:'group-member-rosa.webp', role:'member', following:false },
  { id:'heyon', name:'هيون', handle:'@HEYON', img:'group-member-heyon.webp', role:'member', following:false },
  { id:'v8w', name:'المؤمنون', handle:'@V8W', img:'group-member-v8w.webp', role:'member', following:false },
  { id:'dodo', name:'Dodo', handle:'@Dodo', img:'group-ghayma.webp', role:'member', following:false }
];
const userOwnedCollections = { groups, chats, chatGroups, groupMembers };
const defaultUserCollections = Object.fromEntries(Object.entries(userOwnedCollections).map(([name,items])=>[name,JSON.parse(JSON.stringify(items))]));
function replaceUserCollection(target,items) {
  if(!Array.isArray(items))return;
  target.splice(0,target.length,...JSON.parse(JSON.stringify(items)));
}
function resetUserCollections() {
  for(const [name,items] of Object.entries(userOwnedCollections))replaceUserCollection(items,defaultUserCollections[name]);
}
const members = [
  { name: 'Tommaso Di Liello', handle: '@Tommaso', img: 'character-luffy.webp' },
  { name: 'Af Y', handle: '@vdyt', img: 'character-eren.webp' },
  { name: 'Emilio', handle: '@Youaresocute124', img: 'character-gojo.webp' },
  { name: 'udujd isjdej', handle: '@ridariyad', img: 'character-naruto.webp' },
  { name: 'King Demon', handle: '@kd7682765', img: 'character-eren.webp' },
  { name: 'R10M', handle: '@R10M', img: 'character-luffy.webp' },
  { name: 'Taher', handle: '@chad0MRF', img: 'character-gojo.webp' },
  { name: 'Animoraki أنيموراكي', handle: '@Animoraki', img: 'character-naruto.webp' }
];
const articles = [
  { id: 'kono-koi', title: 'بدء نشر مانجا جديدة بعنوان Kono Koi wa Fanfare!!', category: 'مانجا', date: '16 ديسمبر', image: 'article-kono.webp', summary: 'أخبار جديدة لعشاق المانجا، مع تفاصيل الإصدار القادم.' },
  { id: 'haikyuu-film', title: 'ملصق ترويجي جديد لفيلم Haikyuu!!', category: 'أنمي', date: '15 ديسمبر', image: 'haikyuu.webp', summary: 'لمحة جديدة عن الفيلم القادم من سلسلة Haikyuu.' }
];
const mangaItems = [
  { id: 'manga-kono', title: 'Kono Koi wa Fanfare!!', type: 'مانجا', status: 'مستمرة', image: 'article-kono.webp' },
  { id: 'manga-haikyuu', title: 'Haikyuu!!', type: 'مانجا', status: 'مكتملة', image: 'haikyuu.webp' },
  { id: 'manga-onepiece', title: 'One Piece', type: 'مانجا', status: 'مستمرة', image: 'anime-onepiece.webp' }
];
const studios = [
  { name: 'Kyoto Animation', title: 'استوديو أنمي', img: 'anime-violet.webp' },
  { name: 'Toei Animation', title: 'استوديو أنمي', img: 'anime-onepiece.webp' },
  { name: 'استوديوهات أنميستا', title: 'مجتمع إبداعي', img: 'article-kono.webp' }
];
const quotes = [
  'السعادة ليست في امتلاك كل شيء، بل في الرضا بما لديك.',
  'لا شيء يستحق أن نخسر بسببه هدوء قلوبنا.',
  'الرحلة الطويلة تبدأ بخطوة صغيرة.'
];
const appEvents = [
  { id: 'mensetsu', title: 'فعالية مقصلة أنميستا', date: 'مستمرة الآن', image: 'event-mensetsu.webp', description: 'شارك المجتمع في الفعالية واكتشف تحديات جديدة.' },
  { id: 'autumn-watch', title: 'تحدي مشاهدة موسم الخريف', date: 'حتى نهاية الموسم', image: 'achievement.webp', description: 'أضف أنميات الموسم إلى قائمتك وتابع تقدمك.' }
];
const storeItems = [
  { id: 'profile-frame', title: 'إطار الملف الشخصي', cost: 10, icon: 'user' },
  { id: 'name-color', title: 'لون اسم مميز', cost: 15, icon: 'spark' },
  { id: 'chat-theme', title: 'خلفية محادثة', cost: 8, icon: 'background' }
];
const staffTeams = [
  { id: 'management', title: 'إدارة المنصة', role: 'إدارة وتشغيل Animeista', icon: 'crown', description: 'متابعة تجربة التطبيق وسياسات المجتمع.' },
  { id: 'moderation', title: 'فريق الإشراف', role: 'سلامة المجتمع', icon: 'shieldCheck', description: 'مراجعة البلاغات ومساعدة الأعضاء.' },
  { id: 'content', title: 'فريق المحتوى', role: 'أنمي ومانجا وأخبار', icon: 'review', description: 'تنظيم المحتوى والفعاليات المجتمعية.' },
  { id: 'support', title: 'الدعم والمساعدة', role: 'مساعدة المستخدمين', icon: 'help', description: 'إرشادات الاستخدام واستقبال الملاحظات.' }
];
const supportFaqs = [
  ['كيف أغيّر صورة الملف الشخصي؟', 'افتح صفحتك الشخصية ثم اختر تعديل الملف الشخصي.'],
  ['كيف أبلغ عن محتوى غير مناسب؟', 'افتح خيارات المنشور أو المحادثة واختر الإبلاغ.'],
  ['كيف أحذف حسابي؟', 'تواصل مع فريق الدعم من صفحة الدعم والمساعدة لطلب حذف الحساب.']
];
const moreLists = {
  'مكتبتي': [
    ['المفضلة', 'star'], ['قائمة الأنمي والمانجا', 'stack'], ['الإحصائيات', 'stats'], ['المراجعات', 'review'], ['المقالات المحفوظة', 'bookmark']
  ],
  'مجتمعي': [
    ['المنشورات المحفوظة', 'bookmark'], ['الريلز المحفوظة', 'reel'], ['المنشورات المخفية', 'eyeOff'], ['أرشيف المنشورات', 'archive']
  ],
  'التطبيق': [
    ['الإعدادات', 'settings'], ['الدعم والمساعدة', 'help'], ['طاقم العمل', 'work']
  ]
};
const categories = [
  { name: 'الأنمي', icon: 'stack', color: '#049bd2' },
  { name: 'المقالات', icon: 'review', color: '#f34556' },
  { name: 'المانجا', icon: 'stack', color: '#b80068' },
  { name: 'الشخصيات', icon: 'user', color: '#39466a' },
  { name: 'الشركات', icon: 'building', color: '#04b56a' },
  { name: 'الأشخاص', icon: 'user', color: '#9c6633' },
  { name: 'الاقتباسات', icon: 'quote', color: '#08b9b6' },
  { name: 'الفيديوهات', icon: 'video', color: '#ed0873' }
];

function renderNav() {
  const nav = document.getElementById('app-nav');
  const accountAvatar = state.authUser?.photoURL || 'avatar-mazn.webp';
  const hidden = ['profile-detail', 'public-profile', 'rules', 'chatroom', 'grouproom', 'group-members', 'auth', 'auth-loading', 'section', 'admin'].includes(state.page);
  nav.classList.toggle('hidden', hidden || !state.authUser);
  const active = state.page === 'community' ? 'community' : state.page === 'chats' || state.page === 'chatroom' || state.page === 'grouproom' || state.page === 'group-members' ? 'chats' : state.page === 'reels' ? 'reels' : state.page === 'more' || state.page === 'profile-detail' ? 'more' : 'home';
  const items = [
    { id: 'home', label: 'الرئيسية', icon: 'home' },
    { id: 'community', label: 'المجتمع', icon: 'users' },
    { id: 'chats', label: 'الدردشات', icon: 'chat' },
    { id: 'reels', label: 'ريلز', icon: 'reel' },
    { id: 'more', label: 'حسابي', image: true }
  ];
  nav.innerHTML = items.map(item => `<button class="nav-item ${active === item.id ? 'active' : ''}" data-action="navigate" data-page="${item.id}" aria-label="${item.label}" aria-current="${active === item.id ? 'page' : 'false'}"><span class="nav-icon-wrap ${item.image ? 'nav-profile-wrap' : ''}">${item.image ? `<img class="nav-profile-img" src="${ASSET(accountAvatar)}" alt="">` : icon(item.icon)}</span><span class="nav-label">${item.label}</span></button>`).join('');
}

function homePage() {
  const storyHTML = stories.map(item => `<button class="story ${item.online ? 'online' : ''}" data-action="public-profile" data-user="${esc(item.name)}">${avatar(item.src, item.name, 'story-photo')}<span class="story-name">${esc(item.name)}</span></button>`).join('');
  const homeGroups = [groups[1], groups[0], groups[2]];
  const groupHTML = homeGroups.map(group => `<button class="activity-card" data-action="open-group" data-index="${groups.indexOf(group)}"><img src="${ASSET(group.homeImg || group.img)}" alt="${esc(group.name)}" loading="lazy"></button>`).join('');
  const animeItems = getCatalogItems('anime');
  const animeId = poster => animeItems.find(item=>item.title===poster.title)?.id || poster.id || animeItems[0]?.id || '';
  const seasonPosters = state.remoteCatalog.anime.length ? animeItems.slice(0, 3) : posters;
  const seasonHTML = seasonPosters.map(poster => `<button class="poster-card" data-action="item-detail" data-type="anime" data-id="${esc(animeId(poster))}"><div class="poster-image"><img src="${ASSET(poster.img)}" alt="${esc(poster.title)}" loading="lazy"><span class="rating">${poster.rating ?? '—'} ⭐</span></div><div class="poster-title">${esc(poster.title)}</div><div class="poster-meta"><b>${esc(poster.type || 'أنمي')}</b> · ${esc(poster.year || '')}</div></button>`).join('');
  const managedSeasonShelf = renderManagedSeasonShelf();
  const remoteFilter = state.homeAnimeFilter === 'قادم' ? 'upcoming' : state.homeAnimeFilter === 'مستمر' ? 'ongoing' : '';
  const animeList = state.remoteCatalog.anime.length
    ? remoteFilter ? animeItems.filter(item => item.airingStatus === remoteFilter) : animeItems
    : state.homeAnimeFilter === 'قادم' ? [posters[0], posters[1]] : state.homeAnimeFilter === 'مستمر' ? [topAnime[1], topAnime[0]] : topAnime;
  const bestHTML = animeList.map(poster => `<button class="poster-card" data-action="item-detail" data-type="anime" data-id="${esc(animeId(poster))}"><div class="poster-image"><img src="${ASSET(poster.img)}" alt="${esc(poster.title)}" loading="lazy"><span class="rating">${poster.rating ?? '—'} ⭐</span></div><div class="poster-title">${esc(poster.title)}</div><div class="poster-meta"><b>${esc(poster.type || 'أنمي')}</b> · ${esc(poster.year || '')}</div></button>`).join('');
  const charactersHTML = characters.map((char,index) => `<button class="character-card" data-action="item-detail" data-type="character" data-id="character-${index}"><div class="character-photo"><img src="${ASSET(char.img)}" alt="${esc(char.title)}" loading="lazy"><span class="character-likes">${char.likes} <span style="color:#fa5b5e">♥</span></span></div><div class="character-name">${esc(char.title)}</div></button>`).join('');
  const latestNews = state.remoteCatalog.news[0];
  const featuredNewsMarkup = latestNews
    ? `<button class="featured-news" data-action="item-detail" data-type="article" data-id="${esc(latestNews.id)}"><img src="${ASSET(latestNews.imageUrl || 'achievement.webp')}" alt="${esc(latestNews.title)}"></button>`
    : `<button class="featured-news" data-action="open-article" data-id="haikyuu-film"><img src="${ASSET('haikyuu.webp')}" alt="Haikyuu VS الإعلان عن ملصق ترويجي لفيلم The Little Giant"></button>`;
  const latestEvent = getManagedEvents()[0];
  return `<div class="home-page">
    <header class="home-top">
      <button class="icon-btn" data-action="notifications" aria-label="الإشعارات">${icon('bell')}</button>
      <button type="button" class="search-box" data-action="search" aria-label="بحث في التطبيق"><span>بحث</span>${icon('search')}</button>
      <button class="icon-btn theme-btn" data-action="toggle-theme" aria-label="تغيير المظهر">${icon('moon')}</button>
    </header>
    <div class="hero-banner"><img src="${ASSET('achievement.webp')}" alt="إنجازاتك في أنميستا"></div>
    <div class="story-row">${storyHTML}</div>
    <hr class="section-divider">
    ${header('أحدث نشاط للمجموعات')}
    <div class="activity-row">${groupHTML}</div>
    <hr class="section-divider">
    ${header('أخبار مميزة')}
    ${featuredNewsMarkup}
    <hr class="section-divider">
    ${header('أحدث الفعاليات النشطة')}
    <button class="event-card" data-action="open-event"><img src="${ASSET(latestEvent?.image || 'event-mensetsu.webp')}" alt="${esc(latestEvent?.title || 'فعالية أنميستا')}"></button>
    <hr class="section-divider">
    <div class="section-heading"><h2>خريف 2026 🍁</h2><button class="more-link" data-action="more-item" data-title="الأنمي">المزيد</button></div>
    <div class="horizontal-scroll">${seasonHTML}</div>
    ${managedSeasonShelf}
    <hr class="section-divider">
    <div class="section-heading"><h2>أفضل الأنميات</h2><div class="segment-control">${['الكل','مستمر','قادم'].map(filter => `<button class="${state.homeAnimeFilter === filter ? 'active' : ''}" data-action="home-filter" data-filter="${filter}">${filter}</button>`).join('')}</div><button class="more-link" data-action="more-item" data-title="الأنمي">المزيد</button></div>
    <div class="horizontal-scroll">${bestHTML}</div>
    <hr class="section-divider">
    <div class="section-heading"><h2>الشخصيات الأكثر إعجابًا</h2><button class="more-link" data-action="more-item" data-title="الشخصيات">عرض الكل</button></div>
    <div class="horizontal-scroll">${charactersHTML}</div>
    <hr class="section-divider">
    ${header('أحدث العروض الترويجية')}
    <div class="horizontal-scroll"><button class="trailer-card" data-action="play-reel"><div class="trailer-image"><img src="${ASSET('bleach-trailer.webp')}" alt="Bleach Movie 3 Trailer 1"></div><div class="trailer-title">Bleach Movie 3: Fade to Black — Trailer 1</div></button><button class="trailer-card" data-action="play-reel"><div class="trailer-image"><img src="${ASSET('haikyuu.webp')}" alt="عرض ترويجي"><span class="play-button">${icon('play')}</span></div><div class="trailer-title">Haikyuu VS The Little Giant</div></button></div>
    <hr class="section-divider">
    ${header('أحدث المقالات')}
    <div class="horizontal-scroll"><button class="article-card" data-action="open-article" data-id="kono-koi"><div class="article-image"><img src="${ASSET('article-kono.webp')}" alt="Kono Koi wa Fanfare" loading="lazy"></div><div class="article-title">بدء نشر مانجا جديدة بعنوان Kono Koi wa Fanfare!!</div><div class="article-meta">خبر · مانجا · 16 ديسمبر</div></button><button class="article-card" data-action="open-article" data-id="haikyuu-film"><div class="article-image"><img src="${ASSET('haikyuu.webp')}" alt="Haikyuu" loading="lazy"></div><div class="article-title">الإعلان عن ملصق ترويجي لفيلم Haikyuu VS The Little Giant!!</div><div class="article-meta">خبر · أنمي · 15 ديسمبر</div></button></div>
    <div style="height:22px"></div>
  </div>`;
}

function communityTabs() {
  const tabs = [
    ['trending','hashtag',''], ['medal','medal',''], ['explore','explore','استكشف'], ['posting','bolt','ينشر الآن'], ['following','following','المتابعة']
  ];
  return `<div class="community-tabs">${tabs.map(([id,ico,label]) => `<button class="community-tab ${state.communityTab === id ? 'active' : ''}" data-action="community-tab" data-tab="${id}">${icon(ico)}${label ? `<span>${label}</span>` : ''}</button>`).join('')}<button class="community-language" data-action="language">${icon('chevronDown')} ${icon('globe')}</button></div>`;
}
function renderPost(post) {
  const liked = state.liked.has(post.id);
  const following = state.followed.has(post.name) || Boolean(post.ownerUid && (state.followedUids.has(post.ownerUid) || state.followed.has(post.ownerUid)));
  const ownPost = Boolean(post.ownerUid && post.ownerUid === state.authUser?.uid);
  const followData = `data-action="follow" data-user="${esc(post.name)}" data-uid="${esc(post.ownerUid || '')}"`;
  const followControl = ownPost ? '' : post.followingIcon ? `<button class="follow-inline icon-only" ${followData} aria-label="حالة المتابعة">${icon('following')}</button>` : `<button class="follow-inline" ${followData}>${following ? 'متابَع' : 'متابعة'}</button>`;
  const head = `<div class="post-head"><button data-action="public-profile" data-user="${esc(post.name)}">${avatar(post.avatar, post.name, 'avatar')}</button><div class="post-user"><div class="post-name-line"><span>${esc(post.name)}</span>${post.verified ? '<span style="color:#ef263f">✿</span>' : ''}${followControl}<span class="post-time">• ${esc(post.time)}</span></div><div class="post-handle" dir="ltr">${esc(post.handle)}</div></div><button class="post-more" data-action="post-menu" data-id="${esc(post.id)}">•••</button></div>`;
  let body = `<p class="post-copy ${post.green ? 'green-copy' : ''} ${post.red ? 'red-copy' : ''}">${esc(post.text).replace(/#([\wء-ي]+)/g, '<a>#$1</a>').replace(/\n/g, '<br>')}</p>`;
  if (post.gallery) {
    body += `<div class="post-grid">${post.gallery.map((img, index) => `<div class="${index === 3 ? 'more-tile' : ''}"><img src="${ASSET(img)}" alt="صورة من منشور" loading="lazy"></div>`).join('')}</div>`;
  } else if (post.media) {
    body += `<button class="post-media ${post.mediaKind === 'video' ? 'video-media' : 'square-media'}" data-action="${post.mediaKind === 'video' ? 'play-reel' : 'open-article'}"><img src="${ASSET(post.media)}" alt="مرفق المنشور" loading="lazy">${post.mediaKind === 'video' && !post.embeddedPlay ? `<span class="play-button">${icon('play')}</span>` : ''}</button>`;
  }
  const selectedReaction=state.reactionByPost[post.id];
  const visibleLikes = post.cloud ? (Number(post.likes) || 0) : post.likes + (liked ? 1 : 0);
  const reactions = `<div class="post-engagement"><span>${visibleLikes}</span><span class="reaction-stack">${selectedReaction?`<span>${esc(selectedReaction)}</span>`:''}<span>❤️</span><span>👍</span></span></div>`;
  const actionRow = `<div class="post-actions"><button class="post-action ${liked ? 'liked' : ''}" data-action="like-post" data-id="${esc(post.id)}" aria-label="إعجاب">${icon('like')}</button><button class="post-action" data-action="comments" data-id="${esc(post.id)}">${post.comments ? `<span>${post.comments}</span>` : ''}${icon('comment')}</button><button class="post-action" data-action="react" data-id="${esc(post.id)}">${icon('spark')}</button></div>`;
  const tray = state.showReactionFor === post.id ? `<div class="reaction-tray">${['😡','😢','😎','😮','😂','🥰','❤️','👍'].map(emoji => `<button data-action="choose-reaction" data-id="${post.id}" data-emoji="${emoji}">${emoji}</button>`).join('')}</div>` : '';
  return `<article class="feed-post" data-post="${esc(post.id)}">${head}${body}${reactions}${tray}${actionRow}</article>`;
}
function communityContent() {
  if (state.communityTab === 'medal') return emptyState('لا توجد منشورات');
  const hashtags = state.communityTab === 'trending' ? `<div class="hashtag-strip"><button>#</button><button>#أرشيف</button><button>#Nostalgia</button><button>#yumership</button><button>#تصميمي_أكيد</button></div>` : '';
  const ownedPosts=['trending','posting','following'].includes(state.communityTab)?state.userPosts:[];
  const remotePosts = state.communityTab === 'following'
    ? state.cloudPosts.filter(post => state.followedUids.has(post.ownerUid) || post.ownerUid === state.authUser?.uid)
    : state.cloudPosts;
  const seenPosts = new Set();
  const posts = [...ownedPosts, ...remotePosts, ...(communityPosts[state.communityTab] || communityPosts.trending)]
    .filter(post => {
      const id = String(post.id || '');
      if (!id || seenPosts.has(id) || state.hiddenPosts.has(id)) return false;
      if (post.cloud && state.cloudPostsLoaded && !state.cloudPosts.some(remotePost => remotePost.id === id)) return false;
      seenPosts.add(id);
      return true;
    });
  return `${hashtags}${posts.length?posts.map(renderPost).join(''):emptyState('لا توجد منشورات في هذا القسم حاليًا.')}`;
}
function communityPage() {
  return `<div class="community-page"><div class="community-head">${communityTabs()}</div>${communityContent()}<button class="composer-fab" data-action="compose" aria-label="إنشاء منشور">${icon('edit')}</button></div>`;
}

function groupCard(group, index) {
  return `<button class="directory-card" data-action="open-group" data-index="${index}" data-group-id="${esc(group.id || group.name)}"><div class="directory-banner"><img src="${ASSET(group.img)}" alt="${esc(group.name)}"></div><div class="directory-info"><span class="directory-name">${esc(group.name)}</span><span class="directory-sub"><span>${esc(group.title)}</span></span></div></button>`;
}
function conversationsList() {
  return `<div class="conversations-list">${chats.map((chat,index) => `<button class="chat-row" data-action="open-chat" data-index="${index}">${avatar(chat.img,chat.name,'chat-avatar')}<div class="chat-content"><div class="chat-title">${esc(chat.name)}${chat.verified ? ' <span style="color:#f2263d">✿</span>' : ''}</div><div class="chat-preview">${chat.voice ? `${icon('mic')} ` : ''}${esc(chat.handle)}</div></div><div class="chat-time ${chat.green ? 'unread' : ''}">${esc(chat.time)}${chat.pinned ? `<div class="pin">⌖</div>` : ''}</div>${chat.unread ? `<span class="chat-unread">${chat.unread}</span>` : ''}</button>`).join('')}</div>`;
}
function groupChatsList() {
  return `<div class="group-message-list">${chatGroups.map((group,index) => `<button class="chat-row" data-action="open-group-room" data-index="${index}">${avatar(group.img,group.name,'chat-avatar')}<div class="chat-content"><div class="chat-title">${esc(group.name)} <span class="member-pill">${group.members} ${icon('users')}</span> 👑</div><div class="chat-preview ${group.green ? 'green-preview' : ''}">${esc(group.title)}</div></div><div class="chat-time ${group.green ? 'unread' : ''}">${esc(group.time)}<div class="pin">⌖</div></div>${group.unread ? `<span class="chat-unread">${group.unread}</span>` : ''}</button>`).join('')}</div>`;
}
function chatsPage() {
  const tabData = [
    ['directory','users',''], ['conversations','chat','المحادثات'], ['groups','users','مجموعات الدردشة']
  ];
  let content = '';
  if (state.chatsTab === 'directory') {
    const groupTerm=normalizeSearchText(state.groupQuery);
    const filtered = getManagedGroups().filter(group => normalizeSearchText(`${group.name} ${group.title}`).includes(groupTerm));
    content = `<div class="chat-top-tools"><label class="chat-search">${icon('search')}<input type="search" data-bind="group-search" value="${esc(state.groupQuery)}" placeholder="بحث عن مجموعة..." aria-label="بحث عن مجموعة" autocomplete="off" enterkeyhint="search"></label><button class="globe-pill" data-action="language" aria-label="اللغة">${icon('chevronDown')}${icon('globe')}</button></div><div class="group-list">${filtered.length ? filtered.map((group, index) => groupCard(group, index)).join('') : `<div class="empty-state"><p>لا توجد مجموعات مطابقة</p></div>`}</div>`;
  } else if (state.chatsTab === 'conversations') content = conversationsList();
  else content = groupChatsList();
  return `<div class="chats-page"><div class="chat-top-tabs">${tabData.map(([id,ico,label]) => `<button class="chat-tab ${state.chatsTab === id ? 'active' : ''}" data-action="chats-tab" data-tab="${id}">${icon(ico)}${label ? `<span>${label}</span>` : ''}</button>`).join('')}<button class="chat-tab rules-shortcut" data-action="rules" aria-label="قوانين المحادثات">${icon('shieldCheck')}</button></div>${content}<button class="chat-fab" data-action="${state.chatsTab === 'conversations' ? 'new-chat' : 'create-group'}" aria-label="${state.chatsTab === 'conversations' ? 'محادثة جديدة' : 'إنشاء مجموعة'}">${icon(state.chatsTab === 'conversations' ? 'user' : 'users')}</button></div>`;
}

function reelsPage() {
  return `<div class="reel-page"><div class="reel-wallpaper"></div><div class="reel-top">${icon('reel')}<span>ريلز</span></div><div class="reel-actions"><button class="reel-side-action ${state.liked.has('reel-1') ? 'liked' : ''}" data-action="like-reel"><span class="round">${icon('like')}</span><span>${state.liked.has('reel-1') ? '٢٢' : '٢١'}</span></button><button class="reel-side-action" data-action="comments" data-id="reel-1"><span class="round">${icon('comment')}</span><span>٢</span></button><button class="reel-side-action" data-action="react" data-id="reel-1"><span class="round">${icon('spark')}</span><span>٠</span></button><button class="reel-side-action ${state.savedReels.has('reel-1')?'liked':''}" data-action="save-reel" data-id="reel-1" aria-label="حفظ الريلز"><span class="round">${icon('bookmark')}</span></button><button class="reel-side-action" data-action="share"><span class="round">${icon('share')}</span></button><button class="reel-side-action" data-action="post-menu" data-id="reel-1"><span class="round" style="background:transparent">${icon('more')}</span></button></div><div class="reel-information"><div class="reel-author">${avatar('character-gojo.webp','Kuro','avatar')}<strong>クロロ</strong><button class="follow-chip" data-action="follow" data-user="クロロ">${state.followed.has('クロロ') ? 'متابَع' : 'متابعة'}</button></div><div class="reel-caption">… The God ... 💀<span class="tag">Bleach</span></div></div><div class="reel-progress"><span></span></div></div>`;
}

function listItems(title) {
  const rows = moreLists[title] || [];
  return `<div class="more-list">${rows.map(([label,ico]) => `<button class="more-list-item" data-action="more-item" data-title="${esc(label)}">${icon(ico)}<span>${esc(label)}</span>${icon('chevron','chevron')}</button>`).join('')}</div>`;
}
function morePage() {
  const accountName = currentAccountName();
  const accountHandle = currentAccountHandle();
  const accountAvatar = currentAccountAvatar();
  const ownerSetupCard = state.authUser?.email?.trim().toLowerCase() === OWNER_ACCOUNT_EMAIL && state.userRole === 'member'
    ? `<div class="owner-setup-card"><strong>إعداد حساب المالك</strong><p>${esc(state.ownerClaimNotice || 'تعذر التحقق من صلاحية المالك بعد. تأكد من تسجيل الدخول بحساب Google الموثق ثم أعد المحاولة.')}</p><button data-action="retry-owner-claim">إعادة المحاولة عبر Firebase</button></div>`
    : '';
  const catHTML = categories.map(cat => `<button class="mini-category" data-action="more-item" data-title="${esc(cat.name)}"><span class="category-icon" style="background:${cat.color}">${icon(cat.icon)}</span><span>${esc(cat.name)}</span></button>`).join('');
  return `<div class="more-page">
    <section class="more-account"><button class="more-avatar-button" data-action="open-own-profile" aria-label="الملف الشخصي">${avatar(accountAvatar,accountName,'more-avatar')}</button><div class="more-account-info"><button class="more-account-name" data-action="open-own-profile" style="background:transparent">${esc(accountName)}</button><div class="more-account-handle" dir="ltr">${esc(accountHandle)}</div><div class="account-badges"><span class="crown-badge">♛</span><span class="coin-badge">٠ ${icon('spark')}</span><span class="coin-badge gold-badge">${state.coins} 🪙</span></div></div><div class="account-utilities"><button data-action="open-accounts" aria-label="تبديل الحساب">${icon('refresh')}</button><button data-action="open-accounts" aria-label="الحسابات">🏛</button></div></section>
    <div class="profile-stats"><button class="profile-stat" data-action="more-item" data-title="المتابعون">0 <span class="muted">المتابعون</span></button><button class="profile-stat" data-action="more-item" data-title="أتابع">${state.followed.size} <span class="muted">أتابع</span></button><button class="icon-btn" data-action="search" aria-label="بحث">${icon('search')}</button><button class="icon-btn" data-action="notifications" aria-label="الإشعارات">${icon('bell')}</button></div>
    <div class="profile-shortcuts"><button class="shortcut-card" data-action="more-item" data-title="متجر العناصر"><span class="emoji">🏪</span><span style="color:#33bae7">متجر العناصر</span></button><button class="shortcut-card" data-action="more-item" data-title="الفعاليات"><span class="emoji">📅</span><span style="color:#f16c6e">الفعاليات</span></button></div>
    ${header('الصناعة')}
    <div class="manufacture-grid">${catHTML}</div>
    ${header('التصنيفات')}
    <button class="classification-card" data-action="more-item" data-title="أعلى المساهمين"><span class="trophy-icon">♟</span><span class="classification-copy"><strong>أعلى المساهمين</strong><small>اكتشف أبرز المساهمين في المجتمع.</small></span>${icon('chevron')}</button>
    ${header('مكتبتي')}${listItems('مكتبتي')}
    <hr class="section-divider">
    ${header('مجتمعي')}${listItems('مجتمعي')}
    <hr class="section-divider">
    ${header('التطبيق')}${listItems('التطبيق')}
    ${['moderator','admin','owner'].includes(state.userRole) ? `<button class="admin-entry-card" data-action="open-admin"><span class="admin-entry-icon">${icon('shieldCheck')}</span><span><strong>لوحة الإدارة</strong><small>الأقسام والإشراف وإدارة النظام</small></span>${icon('chevron','chevron')}</button>` : ''}
    ${ownerSetupCard}
    <button class="premium-banner" data-action="more-item" data-title="اشتراك بريميوم"><span><strong>اشتراك بريميوم</strong><small>استمتع بامتيازات إضافية قريبًا.</small></span><span class="premium-crown">👑</span></button>
  </div>`;
}

const profileTabs = [
  ['posts','المنشورات'], ['mentions','الإشارات'], ['stats','إحصائيات'], ['anime','قائمة الأنمي'], ['manga','قائمة المانجا'], ['favorites','المفضلة'], ['reviews','المراجعات']
];
function profileTop(isPublic) {
  const target = isPublic
    ? (state.targetUser || { name: '《☆R_أوسكار☆》', handle: '@M_H', avatar: 'external-avatar.webp', cover: 'external-profile-cover.webp' })
    : { name: currentAccountName(), handle: currentAccountHandle(), avatar: currentAccountAvatar(), cover: 'profile-cover.webp' };
  const name = target.name;
  const handle = target.handle;
  const bio = isPublic ? (target.bio || '') : (state.profileBio || '');
  const cover = isPublic ? (target.cover || 'external-profile-cover.webp') : 'profile-cover.webp';
  const coverButtons = `<div class="cover-actions"><button data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><button data-action="more-item" data-title="الإحصائيات" aria-label="الإحصائيات">${icon('stats')}</button><button data-action="profile-options" aria-label="خيارات الملف الشخصي">${icon('more')}</button></div>`;
  const counters = isPublic
    ? `<button class="profile-counter" data-action="more-item" data-title="أتابع"><strong>${esc(target.following || '٣٣')}</strong><small>يتابع</small></button><button class="profile-counter" data-action="more-item" data-title="المتابعون"><strong>${esc(target.followers || '٦٨')}</strong><small>المتابعين</small></button>`
    : `<button class="profile-counter" data-action="more-item" data-title="أتابع"><strong>${state.followed.size}</strong><small>أتابع</small></button><button class="profile-counter" data-action="more-item" data-title="المتابعون"><strong>0</strong><small>المتابعون</small></button>`;
  const publicActions = `<div class="external-actions"><button class="follow-main" data-action="follow" data-user="${esc(name)}">${icon('following')}<span>${state.followed.has(name) ? 'إلغاء المتابعة' : 'متابعة'}</span></button><button class="external-icon" data-action="toggle-user-notifications" data-user="${esc(name)}" aria-label="${state.mutedUsers.has(name)?'تفعيل الإشعارات':'كتم الإشعارات'}" aria-pressed="${state.mutedUsers.has(name)}">${icon('bell')}</button><button class="external-icon" data-action="open-profile-chat" data-user="${esc(name)}" aria-label="مراسلة">${icon('chat')}</button><button class="external-icon gift" data-action="more-item" data-title="متجر العناصر" aria-label="إرسال هدية">🎁</button></div>${target.followsYou ? '<div class="follow-note">يتابعك</div>' : ''}`;
  const bioCard = isPublic
    ? `<div class="profile-bio-card"><div class="profile-bio-title">نبذة</div><div class="profile-bio-line">${icon('heart')} <span>${esc(target.birthday || 'ولد في 10 يناير، 2008')}</span></div><div class="profile-bio-line">${icon('calendar')} <span>${esc(target.joined || 'انضم في 19 أغسطس')}</span></div></div>`
    : `<div class="profile-bio-card"><div class="profile-bio-title">نبذة عني</div><div class="profile-bio-line">${icon('info')} <span>${esc(state.profileBio || 'أضف نبذة قصيرة عنك من تعديل الملف الشخصي.')}</span></div></div>`;
  return `<div class="profile-cover"><img src="${ASSET(cover)}" alt="غلاف الملف الشخصي">${coverButtons}</div>
    <div class="profile-main-info"><h1>${esc(name)}</h1><div class="handle" dir="ltr">${esc(handle)}</div>${bio ? `<div class="bio">${esc(bio).replace(/\n/g,'<br>')}</div>` : ''}</div>
    <div class="profile-counters">${counters}</div>
    ${isPublic ? publicActions : `<div class="profile-actions"><button data-action="more-item" data-title="التزيين والديكور">${icon('image')} التزيين والديكور</button><button data-action="edit-profile">${icon('user')} تعديل الملف الشخصي</button><button class="wide" data-action="settings">${icon('settings')} إعدادات الحساب</button></div>`}
    ${bioCard}`;
}
function profilePost(post, index) {
  const id = `profile-post-${index}`;
  const accountName = currentAccountName();
  const accountHandle = currentAccountHandle();
  const accountAvatar = currentAccountAvatar();
  const content = index === 0
    ? 'قصيرة، وشعرها طويل، وعيونها حلوة، وزادها الدلال حلاوة، وكأنها قطعة من القمر، فاجتمع فيها الجمال حتى عجز الوصف عن وصفها'
    : 'ويظن أن قلبي قد يميل لغيره وهل بعد حبك في الفؤاد سواه\n\nوإن بلغ الزعل منك عنان السماء فوالله ما كان لغيرك فيه مأوى\n\nأعاتبك والقلب رغم جفائه يظل يحبك، لا يريد سواك';
  const copy = index === 1 ? `<p class="post-copy"><span>ويظن أن قلبي قد يميل لغيره وهل بعد حبك في الفؤاد سواه</span><br><br><span style="color:#ee292f">وإن بلغ الزعل منك عنان السماء فوالله ما كان لغيرك فيه مأوى</span><br><br><span>أعاتبك والقلب رغم جفائه يظل يحبك، لا يريد سواك</span></p>` : `<p class="post-copy">${content.replace('عيونها','<span style="color:#e8323c">عيونها</span>')}</p>`;
  const liked = state.liked.has(id);
  return `<article class="profile-post"><div class="post-head"><button data-action="open-own-profile">${avatar(accountAvatar,accountName,'avatar')}</button><div class="post-user"><div class="post-name-line">${esc(accountName)}</div><div class="post-handle" dir="ltr">${esc(accountHandle)}&nbsp; • &nbsp;قبل شهر</div></div><button class="post-more" data-action="post-menu" data-id="${id}">•••</button></div>${copy}<div class="post-engagement"><span>٥</span><span class="reaction-stack"><span>😮</span><span>❤️</span><span>👍</span></span></div>${state.showReactionFor === id ? `<div class="reaction-tray">${['😡','😢','😎','😮','😂','🥰','❤️','👍'].map(emoji=>`<button data-action="choose-reaction" data-id="${id}" data-emoji="${emoji}">${emoji}</button>`).join('')}</div>`:''}<div class="post-actions"><button class="post-action ${liked ? 'liked' : ''}" data-action="like-post" data-id="${id}">${icon('like')}</button><button class="post-action" data-action="comments" data-id="${id}">٢ ${icon('comment')}</button></div>${index===0 && state.profileComments ? `<div class="comment-drawer-preview"><strong>جميع التعليقات</strong><p>تراباتي يا منقولي حبيبييييت هيك الشعر يا اما بلاش ✨🙏</p><a style="color:var(--cyan)">عرض 11 ردود</a></div>`:''}</article>`;
}
function profileStats() {
  const kinds = [['الأنمي','anime'],['المانجا','manga'],['الشخصيات','character'],['الشركات','company'],['الأشخاص','person']];
  const statuses = [['أشاهدها حالياً','watching'],['أنهيت المشاهدة','completed'],['أوقفت مؤقتاً','paused'],['أرغب بمشاهدتها','want']];
  return `<div class="stats-block"><h3>المفضلة</h3><div class="stats-legend">${kinds.map(([label,kind],index)=>`<span><i class="legend-dot" style="background:${['#3785ff','#f66c25','#0bb4df','#e61683','#05c653'][index]}"></i>${label}: ${state.favoriteItems.filter(item=>item.kind===kind).length}</span>`).join('')}</div><h3>قائمة الأنمي</h3><div class="stats-legend">${statuses.map(([label,status],index)=>`<span><i class="legend-dot" style="background:${['#3785ff','#f66c25','#0bb4df','#e61683'][index]}"></i>${label}: ${state.library.anime.filter(item=>item.status===status).length}</span>`).join('')}</div><h3>قائمة المانجا</h3><div class="stats-legend">${statuses.map(([label,status])=>`<span>${label}: ${state.library.manga.filter(item=>item.status===status).length}</span>`).join('')}</div></div>`;
}
function profileFilters(kind) {
  const labels = kind === 'anime' ? ['أشاهدها حالياً','أنهيت المشاهدة','أوقفت المشاهدة مؤقتاً','أرغب بمشاهدتها'] : ['أقرأها حالياً','أنهيت القراءة','أوقفت القراءة مؤقتاً','أرغب بقراءتها'];
  const statuses = ['watching','completed','paused','want'];
  const activeIndex = Math.max(0, statuses.indexOf(state.profileFilter));
  const listKind = kind === 'anime' ? 'anime' : 'manga';
  const entries = (state.library[listKind] || []).filter(item=>item.status===state.profileFilter);
  const rows = entries.length ? `<div class="library-list profile-library-list">${entries.map((item,index)=>`<article class="library-row">${avatar(item.img||item.image||'achievement.webp',item.title,'library-cover')}<span><strong>${esc(item.title)}</strong><small>${esc(labels[activeIndex])}</small></span><button data-action="library-status" data-kind="${listKind}" data-index="${index}" data-item-id="${esc(item.id)}">${icon('chevronDown')}</button></article>`).join('')}</div>` : emptyState('القائمة فارغة.');
  return `<div class="list-filter">${labels.map((label,i)=>`<button class="${activeIndex===i?'active':''}" data-action="profile-filter" data-filter="${statuses[i]}">${label}</button>`).join('')}</div>${rows}`;
}
function favoritesPage() {
  const filters = ['الأنمي','المانجا','الشخصيات','الشركات','الأشخاص'];
  const typeMap = { 'الأنمي':'anime','المانجا':'manga','الشخصيات':'character','الشركات':'company','الأشخاص':'person' };
  const items = state.favoriteItems.filter(item=>item.kind===typeMap[state.favoriteFilter]);
  const content = items.length ? `<div class="catalog-grid">${items.map(item=>categoryCard(item,item.kind)).join('')}</div>` : emptyState('لا توجد عناصر محفوظة في هذا التصنيف.');
  return `<div class="favorite-filter">${filters.map(label=>`<button class="${state.favoriteFilter===label?'active':''}" data-action="favorite-filter" data-filter="${label}">${label}</button>`).join('')}</div>${content}`;
}
function reviewPage() {
  const filters = ['الكل','الأنمي','المانجا'];
  const reviews = state.reviewFilter==='الكل' ? state.reviews : state.reviews.filter(review=>review.kind===(state.reviewFilter==='المانجا'?'manga':'anime'));
  const content = reviews.length ? `<div class="review-list">${reviews.map(review=>`<article class="review-card"><div><strong>${esc(review.title)}</strong><span>${'★'.repeat(review.rating)}${'☆'.repeat(5-review.rating)}</span></div><p>${esc(review.text)}</p></article>`).join('')}</div>` : emptyState('لا توجد مراجعات.','review');
  return `<div class="review-toolbar"><p>شارك رأيك في أنمي أو مانجا.</p><button data-action="review-create">كتابة مراجعة</button></div><div class="list-filter">${filters.map(label=>`<button class="${state.reviewFilter===label?'active':''}" data-action="review-filter" data-filter="${label}">${label}</button>`).join('')}</div>${content}`;
}
function profileContent(isPublic) {
  if (state.profileTab === 'posts') {
    if (isPublic) {
      const posts=Array.isArray(state.targetUser?.posts)?state.targetUser.posts:[];
      return posts.length?posts.map(renderPost).join(''):emptyState('لا توجد منشورات عامة بعد.');
    }
    return state.userPosts.length ? state.userPosts.map(renderPost).join('') : emptyState('لم تنشر أي منشورات بعد. ابدأ بمشاركة ما تحب.');
  }
  if (state.profileTab === 'mentions') return emptyState('لا توجد منشورات.');
  if (state.profileTab === 'stats') return profileStats();
  if (state.profileTab === 'anime') return profileFilters('anime');
  if (state.profileTab === 'manga') return profileFilters('manga');
  if (state.profileTab === 'favorites') return favoritesPage();
  return reviewPage();
}
function compactPublicBar() {
  const target = state.targetUser || { name: '《☆R_أوسكار☆》', avatar: 'external-avatar.webp' };
  return `<div class="profile-compact"><button class="compact-control compact-back" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button>${avatar(target.avatar || 'external-avatar.webp', target.name, 'compact-avatar')}<strong class="compact-name">${esc(target.name)}</strong><button class="compact-control" data-action="more-item" data-title="الإحصائيات" aria-label="الإحصائيات">${icon('stats')}</button><button class="compact-control" data-action="profile-options" aria-label="المزيد">${icon('more')}</button></div>`;
}
function profilePage(isPublic = false) {
  const tabsClass = isPublic ? 'profile-tabs public-tabs' : 'profile-tabs';
  return `<div class="profile-page ${isPublic ? 'public-profile-page' : ''}">${isPublic ? compactPublicBar() : ''}${profileTop(isPublic)}<div class="${tabsClass}">${profileTabs.map(([id,label])=>`<button class="profile-tab ${state.profileTab===id?'active':''}" data-action="profile-tab" data-tab="${id}">${label}</button>`).join('')}</div><section class="profile-content">${profileContent(isPublic)}</section>${!isPublic ? `<button class="profile-fab" data-action="compose" aria-label="إنشاء منشور">${icon('edit')}</button>` : ''}</div>`;
}

const chatEmojiCategories = [
  { id: 'symbols', icon: '⚑', label: 'الرموز' },
  { id: 'objects', icon: '♬', label: 'الأشياء' },
  { id: 'nature', icon: '🌷', label: 'الطبيعة' },
  { id: 'activities', icon: '🏆', label: 'الأنشطة' },
  { id: 'travel', icon: '▦', label: 'السفر' },
  { id: 'food', icon: '☕', label: 'الطعام' },
  { id: 'animals', icon: '🐾', label: 'الحيوانات' },
  { id: 'people', icon: '🚶', label: 'الأشخاص' },
  { id: 'smileys', icon: '☻', label: 'الوجوه' },
  { id: 'recent', icon: '◷', label: 'المستخدمة حديثًا' }
];
const chatEmojiSets = {
  recent: ['👉','🙂','😻','🤓','🙄','🚑','😱','😭','🤣','😂','😆','😁','😄','😍','🥰','😘','😚','😙','😉','😊','😔','🥺'],
  smileys: ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😗','☺️','😚','😙','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🥵','🥶','🥴','😵','🤯','🥳','😎','😭','😢','😤','😡','🤬'],
  people: ['👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🫰','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','👐','🤲','🙏'],
  animals: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🦄','🐝','🦋','🐢','🐙','🐬','🦖'],
  food: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🥑','🍆','🥕','🌽','🌶️','🍕','🍔','🍟','🍿','🍩','🍪','🍰','☕'],
  nature: ['🌸','🌷','🌹','🌺','🌻','🌼','🌱','🍀','🌿','🍃','🌵','🌴','🌳','🌲','🍁','🍂','🍄','🌾','🌙','⭐','✨','☀️','🌈','☁️','🔥','💧'],
  activities: ['⚽','🏀','🏈','⚾','🎾','🏐','🎱','🏓','🏸','🥊','🎮','🎯','🎲','🧩','🎨','🎤','🎧','🎼','🎹','🎸','🏆','🥇','🎬'],
  travel: ['🚗','🚕','🚌','🚎','🚓','🚑','🚒','🚲','🛵','🚂','✈️','🚀','🛸','🚁','🚤','⛵','🏠','🏰','🌉','🌋','🏕️','🗺️'],
  objects: ['⌚','📱','💻','⌨️','🖥️','📷','📸','💡','🔦','📚','📖','✏️','🖊️','📝','📎','🔒','🔑','🎁','🪄','💎','💌'],
  symbols: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','❣️','💕','💞','💖','💗','💘','💝','✅','☑️','⭐','⚠️','❌','❗','❓','💯']
};
function chatMessageHtml(message) {
  let body = '';
  if (message.sticker) {
    body = `<img class="chat-message-sticker" src="${ASSET(message.sticker)}" alt="ملصق" loading="lazy">`;
  } else if (message.mediaURL) {
    body = message.mediaType === 'video'
      ? `<video class="chat-message-media" src="${esc(message.mediaURL)}" controls playsinline></video>`
      : `<img class="chat-message-media" src="${esc(message.mediaURL)}" alt="${esc(message.fileName || 'مرفق')}" loading="lazy">`;
  } else if (message.voice) {
    body = `<div class="chat-voice-message"><span class="voice-play">${icon('play')}</span><span class="voice-wave">${Array.from({length:19},(_,i)=>`<i style="height:${8+(i*11%19)}px"></i>`).join('')}</span><span class="voice-duration">0:${String(message.duration || 8).padStart(2,'0')}</span></div>`;
  } else {
    body = `<span>${esc(message.text || '')}</span>`;
  }
  const time = message.time || 'الآن';
  return `<div class="chat-bubble ${message.mine ? 'mine' : ''} ${message.sticker || message.mediaURL ? 'media-bubble' : ''}">${body}<div class="chat-message-time">${esc(time)}${message.mine ? ' <span aria-label="تم الإرسال">✓✓</span>' : ''}</div></div>`;
}
function chatEmojiGrid(emojis) {
  return `<div class="chat-emoji-grid">${emojis.map(emoji=>`<button type="button" class="chat-emoji" data-action="chat-insert-emoji" data-emoji="${esc(emoji)}" aria-label="${esc(emoji)}">${emoji}</button>`).join('')}</div>`;
}
function chatEmojiPicker() {
  const selected = state.chatEmojiCategory || 'recent';
  const category = chatEmojiCategories.find(item=>item.id===selected) || chatEmojiCategories[chatEmojiCategories.length-1];
  const list = chatEmojiSets[selected] || chatEmojiSets.smileys;
  const content = selected === 'recent'
    ? `<section class="emoji-section"><h3>المستخدمة حديثًا</h3>${chatEmojiGrid(chatEmojiSets.recent)}</section><section class="emoji-section"><h3>الوجوه المبتسمة ورموز الإيموجي</h3>${chatEmojiGrid(chatEmojiSets.smileys)}</section>`
    : `<section class="emoji-section"><h3>${esc(category.label)}</h3>${chatEmojiGrid(list)}</section>`;
  return `<div class="chat-emoji-content"><div class="chat-emoji-categories">${chatEmojiCategories.map(item=>`<button type="button" class="chat-emoji-category ${selected===item.id?'active':''}" data-action="chat-emoji-category" data-category="${item.id}" aria-label="${item.label}" title="${item.label}">${item.icon}</button>`).join('')}</div><div class="chat-emoji-scroll">${content}</div></div>`;
}
function chatStickerPicker() {
  const whiteBoy = ['chat-sticker-white-1','chat-sticker-white-2','chat-sticker-white-3','chat-sticker-white-4'];
  const hijabi = ['chat-sticker-hijabi-1','chat-sticker-hijabi-2','chat-sticker-hijabi-3','chat-sticker-hijabi-4'];
  const stickers = (items, pack) => `<div class="chat-sticker-grid">${items.map(sticker=>`<button type="button" class="chat-sticker" data-action="chat-send-sticker" data-sticker="${sticker}" aria-label="إرسال ملصق">${avatar(sticker,'ملصق','chat-sticker-img')}</button>`).join('')}</div>`;
  return `<div class="chat-sticker-content"><div class="chat-sticker-scroll"><section class="sticker-pack"><h3>White Boy <span class="sticker-pack-check">${icon('checkCircle')}</span></h3>${stickers(whiteBoy,'white')}</section><section class="sticker-pack"><h3><span class="sticker-coin">25 <b>🪙</b></span>Hijabi Girl</h3>${stickers(hijabi,'hijabi')}</section></div></div>`;
}
function chatAttachmentPicker() {
  const options = [
    ['image','صورة','image'], ['gif','GIF','gif'], ['video','فيديو','video']
  ];
  return `<div class="chat-attachment-content"><div class="attachment-options">${options.map(([type,label,ico])=>`<button type="button" class="attachment-option" data-action="chat-choose-file" data-type="${type}"><span class="attachment-tile ${type}">${type==='gif'?'<span class="gif-tile-label">GIF</span>':icon(ico)}</span><span class="attachment-label">${label}</span></button>`).join('')}</div></div>`;
}
function chatPickerPanel() {
  const tab = state.chatPickerTab;
  const content = tab === 'attachments' ? chatAttachmentPicker() : tab === 'stickers' ? chatStickerPicker() : chatEmojiPicker();
  return `<section class="chat-picker-panel picker-${tab}" aria-label="لوحة ${tab==='attachments'?'المرفقات':tab==='stickers'?'الملصقات':'الإيموجي'}"><div class="chat-picker-handle"></div><div class="chat-picker-tabs" role="tablist" aria-label="نوع المحتوى"><button type="button" role="tab" class="chat-picker-tab ${tab==='stickers'?'active':''}" data-action="chat-picker-tab" data-tab="stickers" aria-label="الملصقات">${icon('sticker')}</button><button type="button" role="tab" class="chat-picker-tab ${tab==='emoji'?'active':''}" data-action="chat-picker-tab" data-tab="emoji" aria-label="الإيموجي">${icon('smile')}</button><button type="button" role="tab" class="chat-picker-tab ${tab==='attachments'?'active':''}" data-action="chat-picker-tab" data-tab="attachments" aria-label="المرفقات">${icon('paperclip')}</button></div><div class="chat-picker-body">${content}</div></section>`;
}
function chatroomPage() {
  const chat = state.currentChat || chats[0];
  const userHandle = chat.userHandle || (chat.name.includes('R_أوسكار') ? '@M_H' : chat.handle.startsWith('@') ? chat.handle : '');
  const content = state.currentMessages.length
    ? state.currentMessages.map(chatMessageHtml).join('')
    : `<div class="chat-empty-card" role="status"><svg viewBox="0 0 80 72" aria-hidden="true"><path d="M13 7h39a10 10 0 0 1 10 10v24a10 10 0 0 1-10 10H31L12 63v-9a10 10 0 0 1-9-10V17A10 10 0 0 1 13 7Z"/><path d="M49 16h13a11 11 0 0 1 11 11v28a9 9 0 0 1-9 9H44l-9-6h19a10 10 0 0 0 10-10V30"/></svg><span>لا توجد رسائل</span></div>`;
  return `<div class="chatroom-page ${state.chatPickerTab?'has-picker':''} ${state.recording?'is-recording':''}" data-background="${esc(state.chatBackground)}"><header class="chatroom-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><button type="button" class="chat-head-avatar" data-action="public-profile" data-user="${esc(chat.name)}" aria-label="الملف الشخصي">${avatar(chat.img,chat.name,'avatar')}</button><button type="button" class="chat-head-identity" data-action="public-profile" data-user="${esc(chat.name)}"><strong>${esc(chat.name)}</strong><span dir="ltr">${esc(userHandle)}</span></button><button type="button" class="chat-head-action chat-head-menu" data-action="chat-options" aria-label="خيارات المحادثة">${icon('moreVertical')}</button></header><div class="chatroom-scroll" aria-live="polite">${content}</div><form class="chat-compose ${state.chatDraft?'has-draft':''}" data-form="chat"><button type="button" class="chat-round-button chat-voice-button ${state.recording?'recording':''}" data-action="chat-record" aria-label="${state.recording?'إيقاف التسجيل':'تسجيل رسالة صوتية'}">${icon('mic')}</button><button type="submit" class="chat-round-button chat-send-button" aria-label="إرسال الرسالة">${icon('send')}</button><div class="chat-input-shell"><input class="chat-message-input" name="message" value="${esc(state.chatDraft)}" placeholder="رسالة..." autocomplete="off" aria-label="رسالة"><button type="button" class="chat-emoji-toggle" data-action="chat-picker-toggle" data-tab="emoji" aria-label="فتح الإيموجي">${icon('smile')}</button></div><button type="button" class="chat-round-button chat-attach-button" data-action="chat-picker-toggle" data-tab="attachments" aria-label="إرفاق ملف">${icon('paperclip')}</button></form>${state.chatPickerTab?chatPickerPanel():''}<input class="chat-file-input" type="file" id="chat-file-input" tabindex="-1" aria-hidden="true"></div>`;
}
function activeConversationMessages() {
  return state.page === 'grouproom' ? state.currentGroupMessages : state.currentMessages;
}
function appendConversationMessage(message) {
  const messages = activeConversationMessages();
  messages.push(message);
  const key = state.page === 'grouproom'
    ? `group:${state.currentGroupData?.id || state.currentGroupData?.name || 'default'}`
    : `chat:${state.currentChat?.name || 'default'}`;
  state.chatHistory[key] = messages.filter(item=>!item.mediaURL).slice(-300);
  persistUserData();
}
function groupRoomPage() {
  const group = state.currentGroupData || chatGroups[0];
  const messages = state.currentGroupMessages || [];
  const count = group.members || group.count || '9';
  const content = messages.length
    ? messages.map(chatMessageHtml).join('')
    : `<div class="chat-empty-card" role="status"><svg viewBox="0 0 80 72" aria-hidden="true"><path d="M13 7h39a10 10 0 0 1 10 10v24a10 10 0 0 1-10 10H31L12 63v-9a10 10 0 0 1-9-10V17A10 10 0 0 1 13 7Z"/><path d="M49 16h13a11 11 0 0 1 11 11v28a9 9 0 0 1-9 9H44l-9-6h19a10 10 0 0 0 10-10V30"/></svg><span>لا توجد رسائل</span></div>`;
  return `<div class="chatroom-page group-room ${state.chatPickerTab?'has-picker':''} ${state.recording?'is-recording':''}" data-background="${esc(group.personalBackground || group.background || 'pattern')}"><header class="chatroom-head group-room-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><button type="button" class="chat-head-avatar" data-action="group-members" aria-label="أعضاء المجموعة">${avatar(group.img || 'group-old-friends.webp',group.name,'avatar')}</button><button type="button" class="chat-head-identity group-head-identity" data-action="group-members"><strong>${esc(group.name)}</strong><span>${icon('users')} مجموعة ${esc(count)}</span></button><span class="group-room-award" aria-label="شارة المجموعة">🏅</span><button type="button" class="chat-head-action chat-head-menu" data-action="group-options" aria-label="إعدادات المجموعة">${icon('moreVertical')}</button></header><div class="chatroom-scroll" aria-live="polite">${content}</div><form class="chat-compose ${state.chatDraft?'has-draft':''}" data-form="group-chat"><button type="button" class="chat-round-button chat-voice-button ${state.recording?'recording':''}" data-action="chat-record" aria-label="تسجيل رسالة صوتية">${icon('mic')}</button><button type="submit" class="chat-round-button chat-send-button" aria-label="إرسال الرسالة">${icon('send')}</button><div class="chat-input-shell"><input class="chat-message-input" name="message" value="${esc(state.chatDraft)}" placeholder="رسالة..." autocomplete="off" aria-label="رسالة للمجموعة"><button type="button" class="chat-emoji-toggle" data-action="chat-picker-toggle" data-tab="emoji" aria-label="فتح الإيموجي">${icon('smile')}</button></div><button type="button" class="chat-round-button chat-attach-button" data-action="chat-picker-toggle" data-tab="attachments" aria-label="إرفاق ملف">${icon('paperclip')}</button></form>${state.chatPickerTab?chatPickerPanel():''}<input class="chat-file-input" type="file" id="chat-file-input" tabindex="-1" aria-hidden="true"><input class="chat-file-input" type="file" id="group-file-input" accept="image/*" tabindex="-1" aria-hidden="true"></div>`;
}
function groupMemberRow(member,index) {
  return `<article class="group-member-row"><button type="button" class="group-member-avatar-button" data-action="group-member-profile" data-index="${index}">${avatar(member.img,member.name,'group-member-avatar')}</button><div class="group-member-meta"><strong>${esc(member.name)}</strong><small dir="ltr">${esc(member.handle)}</small></div>${member.role==='admin'?'<span class="group-member-medal" title="مشرف">🏅</span>':''}<button type="button" class="group-member-follow ${member.following?'following':''}" data-action="group-member-follow" data-index="${index}" aria-label="${member.following?'إلغاء المتابعة':'متابعة'}">${member.following?icon('following'):'متابعة'}</button><button type="button" class="group-member-menu" data-action="group-member-options" data-index="${index}" aria-label="خيارات العضو">${icon('moreVertical')}</button></article>`;
}
function groupMembersPage() {
  const group = state.currentGroupData || chatGroups[0];
  const query=normalizeSearchText(state.groupMemberQuery);
  const filtered = groupMembers.map((member,index)=>({member,index})).filter(({member})=>normalizeSearchText(`${member.name} ${member.handle}`).includes(query));
  const owner = filtered.find(({member})=>member.role==='owner');
  const otherMembers = filtered.filter(({member})=>member.role!=='owner');
  return `<div class="group-members-page"><header class="group-members-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><div class="group-members-heading"><strong>${esc(group.name)}</strong><span>أعضاء المجموعة</span></div><button type="button" class="group-invite-button" data-action="group-invite">${icon('plus')}<span>دعوة عضو</span></button></header><div class="group-members-scroll"><label class="group-member-search">${icon('search')}<input data-bind="group-member-search" value="${esc(state.groupMemberQuery)}" placeholder="بحث" aria-label="بحث الأعضاء"></label>${owner?`<div class="group-owner-row"><button type="button" class="group-member-avatar-button" data-action="group-member-profile" data-index="${owner.index}">${avatar(owner.member.img,owner.member.name,'group-member-avatar')}</button><div class="group-member-meta"><strong>${esc(owner.member.name)}</strong><small dir="ltr">${esc(owner.member.handle)}</small><span class="owner-award">🏅</span></div></div>`:''}<div class="group-member-list">${otherMembers.map(({member,index})=>groupMemberRow(member,index)).join('') || `<div class="group-members-empty">لا يوجد أعضاء مطابقون</div>`}</div></div></div>`;
}

const pageRenderers = {
  home: homePage,
  community: communityPage,
  chats: chatsPage,
  reels: reelsPage,
  more: morePage,
  'profile-detail': () => profilePage(false),
  'public-profile': () => profilePage(true),
  chatroom: chatroomPage,
  grouproom: groupRoomPage,
  'group-members': groupMembersPage,
  'auth-loading': authLoadingPage,
  auth: authPage,
  rules: rulesPage,
  section: sectionPage,
  admin: () => adminPageMarkup(state.userRole)
};
function render(resetScroll = true) {
  const screen = document.getElementById('screen');
  const previousScroll = screen.scrollTop;
  if (!state.authReady) state.page = 'auth-loading';
  else if (!state.authUser) state.page = 'auth';
  screen.className = `screen page-${state.page}`;
  const renderer = pageRenderers[state.page] || homePage;
  screen.innerHTML = renderer();
  if (!resetScroll) screen.scrollTop = previousScroll;
  screen.onscroll = null;
  if (state.page === 'public-profile') {
    const compact = screen.querySelector('.profile-compact');
    const syncCompactHeader = () => {
      const visible = screen.scrollTop > 250;
      screen.classList.toggle('has-compact-profile', visible);
      if (compact) compact.classList.toggle('visible', visible);
    };
    screen.onscroll = syncCompactHeader;
    syncCompactHeader();
  }
  renderNav();
  renderModal();
  if (state.page === 'admin') void mountAdminPanel(state.userRole);
  if (state.page === 'community' && state.authUser && !state.cloudPostsLoaded && !state.cloudPostsLoading) {
    const uid = state.authUser.uid;
    state.cloudPostsLoading = true;
    void loadCommunityData().then(data => {
      if (state.authUser?.uid !== uid) return;
      state.cloudPosts = data.posts;
      state.followedUids = data.followedUserIds;
      for (const post of data.posts) state.liked.delete(post.id);
      for (const postId of data.likedPostIds) state.liked.add(postId);
      state.cloudPostsLoaded = true;
      state.cloudPostsLoading = false;
      render(false);
    }).catch(error => {
      if (state.authUser?.uid !== uid) return;
      state.cloudPostsLoaded = true;
      state.cloudPostsLoading = false;
      console.warn('Could not load Firebase community posts:', error?.code || error?.message);
    });
  }
  if (state.authUser && !state.remoteCatalogLoaded && !state.remoteCatalogLoading) {
    const uid = state.authUser.uid;
    state.remoteCatalogLoading = true;
    void loadPublicCatalog().then(catalog => {
      if (state.authUser?.uid !== uid) return;
      state.remoteCatalog = catalog;
      state.remoteCatalogLoaded = true;
      state.remoteCatalogLoading = false;
      render(false);
    }).catch(error => {
      if (state.authUser?.uid !== uid) return;
      state.remoteCatalogLoaded = true;
      state.remoteCatalogLoading = false;
      console.warn('Could not load Firebase catalog:', error?.code || error?.message);
    });
  }
}
function navigate(page) {
  if (page === 'community') state.cloudPostsLoaded = false;
  if (page === 'more') state.page = 'more';
  else state.page = page;
  state.modal = null;
  state.showReactionFor = null;
  render(true);
}
function openOwnProfile() {
  state.returnPage = state.page === 'more' ? 'more' : state.page;
  state.targetUser = null;
  state.modal = null;
  state.page = 'profile-detail';
  state.profileTab = 'posts';
  render(true);
}
function openPublicProfile(name) {
  const requestedName=String(name||'').trim();
  if (['Mazn','Mazen','own'].includes(requestedName) || (requestedName===currentAccountName()&&state.userPosts.some(post=>post.name===requestedName))) return openOwnProfile();
  state.returnPage = state.page;
  const allPosts=[...Object.values(communityPosts).flat(),...publicProfilePosts,...state.userPosts];
  const userPosts=allPosts.filter(post=>post.name===requestedName);
  const sourcePost=userPosts[0];
  const directoryUser=[...members,...groupMembers,...chats,...stories].find(user=>user.name===requestedName);
  const isOscar=['《☆R_أوسكار☆》','R_أوسكار','Oscar'].includes(requestedName);
  if(isOscar){
    state.targetUser={name:'《☆R_أوسكار☆》',handle:'@M_H',avatar:'external-avatar.webp',cover:'external-profile-cover.webp',followers:'٦٨',following:'٣٣',birthday:'ولد في 10 يناير، 2008',joined:'انضم في 19 أغسطس',followsYou:true,posts:publicProfilePosts};
  }else{
    const avatarImage=directoryUser?.avatar||directoryUser?.img||directoryUser?.src||sourcePost?.avatar||'avatar-mazn.webp';
    const handle=directoryUser?.userHandle||((directoryUser?.handle||'').startsWith('@')?directoryUser.handle:'')||sourcePost?.handle||'@animeista';
    state.targetUser={name:requestedName||'عضو أنميستا',handle,avatar:avatarImage,cover:'external-profile-cover.webp',followers:'0',following:'0',birthday:'',joined:'عضو في أنميستا',followsYou:false,posts:userPosts};
  }
  state.modal=null;
  state.page='public-profile';
  state.profileTab='posts';
  render(true);
}
function backFromDetail() {
  if (state.page === 'chatroom' || state.page === 'grouproom') state.page = 'chats';
  else if (state.page === 'group-members') state.page = 'grouproom';
  else if (state.page === 'rules') state.page = 'chats';
  else state.page = state.returnPage || 'more';
  state.modal = null;
  render(true);
}
function setModal(type, data = {}) {
  state.modal = { type, ...data };
  renderModal();
}
function focusSearchInput(selector) {
  const focus=()=>document.querySelector(selector)?.focus();
  if(typeof requestAnimationFrame==='function')requestAnimationFrame(focus);
  else setTimeout(focus,0);
}
function closeModal() { state.modal = null; renderModal(); }
function incomingGroupKey() {
  const routeMatch=String(location.pathname||'').match(/^\/group\/(.+)$/);
  const hashMatch=String(location.hash||'').match(/^#group\/(.+)$/);
  const encoded=routeMatch?.[1]||hashMatch?.[1]||'';
  if(!encoded)return '';
  try{return decodeURIComponent(encoded);}catch{return '';}
}
function openIncomingGroupLink() {
  const key=incomingGroupKey();
  if(!key||!state.authUser)return false;
  const allGroups=[...getManagedGroups(),...chatGroups];
  const index=allGroups.findIndex(group=>String(group.id||group.name)===key);
  if(index<0)return false;
  state.returnPage='chats';
  state.page='chats';
  state.chatsTab='directory';
  state.currentGroup=index;
  state.currentGroupData=allGroups[index];
  state.modal={type:'group-detail'};
  return true;
}
function toast(message) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message || 'تم';
  document.getElementById('app-shell').appendChild(node);
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => node.remove(), 2200);
}
function rulesPage() {
  return `<div class="rules-page"><header class="rules-header"><span>الشروط</span><button data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button></header><div class="rules-hero"><div class="shield-big">⬟</div><h1>شروط وقوانين المحادثات</h1></div><section class="rules-section"><h2>1. شروط الاستخدام</h2><p>• التفاعل باحترام مع الآخرين والحفاظ على جو إيجابي.</p><p>• يمنع استخدام النقاشات ذات الطابع السياسي أو الديني أو الطائفي أو العرقي إذا كان من شأنها إثارة النزاعات أو التفرقة أو الإخلال بالسلم المجتمعي. يُسمح بالحوار بين أصحاب الخلفيات الفكرية المتقاربة ما دام يتم في إطار الاحترام والتفاهم المتبادل، بعيدًا عن التحزّب أو الاستفزاز أو الإساءة. تُتخذ الإجراءات المناسبة تجاه أي مخالفة تسبب توترًا أو إساءة أو انقسامًا بين المستخدمين، والتي قد تصل إلى الحظر النهائي بدون سابق إنذار.</p><p>• يُحظر استخدام اسم أو وصف مسيء أو محتوى يخالف قوانين المجتمع.</p><h2>2. الخصوصية واحترام الأعضاء</h2><p>• لا تشارك المعلومات الشخصية لأي عضو دون إذنه.</p><p>• حافظ على لغة ودودة وممتعة للجميع.</p></section><div class="rules-actions"><button class="close-rules" data-action="profile-back">إغلاق</button><button class="support-rules" data-action="more-item" data-title="الدعم والمساعدة">الدعم والمساعدة</button></div></div>`;
}
function authLoadingPage() {
  return `<div class="auth-page auth-loading-page"><img class="auth-logo" src="${ASSET('auth-logo.svg')}" alt=""><span class="loading-spinner" aria-hidden="true"></span><p>جارٍ التحقق من تسجيل الدخول…</p></div>`;
}
function authPage() {
  return `<div class="auth-page"><section class="auth-card"><img class="auth-logo" src="${ASSET('auth-logo.svg')}" alt="Animeista"><div class="auth-heading"><span class="auth-eyebrow">مجتمع الأنمي الذي تحبه</span><h1>مرحبًا بك في أنميستا</h1><p>سجّل الدخول بحساب Google للمتابعة إلى التطبيق.</p></div><button type="button" class="auth-provider auth-google" data-action="auth-provider" data-provider="google" ${state.authBusy?'disabled':''}><svg class="auth-provider-icon google-mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.5 9.5 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.4-4.9l-6.6-5.1c-1.8 1.2-4.1 1.9-6.8 1.9-5.2 0-9.6-3.5-11.2-8.2H5.9v5.2C9.2 39.5 16 44 24 44Z"/><path fill="#FBBC05" d="M12.8 27.7c-.4-1.2-.7-2.4-.7-3.7s.2-2.5.7-3.7v-5.2H5.9C4.5 17.7 3.7 20.7 3.7 24s.8 6.3 2.2 8.9l6.9-5.2Z"/><path fill="#EA4335" d="M24 12.1c3 0 5.6 1 7.7 3l5.8-5.8C34.1 6.1 29.5 4 24 4 16 4 9.2 8.5 5.9 15.1l6.9 5.2c1.6-4.7 6-8.2 11.2-8.2Z"/></svg><span>${state.authBusy?'جارٍ الاتصال بجوجل…':'المتابعة باستخدام Google'}</span></button>${state.authError?`<p class="auth-error" role="alert">${esc(state.authError)}</p>`:''}<p class="auth-privacy">لا يمكن دخول صفحات التطبيق قبل إتمام تسجيل الدخول.</p></section></div>`;
}

function sectionDescription(title) {
  const descriptions = {
    'طاقم العمل':'تعرّف على الفرق المسؤولة عن تشغيل المجتمع ومساعدة أعضائه.',
    'الإعدادات':'خصّص تجربتك وإعدادات حسابك.',
    'الدعم والمساعدة':'إجابات سريعة ووسائل مساعدة لاستخدام التطبيق.',
    'المفضلة':'كل العناصر التي حفظتها للرجوع إليها لاحقًا.',
    'قائمة الأنمي والمانجا':'تابع قوائم المشاهدة والقراءة الخاصة بك.',
    'الإحصائيات':'ملخص نشاطك وقوائمك في أنميستا.',
    'المراجعات':'مراجعاتك وتقييماتك للأعمال التي تابعتها.',
    'المقالات المحفوظة':'مقالات وضعتها في قائمة الحفظ.',
    'التزيين والديكور':'خصّص ألوان ومظهر التطبيق على هذا الجهاز.',
    'اشتراك بريميوم':'مزايا إضافية قيد التجهيز.',
    'متجر العناصر':'استخدم رصيدك للعناصر المتاحة في التطبيق.',
    'الفعاليات':'أنشطة وتحديات مجتمع أنميستا.',
    'أعلى المساهمين':'أعضاء يساهمون في إثراء مجتمع الأنمي.',
    'المنشورات المحفوظة':'منشورات وضعتها في قائمة الحفظ.',
    'الريلز المحفوظة':'مقاطع أضفتها إلى قائمة المشاهدة لاحقًا.',
    'المنشورات المخفية':'منشورات أخفيتها من موجز المجتمع.',
    'أرشيف المنشورات':'منشورات حسابك التي نشرتها أو أرشفتها.',
    'الأنمي':'تصفّح الأعمال وأضفها إلى قائمتك.',
    'المانجا':'اكتشف عناوين المانجا وأدرجها في قائمتك.',
    'المقالات':'آخر أخبار ومقالات الأنمي والمانجا.',
    'الشخصيات':'تصفّح شخصيات الأنمي المفضلة لدى المجتمع.',
    'الشركات':'استكشف الاستوديوهات والجهات المرتبطة بالأعمال.',
    'الأشخاص':'اكتشف أعضاء مجتمع أنميستا.',
    'الاقتباسات':'اقتباسات قصيرة من عالم الأنمي والمجتمع.',
    'الفيديوهات':'مقاطع قصيرة وعروض ترويجية.'
  };
  return descriptions[title] || 'استكشف هذا القسم وتفاعل مع محتواه.';
}
function sectionHeader(title) {
  return `<header class="section-page-header"><button class="section-back" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><div class="section-page-title"><h1>${esc(title)}</h1><p>${esc(sectionDescription(title))}</p></div><button class="section-search" data-action="section-search" aria-label="بحث في القسم">${icon('search')}</button></header>`;
}
function categoryCard(item, type) {
  const image = item.img || item.image || item.avatar || 'achievement.webp';
  const title=item.title||item.name||'';
  const subtitle = item.subtitle || item.type || item.category || item.status || item.role || '';
  const action=type==='person'?'public-profile':'item-detail';
  const target=type==='person'?`data-user="${esc(item.name||title)}"`:`data-type="${esc(type)}" data-id="${esc(item.id||item.name||title)}"`;
  return `<button class="catalog-card" data-action="${action}" ${target}><div class="catalog-image"><img src="${ASSET(image)}" alt="${esc(title)}" loading="lazy"></div><strong>${esc(title)}</strong><small>${esc(subtitle)}</small></button>`;
}
function catalogGrid(items, type) {
  if (!items.length) return emptyState('لا توجد عناصر هنا بعد.');
  return `<div class="catalog-grid">${items.map(item => categoryCard(item,type)).join('')}</div>`;
}
function getManagedGroups() {
  const remote = state.remoteCatalog.groups.map(group => ({
    ...group,
    name: group.title || group.name || 'مجموعة أنميستا',
    title: group.description || group.summary || 'مجموعة مجتمعية',
    count: String(group.memberCount || group.members || '0'),
    members: String(group.memberCount || group.members || '0'),
    img: group.imageUrl || group.img || 'group-ghayma.webp',
    managed: true
  }));
  return [...remote, ...groups, ...state.customGroups];
}
function getManagedEvents() {
  if (!state.remoteCatalog.events.length) return appEvents;
  return state.remoteCatalog.events.map(event => ({
    ...event,
    date: event.startsAt || event.date || 'قريبًا',
    image: event.imageUrl || event.image || 'achievement.webp',
    description: event.description || event.summary || ''
  }));
}
function getManagedSeasons() {
  return state.remoteCatalog.seasons.map(season => ({
    ...season,
    dateLabel: [season.period, season.year].filter(Boolean).join(' · '),
    description: season.description || ''
  }));
}
function renderManagedSeasonShelf() {
  const seasons = getManagedSeasons();
  if (!seasons.length) return '';
  return `<div class="managed-season-shelf"><div class="section-heading"><h2>مواسم منشورة</h2><button class="more-link" data-action="more-item" data-title="الأنمي">عرض الأنمي</button></div><div class="managed-season-list">${seasons.map(season => `<article class="managed-season-card"><small>${esc(season.dateLabel || 'موسم أنمي')}</small><strong>${esc(season.title || 'موسم')}</strong><p>${esc(season.description || '')}</p></article>`).join('')}</div></div>`;
}
function getCatalogItems(type) {
  if (type === 'anime') {
    if (state.remoteCatalog.anime.length) return state.remoteCatalog.anime.map(item => ({
      ...item,
      img: item.imageUrl || item.img || 'achievement.webp',
      image: item.imageUrl || item.img || 'achievement.webp',
      type: 'أنمي',
      subtitle: [item.year, item.airingStatus === 'upcoming' ? 'قادم' : item.airingStatus === 'finished' ? 'مكتمل' : 'مستمر'].filter(Boolean).join(' · ')
    }));
    return [...topAnime, ...posters].map((item,index) => ({ ...item, id: `anime-${index}`, img:item.img, type:'أنمي', subtitle:`${item.type} · ${item.year}` }));
  }
  if (type === 'manga') return mangaItems.map(item => ({ ...item, img:item.image, subtitle:`مانجا · ${item.status}` }));
  if (type === 'article') {
    const managedNews = state.remoteCatalog.news.map(item => ({
      ...item,
      category: item.category || 'خبر',
      date: item.publishedAt || item.date || 'حديثًا',
      image: item.imageUrl || item.image || 'achievement.webp',
      img: item.imageUrl || item.image || 'achievement.webp',
      summary: item.summary || item.content || ''
    }));
    return [...managedNews, ...articles.map(item => ({ ...item, img:item.image, subtitle:`${item.category} · ${item.date}` }))];
  }
  if (type === 'character') return characters.map((item,index) => ({ ...item, id:`character-${index}`, subtitle:`${item.likes} إعجاب`, img:item.img }));
  if (type === 'company') return studios.map((item,index) => ({ ...item, id:`company-${index}`, subtitle:item.title }));
  if (type === 'person') return members.map((item,index) => ({ ...item, id:`person-${index}`, subtitle:item.handle, img:item.img }));
  return [];
}
function normalizeSearchText(value) {
  return String(value||'').normalize('NFKC').toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g,'')
    .replace(/[أإآ]/g,'ا').replace(/ى/g,'ي')
    .replace(/[^\p{L}\p{N}@]+/gu,' ').trim().replace(/\s+/g,' ');
}
function searchResultHtml(query, sectionTitle = '') {
  const term=normalizeSearchText(query);
  if(!term)return '';
  const sectionTypes={ 'الأنمي':['anime'],'المانجا':['manga'],'المقالات':['article'],'الشخصيات':['character'],'الشركات':['company'],'الأشخاص':['person'] };
  const types=sectionTypes[sectionTitle]||['anime','manga','article','character','company','person'];
  const results=types.flatMap(type=>getCatalogItems(type).map(item=>({type,item})))
    .map(result=>{
      const {item}=result;
      const title=normalizeSearchText(item.title||item.name||'');
      const haystack=normalizeSearchText([item.title,item.name,item.subtitle,item.status,item.category,item.handle,item.summary].filter(Boolean).join(' '));
      return {...result,title,haystack,rank:title===term?0:title.startsWith(term)?1:title.includes(term)?2:3};
    })
    .filter(result=>result.haystack.includes(term))
    .sort((a,b)=>a.rank-b.rank)
    .slice(0,10);
  if(!results.length)return '<p class="search-empty" role="status">لا توجد نتائج مطابقة.</p>';
  return results.map(({type,item})=>{
    const title=item.title||item.name||'';
    const isPerson=type==='person';
    const action=isPerson?'public-profile':'item-detail';
    const target=isPerson?`data-user="${esc(item.name||title)}"`:`data-type="${esc(type)}" data-id="${esc(item.id||item.name||title)}"`;
    return `<button type="button" class="search-result" data-action="${action}" ${target}>${avatar(item.img||item.image||item.avatar||'achievement.webp',title,'search-result-avatar')}<span><strong>${esc(title)}</strong><small>${esc(item.subtitle||item.type||item.handle||'')}</small></span>${icon('chevron')}</button>`;
  }).join('');
}
function sectionContent(title) {
  if (title === 'طاقم العمل') return `<div class="staff-grid">${staffTeams.map(team=>`<article class="staff-card"><span class="staff-icon">${icon(team.icon)}</span><div class="staff-copy"><strong>${esc(team.title)}</strong><small>${esc(team.role)}</small><p>${esc(team.description)}</p></div><button data-action="staff-contact" data-id="${team.id}">تواصل</button></article>`).join('')}</div>`;
  if (title === 'الدعم والمساعدة') return `<div class="support-card"><div class="support-intro">${icon('help')}<span>كيف نقدر نساعدك؟</span></div>${supportFaqs.map(([question,answer],index)=>`<button class="faq-row ${state.openFaqIndex===index?'open':''}" data-action="support-faq" data-index="${index}"><span>${esc(question)}</span>${icon('chevron')}<small>${state.openFaqIndex===index?esc(answer):''}</small></button>`).join('')}<button class="support-contact" data-action="staff-contact" data-id="support">تواصل مع الدعم</button></div>`;
  if (title === 'الإعدادات') return `<div class="settings-card"><button class="settings-row" data-action="setting-toggle" data-setting="notifications"><span>${icon('bell')}<span><strong>الإشعارات</strong><small>تنبيهات التطبيق على هذا الجهاز</small></span></span><i class="setting-switch ${state.appSettings.notifications?'on':''}"></i></button><button class="settings-row" data-action="setting-toggle" data-setting="privateProfile"><span>${icon('shield')}<span><strong>حساب خاص</strong><small>تفعيل الخصوصية على هذا الجهاز</small></span></span><i class="setting-switch ${state.appSettings.privateProfile?'on':''}"></i></button><button class="settings-row" data-action="toggle-theme"><span>${icon('moon')}<span><strong>المظهر</strong><small>${state.appSettings.lightMode?'فاتح':'داكن'}</small></span></span>${icon('chevron')}</button><button class="settings-row" data-action="language"><span>${icon('globe')}<span><strong>اللغة</strong><small>${esc(state.language)}</small></span></span>${icon('chevron')}</button><button class="settings-row" data-action="auth-sign-out"><span>${icon('user')}<span><strong>تسجيل الخروج</strong><small>إنهاء الجلسة على هذا الجهاز</small></span></span>${icon('chevron')}</button></div>`;
  if (title === 'متجر العناصر') return `<div class="store-balance"><span>رصيدك</span><strong>${state.coins} <i>🪙</i></strong></div><div class="store-grid">${storeItems.map(item=>`<article class="store-card"><span class="store-item-icon">${icon(item.icon)}</span><strong>${esc(item.title)}</strong><small>${item.cost} عملة</small><button data-action="buy-item" data-id="${item.id}" ${state.purchasedItems.has(item.id)?'disabled':''}>${state.purchasedItems.has(item.id)?'تم الشراء ✓':'شراء'}</button></article>`).join('')}</div>`;
  if (title === 'المقالات المحفوظة') {
    const items=articles.filter(article=>state.savedPosts.has(article.id));
    return items.length?catalogGrid(items.map(item=>({...item,img:item.image,subtitle:item.category})),'article'):emptyState('لم تحفظ أي مقالات بعد.');
  }
  if (title === 'التزيين والديكور') return `<div class="settings-card"><div class="settings-row"><span>${icon('moon')}<span><strong>المظهر الحالي</strong><small>${state.appSettings.lightMode?'فاتح':'داكن'}</small></span></span><button class="detail-primary" style="width:auto;padding:0 14px" data-action="toggle-theme">تغيير</button></div></div>`;
  if (title === 'اشتراك بريميوم') return `<div class="section-empty"><h2>مزايا بريميوم</h2><p>لم يتم تفعيل الاشتراكات أو الدفع داخل التطبيق بعد.</p><button data-action="more-item" data-title="متجر العناصر">استكشف متجر العناصر</button></div>`;
  if (title === 'الفعاليات') return `<div class="events-list">${getManagedEvents().map(event=>`<article class="event-page-card"><img src="${ASSET(event.image)}" alt="${esc(event.title)}"><div><small>${esc(event.date)}</small><h2>${esc(event.title)}</h2><p>${esc(event.description)}</p><button data-action="join-event" data-id="${event.id}">${state.registeredEvents.has(event.id)?'تم الانضمام ✓':'انضم إلى الفعالية'}</button></div></article>`).join('')}</div>`;
  if (title === 'أعلى المساهمين') return `<div class="contributors-list">${members.slice(0,6).map((member,index)=>`<article class="contributor-row"><b>${index+1}</b>${avatar(member.img,member.name,'avatar')}<span><strong>${esc(member.name)}</strong><small>${index===0?'مساهم مميز':'عضو نشط في المجتمع'}</small></span><button data-action="public-profile" data-user="${esc(member.name)}">عرض</button></article>`).join('')}</div>`;
  if (title === 'المفضلة') return state.favoriteItems.length ? `<div class="saved-grid">${state.favoriteItems.map(item=>`<article class="saved-card">${categoryCard(item,item.kind||'anime')}<button data-action="remove-favorite" data-id="${esc(item.key)}" aria-label="إزالة من المفضلة">إزالة</button></article>`).join('')}</div>` : emptyState('لم تحفظ أي عناصر في المفضلة بعد.');
  if (title === 'قائمة الأنمي والمانجا') {
    const kind = state.libraryFilter === 'manga' ? 'manga' : 'anime';
    const list = state.library[kind] || [];
    return `<div class="library-tabs"><button class="${kind==='anime'?'active':''}" data-action="library-tab" data-tab="anime">الأنمي</button><button class="${kind==='manga'?'active':''}" data-action="library-tab" data-tab="manga">المانجا</button></div>${list.length?`<div class="library-list">${list.map((item,index)=>`<article class="library-row">${avatar(item.img||item.image||'achievement.webp',item.title,'library-cover')}<span><strong>${esc(item.title)}</strong><small>${kind==='anime'?'أنمي':'مانجا'} · ${esc(item.status||'أشاهدها حالياً')}</small></span><button data-action="library-status" data-kind="${kind}" data-index="${index}" data-item-id="${esc(item.id)}">${icon('chevronDown')}</button><button data-action="library-remove" data-kind="${kind}" data-index="${index}" data-item-id="${esc(item.id)}" aria-label="إزالة">${icon('trash')}</button></article>`).join('')}</div>`:emptyState(kind==='anime'?'قائمة الأنمي فارغة. أضف عملًا من صفحة الأنمي.':'قائمة المانجا فارغة. أضف عنوانًا من صفحة المانجا.')}`;
  }
  if (title === 'الإحصائيات') return `<div class="stats-summary"><article><strong>${state.favoriteItems.length}</strong><span>المفضلة</span></article><article><strong>${state.library.anime.length}</strong><span>أنمي في القائمة</span></article><article><strong>${state.library.manga.length}</strong><span>مانجا في القائمة</span></article><article><strong>${state.userPosts.length}</strong><span>منشوراتي</span></article></div><p class="section-note">تتحدث الأرقام تلقائيًا عند إضافة العناصر أو نشر محتوى.</p>`;
  if (title === 'المراجعات') return `<div class="review-toolbar"><p>اكتب رأيك وساعد المجتمع على اكتشاف الأعمال.</p><button data-action="review-create">كتابة مراجعة</button></div>${state.reviews.length?`<div class="review-list">${state.reviews.map(review=>`<article class="review-card"><div><strong>${esc(review.title)}</strong><span>${'★'.repeat(review.rating)}${'☆'.repeat(5-review.rating)}</span></div><p>${esc(review.text)}</p></article>`).join('')}</div>`:emptyState('لا توجد مراجعات بعد.','review')}`;
  if (title === 'المنشورات المحفوظة' || title === 'الريلز المحفوظة' || title === 'المنشورات المخفية' || title === 'أرشيف المنشورات') {
    const allPosts = [...Object.values(communityPosts).flat(),...publicProfilePosts,...state.userPosts];
    const wanted = title==='المنشورات المحفوظة' ? state.savedPosts : title==='المنشورات المخفية' ? state.hiddenPosts : title==='أرشيف المنشورات' ? new Set(state.userPosts.map(post=>post.id)) : state.savedReels;
    const items = title==='الريلز المحفوظة' ? [...wanted].map(id=>({id,name:'ريلز محفوظ',handle:'@animeista',time:'محفوظ',avatar:'character-gojo.webp',text:'المقطع المحفوظ في قائمتك.',media:'reel-background.webp',mediaKind:'video',likes:0,comments:0})) : allPosts.filter(post=>wanted.has(post.id));
    const savedArticles = title==='المنشورات المحفوظة' ? articles.filter(article=>state.savedPosts.has(article.id)) : [];
    const articleCards = savedArticles.map(article=>categoryCard({...article,img:article.image,subtitle:article.category},'article')).join('');
    return items.length || savedArticles.length ? `${items.map(renderPost).join('')}${articleCards}` : emptyState('لا توجد عناصر في هذا القسم بعد.');
  }
  if (title === 'الأنمي') return `${renderManagedSeasonShelf()}${catalogGrid(getCatalogItems('anime'),'anime')}`;
  if (title === 'المانجا') return catalogGrid(getCatalogItems('manga'),'manga');
  if (title === 'المقالات') return catalogGrid(getCatalogItems('article'),'article');
  if (title === 'الشخصيات') return catalogGrid(getCatalogItems('character'),'character');
  if (title === 'الشركات') return catalogGrid(getCatalogItems('company'),'company');
  if (title === 'الأشخاص' || title === 'المتابعون' || title === 'أتابع' || title === 'الأعضاء') return catalogGrid(getCatalogItems('person'),'person');
  if (title === 'الاقتباسات') return `<div class="quote-list">${quotes.map((quote,index)=>`<article class="quote-card"><p>«${esc(quote)}»</p><button data-action="share-quote" data-index="${index}">${icon('share')} مشاركة الاقتباس</button></article>`).join('')}</div>`;
  if (title === 'الفيديوهات') return `<button class="section-feature-card" data-action="navigate" data-page="reels"><img src="${ASSET('reel-background.webp')}" alt="ريلز"><span>${icon('play')} استكشف الريلز</span></button>`;
  return `<div class="section-empty"><p>لا يوجد محتوى في هذا القسم حاليًا.</p><button data-action="navigate" data-page="home">العودة للرئيسية</button></div>`;
}
function sectionPage() {
  return `<div class="section-page">${sectionHeader(state.sectionTitle || 'القسم')}${sectionContent(state.sectionTitle || '')}</div>`;
}
function openSection(title) {
  state.returnPage = state.page;
  state.sectionTitle = title;
  state.sectionQuery = '';
  state.page = 'section';
  state.modal = null;
  render(true);
}
function catalogLookup(type, id) {
  const values = getCatalogItems(type);
  return values.find(item=>String(item.id||item.name||item.title)===String(id)) || values[0] || null;
}
function openItemDetail(type, id) {
  const item = catalogLookup(type,id);
  if (!item) return toast('تعذر العثور على العنصر.');
  state.selectedItem = { ...item, kind:type };
  setModal('item-detail',{ item:state.selectedItem });
}
function isFavorite(item) {
  const key = `${item.kind||item.type||'item'}:${item.id||item.title}`;
  return state.favoriteItems.some(entry=>entry.key===key);
}
function toggleCurrentFavorite() {
  const item = state.selectedItem;
  if (!item) return;
  const key = `${item.kind||item.type||'item'}:${item.id||item.title}`;
  if (isFavorite(item)) state.favoriteItems = state.favoriteItems.filter(entry=>entry.key!==key);
  else state.favoriteItems.unshift({ ...item, key });
  persistUserData();
  renderModal();
}
function addCurrentItemToLibrary() {
  const item = state.selectedItem;
  if (!item || !['anime','manga'].includes(item.kind)) return;
  const list = state.library[item.kind];
  if (!list.some(entry=>entry.id===item.id)) list.unshift({ ...item, status:'watching' });
  persistUserData();
  renderModal();
  toast(`أُضيف ${item.title} إلى قائمتك`);
}

function renderModal() {
  const root = document.getElementById('modal-root');
  if (!state.modal) { root.innerHTML = ''; return; }
  const { type } = state.modal;
  let html = '';
  if (type === 'language') {
    const languages = ['English','العربية','Español','Français','日本語','Türkçe'];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>لغة المجتمع</span><button class="sheet-close" data-action="close-modal">×</button></div><p class="sheet-subtitle">أختر لغة المجتمع المفضلة لديك.</p><div class="language-list">${languages.map(lang=>`<button class="language-option ${state.language===lang?'active':''}" data-action="select-language" data-language="${lang}">${state.language===lang?'<span class="check">✓</span>':'<span style="width:24px"></span>'}<span>${lang}</span><span class="lang-people">${icon('users')}</span>${lang==='English'?icon('globe'):''}</button>`).join('')}</div></section></div>`;
  } else if (type === 'accounts') {
    const account = state.authUser;
    const accountRows = account
      ? `<div class="account-row">${avatar(account.photoURL||'avatar-mazn.webp',account.displayName||account.email||'حسابك','avatar')}<div class="account-meta"><strong>${esc(account.displayName||account.email||'حسابك')}</strong><small>${esc(account.email||'')}</small></div><span class="account-select">${icon('checkCircle')}</span></div>`
      : `<div class="account-row"><div class="account-meta"><strong>تسجيل الدخول عبر Google مطلوب</strong><small>سجّل الدخول لمتابعة استخدام التطبيق.</small></div></div>`;
    const accountAction = account
      ? `<button class="account-add" data-action="auth-sign-out">تسجيل الخروج</button>`
      : `<button class="account-add" data-action="auth-provider" data-provider="google">المتابعة باستخدام Google</button>`;
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet account-sheet" data-stop><div class="sheet-handle" style="background:rgba(255,255,255,.75)"></div><div class="sheet-title"><span>حساباتك</span><button class="sheet-close" data-action="close-modal">×</button></div><div class="account-card">${accountRows}</div>${accountAction}<div style="text-align:center;opacity:.35;margin-top:45px;font-weight:900">D.I. ANIMEISTA</div></section></div>`;
  } else if (type === 'search') {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>بحث</span><button class="sheet-close" data-action="close-modal" aria-label="إغلاق البحث">×</button></div><label class="member-search">${icon('search')}<input type="search" data-bind="global-search" aria-label="بحث في التطبيق" autocomplete="off" autocapitalize="off" enterkeyhint="search" placeholder="ابحث عن أنمي، شخصيات، مقالات أو أعضاء..."></label><div class="search-results" id="global-search-results" aria-live="polite"></div><div class="more-list" style="padding:4px 0">${[['الأنمي','stack'],['المقالات','review'],['الشخصيات','user'],['الأشخاص','users']].map(([label,ico])=>`<button type="button" class="more-list-item" data-action="more-item" data-title="${label}">${icon(ico)}<span>${label}</span>${icon('chevron','chevron')}</button>`).join('')}</div></section></div>`;
  } else if (type === 'notifications') {
    const enabled=state.appSettings.notifications;
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet notifications-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>الإشعارات</span><button class="sheet-close" data-action="close-modal" aria-label="إغلاق الإشعارات">×</button></div><div class="notification-empty">${icon('bell')}<strong>لا توجد إشعارات جديدة</strong><span>ستظهر تحديثات نشاطك هنا.</span></div><button type="button" class="settings-row" data-action="setting-toggle" data-setting="notifications" aria-pressed="${enabled}"><span>${icon('bell')}<span><strong>تنبيهات التطبيق</strong><small>${enabled?'الإشعارات مفعّلة على هذا الجهاز':'الإشعارات متوقفة على هذا الجهاز'}</small></span></span><i class="setting-switch ${enabled?'on':''}"></i></button><button type="button" class="more-list-item" data-action="settings">${icon('settings')}<span>إدارة الإعدادات</span>${icon('chevron','chevron')}</button></section></div>`;
  } else if (type === 'article') {
    const article = articles.find(item=>item.id===state.modal.id) || articles[0];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet detail-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${esc(article.category)} · ${esc(article.date)}</span><button class="sheet-close" data-action="close-modal">×</button></div><img src="${ASSET(article.image)}" alt="${esc(article.title)}"><h3>${esc(article.title)}</h3><p class="sheet-subtitle">${esc(article.date)} · ${esc(article.category)}</p><p>${esc(article.summary)}</p><button class="detail-primary" data-action="save-article" data-id="${article.id}">${state.savedPosts.has(article.id)?'إزالة من المحفوظات':'حفظ المقال'}</button></section></div>`;
  } else if (type === 'item-detail') {
    const item = state.modal.item || state.selectedItem || {};
    const image = item.img || item.image || 'achievement.webp';
    const key = item.key || `${item.kind||item.type||'item'}:${item.id||item.title}`;
    const inLibrary = item.kind==='anime' || item.kind==='manga' ? state.library[item.kind].some(entry=>entry.id===item.id) : false;
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet detail-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${esc(item.type||item.kind||'تفاصيل')}</span><button class="sheet-close" data-action="close-modal">×</button></div><img src="${ASSET(image)}" alt="${esc(item.title||item.name)}"><h3>${esc(item.title||item.name)}</h3><p class="sheet-subtitle">${esc(item.subtitle||item.status||item.role||'من مجتمع أنميستا')}</p><p>${esc(item.summary||item.description||'اكتشف المزيد عن هذا العنصر، واحفظه في قائمتك للعودة إليه لاحقًا.')}</p><div class="detail-actions"><button class="detail-primary" data-action="toggle-favorite">${isFavorite(item)?'إزالة من المفضلة':'إضافة إلى المفضلة'}</button>${['anime','manga'].includes(item.kind)?`<button class="detail-secondary" data-action="add-to-library">${inLibrary?'موجود في قائمتك ✓':'إضافة إلى قائمتي'}</button>`:''}</div><small class="detail-key">${esc(key)}</small></section></div>`;
  } else if (type === 'edit-profile') {
    const name = state.authUser?.displayName || '';
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="edit-profile" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>تعديل الملف الشخصي</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><label class="form-field-label">الاسم الظاهر<input name="displayName" value="${esc(name)}" maxlength="60" required></label><label class="form-field-label">نبذة قصيرة<textarea name="bio" maxlength="180" placeholder="اكتب نبذة عنك">${esc(state.profileBio)}</textarea></label><button class="detail-primary" type="submit">حفظ التغييرات</button></form></div>`;
  } else if (type === 'create-review') {
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="review" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>كتابة مراجعة</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><label class="form-field-label">نوع العمل<select name="kind"><option value="anime">أنمي</option><option value="manga">مانجا</option></select></label><label class="form-field-label">اسم العمل<input name="title" maxlength="100" placeholder="اسم الأنمي أو المانجا" required></label><label class="form-field-label">التقييم<select name="rating"><option value="5">٥ نجوم</option><option value="4">٤ نجوم</option><option value="3">٣ نجوم</option><option value="2">نجمتان</option><option value="1">نجمة</option></select></label><label class="form-field-label">مراجعتك<textarea name="review" maxlength="1200" placeholder="اكتب رأيك..." required></textarea></label><button class="detail-primary" type="submit">نشر المراجعة</button></form></div>`;
  } else if (type === 'section-search') {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>بحث في ${esc(state.sectionTitle)}</span><button class="sheet-close" data-action="close-modal" aria-label="إغلاق البحث">×</button></div><label class="member-search">${icon('search')}<input type="search" data-bind="section-search" aria-label="بحث في ${esc(state.sectionTitle)}" value="${esc(state.sectionQuery)}" autocomplete="off" autocapitalize="off" enterkeyhint="search" placeholder="اكتب للبحث..."></label><div class="search-results" id="section-search-results" aria-live="polite"></div></section></div>`;
  } else if (type === 'profile-options') {
    const options=[['مشاركة الملف الشخصي','share','profile-share'],['نسخ رابط الملف','copy','profile-copy'],['إعدادات الحساب','settings','settings']];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خيارات الملف الشخصي</span><button class="sheet-close" data-action="close-modal">×</button></div>${options.map(([label,ico,action])=>`<button class="more-list-item" style="margin-top:8px" data-action="${action}">${icon(ico)}<span>${label}</span></button>`).join('')}</section></div>`;
  } else if (type === 'chat-options') {
    const chat = state.currentChat || chats[0];
    const handle = chat.userHandle || (chat.name.includes('R_أوسكار') ? '@M_H' : '@اسم المستخدم');
    const isMuted = state.chatMuted.has(chat.name);
    const isBlocked = state.chatBlocked.has(chat.name);
    const common = [
      ['نسخ @اسم المستخدم','copy','chat-copy-handle'],
      [chat.pinned ? 'إلغاء التثبيت' : 'تثبيت','pin','chat-pin'],
      [isMuted ? 'إلغاء كتم الإشعارات' : 'كتم الإشعارات','bell','chat-mute'],
      ['تعيين خلفية','background','chat-wallpaper']
    ];
    const danger = [
      [isBlocked ? `إلغاء حظر ${handle}` : `حظر ${handle}`,'ban','chat-block'],
      ['حذف محتوى الدردشة','trash','chat-clear'],
      ['حذف جهة التواصل','trash','chat-delete-contact'],
      [`إبلاغ ${handle}`,'flag','chat-report']
    ];
    const rows = (items, red=false) => items.map(([label,ico,action])=>`<button type="button" class="chat-option-row ${red?'danger':''}" data-action="${action}">${icon(ico)}<span>${label}</span></button>`).join('');
    html = `<div class="modal-backdrop chat-options-backdrop" data-action="close-modal"><section class="chat-options-sheet" data-stop><div class="sheet-handle"></div><div class="chat-option-group">${rows(common)}</div><div class="chat-option-group">${rows(danger,true)}</div></section></div>`;
  } else if (type === 'chat-wallpaper') {
    const choices = [['pattern','الرسومات','chat-wallpaper-pattern'],['plain','داكن','chat-wallpaper-plain'],['blue','كحلي','chat-wallpaper-blue']];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet chat-wallpaper-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خلفية المحادثة</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><p class="sheet-subtitle">اختر مظهر خلفية المحادثة.</p><div class="chat-wallpaper-choices">${choices.map(([id,label,cls])=>`<button type="button" class="chat-wallpaper-choice ${state.chatBackground===id?'active':''}" data-action="chat-background" data-background="${id}"><span class="${cls}"></span><strong>${label}</strong>${state.chatBackground===id?'<i>✓</i>':''}</button>`).join('')}</div></section></div>`;
  } else if (type === 'chat-confirm') {
    const action = state.modal.operation || 'clear';
    const copy = action === 'delete-contact'
      ? ['حذف جهة التواصل؟','سيتم حذف جهة التواصل من قائمة المحادثات على هذا الجهاز.']
      : action === 'block'
        ? ['حظر هذا المستخدم؟','لن تتمكن من استقبال رسائل جديدة منه.']
        : ['حذف محتوى الدردشة؟','سيتم حذف الرسائل الموجودة في هذه المحادثة.'];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet chat-confirm-sheet" data-stop><div class="sheet-handle"></div><h2>${copy[0]}</h2><p>${copy[1]}</p><div class="chat-confirm-actions"><button type="button" data-action="close-modal">إلغاء</button><button type="button" class="confirm-danger" data-action="chat-confirm-action" data-operation="${action}">تأكيد</button></div></section></div>`;
  } else if (type === 'chat-report') {
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet chat-report-sheet" data-form="chat-report" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>الإبلاغ عن المستخدم</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><p class="sheet-subtitle">اختر سببًا للإبلاغ. ستتم مراجعته من فريق الإشراف.</p>${['رسائل مزعجة','محتوى مسيء','انتحال أو احتيال','سبب آخر'].map((reason,i)=>`<label class="report-reason"><input type="radio" name="reason" value="${reason}" ${i===0?'checked':''}><span>${reason}</span></label>`).join('')}<button type="submit" class="chat-report-submit">إرسال البلاغ</button></form></div>`;
  } else if (type === 'group-options') {
    const group = state.currentGroupData || chatGroups[0];
    const row = (label,ico,action,extra='')=>`<button type="button" class="group-option-row ${extra}" data-action="${action}">${icon(ico)}<span>${label}</span></button>`;
    const privacy = group.privacy || 'public';
    html = `<div class="modal-backdrop group-options-backdrop" data-action="close-modal"><section class="group-options-sheet" data-stop><div class="sheet-handle"></div><div class="group-option-card invite-group-card">${row('دعوة عضو','plus','group-invite','invite-action')}</div><div class="group-option-card">${row(group.pinned?'إلغاء التثبيت':'تثبيت','pin','group-toggle-pin',group.pinned?'pinned-action':'')}${row(group.muted?'إلغاء كتم الإشعارات':'كتم الإشعارات','bell','group-toggle-mute')}${row('حذف محتوى الدردشة','trash','group-delete-chat','danger') }</div><div class="group-option-card">${row('تعديل المجموعة','edit','group-edit')}${row('تعيين أيقونة المجموعة','image','group-icon')}${row('تعيين خلفية خاصة','background','group-private-wallpaper')}${row('تعيين خلفية للمجموعة (للجميع)','background','group-public-wallpaper')}${row('حذف رسائل المجموعة','trash','group-delete-messages','danger')}${row('حذف المجموعة','trash','group-delete','danger')}</div><div class="group-option-card group-privacy-card"><button type="button" class="group-permission-row" data-action="group-staff-only"><span class="group-permission-copy">${icon('chat')}<span>إتاحة الإرسال لطاقم المجموعة فقط</span></span><i class="group-switch ${group.staffOnly?'on':''}"><b></b></i></button><div class="group-privacy-title">${icon('eye')}<span>نوع المجموعة</span></div><div class="group-privacy-options"><button type="button" class="privacy-choice ${privacy==='public'?'active':''}" data-action="group-privacy" data-privacy="public"><span class="radio-dot"></span><span>عام</span></button><button type="button" class="privacy-choice ${privacy==='private'?'active':''}" data-action="group-privacy" data-privacy="private"><span class="radio-dot"></span><span>خاص</span></button></div></div><div class="group-option-card">${row('نسخ رابط المجموعة','copy','group-copy-link')}${row('عن المجموعة','info','group-about')}</div></section></div>`;
  } else if (type === 'group-member-options') {
    const index = Number(state.modal.memberIndex) || 0;
    const member = groupMembers[index] || groupMembers[1];
    html = `<div class="modal-backdrop group-member-options-backdrop" data-action="close-modal"><section class="group-member-options-sheet" data-stop><div class="sheet-handle"></div><div class="group-member-option-card"><button type="button" class="group-member-option-row" data-action="group-member-toggle-role" data-index="${index}">${icon('user')}<span>${member.role==='admin'?'تعيين كعضو':'تعيين كمشرف مجموعة'}</span></button><button type="button" class="group-member-option-row transfer-option" data-action="group-member-transfer" data-index="${index}">${icon('crown')}<span>تسليم إدارة المجموعة</span></button><button type="button" class="group-member-option-row danger" data-action="group-member-remove" data-index="${index}">${icon('refresh')}<span>طرد من المجموعة</span></button></div></section></div>`;
  } else if (type === 'group-confirm') {
    const operation = state.modal.operation || 'delete-group';
    const member = groupMembers[Number(state.modal.memberIndex)] || groupMembers[1];
    const copy = operation==='delete-group'
      ? ['حذف المجموعة؟','سيتم حذف المجموعة وقائمة أعضائها من هذا النموذج.']
      : operation==='remove-member'
        ? [`طرد ${member.name} من المجموعة؟`,'لن يعود بإمكانه الوصول إلى رسائل المجموعة.']
        : operation==='transfer-group'
          ? [`تسليم إدارة المجموعة إلى ${member.name}؟`,'سيصبح هذا العضو مالك المجموعة.']
          : ['حذف رسائل المجموعة؟','سيتم مسح الرسائل من هذه المحادثة.'];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet chat-confirm-sheet" data-stop><div class="sheet-handle"></div><h2>${copy[0]}</h2><p>${copy[1]}</p><div class="chat-confirm-actions"><button type="button" data-action="close-modal">إلغاء</button><button type="button" class="confirm-danger" data-action="group-confirm-action" data-operation="${operation}" data-index="${Number(state.modal.memberIndex)||0}">تأكيد</button></div></section></div>`;
  } else if (type === 'group-edit') {
    const group = state.currentGroupData || chatGroups[0];
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet group-edit-sheet" data-form="group-edit" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>تعديل المجموعة</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><label class="group-edit-label">اسم المجموعة<input name="groupName" value="${esc(group.name)}" maxlength="60" required></label><label class="group-edit-label">وصف المجموعة<textarea name="groupDescription" maxlength="400" placeholder="اكتب وصفًا للمجموعة">${esc(group.description||'')}</textarea></label><button type="submit" class="chat-report-submit">حفظ التعديلات</button></form></div>`;
  } else if (type === 'group-invite') {
    const groupKey = state.currentGroupData?.id || state.currentGroupData?.name || 'group';
    const inviteTerm=normalizeSearchText(state.inviteQuery);
    const inviteRows = members.map((member,index)=>({member,index})).filter(({member})=>normalizeSearchText(`${member.name} ${member.handle}`).includes(inviteTerm)).slice(0,8).map(({member,index}) => {
      const inviteKey = `${groupKey}:${index}`;
      return `<div class="member-row">${avatar(member.img,member.name,'avatar')}<div class="member-info"><strong>${esc(member.name)}</strong><small dir="ltr">${esc(member.handle)}</small></div><button type="button" class="follow-btn" data-action="group-invite-person" data-index="${index}">${state.invitedMembers.has(inviteKey)?'تمت الدعوة ✓':'دعوة'}</button></div>`;
    }).join('') || '<p class="member-empty">لا توجد نتائج مطابقة.</p>';
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet group-invite-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>دعوة عضو</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><label class="member-search">${icon('search')}<input data-bind="invite-search" value="${esc(state.inviteQuery)}" placeholder="بحث عن عضو..." aria-label="بحث عن عضو"></label><div class="group-invite-list">${inviteRows}</div></section></div>`;
  } else if (type === 'group-wallpaper') {
    const target = state.modal.target || 'private';
    const group = state.currentGroupData || chatGroups[0];
    const selected = target==='private' ? (group.personalBackground||'pattern') : (group.background||'pattern');
    const choices = [['pattern','الرسومات','chat-wallpaper-pattern'],['plain','داكن','chat-wallpaper-plain'],['blue','كحلي','chat-wallpaper-blue']];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet chat-wallpaper-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${target==='private'?'خلفية خاصة':'خلفية المجموعة للجميع'}</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><div class="chat-wallpaper-choices">${choices.map(([id,label,cls])=>`<button type="button" class="chat-wallpaper-choice ${selected===id?'active':''}" data-action="group-background" data-background="${id}" data-target="${target}"><span class="${cls}"></span><strong>${label}</strong>${selected===id?'<i>✓</i>':''}</button>`).join('')}</div></section></div>`;
  } else if (type === 'group-about') {
    const group = state.currentGroupData || chatGroups[0];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>عن المجموعة</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><p class="sheet-subtitle">${esc(group.description || 'مجموعة تجمع الأصدقاء القدامى ومحبّي الأنمي.')}</p><div class="group-about-stat">${icon('users')} ${esc(group.members||group.count||'9')} عضوًا · ${group.privacy==='private'?'مجموعة خاصة':'مجموعة عامة'}</div></section></div>`;
  } else if (type === 'create-group') {
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="create-group" data-stop><div class="sheet-handle"></div><div class="create-cost">تكلفة إنشاء المجموعة: 🪙 20</div><input class="sheet-input" name="groupName" maxlength="50" placeholder="اسم المجموعة" required><small class="field-hint">الحد الأقصى 50.</small><textarea class="sheet-textarea" name="groupDescription" maxlength="1000" placeholder="وصف قصير (اختياري)..."></textarea><small class="field-hint">الحد الأقصى 1000.</small><textarea class="sheet-textarea" name="keywords" maxlength="500" placeholder="كلمات مفتاحية (اختياري)..." style="min-height:75px"></textarea><small class="field-hint">افصل بين الكلمات باستخدام ، الحد الأقصى 500.</small><button class="primary-btn" type="submit">إنشاء مجموعة</button></form></div>`;
  } else if (type === 'members') {
    const memberTerm=normalizeSearchText(state.memberQuery);
    const filtered = members.map((member,index)=>({member,index})).filter(({member})=>normalizeSearchText(`${member.name} ${member.handle}`).includes(memberTerm));
    const isStartingChat = state.modal.mode === 'new-chat';
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${isStartingChat?'محادثة جديدة':'الأعضاء'}</span><button class="sheet-close" data-action="close-modal">×</button></div><label class="member-search">${icon('search')}<input data-bind="member-search" value="${esc(state.memberQuery)}" placeholder="بحث الأعضاء..."></label><div class="member-list">${filtered.length?filtered.map(({member,index})=>`<div class="member-row">${avatar(member.img,member.name,'avatar')}<div class="member-info"><strong>${esc(member.name)}</strong><small dir="ltr">${esc(member.handle)}</small></div><button class="follow-btn" data-action="${isStartingChat?'start-member-chat':'follow'}" data-index="${index}" data-user="${esc(member.name)}">${isStartingChat?'مراسلة':state.followed.has(member.name)?'متابَع':'متابعة'}</button></div>`).join(''):'<p class="member-empty">لا يوجد أعضاء مطابقون.</p>'}</div></section></div>`;
  } else if (type === 'group-detail') {
    const group = state.currentGroupData || getManagedGroups()[state.currentGroup] || groups[0];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${esc(group.name)}</span><button class="sheet-close" data-action="close-modal">×</button></div><div class="directory-banner" style="height:150px;margin:12px 0">${`<img src="${ASSET(group.img)}" alt="${esc(group.name)}">`}</div><p class="sheet-subtitle">${esc(group.title)} · ${group.count || '97'} عضوًا</p><div style="display:flex;gap:8px"><button class="primary-btn cyan-btn" data-action="join-group">انضم إلى المجموعة</button><button class="primary-btn" data-action="group-members">الأعضاء ${icon('users')}</button></div></section></div>`;
  } else if (type === 'comments') {
    const id = state.modal.id || 'reel-1';
    const starter = state.comments[id] || [];
    const cloudPost = [...state.cloudPosts, ...state.userPosts].some(post => post.id === id && post.cloud);
    const commentCount = [...state.cloudPosts, ...state.userPosts].find(post => post.id === id)?.comments ?? starter.length;
    const people = starter.length ? starter : cloudPost ? [] : [
      { name: 'LaraTujink. ✧', img: 'character-eren.webp', text: 'تراباتي يا منقولي حبيبييييت هيك الشعر يا اما بلاش ✨🙏😔' },
      { name: '⚡ برق الإسلام ⚡', img: 'character-gojo.webp', text: 'تتزوج انا وانت ومدين وعبدالله بالجنة' }
    ];
    const commentContent = state.cloudCommentsLoading.has(id) && !people.length
      ? '<p class="member-empty">جار تحميل التعليقات من Firebase…</p>'
      : people.length ? people.map((person,index)=>{const commentKey=`${id}:${person.id||person.name}:${index}`;return `<div class="comment-preview"><div class="post-head">${avatar(person.img,person.name,'avatar')}<div class="post-user"><strong>${esc(person.name)}</strong><div class="post-time">${esc(person.time || 'قبل شهر')}</div></div><button class="post-more" aria-label="خيارات التعليق">•••</button></div><p>${esc(person.text)}</p><div class="comment-actions"><button data-action="reply-comment" data-user="${esc(person.name)}">رد</button><button class="comment-like ${state.likedComments.has(commentKey)?'liked':''}" data-action="like-comment" data-comment-id="${esc(commentKey)}" aria-label="إعجاب بالتعليق" aria-pressed="${state.likedComments.has(commentKey)}">${icon('like')}</button></div><div class="reply-count">عرض ${person.name.startsWith('Lara')?'11':'6'} ردود</div></div>`}).join('')
      : '<p class="member-empty">لا توجد تعليقات بعد.</p>';
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>جميع التعليقات</span><span class="muted" style="font-size:14px">${commentCount} ${icon('heart')}</span></div><div class="comment-list">${commentContent}</div><form class="chat-compose" data-form="comment"><input name="comment" placeholder="إضافة تعليق..." autocomplete="off"><button type="submit" aria-label="إرسال">${icon('send')}</button></form></section></div>`;
  } else if (type === 'compose') {
    const writerName=state.authUser?.displayName||state.authUser?.email?.split('@')[0]||'عضو أنميستا';
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="compose" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>إنشاء منشور</span><button class="sheet-close" data-action="close-modal">×</button></div><div class="post-head" style="margin:12px 0">${avatar(state.authUser?.photoURL||'avatar-mazn.webp',writerName,'avatar')}<div><strong>${esc(writerName)}</strong><div class="post-handle">شارك ما يدور في بالك...</div></div></div><textarea class="sheet-textarea" name="postText" maxlength="1200" placeholder="ماذا تريد أن تشارك؟" required style="min-height:130px"></textarea><div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px"><span class="field-hint">حتى 1200 حرفًا</span><button type="submit" class="follow-btn">نشر</button></div></form></div>`;
  } else if (type === 'settings') {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>إعدادات الحساب</span><button class="sheet-close" data-action="close-modal">×</button></div>${['الخصوصية والأمان','إشعارات التطبيق','اللغة','المظهر','إدارة الحساب'].map((label,i)=>`<button class="more-list-item" style="margin-top:8px" data-action="${label==='اللغة'?'language':'toast'}" data-message="${label}">${icon(['shield','bell','globe','moon','user'][i])}<span>${label}</span>${icon('chevron','chevron')}</button>`).join('')}</section></div>`;
  } else if (type === 'post-menu') {
    const postId = state.modal.id || '';
    const saved = state.savedPosts.has(postId);
    const hidden = state.hiddenPosts.has(postId);
    const options = [[saved?'إزالة من المحفوظات':'حفظ المنشور','bookmark','post-save'],['نسخ رابط المنشور','share','post-copy'],[hidden?'إظهار المنشور':'إخفاء المنشور','eyeOff','post-hide'],['الإبلاغ عن المنشور','flag','post-report']];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خيارات المنشور</span><button class="sheet-close" data-action="close-modal">×</button></div>${options.map(([label,ico,action])=>`<button class="more-list-item" style="margin-top:8px" data-action="${action}" data-id="${esc(postId)}">${icon(ico)}<span>${label}</span></button>`).join('')}</section></div>`;
  } else if (type === 'reel-menu') {
    const isSaved=state.savedReels.has(state.modal.id||'reel-1');
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خيارات الريلز</span><button class="sheet-close" data-action="close-modal">×</button></div><button class="more-list-item" data-action="save-reel" data-id="${esc(state.modal.id||'reel-1')}">${icon('bookmark')}<span>${isSaved?'إزالة من المحفوظات':'حفظ الريلز'}</span></button><button class="more-list-item" data-action="share">${icon('share')}<span>مشاركة</span></button><button class="more-list-item" data-action="post-report" data-id="${esc(state.modal.id||'reel-1')}">${icon('flag')}<span>الإبلاغ</span></button></section></div>`;
  } else if (type === 'post-report') {
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="post-report" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>الإبلاغ عن المنشور</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><p class="sheet-subtitle">اختر السبب المناسب، وسيصل البلاغ إلى فريق الإشراف.</p>${['محتوى مسيء','معلومات مضللة','رسائل مزعجة','سبب آخر'].map((reason,index)=>`<label class="report-reason"><input type="radio" name="reason" value="${reason}" ${index===0?'checked':''}><span>${reason}</span></label>`).join('')}<button type="submit" class="chat-report-submit">إرسال البلاغ</button></form></div>`;
  } else {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet"><div class="sheet-handle"></div><div class="sheet-title">${esc(type)}</div></section></div>`;
  }
  root.innerHTML = html;
}

function openGroup(index, groupId = '') {
  const allGroups = getManagedGroups();
  const requested = groupId ? allGroups.find(group => String(group.id || group.name) === groupId) : null;
  state.currentGroupData = requested || allGroups[Number(index) || 0] || groups[0];
  state.currentGroup = Math.max(0,allGroups.indexOf(state.currentGroupData));
  setModal('group-detail');
}
function toggleLike(id) {
  if (!state.roleReady || state.userRole === 'guest') return toast('تحتاج إلى رتبة عضو للتفاعل.');
  const cloudPost = [...state.cloudPosts, ...state.userPosts].find(post => post.id === id && post.cloud);
  if (!cloudPost) {
    if (state.liked.has(id)) state.liked.delete(id); else state.liked.add(id);
    persistUserData();
    render(false);
    return;
  }
  const wasLiked = state.liked.has(id);
  if (wasLiked) state.liked.delete(id); else state.liked.add(id);
  persistUserData();
  render(false);
  void toggleCloudPostLike(id).then(result => {
    if (result.liked) state.liked.add(id); else state.liked.delete(id);
    for (const post of [state.cloudPosts, state.userPosts].flat()) {
      if (post.id === id) { post.likes = result.likeCount; post.likeCount = result.likeCount; }
    }
    persistUserData();
    render(false);
  }).catch(error => {
    if (wasLiked) state.liked.add(id); else state.liked.delete(id);
    persistUserData();
    render(false);
    toast(firebaseAuthErrorMessage(error));
  });
}
function toggleFollow(name, targetUid = '') {
  if (!name && !targetUid) return;
  if (targetUid) {
    if (!state.roleReady || state.userRole === 'guest') return toast('تحتاج إلى رتبة عضو للتفاعل.');
    if (targetUid === state.authUser?.uid) return;
    const wasFollowing = state.followedUids.has(targetUid);
    if (wasFollowing) state.followedUids.delete(targetUid); else state.followedUids.add(targetUid);
    if (wasFollowing) state.followed.delete(targetUid); else state.followed.add(targetUid);
    persistUserData();
    render(false);
    void toggleCloudFollow(targetUid).then(result => {
      if (result.following) { state.followedUids.add(targetUid); state.followed.add(targetUid); }
      else { state.followedUids.delete(targetUid); state.followed.delete(targetUid); }
      persistUserData();
      render(false);
    }).catch(error => {
      if (wasFollowing) state.followedUids.add(targetUid); else state.followedUids.delete(targetUid);
      if (wasFollowing) state.followed.add(targetUid); else state.followed.delete(targetUid);
      persistUserData();
      render(false);
      toast(firebaseAuthErrorMessage(error));
    });
    return;
  }
  if (state.followed.has(name)) state.followed.delete(name); else state.followed.add(name);
  persistUserData();
  render(false);
}
function findPost(id) {
  return [...Object.values(communityPosts).flat(), ...publicProfilePosts, ...state.userPosts].find(post=>String(post.id)===String(id)) || null;
}
async function copyText(value, successMessage = 'تم النسخ') {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(String(value || ''));
    toast(successMessage);
  } catch {
    toast('تعذر النسخ تلقائيًا؛ انسخ النص يدويًا.');
  }
}
function startMemberChat(index) {
  const member = members[Number(index) || 0];
  if (!member) return toast('تعذر العثور على العضو.');
  let chatIndex = chats.findIndex(chat=>chat.name===member.name);
  if (chatIndex < 0) {
    chats.unshift({ name:member.name, userHandle:member.handle, handle:'ابدأ المحادثة', time:'الآن', img:member.img });
    persistUserData();
    chatIndex = 0;
  }
  closeModal();
  startChat(chatIndex);
}
function startChatWithName(name) {
  const target=state.targetUser||{};
  let chatIndex=chats.findIndex(chat=>chat.name===name);
  if(chatIndex<0){
    const member=members.find(entry=>entry.name===name);
    chats.unshift({name,userHandle:member?.handle||target.handle||'',handle:'ابدأ المحادثة',time:'الآن',img:member?.img||target.avatar||'avatar-mazn.webp'});
    persistUserData();
    chatIndex=0;
  }
  startChat(chatIndex);
}
function scrollChatToBottom() {
  const jump = () => {
    const scroller = document.querySelector('.chatroom-scroll');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(jump);
  else jump();
}
function startChat(index) {
  const chat=chats[Number(index)||0];
  if(!chat){state.page='chats';state.chatsTab='conversations';render(true);toast('لا توجد محادثة لعرضها.');return;}
  state.returnPage = state.page;
  state.currentChat = chat;
  state.currentMessages = [...(state.chatHistory[`chat:${state.currentChat.name}`] || [])];
  state.chatDraft = '';
  state.chatPickerTab = null;
  state.chatEmojiCategory = 'recent';
  state.recording = false;
  state.page = 'chatroom';
  render(true);
}
function enterGroupRoom(group) {
  if (!group) return;
  state.returnPage = 'chats';
  state.currentGroupData = group;
  state.currentGroupMessages = [...(state.chatHistory[`group:${group.id || group.name || 'default'}`] || [])];
  state.groupMemberQuery = '';
  state.chatDraft = '';
  state.chatPickerTab = null;
  state.chatEmojiCategory = 'recent';
  state.recording = false;
  state.page = 'grouproom';
  state.modal = null;
  render(true);
}
function startGroupChat(index) {
  enterGroupRoom(chatGroups[Number(index) || 0]);
}
function openGroupMembers() {
  if (!state.currentGroupData) state.currentGroupData = chatGroups[0];
  state.groupMemberQuery = '';
  state.modal = null;
  state.page = 'group-members';
  render(true);
}
const roleBootstrapByUid = new Map();
const OWNER_ACCOUNT_EMAIL = 'marsmuhmdali@gmail.com';
function bootstrapFirebaseRole(user) {
  if (!user?.uid) return Promise.resolve('guest');
  if (roleBootstrapByUid.has(user.uid)) return roleBootstrapByUid.get(user.uid);
  const task = (async () => {
    // Owner bootstrap is permitted only by the callable's server-side checks of
    // the verified Google account and the single-owner Firestore record.
    if (String(user.email || '').trim().toLowerCase() === OWNER_ACCOUNT_EMAIL) {
      try {
        await callFirebaseFunction('claimProjectOwner');
        state.ownerClaimNotice = '';
      } catch (error) {
        state.ownerClaimNotice = error?.message || firebaseAuthErrorMessage(error);
        console.warn('Owner claim was not completed:', error?.code || error?.message);
      }
    }
    try {
      const profile = await callFirebaseFunction('ensureUserProfile');
      if (['public', 'private'].includes(profile?.visibility)) {
        state.appSettings.privateProfile = profile.visibility === 'private';
        if (typeof profile.bio === 'string') state.profileBio = profile.bio;
        persistUserData();
      }
    } catch (error) { console.warn('Firebase profile bootstrap was not completed:', error?.code || error?.message); }
    try { await user.getIdToken(true); } catch { /* Continue to read the current cached claim. */ }
    try { return await getCurrentUserRole(user, true); }
    catch { return 'member'; }
  })();
  roleBootstrapByUid.set(user.uid, task);
  return task;
}

async function finishFirebaseAuthentication(operation) {
  if (state.authBusy) return;
  state.authBusy = true;
  state.authError = '';
  render(false);
  try {
    const credential = await operation;
    if (!credential?.user) throw new Error('Google sign-in returned no user.');
    if (state.authUser?.uid !== credential.user.uid) {
      resetUserData();
      restoreUserData(credential.user.uid);
    }
    state.authUser = credential.user;
    state.authReady = true;
    state.userRole = await bootstrapFirebaseRole(credential.user);
    state.roleReady = true;
    state.page = 'home';
    state.modal = null;
    state.authError = '';
    render(true);
    toast('تم تسجيل الدخول بحساب Google');
  } catch (error) {
    state.authError = firebaseAuthErrorMessage(error);
    render(false);
  } finally {
    state.authBusy = false;
    if (state.page === 'auth') render(false);
  }
}
function handleAction(action, button) {
  if ((!state.authReady || !state.authUser) && action !== 'auth-provider') return;
  const memberActions = new Set(['compose','like-post','like-reel','follow','edit-profile','create-group','join-group','join-event','buy-item','library-remove','library-status','add-to-library','toggle-favorite','remove-favorite','save-article','save-reel','post-save','post-hide','choose-reaction','reply-comment','like-comment']);
  if (memberActions.has(action) && !state.roleReady) return toast('جار التحقق من صلاحيات حسابك؛ حاول بعد لحظة.');
  if (memberActions.has(action) && state.userRole === 'guest') return toast('حساب الزائر للعرض فقط.');
  const tab = button.dataset.tab;
  const filter = button.dataset.filter;
  const id = button.dataset.id;
  switch (action) {
    case 'navigate': navigate(button.dataset.page); break;
    case 'open-admin':
      if (!['moderator','admin','owner'].includes(state.userRole)) return toast('لا تملك صلاحية الوصول إلى لوحة الإدارة.');
      state.returnPage = state.page;
      state.page = 'admin';
      state.modal = null;
      render(true);
      break;
    case 'retry-owner-claim':
      if (state.authUser?.email?.trim().toLowerCase() !== OWNER_ACCOUNT_EMAIL) return toast('هذا الإجراء مخصص لحساب المالك.');
      void (async () => {
        try {
          await callFirebaseFunction('claimProjectOwner');
          await auth.currentUser?.getIdToken(true);
          state.userRole = await getCurrentUserRole(auth.currentUser, true);
          state.roleReady = true;
          state.ownerClaimNotice = '';
          render(true);
          toast(state.userRole === 'owner' ? 'تم تثبيت رتبة المالك عبر Firebase.' : 'تعذر تحديث رتبة المالك؛ تحقق من Firebase.');
        } catch (error) {
          state.ownerClaimNotice = error?.message || firebaseAuthErrorMessage(error);
          render(false);
          toast(firebaseAuthErrorMessage(error));
        }
      })();
      break;
    case 'home-filter': state.homeAnimeFilter = filter; render(false); break;
    case 'community-tab': state.communityTab = tab; state.showReactionFor = null; render(true); break;
    case 'chats-tab': state.chatsTab = tab; render(true); break;
    case 'profile-tab': state.profileTab = tab; state.showReactionFor = null; render(false); break;
    case 'profile-filter': state.profileFilter = filter; render(false); break;
    case 'favorite-filter': state.favoriteFilter = filter; render(false); break;
    case 'review-filter': state.reviewFilter = filter; render(false); break;
    case 'open-own-profile': openOwnProfile(); break;
    case 'public-profile': openPublicProfile(button.dataset.user); break;
    case 'profile-back': backFromDetail(); break;
    case 'follow': toggleFollow(button.dataset.user, button.dataset.uid || ''); break;
    case 'open-chat': startChat(button.dataset.index); break;
    case 'open-profile-chat': startChatWithName(button.dataset.user||state.targetUser?.name||''); break;
    case 'open-group-room': startGroupChat(button.dataset.index); break;
    case 'group-options': setModal('group-options'); break;
    case 'group-members': openGroupMembers(); break;
    case 'group-invite': state.inviteQuery='';setModal('group-invite'); break;
    case 'group-invite-person': {
      const index = Number(button.dataset.index) || 0;
      const groupKey = state.currentGroupData?.id || state.currentGroupData?.name || 'group';
      const inviteKey = `${groupKey}:${index}`;
      if (state.invitedMembers.has(inviteKey)) return toast('أُرسلت الدعوة مسبقًا.');
      state.invitedMembers.add(inviteKey);
      persistUserData();
      renderModal();
      toast(`تم إرسال دعوة إلى ${members[index]?.name || 'العضو'}`);
      break;
    }
    case 'group-toggle-pin': {
      const group=state.currentGroupData||chatGroups[0]; group.pinned=!group.pinned; persistUserData(); closeModal(); toast(group.pinned?'تم تثبيت المجموعة':'تم إلغاء تثبيت المجموعة'); break;
    }
    case 'group-toggle-mute': {
      const group=state.currentGroupData||chatGroups[0]; group.muted=!group.muted; persistUserData(); closeModal(); toast(group.muted?'تم كتم إشعارات المجموعة':'تم إلغاء كتم الإشعارات'); break;
    }
    case 'group-delete-chat': setModal('group-confirm',{operation:'clear-group-chat'}); break;
    case 'group-delete-messages': setModal('group-confirm',{operation:'clear-group-messages'}); break;
    case 'group-delete': setModal('group-confirm',{operation:'delete-group'}); break;
    case 'group-edit': setModal('group-edit'); break;
    case 'group-icon': document.getElementById('group-file-input')?.click(); break;
    case 'group-private-wallpaper': setModal('group-wallpaper',{target:'private'}); break;
    case 'group-public-wallpaper': setModal('group-wallpaper',{target:'public'}); break;
    case 'group-staff-only': {
      const group=state.currentGroupData||chatGroups[0]; group.staffOnly=!group.staffOnly; persistUserData(); renderModal(); break;
    }
    case 'group-privacy': {
      const group=state.currentGroupData||chatGroups[0]; group.privacy=button.dataset.privacy==='private'?'private':'public'; persistUserData(); renderModal(); break;
    }
    case 'group-copy-link': {
      const group=state.currentGroupData||chatGroups[0];
      const url=`${location.origin}/group/${encodeURIComponent(group.id||group.name||'animeista')}`;
      closeModal(); void copyText(url,'تم نسخ رابط المجموعة'); break;
    }
    case 'group-about': setModal('group-about'); break;
    case 'group-background': {
      const group=state.currentGroupData||chatGroups[0];
      if(button.dataset.target==='private') group.personalBackground=button.dataset.background||'pattern';
      else group.background=button.dataset.background||'pattern';
      persistUserData(); closeModal(); render(false); toast('تم تحديث خلفية المجموعة'); break;
    }
    case 'group-member-options': setModal('group-member-options',{memberIndex:Number(button.dataset.index)||0}); break;
    case 'group-member-profile': openPublicProfile(groupMembers[Number(button.dataset.index)||0]?.name||'العضو'); break;
    case 'group-member-follow': {
      const member=groupMembers[Number(button.dataset.index)||0];
      if(member) member.following=!member.following;
      persistUserData(); render(false); break;
    }
    case 'group-member-toggle-role': {
      const member=groupMembers[Number(button.dataset.index)||0];
      if(member) member.role=member.role==='admin'?'member':'admin';
      persistUserData(); closeModal(); render(false); toast(member?.role==='admin'?'تم تعيين العضو مشرفًا':'تمت إعادة تعيين العضو'); break;
    }
    case 'group-member-transfer': setModal('group-confirm',{operation:'transfer-group',memberIndex:Number(button.dataset.index)||0}); break;
    case 'group-member-remove': setModal('group-confirm',{operation:'remove-member',memberIndex:Number(button.dataset.index)||0}); break;
    case 'group-confirm-action': {
      const operation=button.dataset.operation||'delete-group';
      const memberIndex=Number(button.dataset.index)||0;
      const group=state.currentGroupData||chatGroups[0];
      if(operation==='delete-group') {
        [chatGroups,groups,state.customGroups].forEach(list=>{const index=list.indexOf(group);if(index>=0)list.splice(index,1);});
        delete state.chatHistory[`group:${group.id||group.name||'default'}`];
        state.currentGroupData=null; state.currentGroupMessages=[]; persistUserData(); state.page='chats'; state.chatsTab='groups'; state.modal=null; render(true); toast('تم حذف المجموعة');
      } else if(operation==='remove-member') {
        const member=groupMembers[memberIndex]; if(member&&member.role!=='owner')groupMembers.splice(memberIndex,1);
        group.members=String(Math.max(0,Number(group.members||'9')-1)); persistUserData(); closeModal(); render(false); toast('تم طرد العضو من المجموعة');
      } else if(operation==='transfer-group') {
        const next=groupMembers[memberIndex]; if(next){groupMembers.forEach(member=>{if(member.role==='owner')member.role='admin';});next.role='owner';}
        persistUserData(); closeModal(); render(false); toast('تم تسليم إدارة المجموعة');
      } else {
        state.currentGroupMessages=[];
        const historyKey=`group:${group.id||group.name||'default'}`;
        state.chatHistory[historyKey]=[];
        persistUserData();closeModal();render(false);toast('تم حذف رسائل المجموعة');
      }
      break;
    }
    case 'chat-options': setModal('chat-options'); break;
    case 'chat-picker-toggle': {
      const requestedTab = button.dataset.tab || 'emoji';
      state.chatPickerTab = state.chatPickerTab === requestedTab ? null : requestedTab;
      render(false);
      break;
    }
    case 'chat-picker-tab': state.chatPickerTab = button.dataset.tab; render(false); break;
    case 'chat-emoji-category': state.chatEmojiCategory = button.dataset.category || 'recent'; render(false); break;
    case 'chat-insert-emoji': {
      state.chatDraft = `${state.chatDraft || ''}${button.dataset.emoji || ''}`;
      render(false);
      const input = document.querySelector('.chat-message-input');
      if (input) { input.focus(); input.setSelectionRange(input.value.length,input.value.length); }
      break;
    }
    case 'chat-send-sticker':
      appendConversationMessage({ sticker: button.dataset.sticker, mine: true, time: 'الآن' });
      state.chatPickerTab = null;
      render(false);
      scrollChatToBottom();
      break;
    case 'chat-choose-file': {
      const fileInput = document.getElementById('chat-file-input');
      if (!fileInput) break;
      const type = button.dataset.type || 'image';
      fileInput.dataset.mediaType = type;
      fileInput.accept = type === 'video' ? 'video/*' : type === 'gif' ? 'image/gif' : 'image/*';
      fileInput.click();
      break;
    }
    case 'chat-record':
      if (!state.recording) {
        state.recording = true;
        state.recordingStartedAt = Date.now();
        state.chatPickerTab = null;
        render(false);
        toast('جارٍ التسجيل… اضغط لإرسال الرسالة الصوتية');
      } else {
        const duration = Math.max(1,Math.round((Date.now()-(state.recordingStartedAt || Date.now()))/1000));
        appendConversationMessage({ voice: true, duration, mine: true, time: 'الآن' });
        state.recording = false;
        render(false);
        scrollChatToBottom();
        toast('تم إرسال الرسالة الصوتية');
      }
      break;
    case 'chat-copy-handle': {
      const current = state.currentChat || chats[0];
      const handle = current.userHandle || '@M_H';
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(handle).catch(()=>{});
      closeModal();
      toast(`تم نسخ ${handle}`);
      break;
    }
    case 'chat-pin': {
      const current = state.currentChat || chats[0];
      current.pinned = !current.pinned;
      persistUserData();
      closeModal();
      toast(current.pinned ? 'تم تثبيت المحادثة' : 'تم إلغاء تثبيت المحادثة');
      break;
    }
    case 'chat-mute': {
      const name = (state.currentChat || chats[0]).name;
      if (state.chatMuted.has(name)) { state.chatMuted.delete(name); toast('تم إلغاء كتم الإشعارات'); }
      else { state.chatMuted.add(name); toast('تم كتم الإشعارات'); }
      persistUserData();
      closeModal();
      break;
    }
    case 'chat-wallpaper': setModal('chat-wallpaper'); break;
    case 'chat-background':
      state.chatBackground = button.dataset.background || 'pattern';
      persistUserData();
      closeModal();
      render(false);
      toast('تم تحديث خلفية المحادثة');
      break;
    case 'chat-block': {
      const name = (state.currentChat || chats[0]).name;
      if (state.chatBlocked.has(name)) {
        state.chatBlocked.delete(name);
        persistUserData();
        closeModal();
        toast('تم إلغاء حظر المستخدم');
      } else setModal('chat-confirm',{operation:'block'});
      break;
    }
    case 'chat-clear': setModal('chat-confirm',{operation:'clear'}); break;
    case 'chat-delete-contact': setModal('chat-confirm',{operation:'delete-contact'}); break;
    case 'chat-report': setModal('chat-report'); break;
    case 'chat-confirm-action': {
      const operation = button.dataset.operation || 'clear';
      const current = state.currentChat || chats[0];
      if (operation === 'block') {
        state.chatBlocked.add(current.name);
        persistUserData();
        closeModal();
        toast('تم حظر المستخدم');
      } else if (operation === 'clear') {
        state.currentMessages = [];
        state.chatHistory[`chat:${current.name}`]=[];
        state.chatDraft = '';
        persistUserData();
        closeModal();
        render(false);
        toast('تم حذف محتوى الدردشة');
      } else {
        const index = chats.indexOf(current);
        if (index >= 0) chats.splice(index,1);
        delete state.chatHistory[`chat:${current.name}`];
        state.currentChat = null;
        state.currentMessages = [];
        state.chatDraft = '';
        state.chatPickerTab = null;
        state.page = 'chats';
        state.chatsTab = 'conversations';
        state.modal = null;
        persistUserData();
        render(true);
        toast('تم حذف جهة التواصل');
      }
      break;
    }
    case 'open-group': openGroup(button.dataset.index,button.dataset.groupId||''); break;
    case 'members': state.memberQuery=''; setModal('members'); break;
    case 'start-member-chat': startMemberChat(button.dataset.index); break;
    case 'create-group': setModal('create-group'); break;
    case 'join-group': enterGroupRoom(state.currentGroupData || getManagedGroups()[state.currentGroup] || groups[0]); break;
    case 'rules': state.returnPage=state.page; state.page='rules'; render(true); break;
    case 'language': state.modal?.type === 'language' ? closeModal() : setModal('language'); break;
    case 'select-language': state.language=button.dataset.language; persistUserData(); closeModal(); toast(`تم اختيار اللغة: ${state.language}`); break;
    case 'open-accounts': setModal('accounts'); break;
    case 'auth-provider':
      if (button.dataset.provider !== 'google') return toast('تسجيل الدخول متاح عبر Google فقط.');
      void finishFirebaseAuthentication(signInWithProvider('google'));
      break;
    case 'auth-sign-out':
      signOutCurrentUser()
        .then(()=>{state.authUser=null;state.modal=null;render(true);toast('تم تسجيل الخروج');})
        .catch((error)=>toast(firebaseAuthErrorMessage(error)));
      break;
    case 'toggle-like':
    case 'like-post': toggleLike(id); break;
    case 'like-reel': toggleLike('reel-1'); break;
    case 'react': state.showReactionFor = state.showReactionFor === id ? null : id; render(false); break;
    case 'choose-reaction': {
      const reactionId=button.dataset.id||state.showReactionFor;
      if(reactionId)state.reactionByPost[reactionId]=button.dataset.emoji||'❤️';
      state.showReactionFor=null;persistUserData();render(false);toast(`تم التفاعل بـ ${button.dataset.emoji}`);break;
    }
    case 'comments': {
      const targetId = String(id || 'reel-1');
      const isCloudPost = [...state.cloudPosts, ...state.userPosts].some(post => post.id === targetId && post.cloud);
      const shouldLoad = isCloudPost && !state.cloudCommentsLoaded.has(targetId) && !state.cloudCommentsLoading.has(targetId);
      if (shouldLoad) state.cloudCommentsLoading.add(targetId);
      setModal('comments', { id: targetId });
      if (shouldLoad) {
        void loadPostComments(targetId).then(comments => {
          const local = state.comments[targetId] || [];
          const remoteIds = new Set(comments.map(comment => comment.id).filter(Boolean));
          state.comments[targetId] = [...comments, ...local.filter(comment => !comment.id || !remoteIds.has(comment.id))];
          state.cloudCommentsLoaded.add(targetId);
          if (state.modal?.type === 'comments' && state.modal.id === targetId) renderModal();
        }).catch(error => {
          console.warn('Could not load Firebase comments:', error?.code || error?.message);
          state.cloudCommentsLoaded.add(targetId);
        }).finally(() => {
          state.cloudCommentsLoading.delete(targetId);
          if (state.modal?.type === 'comments' && state.modal.id === targetId) renderModal();
        });
      }
      break;
    }
    case 'reply-comment': {
      const input=document.querySelector('[data-form="comment"] input[name="comment"]');
      if(input){input.value=`@${button.dataset.user||''} `;input.focus();}
      break;
    }
    case 'like-comment': {
      const commentId=button.dataset.commentId||'';
      if(state.likedComments.has(commentId))state.likedComments.delete(commentId);else state.likedComments.add(commentId);
      persistUserData();renderModal();break;
    }
    case 'compose': setModal('compose'); break;
    case 'close-modal': closeModal(); break;
    case 'notifications': setModal('notifications'); break;
    case 'search': setModal('search'); focusSearchInput('[data-bind="global-search"]'); break;
    case 'toggle-theme':
      state.appSettings.lightMode=!state.appSettings.lightMode;
      document.getElementById('app-shell')?.classList.toggle('light-preview',state.appSettings.lightMode);
      persistUserData();
      if(state.modal)renderModal(); else render(false);
      toast(state.appSettings.lightMode?'تم تفعيل المظهر الفاتح':'تم تفعيل المظهر الداكن');
      break;
    case 'post-menu': setModal(id==='reel-1'?'reel-menu':'post-menu', { id }); break;
    case 'post-save': {
      const postId=button.dataset.id||'';
      if(state.savedPosts.has(postId))state.savedPosts.delete(postId);else state.savedPosts.add(postId);
      persistUserData();closeModal();render(false);toast(state.savedPosts.has(postId)?'تم حفظ المنشور':'تمت إزالة المنشور من المحفوظات');break;
    }
    case 'post-hide': {
      const postId=button.dataset.id||'';
      if(state.hiddenPosts.has(postId))state.hiddenPosts.delete(postId);else state.hiddenPosts.add(postId);
      persistUserData();closeModal();render(false);toast(state.hiddenPosts.has(postId)?'تم إخفاء المنشور':'تمت إعادة إظهار المنشور');break;
    }
    case 'post-copy': {
      const post=findPost(button.dataset.id);closeModal();void copyText(`${location.origin}/#post-${encodeURIComponent(post?.id||'')}`,'تم نسخ رابط المنشور');break;
    }
    case 'post-report': setModal('post-report',{id:button.dataset.id||''}); break;
    case 'toggle-user-notifications': {
      const userName=button.dataset.user||'';
      if(state.mutedUsers.has(userName))state.mutedUsers.delete(userName);else state.mutedUsers.add(userName);
      persistUserData();render(false);toast(state.mutedUsers.has(userName)?'تم كتم إشعارات هذا المستخدم':'تم تفعيل إشعارات هذا المستخدم');break;
    }
    case 'profile-share': void copyText(location.href,'تم نسخ رابط الملف الشخصي');closeModal();break;
    case 'profile-copy': void copyText(location.href,'تم نسخ رابط الملف الشخصي');closeModal();break;
    case 'share': void copyText(location.href,'تم نسخ رابط الريلز'); break;
    case 'save-reel': {
      const reelId=button.dataset.id||'reel-1';
      if(state.savedReels.has(reelId))state.savedReels.delete(reelId);else state.savedReels.add(reelId);
      persistUserData();render(false);toast(state.savedReels.has(reelId)?'تم حفظ الريلز':'تمت إزالة الريلز من المحفوظات');break;
    }
    case 'play-reel': state.page='reels'; render(true); break;
    case 'open-article': openItemDetail('article',button.dataset.id||articles[0].id); break;
    case 'open-event': openSection('الفعاليات'); break;
    case 'edit-profile': setModal('edit-profile'); break;
    case 'settings': openSection('الإعدادات'); break;
    case 'profile-options': setModal('profile-options'); break;
    case 'more-item': {
      const title = button.dataset.title || 'المحتوى';
      const profileRoutes = { 'المفضلة':'favorites', 'قائمة الأنمي والمانجا':'anime', 'الإحصائيات':'stats', 'المراجعات':'reviews' };
      if (profileRoutes[title]) { openOwnProfile(); state.profileTab=profileRoutes[title]; render(true); }
      else openSection(title);
      break;
    }
    case 'item-detail': openItemDetail(button.dataset.type||'anime',button.dataset.id||''); break;
    case 'toggle-favorite': toggleCurrentFavorite(); break;
    case 'remove-favorite': state.favoriteItems=state.favoriteItems.filter(item=>item.key!==button.dataset.id);persistUserData();render(false);break;
    case 'add-to-library': addCurrentItemToLibrary(); break;
    case 'library-tab': state.libraryFilter=button.dataset.tab==='manga'?'manga':'anime'; render(false); break;
    case 'library-remove': {
      const kind=button.dataset.kind==='manga'?'manga':'anime';
      const itemIndex=button.dataset.itemId?state.library[kind].findIndex(item=>String(item.id)===button.dataset.itemId):Number(button.dataset.index)||0;
      if(itemIndex>=0)state.library[kind].splice(itemIndex,1);persistUserData();render(false);break;
    }
    case 'library-status': {
      const kind=button.dataset.kind==='manga'?'manga':'anime';
      const itemIndex=button.dataset.itemId?state.library[kind].findIndex(item=>String(item.id)===button.dataset.itemId):Number(button.dataset.index)||0;
      const entry=state.library[kind][itemIndex];
      const statuses=['watching','completed','paused','want'];
      if(entry){const current=Math.max(0,statuses.indexOf(entry.status));entry.status=statuses[(current+1)%statuses.length];persistUserData();render(false);toast('تم تحديث حالة القائمة');}
      break;
    }
    case 'review-create': setModal('create-review'); break;
    case 'join-event': {
      const eventId=button.dataset.id||'';
      if(state.registeredEvents.has(eventId))state.registeredEvents.delete(eventId);else state.registeredEvents.add(eventId);
      persistUserData();render(false);toast(state.registeredEvents.has(eventId)?'تم تسجيلك في الفعالية':'تم إلغاء مشاركتك');break;
    }
    case 'buy-item': {
      const item=storeItems.find(entry=>entry.id===button.dataset.id);
      if(!item)break;
      if(state.purchasedItems.has(item.id)){toast('هذا العنصر موجود لديك بالفعل.');break;}
      if(state.coins<item.cost){toast('رصيدك غير كافٍ لشراء هذا العنصر.');break;}
      state.coins-=item.cost;state.purchasedItems.add(item.id);persistUserData();render(false);toast(`تم شراء ${item.title}`);break;
    }
    case 'setting-toggle': {
      const key=button.dataset.setting;
      if(!Object.hasOwn(state.appSettings,key))break;
      if (key === 'notifications') {
        const enable = !state.appSettings.notifications;
        if (enable) {
          void enableFirebaseMessaging().then(() => {
            state.appSettings.notifications = true;
            persistUserData();
            void connectForegroundMessages();
            render(false);
            toast('تم تفعيل إشعارات Firebase لهذا الجهاز.');
          }).catch(error => toast(firebaseAuthErrorMessage(error)));
        } else {
          void disableFirebaseMessaging().then(() => {
            state.appSettings.notifications = false;
            foregroundMessageUnsubscribe?.();
            foregroundMessageUnsubscribe = null;
            persistUserData();
            render(false);
            toast('تم إيقاف إشعارات Firebase لهذا الجهاز.');
          }).catch(error => toast(firebaseAuthErrorMessage(error)));
        }
        break;
      }
      if (key === 'privateProfile') {
        if (!state.roleReady || state.userRole === 'guest') return toast('حساب الزائر للعرض فقط.');
        const wasPrivate = state.appSettings.privateProfile;
        const isPrivate = !wasPrivate;
        state.appSettings.privateProfile = isPrivate;
        persistUserData();
        render(false);
        void callFirebaseFunction('updateUserProfile', {
          displayName: state.authUser?.displayName || currentAccountName(),
          bio: state.profileBio || '',
          visibility: isPrivate ? 'private' : 'public'
        }).catch(error => {
          state.appSettings.privateProfile = wasPrivate;
          persistUserData();
          render(false);
          toast(`تعذر تحديث خصوصية الملف في Firebase: ${error.message || 'تحقق من الاتصال.'}`);
        });
        break;
      }
      state.appSettings[key]=!state.appSettings[key];persistUserData();render(false);break;
    }
    case 'support-faq': state.openFaqIndex=Number(button.dataset.index)===state.openFaqIndex?-1:Number(button.dataset.index);render(false);break;
    case 'staff-contact': openSection('الدعم والمساعدة');break;
    case 'section-search': state.sectionQuery='';setModal('section-search');focusSearchInput('[data-bind="section-search"]');break;
    case 'share-quote': void copyText(quotes[Number(button.dataset.index)||0]||'','تم نسخ الاقتباس');break;
    case 'save-article': {
      const articleId=button.dataset.id||'';
      if(state.savedPosts.has(articleId))state.savedPosts.delete(articleId);else state.savedPosts.add(articleId);
      persistUserData();renderModal();toast(state.savedPosts.has(articleId)?'تم حفظ المقال':'تمت إزالة المقال من المحفوظات');break;
    }
    case 'toast': toast(button.dataset.message || 'تم'); break;
    case 'new-chat': state.memberQuery='';setModal('members',{mode:'new-chat'}); break;
  }
}

document.addEventListener('click', (event) => {
  const target=event.target?.nodeType===1?event.target:event.target?.parentElement;
  let actionable=target?.closest?.('[data-action]')||null;
  // A sheet's backdrop is only dismissible when the backdrop itself was tapped.
  if(actionable?.classList.contains('modal-backdrop')&&target!==actionable)actionable=null;
  if(actionable){
    event.preventDefault();
    event.stopPropagation();
    handleAction(actionable.dataset.action,actionable);
    return;
  }
  if(target?.closest?.('[data-stop]'))event.stopPropagation();
});
document.addEventListener('click', (event) => {
  const target=event.target?.nodeType===1?event.target:event.target?.parentElement;
  const modalTarget=target?.closest?.('.modal-backdrop');
  if(modalTarget&&target===modalTarget)closeModal();
});
document.addEventListener('keydown', (event) => {
  if(event.key==='Escape'&&state.modal){event.preventDefault();closeModal();return;}
  const binding=event.target?.dataset?.bind;
  if(event.key==='Enter'&&(binding==='global-search'||binding==='section-search')){
    const firstResult=document.querySelector('.search-result');
    if(firstResult){event.preventDefault();firstResult.click();}
  }
});
document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.classList?.contains('chat-message-input')) {
    state.chatDraft = target.value;
    target.closest('.chat-compose')?.classList.toggle('has-draft',Boolean(state.chatDraft.trim()));
  }
  if (target.dataset.bind === 'group-search') {
    state.groupQuery = target.value;
    const list = document.querySelector('.group-list');
    if (list) {
      const groupTerm=normalizeSearchText(state.groupQuery);
      const filtered = getManagedGroups().filter(group => normalizeSearchText(`${group.name} ${group.title}`).includes(groupTerm));
      list.innerHTML = filtered.length ? filtered.map((group,index)=>groupCard(group,index)).join('') : `<div class="empty-state"><p role="status">لا توجد مجموعات مطابقة</p></div>`;
    }
  }
  if (target.dataset.bind === 'global-search') {
    const results=document.getElementById('global-search-results');
    if(results)results.innerHTML=searchResultHtml(target.value);
  }
  if (target.dataset.bind === 'section-search') {
    state.sectionQuery=target.value;
    const results=document.getElementById('section-search-results');
    if(results)results.innerHTML=searchResultHtml(target.value,state.sectionTitle);
  }
  if (target.dataset.bind === 'invite-search') {
    state.inviteQuery=target.value;
    const valueLength=target.value.length;
    renderModal();
    const next=document.querySelector('[data-bind="invite-search"]');
    if(next){next.focus();next.setSelectionRange(valueLength,valueLength);}
  }
  if (target.dataset.bind === 'member-search') {
    state.memberQuery = target.value;
    const root = document.getElementById('modal-root');
    renderModal();
    const next = root.querySelector('[data-bind="member-search"]');
    if (next) { next.focus(); next.setSelectionRange(next.value.length,next.value.length); }
  }
  if (target.dataset.bind === 'group-member-search') {
    state.groupMemberQuery = target.value;
    const valueLength = target.value.length;
    render(false);
    const next = document.querySelector('[data-bind="group-member-search"]');
    if (next) { next.focus(); next.setSelectionRange(valueLength,valueLength); }
  }
});
document.addEventListener('change', (event) => {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  if (input.id === 'group-file-input') {
    const group=state.currentGroupData||chatGroups[0];
    group.img=url;
    input.value='';
    render(false);
    toast('تم تحديث أيقونة المجموعة');
    return;
  }
  if (input.id !== 'chat-file-input') return;
  const requestedType = input.dataset.mediaType || 'image';
  const mediaType = file.type.startsWith('video/') || requestedType === 'video' ? 'video' : 'image';
  appendConversationMessage({ mediaURL:url, mediaType, fileName:file.name, mine:true, time:'الآن' });
  state.chatPickerTab = null;
  input.value = '';
  render(false);
  scrollChatToBottom();
  toast(mediaType === 'video' ? 'تم إرفاق الفيديو' : 'تم إرفاق الصورة');
});
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (!state.authReady || !state.authUser) return;
  const memberOnlyForms = ['create-group','compose','comment','edit-profile','review','post-report','chat','group-chat','group-edit','chat-report'];
  if (memberOnlyForms.includes(form.dataset.form) && !state.roleReady) return toast('جار التحقق من صلاحيات حسابك؛ حاول بعد لحظة.');
  if (memberOnlyForms.includes(form.dataset.form) && state.userRole === 'guest') return toast('حساب الزائر للعرض فقط.');
  if (form.dataset.form === 'create-group') {
    const data = new FormData(form);
    const name = String(data.get('groupName') || '').trim();
    if (!name) return toast('اكتب اسم المجموعة أولاً');
    if (state.coins < 20) return toast('تحتاج إلى 20 عملة لإنشاء مجموعة.');
    state.coins -= 20;
    state.customGroups.unshift({ id:`custom-${Date.now()}`, ownerUid:state.authUser?.uid||'', name, title: String(data.get('groupDescription') || 'مجموعة جديدة'), description:String(data.get('groupDescription')||''), count: '1', members:'1', img: 'group-ghayma.webp', privacy:'public', staffOnly:false });
    state.groupQuery = '';
    state.chatsTab = 'directory';
    persistUserData();
    closeModal();
    render(true);
    toast('تم إنشاء المجموعة بنجاح');
  } else if (form.dataset.form === 'compose') {
    const text = String(new FormData(form).get('postText') || '').trim();
    if (!text) return toast('اكتب شيئًا قبل النشر');
    const uid = state.authUser.uid;
    const displayName=state.authUser?.displayName||state.authUser?.email?.split('@')[0]||'عضو أنميستا';
    const localId = `user-${Date.now()}`;
    const post = { id: localId, ownerUid: uid, name: displayName, handle: state.authUser?.email||'', time: 'الآن', avatar: state.authUser?.photoURL||'avatar-mazn.webp', text, likes: 0, comments: 0, cloud: false };
    state.userPosts.unshift(post);
    state.profileTab = 'posts';
    persistUserData();
    closeModal();
    render(false);
    void createCommunityPost(text).then(remotePost => {
      if (state.authUser?.uid !== uid) return;
      const index = state.userPosts.findIndex(item => item.id === localId);
      if (index >= 0) state.userPosts.splice(index, 1, remotePost);
      state.cloudPosts = [remotePost, ...state.cloudPosts.filter(item => item.id !== remotePost.id)];
      state.cloudPostsLoaded = true;
      persistUserData();
      render(false);
      toast('تم نشر المنشور في مجتمع Firebase.');
    }).catch(error => {
      if (state.authUser?.uid === uid) toast(`حُفظ المنشور محليًا لكن تعذرت مزامنته مع Firebase: ${error.message || 'تحقق من الاتصال.'}`);
    });
  } else if (form.dataset.form === 'comment') {
    const value = String(new FormData(form).get('comment') || '').trim();
    if (!value) return;
    if (!state.roleReady || state.userRole === 'guest') return toast('تحتاج إلى رتبة عضو للتعليق.');
    const id = state.modal?.id || 'reel-1';
    if (!state.comments[id]) state.comments[id] = [];
    const post = [...state.cloudPosts, ...state.userPosts].find(item => item.id === id && item.cloud);
    if (post) {
      const submit = form.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;
      void createPostComment(id, value).then(comment => {
        state.comments[id].unshift(comment);
        state.cloudCommentsLoaded.add(id);
        post.comments = (Number(post.comments) || 0) + 1;
        post.commentCount = post.comments;
        persistUserData();
        render(false);
        toast('تم نشر التعليق في Firebase.');
      }).catch(error => {
        state.comments[id].unshift({ name: currentAccountName(), img: currentAccountAvatar(), text: value, localOnly: true });
        persistUserData();
        renderModal();
        toast(`حُفظ التعليق محليًا لكن تعذرت مزامنته: ${error.message || 'تحقق من الاتصال.'}`);
      });
      return;
    }
    state.comments[id].unshift({ name: currentAccountName(), img: currentAccountAvatar(), text: value });
    persistUserData();
    renderModal();
    toast('تم إضافة تعليقك');
  } else if (form.dataset.form === 'edit-profile') {
    const data=new FormData(form);
    const displayName=String(data.get('displayName')||'').trim();
    const bio=String(data.get('bio')||'').trim();
    if(!displayName)return toast('اكتب اسمًا صالحًا.');
    const uid = state.authUser.uid;
    void updateCurrentUserProfile(displayName).then(async()=>{
      if(state.authUser?.uid !== uid)return;
      state.authUser.displayName=displayName;
      state.profileBio=bio;
      persistUserData();
      closeModal();
      render(false);
      try {
        await callFirebaseFunction('updateUserProfile', { displayName, bio });
        toast('تم حفظ الملف الشخصي في Firebase.');
      } catch (error) {
        toast(`تم تحديث اسم الحساب، لكن تعذرت مزامنة النبذة: ${error.message || 'تحقق من اتصال Firebase.'}`);
      }
    }).catch(error=>toast(firebaseAuthErrorMessage(error)));
  } else if (form.dataset.form === 'review') {
    const data=new FormData(form);
    const title=String(data.get('title')||'').trim();
    const text=String(data.get('review')||'').trim();
    const rating=Math.min(5,Math.max(1,Number(data.get('rating'))||5));
    const kind=data.get('kind')==='manga'?'manga':'anime';
    if(!title||!text)return toast('أكمل اسم العمل والمراجعة أولاً.');
    state.reviews.unshift({id:`review-${Date.now()}`,title,text,rating,kind,time:new Date().toISOString()});
    persistUserData();closeModal();render(false);toast('تم نشر مراجعتك');
  } else if (form.dataset.form === 'post-report') {
    const id = state.modal?.id || '';
    const reason = String(new FormData(form).get('reason') || 'سبب آخر');
    const target = [...state.cloudPosts, ...state.userPosts].find(post => post.id === id && post.cloud);
    closeModal();
    if (target) {
      void submitContentReport('post', id, reason).then(() => toast('تم إرسال البلاغ إلى فريق الإشراف في Firebase.'))
        .catch(error => toast(`تعذر حفظ البلاغ: ${error.message || 'تحقق من الاتصال.'}`));
    } else toast('هذا المنشور التجريبي غير مرتبط بـFirebase؛ لم يتم إرسال البلاغ.');
  } else if (form.dataset.form === 'chat' || form.dataset.form === 'group-chat') {
    const value = String(new FormData(form).get('message') || '').trim();
    if (!value) return;
    if (form.dataset.form === 'group-chat' && state.currentGroupData?.staffOnly && state.currentGroupData.ownerUid !== state.authUser?.uid) return toast('الإرسال متاح لطاقم المجموعة فقط.');
    appendConversationMessage({ text: value, mine: true, time: 'الآن' });
    state.chatDraft = '';
    state.chatPickerTab = null;
    state.recording = false;
    render(false);
    scrollChatToBottom();
  } else if (form.dataset.form === 'group-edit') {
    const data = new FormData(form);
    const name = String(data.get('groupName')||'').trim();
    if (!name) return toast('اكتب اسم المجموعة');
    const group = state.currentGroupData || chatGroups[0];
    group.name = name;
    group.description = String(data.get('groupDescription')||'').trim();
    persistUserData();
    closeModal();
    render(false);
    toast('تم حفظ تغييرات المجموعة');
  } else if (form.dataset.form === 'chat-report') {
    closeModal();
    toast('تم إرسال البلاغ إلى فريق الإشراف');
  }
});

let authStateVersion = 0;
let foregroundMessageUnsubscribe = null;
async function connectForegroundMessages() {
  if (foregroundMessageUnsubscribe || !state.appSettings.notifications || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    foregroundMessageUnsubscribe = await listenForFirebaseMessages(payload => {
      const title = payload.notification?.title || 'Animeista';
      const body = payload.notification?.body || 'لديك إشعار جديد.';
      toast(`${title}: ${body}`);
    });
  } catch (error) { console.warn('Foreground Firebase Messaging is unavailable:', error?.code || error?.message); }
}

onAuthStateChanged(auth, user => {
  const version = ++authStateVersion;
  const previousUid = state.authUser?.uid || '';
  const nextUser = user || null;
  state.authReady = true;
  state.authUser = nextUser;
  if (nextUser) {
    if (previousUid !== nextUser.uid) {
      resetUserData();
      restoreUserData(nextUser.uid);
      state.userRole = 'member';
      state.roleReady = false;
    }
    if (state.page === 'auth' || state.page === 'auth-loading') state.page = 'home';
    document.getElementById('app-shell')?.classList.toggle('light-preview', Boolean(state.appSettings.lightMode));
  } else {
    if (previousUid) roleBootstrapByUid.delete(previousUid);
    foregroundMessageUnsubscribe?.();
    foregroundMessageUnsubscribe = null;
    state.userRole = 'guest';
    state.roleReady = false;
    state.ownerClaimNotice = '';
    state.page = 'auth';
    state.modal = null;
    state.authBusy = false;
  }
  if(nextUser)openIncomingGroupLink();
  render(true);
  if (nextUser) {
    void bootstrapFirebaseRole(nextUser).then(role => {
      if (version !== authStateVersion || state.authUser?.uid !== nextUser.uid) return;
      state.userRole = role;
      state.roleReady = true;
      if (state.page === 'admin' && !['moderator','admin','owner'].includes(role)) state.page = 'more';
      if (state.appSettings.notifications) void connectForegroundMessages();
      render(true);
    });
  }
});
render(true);
