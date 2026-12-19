/* Anmessa — interactive app experience. */
import {
  auth,
  callAppApi,
  listenForChatMessages,
  disablePushNotifications,
  enablePushNotifications,
  authErrorMessage,
  authErrorMessages,
  getCurrentUserRole,
  listenForNotifications,
  onAuthStateChanged,
  signOutCurrentUser,
  signInWithProvider,
  signInWithEmail,
  signUpWithEmail,
  sendPasswordResetEmail,
  updateCurrentUserPassword,
  setCurrentUserProfile
} from './supabase-client.js';
import { clearResolvedMediaUrlCache, deleteMediaObject, resolveMediaUrl, resolveMediaUrls, uploadMediaFile } from './media-storage.js';
import {
  createCommunityPost,
  createPaidGroup,
  createPostComment,
  loadCommunityData,
  loadOwnWallet,
  loadPostComments,
  loadPublicAppConfig,
  loadPublicCatalog,
  loadPublicGroups,
  loadPublicPosts,
  loadPublicPost,
  loadPublicProfile,
  loadFollowCounts,
  loadFollowList,
  purchaseStoreItem,
  searchPublicProfiles,
  submitContentReport,
  toggleCloudFollow,
  toggleCloudPostLike
} from './social-data.js';

let adminPanelModule = null;
let adminPanelModulePromise = null;
function loadAdminPanelModule() {
  if (!adminPanelModulePromise) {
    adminPanelModulePromise = import('./admin.js')
      .then(module => {
        adminPanelModule = module;
        return module;
      })
      .catch(error => {
        adminPanelModulePromise = null;
        throw error;
      });
  }
  return adminPanelModulePromise;
}

const ASSET = (name) => {
  const value = String(name || '');
  if (/^(?:https?:|data:|blob:)/i.test(value)) return value;
  const path = value.replace(/^\/?assets\//,'');
  return `assets/${/\.(?:webp|png|jpe?g|gif|svg|avif)$/i.test(path) ? path : `${path}.webp`}`;
};
const PUBLIC_CATALOG_COLLECTIONS = [
  'anime', 'manga', 'seasons', 'news', 'events', 'groups', 'characters', 'companies',
  'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff', 'support_faqs', 'store_items'
];
const emptyPublicCatalog = () => Object.fromEntries(PUBLIC_CATALOG_COLLECTIONS.map(name => [name, []]));
const createComposerState = () => ({
  text: '',
  mentions: [],
  mentionResults: [],
  mentionQuery: '',
  mentionRange: null,
  mentionOpen: false,
  mentionLoading: false,
  mentionError: '',
  mentionRequest: 0,
  mentionTimer: null,
  links: [],
  linkType: 'profile',
  linkQuery: '',
  linkResults: [],
  postOptions: null,
  groupOptions: null,
  linkLoading: false,
  linkError: '',
  linkRequest: 0,
  linkTimer: null,
  showLinkPicker: false,
  mediaFile: null,
  mediaPreviewUrl: '',
  mediaKind: ''
});
const AUTH_THEME_STORAGE_KEY = 'anmessa-auth-theme';
function readAuthThemePreference() {
  try { return localStorage.getItem(AUTH_THEME_STORAGE_KEY) === 'light'; }
  catch { return false; }
}
function saveAuthThemePreference(lightMode) {
  try { localStorage.setItem(AUTH_THEME_STORAGE_KEY, lightMode ? 'light' : 'dark'); }
  catch { /* The theme remains available for the current app session. */ }
}
const state = {
  page: 'auth-loading',
  authReady: false,
  authBusy: false,
  authError: '',
  authErrorEnglish: '',
  authNotice: '',
  authNoticeEnglish: '',
  authMode: 'sign-in',
  authEmail: '',
  authDisplayName: '',
  passwordRecoveryPending: false,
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
  currentReelId: '',
  hiddenPosts: new Set(),
  registeredEvents: new Set(),
  invitedMembers: new Set(),
  mutedUsers: new Set(),
  purchasedItems: new Set(),
  libraryFilter: 'watching',
  coins: 0,
  walletStatus: 'idle',
  walletError: '',
  pendingGroupCreation: null,
  groupCreateBusy: false,
  profileBio: '',
  profileAvatar: '',
  profileAvatarMediaId: '',
  profileCover: '',
  profileCoverMediaId: '',
  followCounts: {},
  followCountsRequests: {},
  followCountsLoading: new Set(),
  profileAvatarDraft: null,
  profileAvatarDrag: null,
  profileCoverDraft: null,
  profileCoverBusy: false,
  profileCoverDrag: null,
  appSettings: { notifications: false, privateProfile: false, compactMotion: false, lightMode: readAuthThemePreference() },
  appConfig: { announcement: '', announcementUrl: '' },
  appConfigLoaded: false,
  appConfigLoading: false,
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
  liked: new Set(),
  following: new Set(),
  followed: new Set(),
  modal: null,
  notifications: [],
  notificationsLoading: false,
  notificationsError: '',
  targetUser: null,
  currentGroup: 0,
  currentChat: null,
  currentMessages: [],
  currentGroupData: null,
  currentGroupMessages: [],
  chatDataLoaded: false,
  chatDataLoading: false,
  chatDataError: '',
  chatDataRequest: 0,
  chatMessagesLoading: false,
  chatMessagesError: '',
  chatMessageRequest: 0,
  chatGroupMembersLoading: false,
  chatGroupMembersError: '',
  chatGroupMembersGroupId: '',
  chatGroupMembersRequest: 0,
  memberSearchResults: [],
  memberSearchLoading: false,
  memberSearchError: '',
  memberSearchRequest: 0,
  lastIncomingLinkKey: '',
  groupMemberQuery: '',
  inviteQuery: '',
  authUser: null,
  authSessionId: '',
  userDataSyncReady: false,
  userRole: 'guest',
  roleReady: false,
  adminAccessPeople: null,
  adminAccessPeopleLoading: false,
  adminAccessPeopleError: '',
  adminAccessPeopleUid: '',
  adminAccessPeopleRequest: 0,
  followListUid: '',
  followListKind: 'followers',
  followListPeople: null,
  followListLoading: false,
  followListError: '',
  followListRequest: 0,
  ownerClaimNotice: '',
  ownerClaimLoading: false,
  chatDraft: '',
  chatPickerTab: null,
  chatEmojiCategory: 'recent',
  chatMuted: new Set(),
  chatBlocked: new Set(),
  chatBackground: 'pattern',
  recording: false,
  recordingStartedAt: 0,
  chatMediaBusy: false,
  showReactionFor: null,
  toastTimer: null,
  customGroups: [],
  userPosts: [],
  composer: createComposerState(),
  cloudPosts: [],
  cloudPostsLoaded: false,
  cloudPostsLoading: false,
  remoteCatalog: emptyPublicCatalog(),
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
const KNOWN_ACCOUNTS_KEY = 'animeista-known-accounts-v1';
const MAX_KNOWN_ACCOUNTS = 4;
const OWNER_ACCOUNT_EMAIL = 'alwealialhse@gmail.com';
function resetComposerState() {
  clearTimeout(state.composer?.mentionTimer);
  clearTimeout(state.composer?.linkTimer);
  const mediaPreviewUrl = state.composer?.mediaPreviewUrl || '';
  if (mediaPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(mediaPreviewUrl);
  state.composer = createComposerState();
}
const DEMO_COLLECTION_NAMES = {
  groups: new Set(['Ghayma Min AlWud ♡','Arrogant !!♡','Checkmate ♟','Cherry Blossoms']),
  chats: new Set(['° M °','الخُفّاشة الفضائية','شينتشي كودو • جدار','《☆R_أوسكار☆》','أعتزال','Esmat','《البحر الهادئ⚓》','Ryomen Sukuna']),
  chatGroups: new Set(['old-friends','الأسبياد','الأميرة راء','م. الأميرة راء','عشيرة الأوتشيها','سادة الظل','مملكة انورا']),
  groupMembers: new Set(['mazn','tanjiro','riyad','sea','myj','rosa','heyon','v8w','dodo'])
};
function isDemoCollectionItem(item, collection = '') {
  const id = String(item?.id || item?.key || '');
  const name = String(item?.name || item?.title || '');
  const demoNames = DEMO_COLLECTION_NAMES[collection];
  if (!demoNames?.has(id) && !demoNames?.has(name)) return false;
  // Keep matching records that have been claimed or created by a user.
  return !(item?.ownerUid || item?.createdByUid || item?.userOwned);
}
function readKnownAccounts() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const rows = JSON.parse(localStorage.getItem(KNOWN_ACCOUNTS_KEY) || '[]');
    if (!Array.isArray(rows)) return [];
    const seen = new Set();
    return rows.filter(account => {
      if (!account || typeof account.uid !== 'string' || !account.uid || typeof account.email !== 'string' || !account.email) return false;
      if (seen.has(account.uid)) return false;
      seen.add(account.uid);
      return true;
    }).slice(0, MAX_KNOWN_ACCOUNTS);
  } catch { return []; }
}
function saveKnownAccounts(accounts) {
  if (typeof localStorage === 'undefined') return;
  try {
    const unique = [];
    const seen = new Set();
    for (const account of accounts) {
      if (!account?.uid || !account?.email || seen.has(account.uid)) continue;
      seen.add(account.uid);
      unique.push({
        uid: String(account.uid).slice(0, 128),
        email: String(account.email).trim().slice(0, 254),
        displayName: String(account.displayName || '').slice(0, 100),
        photoURL: String(account.photoURL || '').slice(0, 2048),
        lastUsedAt: Number(account.lastUsedAt) || Date.now()
      });
    }
    localStorage.setItem(KNOWN_ACCOUNTS_KEY, JSON.stringify(unique.slice(0, MAX_KNOWN_ACCOUNTS)));
  } catch { /* Account switching remains optional if device storage is unavailable. */ }
}
function rememberKnownAccount(user) {
  if (!user?.uid || !user.email || user.profileReady === false) return;
  const account = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName || '',
    photoURL: user.photoURL || '',
    lastUsedAt: Date.now()
  };
  saveKnownAccounts([account, ...readKnownAccounts().filter(item => item.uid !== user.uid)]);
}
function knownAccountsForDisplay() {
  const active = state.authUser?.uid && state.authUser?.email ? {
    uid: state.authUser.uid,
    email: state.authUser.email,
    displayName: state.authUser.displayName || '',
    photoURL: currentAccountAvatar()
  } : null;
  return [...(active ? [active] : []), ...readKnownAccounts().filter(item => item.uid !== active?.uid)].slice(0, MAX_KNOWN_ACCOUNTS);
}
function removeKnownAccount(uid) {
  if (!uid || uid === state.authUser?.uid) return false;
  saveKnownAccounts(readKnownAccounts().filter(account => account.uid !== uid));
  renderModal();
  toast('تمت إزالة الحساب من هذا الجهاز فقط.');
  return true;
}
function userStorageKey(uid = state.authUser?.uid) {
  return uid ? `${USER_DATA_KEY}:${uid}` : '';
}
function isSignedMediaUrl(value) {
  return typeof value === 'string' && value.toLowerCase().includes('/storage/v1/object/sign/');
}
function withoutTemporaryMediaUrls(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return message;
  const {
    mediaURL,
    mediaUrl,
    downloadURL,
    downloadUrl,
    mediaDownloadUrl,
    ...safeMessage
  } = message;
  return safeMessage;
}
function sanitizeChatHistory(history) {
  const safeHistory = {};
  if (!history || typeof history !== 'object' || Array.isArray(history)) return safeHistory;
  for (const [key, messages] of Object.entries(history)) {
    if (!/^(chat|group):/.test(key) || !Array.isArray(messages)) continue;
    safeHistory[key] = messages
      .filter(message => message && typeof message === 'object' && !Array.isArray(message))
      .slice(-300)
      .map(withoutTemporaryMediaUrls);
  }
  return safeHistory;
}
let remoteUserDataSaveTimer = null;
let remoteUserDataSaveQueue = Promise.resolve();
let pendingRemoteUserData = null;
function captureUserData() {
  return {
    savedAt: new Date().toISOString(),
    liked: [...state.liked], following: [...state.following], followed: [...state.followed], likedComments: [...state.likedComments],
    userPosts: state.userPosts.map(post => {
      if (!post || typeof post !== 'object') return post;
      const hasTemporaryUrl = [post.mediaUrl, post.mediaURL, post.mediaDownloadUrl].some(isSignedMediaUrl);
      return post.mediaId || hasTemporaryUrl ? { ...post, mediaUrl: '', mediaURL: '', mediaDownloadUrl: '' } : post;
    }), customGroups: state.customGroups, favoriteItems: state.favoriteItems,
    library: state.library, reviews: state.reviews, savedPosts: [...state.savedPosts],
    savedReels: [...state.savedReels], hiddenPosts: [...state.hiddenPosts],
    registeredEvents: [...state.registeredEvents], invitedMembers: [...state.invitedMembers], mutedUsers: [...state.mutedUsers],
    profileBio: state.profileBio,
    profileCover: (state.profileCoverMediaId || isSignedMediaUrl(state.profileCover)) ? '' : state.profileCover,
    appSettings: state.appSettings,
    chatMuted: [...state.chatMuted], chatBlocked: [...state.chatBlocked], chatBackground: state.chatBackground,
    chatHistory: sanitizeChatHistory(state.chatHistory), comments: state.comments, reactionByPost: state.reactionByPost,
    language: state.language,
    userCollections: Object.fromEntries(Object.entries(userOwnedCollections).map(([name, items]) => [name, items]))
  };
}
function queueRemoteUserDataSave(uid, data) {
  const user = state.authUser;
  const sessionId = state.authSessionId;
  if (!uid || !user || user.uid !== uid || !state.userDataSyncReady || !sessionId) return;
  pendingRemoteUserData = { uid, sessionId, data };
  clearTimeout(remoteUserDataSaveTimer);
  remoteUserDataSaveTimer = setTimeout(() => {
    const pending = pendingRemoteUserData;
    pendingRemoteUserData = null;
    if (!pending) return;
    remoteUserDataSaveQueue = remoteUserDataSaveQueue
      .catch(() => {})
      .then(async () => {
        if (state.authUser?.uid !== pending.uid || state.authSessionId !== pending.sessionId || !state.userDataSyncReady) return;
        await callAppApi('saveUserPreferences', { expectedUid: pending.uid, data: pending.data });
      })
      .catch(error => console.warn('Supabase account-data sync failed; local data is retained.', error?.code || error?.message));
  }, 650);
}
function persistUserData() {
  const uid = state.authUser?.uid || '';
  const data = captureUserData();
  const key = userStorageKey(uid);
  if (key && typeof localStorage !== 'undefined') {
    try { localStorage.setItem(key, JSON.stringify(data)); }
    catch { /* Storage may be disabled or full; keep the current session usable. */ }
  }
  queueRemoteUserDataSave(uid, data);
}
function readUserData(uid) {
  const key = userStorageKey(uid);
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const data = JSON.parse(localStorage.getItem(key) || 'null');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch { return null; }
}
function applyUserData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  for (const name of ['liked','following','followed','likedComments','savedPosts','savedReels','hiddenPosts','registeredEvents','invitedMembers','mutedUsers']) {
    if (Array.isArray(data[name])) state[name] = new Set(data[name]);
  }
  for (const name of ['userPosts','customGroups','favoriteItems','reviews']) {
    if (Array.isArray(data[name])) state[name] = data[name];
  }
  if (data.library && typeof data.library === 'object') state.library = {
    anime: Array.isArray(data.library.anime) ? data.library.anime : [],
    manga: Array.isArray(data.library.manga) ? data.library.manga : []
  };
  if (typeof data.profileBio === 'string') state.profileBio = data.profileBio;
  if (typeof data.profileCover === 'string' && !isSignedMediaUrl(data.profileCover)) state.profileCover = data.profileCover;
  if (data.appSettings && typeof data.appSettings === 'object') state.appSettings = { ...state.appSettings, ...data.appSettings };
  if (Array.isArray(data.chatMuted)) state.chatMuted = new Set(data.chatMuted);
  if (Array.isArray(data.chatBlocked)) state.chatBlocked = new Set(data.chatBlocked);
  if (typeof data.chatBackground === 'string') state.chatBackground = data.chatBackground;
  if (data.chatHistory && typeof data.chatHistory === 'object') state.chatHistory = sanitizeChatHistory(data.chatHistory);
  if (data.comments && typeof data.comments === 'object') state.comments = data.comments;
  if (data.reactionByPost && typeof data.reactionByPost === 'object') state.reactionByPost = data.reactionByPost;
  if (typeof data.language === 'string') state.language = data.language;
  if (data.userCollections && typeof data.userCollections === 'object') {
    for (const [name, items] of Object.entries(userOwnedCollections)) {
      const storedItems = data.userCollections[name];
      if (Array.isArray(storedItems)) replaceUserCollection(items, storedItems.filter(item => !isDemoCollectionItem(item, name)));
    }
  }
}
function restoreUserData(uid) {
  applyUserData(readUserData(uid));
  saveAuthThemePreference(state.appSettings.lightMode);
}
async function refreshLocalPostMedia(uid) {
  const posts = state.userPosts.filter(post => typeof post?.mediaId === 'string' && post.mediaId);
  const mediaIds = [...new Set(posts.map(post => post.mediaId))];
  if (!mediaIds.length) return;
  const [urls, downloadUrls] = await Promise.all([
    resolveMediaUrls(mediaIds).catch(() => ({})),
    resolveMediaUrls(mediaIds, { download: true }).catch(() => ({}))
  ]);
  if (state.authUser?.uid !== uid) return;
  for (const post of posts) {
    post.mediaUrl = urls[post.mediaId] || '';
    post.mediaDownloadUrl = downloadUrls[post.mediaId] || '';
  }
  render(false);
}
function resetUserData() {
  stopChatMessageSubscription();
  clearAdminAccessDirectory();
  clearFollowList();
  resetUserCollections();
  resetComposerState();
  state.liked = new Set();
  state.following = new Set();
  state.followed = new Set();
  state.userPosts = [];
  state.cloudPosts = [];
  state.cloudPostsLoaded = false;
  state.cloudPostsLoading = false;
  state.remoteCatalog = emptyPublicCatalog();
  state.remoteCatalogLoaded = false;
  state.remoteCatalogLoading = false;
  state.appConfig = { announcement: '', announcementUrl: '' };
  state.appConfigLoaded = false;
  state.appConfigLoading = false;
  state.cloudCommentsLoaded = new Set();
  state.cloudCommentsLoading = new Set();
  state.followedUids = new Set();
  state.customGroups = [];
  state.favoriteItems = [];
  state.library = { anime: [], manga: [] };
  state.reviews = [];
  state.savedPosts = new Set();
  state.savedReels = new Set();
  state.currentReelId = '';
  state.likedComments = new Set();
  state.hiddenPosts = new Set();
  state.registeredEvents = new Set();
  state.invitedMembers = new Set();
  state.mutedUsers = new Set();
  state.purchasedItems = new Set();
  state.coins = 0;
  state.walletStatus = 'idle';
  state.walletError = '';
  state.pendingGroupCreation = null;
  state.groupCreateBusy = false;
  state.profileBio = '';
  state.profileAvatar = '';
  state.profileAvatarMediaId = '';
  state.profileCover = '';
  state.profileCoverMediaId = '';
  state.followCounts = {};
  state.followCountsRequests = {};
  state.followCountsLoading = new Set();
  disposeProfileAvatarDraft();
  disposeProfileCoverDraft();
  state.profileCoverBusy = false;
  state.profileAvatarDrag = null;
  state.profileCoverDrag = null;
  state.appSettings = { notifications: false, privateProfile: false, compactMotion: false, lightMode: readAuthThemePreference() };
  state.language = 'English';
  state.chatMuted = new Set();
  state.chatBlocked = new Set();
  state.chatBackground = 'pattern';
  state.chatHistory = {};
  state.currentChat = null;
  state.currentMessages = [];
  state.currentGroupData = null;
  state.currentGroupMessages = [];
  state.chatDataLoaded = false;
  state.chatDataLoading = false;
  state.chatDataError = '';
  state.chatDataRequest += 1;
  state.chatMessagesLoading = false;
  state.chatMessagesError = '';
  state.chatMessageRequest += 1;
  state.chatGroupMembersLoading = false;
  state.chatGroupMembersError = '';
  state.chatGroupMembersGroupId = '';
  state.chatGroupMembersRequest += 1;
  state.memberSearchResults = [];
  state.memberSearchLoading = false;
  state.memberSearchError = '';
  state.memberSearchRequest += 1;
  clearTimeout(memberSearchTimer);
  memberSearchTimer = null;
  state.comments = {};
  state.reactionByPost = {};
  state.notifications = [];
  state.notificationsLoading = false;
  state.notificationsError = '';
}

const iconPaths = {
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M10 21h4"/>',
  search: '<circle cx="10.8" cy="10.8" r="7.2"/><path d="m16.2 16.2 5 5"/>',
  moon: '<path d="M20.6 14.4A8.5 8.5 0 0 1 9.6 3.3 8.7 8.7 0 1 0 20.6 14.4Z"/><path d="M16.8 3.7v3.2M15.2 5.3h3.2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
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
  const classes = className ? `icon ${className}` : 'icon';
  return `<svg class="${classes}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.star}</svg>`;
}
function esc(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function avatar(src, alt = '', className = 'avatar') {
  if (!src) return `<span class="${className} avatar-placeholder" ${alt ? `role="img" aria-label="${esc(alt)}"` : 'aria-hidden="true"'}>${icon('user')}</span>`;
  return `<img class="${className}" src="${ASSET(src)}" alt="${esc(alt)}" loading="lazy">`;
}
function currentAccountName() {
  return state.authUser?.displayName || state.authUser?.email?.split('@')[0] || 'عضو انميسا';
}
function currentAccountAvatar() {
  return state.profileAvatar || state.authUser?.photoURL || '';
}
const PROFILE_AVATAR_MAX_BYTES = 10 * 1024 * 1024;
const PROFILE_AVATAR_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const PROFILE_COVER_MAX_BYTES = 10 * 1024 * 1024;
function disposeProfileAvatarDraft() {
  const objectUrl = state.profileAvatarDraft?.objectUrl || '';
  if (objectUrl.startsWith('blob:')) URL.revokeObjectURL(objectUrl);
  state.profileAvatarDraft = null;
  state.profileAvatarDrag = null;
}
function disposeProfileCoverDraft() {
  const objectUrl = state.profileCoverDraft?.objectUrl || '';
  if (objectUrl.startsWith('blob:')) URL.revokeObjectURL(objectUrl);
  state.profileCoverDraft = null;
  state.profileCoverDrag = null;
}
function beginEditProfile() {
  disposeProfileAvatarDraft();
  disposeProfileCoverDraft();
  state.profileAvatarDraft = {
    file: null,
    objectUrl: currentAccountAvatar(),
    image: null,
    zoom: 1,
    x: 0.5,
    y: 0.5,
    error: false
  };
  state.profileCoverDraft = {
    file: null,
    objectUrl: state.profileCover || '',
    image: null,
    zoom: 1,
    x: 0.5,
    y: 0.5,
    remove: false
  };
  setModal('edit-profile');
}
function profileAvatarImageMetrics() {
  const editor = document.getElementById('profile-avatar-preview');
  const draft = state.profileAvatarDraft;
  if (!editor || !draft?.file || !draft.image?.naturalWidth || !draft.image?.naturalHeight) return null;
  const width = editor.clientWidth;
  const height = editor.clientHeight;
  if (!width || !height) return null;
  const scale = Math.max(width / draft.image.naturalWidth, height / draft.image.naturalHeight) * draft.zoom;
  const imageWidth = draft.image.naturalWidth * scale;
  const imageHeight = draft.image.naturalHeight * scale;
  return {
    width,
    height,
    imageWidth,
    imageHeight,
    overflowX: Math.max(0, imageWidth - width),
    overflowY: Math.max(0, imageHeight - height)
  };
}
function updateProfileAvatarPreview() {
  const draft = state.profileAvatarDraft;
  const image = document.getElementById('profile-avatar-preview-image');
  const metrics = profileAvatarImageMetrics();
  if (!draft?.file || !image || !metrics) return;
  image.classList.add('profile-avatar-crop-image');
  image.style.width = `${metrics.imageWidth}px`;
  image.style.height = `${metrics.imageHeight}px`;
  image.style.left = `${-metrics.overflowX * draft.x}px`;
  image.style.top = `${-metrics.overflowY * draft.y}px`;
}
function profileCoverImageMetrics() {
  const editor = document.getElementById('profile-cover-preview');
  const draft = state.profileCoverDraft;
  if (!editor || !draft?.file || !draft.image?.naturalWidth || !draft.image?.naturalHeight) return null;
  const width = editor.clientWidth;
  const height = editor.clientHeight;
  if (!width || !height) return null;
  const scale = Math.max(width / draft.image.naturalWidth, height / draft.image.naturalHeight) * draft.zoom;
  const imageWidth = draft.image.naturalWidth * scale;
  const imageHeight = draft.image.naturalHeight * scale;
  return {
    width,
    height,
    imageWidth,
    imageHeight,
    overflowX: Math.max(0, imageWidth - width),
    overflowY: Math.max(0, imageHeight - height)
  };
}
function updateProfileCoverPreview() {
  const draft = state.profileCoverDraft;
  const image = document.getElementById('profile-cover-preview-image');
  const metrics = profileCoverImageMetrics();
  if (!draft?.file || !image || !metrics) return;
  image.classList.add('profile-cover-crop-image');
  image.style.width = `${metrics.imageWidth}px`;
  image.style.height = `${metrics.imageHeight}px`;
  image.style.left = `${-metrics.overflowX * draft.x}px`;
  image.style.top = `${-metrics.overflowY * draft.y}px`;
}
function profileFollowCount(uid, field) {
  const targetUid = String(uid || '').trim();
  if (!targetUid) return '—';
  const counts = state.followCounts[targetUid];
  if (!counts) return '…';
  if (counts.error) return '—';
  const value = counts[field];
  return Number.isInteger(value) && value >= 0 ? String(value) : '—';
}
async function createProfileAvatarBlob(draft) {
  const image = draft?.image;
  if (!draft?.file || !image?.naturalWidth || !image?.naturalHeight) {
    throw new Error('تعذر تجهيز الصورة الشخصية؛ اختر صورة أخرى وحاول مجددًا.');
  }
  const zoom = Math.min(3, Math.max(1, Number(draft.zoom) || 1));
  const sourceSide = Math.min(image.naturalWidth, image.naturalHeight) / zoom;
  const sourceX = Math.max(0, image.naturalWidth - sourceSide) * Math.min(1, Math.max(0, draft.x));
  const sourceY = Math.max(0, image.naturalHeight - sourceSide) * Math.min(1, Math.max(0, draft.y));
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 640;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('تعذر معالجة الصورة على هذا الجهاز.');
  context.drawImage(image, sourceX, sourceY, sourceSide, sourceSide, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('تعذر إنشاء الصورة الشخصية.')), 'image/png');
  });
}
async function createProfileCoverBlob(draft) {
  const image = draft?.image;
  if (!draft?.file || !image?.naturalWidth || !image?.naturalHeight) {
    throw new Error('تعذر تجهيز صورة الغلاف؛ اختر صورة أخرى وحاول مجددًا.');
  }
  const aspect = 1.73;
  let sourceWidth = image.naturalWidth;
  let sourceHeight = image.naturalHeight;
  if (sourceWidth / sourceHeight > aspect) sourceWidth = sourceHeight * aspect;
  else sourceHeight = sourceWidth / aspect;
  sourceWidth /= Math.max(1, Number(draft.zoom) || 1);
  sourceHeight /= Math.max(1, Number(draft.zoom) || 1);
  const sourceX = Math.max(0, image.naturalWidth - sourceWidth) * Math.min(1, Math.max(0, draft.x));
  const sourceY = Math.max(0, image.naturalHeight - sourceHeight) * Math.min(1, Math.max(0, draft.y));
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = Math.round(canvas.width / aspect);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('تعذر معالجة الصورة على هذا الجهاز.');
  context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('تعذر إنشاء صورة الغلاف.')), 'image/jpeg', 0.9);
  });
}
function selectComposerMediaFile(file) {
  if (!file || !state.composer) return;
  const contentType = String(file.type || '').split(';', 1)[0].trim().toLowerCase();
  const isImage = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(contentType);
  const isVideo = ['video/mp4', 'video/webm'].includes(contentType);
  const maxBytes = isVideo ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
  if (!isImage && !isVideo) return toast('نوع الملف غير مدعوم؛ استخدم صورة أو فيديو MP4/WebM.');
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > maxBytes) {
    return toast(`حجم الملف يتجاوز الحد المسموح (${isVideo ? '50' : '10'} ميغابايت).`);
  }
  const previousUrl = state.composer.mediaPreviewUrl || '';
  if (previousUrl.startsWith('blob:')) URL.revokeObjectURL(previousUrl);
  state.composer.mediaFile = file;
  state.composer.mediaPreviewUrl = URL.createObjectURL(file);
  state.composer.mediaKind = isVideo ? 'video' : 'image';
  renderModal();
}

function selectProfileAvatarFile(file) {
  if (!file || state.profileCoverBusy || state.modal?.type !== 'edit-profile') return;
  const contentType = String(file.type || '').split(';', 1)[0].trim().toLowerCase();
  if (!PROFILE_AVATAR_IMAGE_TYPES.has(contentType)) return toast('اختر صورة بصيغة JPG أو PNG أو WebP أو GIF أو AVIF.');
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size >= PROFILE_AVATAR_MAX_BYTES) {
    return toast('يجب أن يكون حجم الصورة الشخصية أقل من 10 ميغابايت.');
  }
  const draft = state.profileAvatarDraft;
  const editor = document.getElementById('profile-avatar-preview');
  if (!draft || !editor) return;
  if (draft.objectUrl.startsWith('blob:')) URL.revokeObjectURL(draft.objectUrl);
  const objectUrl = URL.createObjectURL(file);
  state.profileAvatarDrag = null;
  Object.assign(draft, { file, objectUrl, image: null, zoom: 1, x: 0.5, y: 0.5, error: false });
  editor.classList.add('has-image', 'is-adjustable');
  editor.querySelector('.profile-avatar-preview-empty')?.remove();
  editor.querySelector('.profile-avatar-crop-hint')?.removeAttribute('hidden');
  let previewImage = document.getElementById('profile-avatar-preview-image');
  if (!previewImage) {
    previewImage = document.createElement('img');
    previewImage.id = 'profile-avatar-preview-image';
    previewImage.alt = 'معاينة الصورة الشخصية داخل إطار دائري';
    previewImage.draggable = false;
    editor.prepend(previewImage);
  }
  previewImage.src = objectUrl;
  previewImage.className = 'profile-avatar-crop-image';
  previewImage.style.width = '';
  previewImage.style.height = '';
  previewImage.style.left = '';
  previewImage.style.top = '';
  const zoomControl = document.getElementById('profile-avatar-zoom');
  if (zoomControl) { zoomControl.disabled = false; zoomControl.value = '1'; }
  const status = document.getElementById('profile-avatar-status');
  if (status) status.textContent = 'اسحب الصورة داخل الإطار الدائري لتحريك القص، واستخدم شريط التقريب لضبطه.';
  const image = new Image();
  image.onload = () => {
    if (state.profileAvatarDraft !== draft || draft.objectUrl !== objectUrl) return;
    draft.image = image;
    updateProfileAvatarPreview();
  };
  image.onerror = () => {
    if (state.profileAvatarDraft !== draft || draft.objectUrl !== objectUrl) return;
    draft.error = true;
    const message = document.getElementById('profile-avatar-status');
    if (message) message.textContent = 'تعذر فتح هذه الصورة؛ جرّب صيغة صورة أخرى.';
    toast('تعذر فتح الصورة المحددة؛ جرّب صورة أخرى.');
  };
  image.src = objectUrl;
}
function selectProfileCoverFile(file) {
  if (!file || state.profileCoverBusy || state.modal?.type !== 'edit-profile') return;
  if (!file.type.startsWith('image/')) return toast('اختر ملف صورة صالحًا.');
  if (file.size >= PROFILE_COVER_MAX_BYTES) return toast('يجب أن يكون حجم صورة الغلاف أقل من 10 ميغابايت.');
  const draft = state.profileCoverDraft;
  if (!draft) return;
  if (draft.objectUrl.startsWith('blob:')) URL.revokeObjectURL(draft.objectUrl);
  const objectUrl = URL.createObjectURL(file);
  Object.assign(draft, { file, objectUrl, image: null, zoom: 1, x: 0.5, y: 0.5, error: false, remove: false });
  const editor = document.getElementById('profile-cover-preview');
  if (!editor) return;
  editor.classList.add('has-image', 'is-adjustable');
  editor.querySelector('.profile-cover-preview-empty')?.remove();
  editor.querySelector('.profile-cover-crop-hint')?.removeAttribute('hidden');
  let previewImage = document.getElementById('profile-cover-preview-image');
  if (!previewImage) {
    previewImage = document.createElement('img');
    previewImage.id = 'profile-cover-preview-image';
    previewImage.alt = 'معاينة غلاف الملف الشخصي';
    previewImage.draggable = false;
    editor.prepend(previewImage);
  }
  previewImage.src = objectUrl;
  previewImage.className = 'profile-cover-crop-image';
  previewImage.style.width = '';
  previewImage.style.height = '';
  previewImage.style.left = '';
  previewImage.style.top = '';
  const zoomControl = document.getElementById('profile-cover-zoom');
  if (zoomControl) { zoomControl.disabled = false; zoomControl.value = '1'; }
  const status = document.getElementById('profile-cover-status');
  if (status) status.textContent = 'اسحب الصورة داخل الإطار لتحريك القص، واستخدم شريط التقريب لضبطه.';
  const image = new Image();
  image.onload = () => {
    if (state.profileCoverDraft !== draft || draft.objectUrl !== objectUrl) return;
    draft.image = image;
    updateProfileCoverPreview();
  };
  image.onerror = () => {
    if (state.profileCoverDraft !== draft || draft.objectUrl !== objectUrl) return;
    draft.error = true;
    const message = document.getElementById('profile-cover-status');
    if (message) message.textContent = 'تعذر فتح هذه الصورة؛ جرّب صيغة صورة أخرى.';
    toast('تعذر فتح الصورة المحددة؛ جرّب صورة أخرى.');
  };
  image.src = objectUrl;
}
function canAccessAdminPanel() {
  if (!state.authUser || !state.roleReady) return false;
  if (['moderator', 'admin'].includes(state.userRole)) return true;
  return state.userRole === 'owner'
    && state.authUser.email?.trim().toLowerCase() === OWNER_ACCOUNT_EMAIL
    && state.authUser.emailVerified === true;
}
function canRequestOwnerAdminAccess() {
  return Boolean(state.authUser
    && state.authUser.disabled !== true
    && state.authUser.email?.trim().toLowerCase() === OWNER_ACCOUNT_EMAIL
    && state.authUser.emailVerified === true);
}
function openAdminPanelPage() {
  if (state.page !== 'admin') state.returnPage = state.page;
  state.page = 'admin';
  state.modal = null;
  render(true);
}
async function requestOwnerAdminAccess() {
  if (!canRequestOwnerAdminAccess() || state.ownerClaimLoading) return;
  const sessionId = state.authSessionId;
  state.ownerClaimLoading = true;
  state.ownerClaimNotice = '';
  render(false);
  try {
    const claim = await callAppApi('claimProjectOwner');
    if (state.authSessionId !== sessionId || !canRequestOwnerAdminAccess()) return;
    if (claim?.role !== 'owner' || !claim?.uid) throw new Error('تعذر تأكيد صلاحية المالك في Supabase.');
    const authUserId = state.authUser.authUid || state.authUser.id;
    roleBootstrapByUid.set(sessionId, Promise.resolve('owner'));
    state.authUser = setCurrentUserProfile({
      uid: String(claim.uid), authUserId, email: state.authUser.email,
      displayName: state.authUser.displayName || '', photoURL: state.authUser.photoURL || '',
      role: 'owner', disabled: false
    });
    state.userRole = 'owner';
    state.roleReady = true;
    state.ownerClaimNotice = '';
    state.ownerClaimLoading = false;
    openAdminPanelPage();
    toast('تم تفعيل صلاحية لوحة الإدارة عبر Supabase.');
  } catch (error) {
    if (state.authSessionId !== sessionId) return;
    state.ownerClaimNotice = authErrorMessage(error);
    state.ownerClaimLoading = false;
    toast(authErrorMessage(error));
    render(false);
  }
}
function canViewAdminAccessDirectory() {
  return canAccessAdminPanel() && ['admin', 'owner'].includes(state.userRole);
}
function clearAdminAccessDirectory() {
  state.adminAccessPeopleRequest += 1;
  state.adminAccessPeople = null;
  state.adminAccessPeopleLoading = false;
  state.adminAccessPeopleError = '';
  state.adminAccessPeopleUid = '';
}
function clearFollowList() {
  state.followListRequest += 1;
  state.followListUid = '';
  state.followListKind = 'followers';
  state.followListPeople = null;
  state.followListLoading = false;
  state.followListError = '';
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
function compactEmptyState(text, className = '') {
  return `<div class="home-empty-state ${className}" role="status">${icon('calendarClock')}<span>${esc(text)}</span></div>`;
}
function groupArtwork(group, activity = false) {
  const image = group?.homeImg || group?.imageUrl || group?.img || '';
  return image
    ? `<img src="${ASSET(image)}" alt="${esc(group?.name || '')}" loading="lazy">`
    : `<span class="group-art-placeholder ${activity ? 'activity-art-placeholder' : ''}" aria-hidden="true">${icon('users')}</span>`;
}

// Static demo records have been removed. Public catalog and community records are read from Supabase.
const stories = [];
const groups = [];
const chats = [];
const chatGroups = [];
const groupMembers = [];
const userOwnedCollections = { groups, chats, chatGroups, groupMembers };
const defaultUserCollections = Object.fromEntries(Object.keys(userOwnedCollections).map(name => [name, []]));
function replaceUserCollection(target, items) {
  if (!Array.isArray(items)) return;
  target.splice(0, target.length, ...JSON.parse(JSON.stringify(items)));
}
function resetUserCollections() {
  for (const [name, items] of Object.entries(userOwnedCollections)) replaceUserCollection(items, defaultUserCollections[name]);
}
const members = [];
let chatRealtimeUnsubscribe = null;
let chatRealtimeConversationId = '';
let chatRealtimeRefreshTimer = null;
let memberSearchTimer = null;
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
  { name: 'العروض', icon: 'spark', color: '#ed0873' },
  { name: 'القصص', icon: 'reel', color: '#7b5bd5' },
  { name: 'طاقم العمل', icon: 'work', color: '#bf7b39' },
  { name: 'الفيديوهات', icon: 'video', color: '#eb0873' }
];

function renderNav() {
  const nav = document.getElementById('app-nav');
  const accountAvatar = currentAccountAvatar();
  const hidden = ['profile-detail', 'public-profile', 'follow-list', 'rules', 'chatroom', 'grouproom', 'group-members', 'auth', 'auth-loading', 'section', 'admin'].includes(state.page);
  nav.classList.toggle('hidden', hidden || !state.authUser);
  const adminControl = document.getElementById('global-admin-control');
  if (adminControl) {
    const visible = canAccessAdminPanel() && ['home', 'community', 'chats', 'reels', 'more'].includes(state.page);
    adminControl.classList.toggle('hidden', !visible);
    adminControl.setAttribute('aria-hidden', String(!visible));
    adminControl.tabIndex = visible ? 0 : -1;
  }
  const active = state.page === 'community' ? 'community' : state.page === 'chats' || state.page === 'chatroom' || state.page === 'grouproom' || state.page === 'group-members' ? 'chats' : state.page === 'reels' ? 'reels' : state.page === 'more' || state.page === 'profile-detail' ? 'more' : 'home';
  const items = [
    { id: 'home', label: 'الرئيسية', icon: 'home' },
    { id: 'community', label: 'المجتمع', icon: 'users' },
    { id: 'chats', label: 'الدردشات', icon: 'chat' },
    { id: 'reels', label: 'ريلز', icon: 'reel' },
    { id: 'more', label: 'حسابي', image: true }
  ];
  nav.innerHTML = items.map(item => `<button class="nav-item ${active === item.id ? 'active' : ''}" data-action="navigate" data-page="${item.id}" aria-label="${item.label}" aria-current="${active === item.id ? 'page' : 'false'}"><span class="nav-icon-wrap ${item.image ? 'nav-profile-wrap' : ''}">${item.image ? accountAvatar ? `<img class="nav-profile-img" src="${ASSET(accountAvatar)}" alt="">` : `<span class="nav-profile-placeholder" aria-hidden="true">${icon('user')}</span>` : icon(item.icon)}</span><span class="nav-label">${item.label}</span></button>`).join('');
}

function homePage() {
  const managedStories = getCatalogItems('story');
  const storyHTML = managedStories.slice(0, 12).map(item => `<button type="button" class="story" data-action="item-detail" data-type="story" data-id="${esc(item.id)}" aria-label="عرض قصة ${esc(item.title)}">${avatar(item.img, item.title, 'story-photo')}<span class="story-name">${esc(item.title)}</span></button>`).join('');
  const managedGroups = getManagedGroups();
  const homeGroups = managedGroups.slice(0, 3);
  const groupHTML = homeGroups.length
    ? homeGroups.map((group, index) => {
      const groupName = group.name || group.title || 'مجموعة انميسا';
      const memberCount = group.memberCount ?? group.count ?? group.members;
      return `<button type="button" class="activity-card" data-action="open-group" data-index="${index}" data-group-id="${esc(group.id || group.name || group.title)}" aria-label="فتح مجموعة ${esc(groupName)}"><span class="activity-card-art">${groupArtwork(group, true)}</span>${memberCount !== undefined && memberCount !== null && memberCount !== '' ? `<span class="activity-card-count">${icon('users')}<b>${esc(memberCount)}</b></span>` : ''}<span class="activity-card-copy"><strong>${esc(groupName)}</strong></span></button>`;
    }).join('')
    : compactEmptyState('لا توجد مجموعات منشورة بعد.');
  const animeItems = getCatalogItems('anime');
  const renderPoster = poster => {
    const rating = poster.rating !== undefined && poster.rating !== null && poster.rating !== ''
      ? `<span class="rating">${esc(poster.rating)} ⭐</span>`
      : '';
    return `<button type="button" class="poster-card" data-action="item-detail" data-type="anime" data-id="${esc(poster.id || poster.title)}" aria-label="عرض ${esc(poster.title)}"><div class="poster-image">${poster.img ? `<img src="${ASSET(poster.img)}" alt="${esc(poster.title)}" loading="lazy">` : `<span class="poster-placeholder">${icon('stack')}</span>`}${rating}</div><div class="poster-title">${esc(poster.title)}</div><div class="poster-meta"><b>${esc(poster.type || 'أنمي')}</b>${poster.year ? ` · ${esc(poster.year)}` : ''}</div></button>`;
  };
  const seasonPosters = animeItems.slice(0, 3);
  const seasonHTML = seasonPosters.length ? seasonPosters.map(renderPoster).join('') : compactEmptyState('لا توجد أعمال منشورة بعد.');
  const managedSeasonShelf = renderManagedSeasonShelf();
  const remoteFilter = state.homeAnimeFilter === 'قادم' ? 'upcoming' : state.homeAnimeFilter === 'مستمر' ? 'ongoing' : '';
  const animeList = remoteFilter ? animeItems.filter(item => item.airingStatus === remoteFilter) : animeItems;
  const bestHTML = animeList.length ? animeList.map(renderPoster).join('') : compactEmptyState('لا توجد أعمال مطابقة لهذا التصنيف.');
  const characterItems = getCatalogItems('character');
  const charactersHTML = characterItems.length
    ? characterItems.map((character, index) => `<button type="button" class="character-card" data-action="item-detail" data-type="character" data-id="${esc(character.id || index)}" aria-label="عرض ${esc(character.title || character.name)}"><div class="character-photo">${character.img ? `<img src="${ASSET(character.img)}" alt="${esc(character.title || character.name)}" loading="lazy">` : icon('user')}</div><div class="character-name">${esc(character.title || character.name)}</div></button>`).join('')
    : compactEmptyState('لا توجد شخصيات منشورة بعد.');
  const latestNews = state.remoteCatalog.news[0];
  const latestNewsImage = latestNews?.imageUrl || latestNews?.image || latestNews?.img || '';
  const featuredNewsMarkup = latestNews
    ? `<button type="button" class="featured-news" data-action="item-detail" data-type="article" data-id="${esc(latestNews.id)}" aria-label="فتح الخبر ${esc(latestNews.title)}">${latestNewsImage ? `<img src="${ASSET(latestNewsImage)}" alt="" loading="lazy">` : `<span class="featured-news-placeholder">${icon('review')}</span>`}<span class="featured-news-copy">${latestNews.category ? `<small>${esc(latestNews.category)}</small>` : ''}<strong>${esc(latestNews.title)}</strong></span></button>`
    : compactEmptyState('لا توجد أخبار منشورة بعد.');
  const latestEvent = getManagedEvents()[0];
  const eventMarkup = latestEvent
    ? `<button type="button" class="event-card" data-action="open-event" aria-label="فتح الفعالية ${esc(latestEvent.title)}">${latestEvent.image ? `<img src="${ASSET(latestEvent.image)}" alt="" loading="lazy">` : `<span class="event-card-placeholder">${icon('calendarClock')}</span>`}<span class="event-card-copy"><strong>${esc(latestEvent.title)}</strong></span></button>`
    : compactEmptyState('لا توجد فعاليات نشطة بعد.');
  const articleItems = getCatalogItems('article').slice(0, 3);
  const articleHTML = articleItems.length
    ? articleItems.map(article => `<button type="button" class="article-card" data-action="open-article" data-id="${esc(article.id)}" aria-label="فتح المقال ${esc(article.title)}"><div class="article-image">${article.img ? `<img src="${ASSET(article.img)}" alt="" loading="lazy">` : icon('review')}</div><div class="article-title">${esc(article.title)}</div><div class="article-meta">${esc(article.category || article.date || '')}</div></button>`).join('')
    : compactEmptyState('لا توجد مقالات منشورة بعد.');
  const featuredBanner = state.remoteCatalog.home_banners[0] || state.remoteCatalog.promotions[0];
  const featuredBannerCollection = state.remoteCatalog.home_banners[0] ? 'home_banners' : 'promotions';
  const featuredBannerImage = featuredBanner?.imageUrl || featuredBanner?.image || featuredBanner?.img || '';
  const heroMarkup = featuredBanner
    ? `<button type="button" class="hero-banner managed-hero" data-action="item-detail" data-type="promotion" data-id="${esc(`${featuredBannerCollection}:${featuredBanner.id}`)}" aria-label="عرض ${esc(featuredBanner.title)}">${featuredBannerImage ? `<img src="${ASSET(featuredBannerImage)}" alt="" fetchpriority="high">` : `<span class="hero-banner-placeholder">${icon('spark')}</span>`}<span class="managed-hero-copy"><strong>${esc(featuredBanner.title)}</strong>${featuredBanner.description ? `<small>${esc(featuredBanner.description)}</small>` : ''}</span><span class="hero-pagination" aria-hidden="true"><i class="active"></i></span></button>`
    : `<div class="hero-banner hero-banner-empty" role="status">${icon('spark')}<span>لا يوجد محتوى مميز بعد.</span></div>`;
  const promotions = getCatalogItems('promotion').slice(0, 4);
  const promotionHTML = promotions.length
    ? promotions.map(item => `<button type="button" class="promotion-card" data-action="item-detail" data-type="promotion" data-id="${esc(item.id)}" aria-label="عرض ${esc(item.title)}">${item.img ? `<img src="${ASSET(item.img)}" alt="" loading="lazy">` : `<span class="promotion-placeholder">${icon('spark')}</span>`}<span class="promotion-copy"><strong>${esc(item.title)}</strong>${item.description || item.subtitle ? `<small>${esc(item.description || item.subtitle)}</small>` : ''}</span></button>`).join('')
    : compactEmptyState('لا توجد عروض ترويجية منشورة بعد.');
  const announcementMarkup = state.appConfig.announcement
    ? state.appConfig.announcementUrl
      ? `<button type="button" class="app-announcement" data-action="open-managed-link" data-url="${esc(state.appConfig.announcementUrl)}">${icon('spark')}<span>${esc(state.appConfig.announcement)}</span>${icon('chevron')}</button>`
      : `<aside class="app-announcement" role="status">${icon('spark')}<span>${esc(state.appConfig.announcement)}</span></aside>`
    : '';
  const homeSection = (className, title, heading, content) => `<section class="home-section ${className}" aria-label="${esc(title)}">${heading}${content}</section>`;
  const homeHeading = (title, target) => `<div class="section-heading"><h2>${title}</h2><button type="button" class="more-link" data-action="more-item" data-title="${esc(target)}">المزيد</button></div>`;

  return `<div class="home-page">
    <header class="home-top">
      <button type="button" class="icon-btn" data-action="notifications" aria-label="الإشعارات">${icon('bell')}</button>
      <button type="button" class="search-box" data-action="search" aria-label="بحث في التطبيق"><span>بحث</span>${icon('search')}</button>
      <button type="button" class="icon-btn theme-btn" data-action="toggle-theme" aria-label="تغيير المظهر">${icon('moon')}</button>
    </header>
    ${heroMarkup}
    ${announcementMarkup}
    <div class="story-row" role="region" aria-label="القصص">${storyHTML || compactEmptyState('لا توجد قصص بعد.')}</div>
    ${homeSection('home-section-groups', 'أحدث نشاط للمجموعات', header('أحدث نشاط للمجموعات'), `<div class="activity-row">${groupHTML}</div>`)}
    ${homeSection('home-section-news', 'أخبار مميزة', header('أخبار مميزة'), `<div class="home-featured-content">${featuredNewsMarkup}</div>`)}
    ${homeSection('home-section-events', 'أحدث الفعاليات النشطة', header('أحدث الفعاليات النشطة'), `<div class="home-event-content">${eventMarkup}</div>`)}
    <section class="home-section home-section-latest-anime" aria-label="أحدث الأنميات">
      ${homeHeading('أحدث الأنميات', 'الأنمي')}
      <div class="horizontal-scroll">${seasonHTML}</div>
      ${managedSeasonShelf}
    </section>
    <section class="home-section home-section-ranked-anime" aria-label="أفضل الأنميات">
      <div class="section-heading home-ranked-heading"><h2>أفضل الأنميات</h2><div class="segment-control">${['الكل','مستمر','قادم'].map(filter => `<button type="button" class="${state.homeAnimeFilter === filter ? 'active' : ''}" data-action="home-filter" data-filter="${filter}" aria-pressed="${state.homeAnimeFilter === filter}">${filter}</button>`).join('')}</div><button type="button" class="more-link" data-action="more-item" data-title="الأنمي">المزيد</button></div>
      <div class="horizontal-scroll">${bestHTML}</div>
    </section>
    ${homeSection('home-section-characters', 'الشخصيات الأكثر إعجابًا', homeHeading('الشخصيات الأكثر إعجابًا', 'الشخصيات'), `<div class="horizontal-scroll">${charactersHTML}</div>`)}
    ${homeSection('home-section-promotions', 'أحدث العروض الترويجية', homeHeading('أحدث العروض الترويجية', 'العروض الترويجية'), `<div class="horizontal-scroll">${promotionHTML}</div>`)}
    ${homeSection('home-section-articles', 'أحدث المقالات', homeHeading('أحدث المقالات', 'المقالات'), `<div class="horizontal-scroll">${articleHTML}</div>`)}
    <div class="home-end-space" aria-hidden="true"></div>
  </div>`;
}
function communityTabs() {
  const tabs = [
    ['trending','hashtag',''], ['medal','medal',''], ['explore','explore','استكشف'], ['posting','bolt','ينشر الآن'], ['following','following','المتابعة']
  ];
  return `<div class="community-tabs">${tabs.map(([id,ico,label]) => `<button class="community-tab ${state.communityTab === id ? 'active' : ''}" data-action="community-tab" data-tab="${id}">${icon(ico)}${label ? `<span>${label}</span>` : ''}</button>`).join('')}<button class="community-language" data-action="language">${icon('chevronDown')} ${icon('globe')}</button></div>`;
}
function internalObjectUrl(type, id) {
  return `${location.origin}/#${encodeURIComponent(type)}/${encodeURIComponent(String(id || ''))}`;
}
function plainPostText(value) {
  return esc(value).replace(/#([\wء-ي]+)/g, '<a>#$1</a>').replace(/\n/g, '<br>');
}
function renderPostText(post) {
  const text = String(post.text || '');
  const mentions = (Array.isArray(post.mentions) ? post.mentions : [])
    .filter(mention => mention && typeof mention.uid === 'string' && typeof mention.name === 'string' && mention.name.trim())
    .map(mention => ({ ...mention, token: `@${mention.name.trim()}` }))
    .sort((first, second) => second.token.length - first.token.length);
  if (!mentions.length) return plainPostText(text);
  let cursor = 0;
  let output = '';
  while (cursor < text.length) {
    let next = null;
    for (const mention of mentions) {
      const index = text.indexOf(mention.token, cursor);
      if (index < 0 || /[\p{L}\p{N}_]/u.test(text[index + mention.token.length] || '')) continue;
      if (!next || index < next.index || (index === next.index && mention.token.length > next.mention.token.length)) {
        next = { index, mention };
      }
    }
    if (!next) break;
    output += plainPostText(text.slice(cursor, next.index));
    output += `<button type="button" class="post-mention-link" data-action="open-mentioned-profile" data-uid="${esc(next.mention.uid)}">${esc(next.mention.token)}</button>`;
    cursor = next.index + next.mention.token.length;
  }
  return output + plainPostText(text.slice(cursor));
}
function renderPostLinks(post) {
  const links = (Array.isArray(post.links) ? post.links : []).filter(link =>
    link && ['profile', 'post', 'group'].includes(link.type) && typeof link.id === 'string' && link.id
  );
  if (!links.length) return '';
  const labels = { profile: 'ملف شخصي', post: 'منشور', group: 'مجموعة' };
  const icons = { profile: 'user', post: 'review', group: 'users' };
  return `<div class="post-link-list">${links.map(link => `<a class="post-link-card" href="${esc(internalObjectUrl(link.type, link.id))}" data-action="open-shared-object" data-target-type="${esc(link.type)}" data-target-id="${esc(link.id)}"><span class="post-link-image">${link.imageUrl ? `<img src="${ASSET(link.imageUrl)}" alt="" loading="lazy">` : icon(icons[link.type])}</span><span class="post-link-copy"><small>${labels[link.type]}</small><strong>${esc(link.title || labels[link.type])}</strong>${link.subtitle ? `<span>${esc(link.subtitle)}</span>` : ''}</span>${icon('chevron')}</a>`).join('')}</div>`;
}
function renderPost(post) {
  const liked = state.liked.has(post.id);
  const following = state.followed.has(post.name) || Boolean(post.ownerUid && (state.followedUids.has(post.ownerUid) || state.followed.has(post.ownerUid)));
  const ownPost = Boolean(post.ownerUid && post.ownerUid === state.authUser?.uid);
  const postAvatar = ownPost ? currentAccountAvatar() : post.avatar;
  const followData = `data-action="follow" data-user="${esc(post.name)}" data-uid="${esc(post.ownerUid || '')}"`;
  const followControl = ownPost ? '' : post.followingIcon ? `<button class="follow-inline icon-only" ${followData} aria-label="حالة المتابعة">${icon('following')}</button>` : `<button class="follow-inline" ${followData}>${following ? 'متابَع' : 'متابعة'}</button>`;
  const head = `<div class="post-head"><button data-action="public-profile" data-user="${esc(post.name)}">${avatar(postAvatar, post.name, 'avatar')}</button><div class="post-user"><div class="post-name-line"><span>${esc(post.name)}</span>${post.verified ? '<span style="color:#ef263f">✿</span>' : ''}${followControl}<span class="post-time">• ${esc(post.time)}</span></div><div class="post-handle" dir="ltr">${esc(post.handle)}</div></div><button class="post-more" data-action="post-menu" data-id="${esc(post.id)}">•••</button></div>`;
  let body = `<p class="post-copy ${post.green ? 'green-copy' : ''} ${post.red ? 'red-copy' : ''}">${renderPostText(post)}</p>${renderPostLinks(post)}`;
  if (post.gallery) {
    body += `<div class="post-grid">${post.gallery.map((img, index) => `<div class="${index === 3 ? 'more-tile' : ''}"><img src="${ASSET(img)}" alt="صورة من منشور" loading="lazy"></div>`).join('')}</div>`;
  } else {
    const mediaPath = post.media || post.mediaURL || post.mediaUrl || post.videoURL || post.videoUrl || '';
    if (mediaPath) {
      const preview = post.posterUrl || post.thumbnailUrl || post.thumbnail || post.poster || (/\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i.test(String(mediaPath)) ? mediaPath : '');
      const mediaPreview = preview
        ? `<img src="${ASSET(preview)}" alt="مرفق المنشور" loading="lazy">`
        : `<span class="post-media-placeholder" aria-hidden="true">${icon(post.mediaKind === 'video' ? 'video' : 'image')}</span>`;
      body += `<div class="post-media-wrap"><button class="post-media ${post.mediaKind === 'video' ? 'video-media' : 'square-media'}" data-action="${post.mediaKind === 'video' ? 'play-reel' : 'open-article'}" data-id="${esc(post.id)}">${mediaPreview}${post.mediaKind === 'video' && !post.embeddedPlay ? `<span class="play-button">${icon('play')}</span>` : ''}</button>${post.mediaDownloadUrl ? `<a class="post-media-download" href="${esc(post.mediaDownloadUrl)}" target="_blank" rel="noopener noreferrer" download>↓ تنزيل المرفق</a>` : ''}</div>`;
    }
  }
  const selectedReaction=state.reactionByPost[post.id];
  const visibleLikes = post.cloud ? (Number(post.likes) || 0) : post.likes + (liked ? 1 : 0);
  const reactions = `<div class="post-engagement"><span>${visibleLikes}</span><span class="reaction-stack">${selectedReaction?`<span>${esc(selectedReaction)}</span>`:''}<span>❤️</span><span>👍</span></span></div>`;
  const actionRow = `<div class="post-actions"><button class="post-action ${liked ? 'liked' : ''}" data-action="like-post" data-id="${esc(post.id)}" aria-label="إعجاب">${icon('like')}</button><button class="post-action" data-action="comments" data-id="${esc(post.id)}">${post.comments ? `<span>${post.comments}</span>` : ''}${icon('comment')}</button><button class="post-action" data-action="react" data-id="${esc(post.id)}">${icon('spark')}</button></div>`;
  const tray = state.showReactionFor === post.id ? `<div class="reaction-tray">${['😡','😢','😎','😮','😂','🥰','❤️','👍'].map(emoji => `<button data-action="choose-reaction" data-id="${post.id}" data-emoji="${emoji}">${emoji}</button>`).join('')}</div>` : '';
  return `<article class="feed-post" data-post="${esc(post.id)}">${head}${body}${reactions}${tray}${actionRow}</article>`;
}
function communityContent() {
  if (state.communityTab === 'medal') return emptyState('لا توجد منشورات في هذا القسم حاليًا.');
  const ownedPosts = ['trending','posting','following'].includes(state.communityTab) ? state.userPosts : [];
  const remotePosts = state.communityTab === 'following'
    ? state.cloudPosts.filter(post => state.followedUids.has(post.ownerUid) || post.ownerUid === state.authUser?.uid)
    : state.cloudPosts;
  const seenPosts = new Set();
  const posts = [...ownedPosts, ...remotePosts].filter(post => {
    const id = String(post.id || '');
    if (!id || seenPosts.has(id) || state.hiddenPosts.has(id)) return false;
    if (post.cloud && state.cloudPostsLoaded && !state.cloudPosts.some(remotePost => remotePost.id === id)) return false;
    seenPosts.add(id);
    return true;
  });
  return posts.length ? posts.map(renderPost).join('') : emptyState('لا توجد منشورات في هذا القسم حاليًا.');
}
function communityPage() {
  return `<div class="community-page"><div class="community-head">${communityTabs()}</div>${communityContent()}<button class="composer-fab" data-action="compose" aria-label="إنشاء منشور">${icon('edit')}</button></div>`;
}

function groupCard(group, index) {
  return `<button class="directory-card" data-action="open-group" data-index="${index}" data-group-id="${esc(group.id || group.name)}"><div class="directory-banner">${groupArtwork(group)}</div><div class="directory-info"><span class="directory-name">${esc(group.name)}</span><span class="directory-sub"><span>${esc(group.title || group.description || '')}</span></span></div></button>`;
}
function conversationListEmpty(message) {
  if (state.chatDataLoading) return '<div class="chat-list-status" role="status">جار تحميل المحادثات من Supabase…</div>';
  if (state.chatDataError) return `<div class="chat-list-status" role="alert">تعذر تحميل المحادثات. <button type="button" data-action="refresh-chats">إعادة المحاولة</button></div>`;
  return emptyState(message);
}
function conversationsList() {
  const rows = chats.map((chat,index) => {
    const preview = chat.lastMessage || chat.handle || chat.userHandle || '';
    return `<button class="chat-row" data-action="open-chat" data-index="${index}">${avatar(chat.img,chat.name,'chat-avatar')}<div class="chat-content"><div class="chat-title">${esc(chat.name)}${chat.verified ? ' <span style="color:#f2263d">✿</span>' : ''}</div><div class="chat-preview">${chat.voice ? `${icon('mic')} ` : ''}${esc(preview)}</div></div><div class="chat-time ${chat.green ? 'unread' : ''}">${esc(chat.time || '')}${chat.pinned ? `<div class="pin">⌖</div>` : ''}</div>${chat.unread ? `<span class="chat-unread">${chat.unread}</span>` : ''}</button>`;
  }).join('');
  return `<div class="conversations-list">${rows || conversationListEmpty('لا توجد محادثات بعد.')}</div>`;
}
function groupChatsList() {
  const rows = chatGroups.map((group,index) => {
    const preview = group.lastMessage || group.title || group.description || '';
    return `<button class="chat-row" data-action="open-group-room" data-index="${index}">${avatar(group.img,group.name,'chat-avatar')}<div class="chat-content"><div class="chat-title">${esc(group.name)} <span class="member-pill">${group.members || group.count ? `${esc(group.members || group.count)} ` : ''}${icon('users')}</span></div><div class="chat-preview">${esc(preview)}</div></div><div class="chat-time">${esc(group.time || '')}${group.pinned ? `<div class="pin">⌖</div>` : ''}</div>${group.unread ? `<span class="chat-unread">${group.unread}</span>` : ''}</button>`;
  }).join('');
  return `<div class="group-message-list">${rows || conversationListEmpty('لا توجد مجموعات دردشة بعد.')}</div>`;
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

function publishedVideoPosts() {
  const seen = new Set();
  return [...state.cloudPosts, ...state.userPosts].filter(post => {
    const id = String(post.id || '');
    if (!id || seen.has(id) || state.hiddenPosts.has(id) || post.mediaKind !== 'video' || !(post.mediaURL || post.mediaUrl || post.videoURL || post.videoUrl || post.media)) return false;
    seen.add(id);
    return true;
  });
}
function reelsPage() {
  const reels = publishedVideoPosts();
  const post = reels.find(item => item.id === state.currentReelId) || reels[0];
  if (!post) {
    const message = state.cloudPostsLoading ? 'جار تحميل المقاطع المنشورة…' : 'لا توجد مقاطع منشورة بعد.';
    return `<div class="reel-page reel-page-empty"><div class="reel-top">${icon('reel')}<span>ريلز</span></div><div class="reel-empty-content">${emptyState(message)}</div></div>`;
  }
  const id = String(post.id);
  const videoSource = post.videoURL || post.videoUrl || post.mediaURL || post.mediaUrl || post.media || '';
  const isImage = /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i.test(String(videoSource));
  const poster = post.posterUrl || post.thumbnailUrl || post.thumbnail || post.cover || (isImage ? videoSource : '');
  const media = post.mediaKind === 'video' && !isImage
    ? `<video class="reel-video" src="${ASSET(videoSource)}" ${poster ? `poster="${ASSET(poster)}"` : ''} controls playsinline preload="metadata"></video>`
    : poster ? `<img class="reel-image" src="${ASSET(poster)}" alt="مقطع منشور" loading="lazy">` : `<div class="reel-media-placeholder">${icon('reel')}</div>`;
  const liked = state.liked.has(id);
  const saved = state.savedReels.has(id);
  const likes = Math.max(0, Number(post.likes ?? post.likeCount) || 0) + (liked && !post.cloud ? 1 : 0);
  const comments = Math.max(0, Number(post.comments ?? post.commentCount) || 0);
  const author = post.name || 'عضو انميسا';
  return `<div class="reel-page"><div class="reel-wallpaper">${media}</div><div class="reel-top">${icon('reel')}<span>ريلز</span></div><div class="reel-actions"><button class="reel-side-action ${liked?'liked':''}" data-action="like-reel" data-id="${esc(id)}" aria-label="إعجاب"><span class="round">${icon('like')}</span><span>${likes}</span></button><button class="reel-side-action" data-action="comments" data-id="${esc(id)}"><span class="round">${icon('comment')}</span><span>${comments}</span></button><button class="reel-side-action" data-action="react" data-id="${esc(id)}"><span class="round">${icon('spark')}</span></button><button class="reel-side-action ${saved?'liked':''}" data-action="save-reel" data-id="${esc(id)}" aria-label="حفظ الريلز" aria-pressed="${saved}"><span class="round">${icon('bookmark')}</span></button><button class="reel-side-action" data-action="share" data-id="${esc(id)}" aria-label="مشاركة"><span class="round">${icon('share')}</span></button><button class="reel-side-action" data-action="post-menu" data-id="${esc(id)}" aria-label="خيارات المنشور"><span class="round" style="background:transparent">${icon('more')}</span></button></div><div class="reel-information"><div class="reel-author"><button type="button" data-action="public-profile" data-user="${esc(author)}">${avatar(post.avatar,author,'avatar')}</button><strong>${esc(author)}</strong>${post.ownerUid !== state.authUser?.uid ? `<button class="follow-chip" data-action="follow" data-user="${esc(author)}" data-uid="${esc(post.ownerUid || '')}">${state.followed.has(author) || (post.ownerUid && state.followedUids.has(post.ownerUid)) ? 'متابَع' : 'متابعة'}</button>` : ''}</div>${post.text ? `<div class="reel-caption">${esc(post.text)}</div>` : ''}</div></div>`;
}

function listItems(title) {
  const rows = moreLists[title] || [];
  return `<div class="more-list">${rows.map(([label,ico]) => `<button class="more-list-item" data-action="more-item" data-title="${esc(label)}">${icon(ico)}<span>${esc(label)}</span>${icon('chevron','chevron')}</button>`).join('')}</div>`;
}
function adminAccessRoleLabel(role) {
  return ({ owner: 'المالك', admin: 'مدير', moderator: 'مشرف' })[role] || 'صلاحية إدارية';
}
function adminAccessDirectoryContent() {
  if (state.adminAccessPeopleError) {
    return `<div class="admin-access-error"><p>تعذر تحميل القائمة. تحقق من اتصال Supabase ثم أعد المحاولة.</p><button type="button" data-action="refresh-admin-directory">إعادة المحاولة</button></div>`;
  }
  if (!Array.isArray(state.adminAccessPeople)) return '<p class="admin-access-empty">جار تحميل قائمة الصلاحيات…</p>';
  if (!state.adminAccessPeople.length) return '<p class="admin-access-empty">لا توجد حسابات فعّالة بصلاحية دخول لوحة الإدارة.</p>';
  return `<ul class="admin-access-list" aria-live="polite">${state.adminAccessPeople.map(person => `<li class="admin-access-person"><strong>${esc(person.name)}</strong><span class="admin-access-role role-${esc(person.role)}">${esc(adminAccessRoleLabel(person.role))}</span></li>`).join('')}</ul>`;
}
function adminAccessDirectory() {
  if (!canViewAdminAccessDirectory()) return '';
  return `<section class="admin-access-section" aria-labelledby="admin-access-title">
    <div class="admin-access-heading"><span class="admin-access-icon">${icon('users')}</span><div><h2 id="admin-access-title">أصحاب صلاحية دخول لوحة الإدارة</h2><p>المشرفون والمديرون والمالك. لا تُعرض بيانات الاتصال أو معرّفات الحساب هنا.</p></div><button type="button" class="admin-access-refresh" data-action="refresh-admin-directory" aria-label="تحديث القائمة" title="تحديث القائمة" ${state.adminAccessPeopleLoading ? 'disabled' : ''}>${icon('refresh')}</button></div>
    ${state.adminAccessPeopleLoading && Array.isArray(state.adminAccessPeople) ? '<p class="admin-access-refreshing">جار تحديث القائمة…</p>' : ''}
    ${adminAccessDirectoryContent()}
  </section>`;
}
async function loadAdminAccessDirectory(force = false) {
  if (!canViewAdminAccessDirectory()) return;
  const uid = state.authUser.uid;
  if (state.adminAccessPeopleLoading) return;
  if (!force && state.adminAccessPeopleUid === uid && (Array.isArray(state.adminAccessPeople) || state.adminAccessPeopleError)) return;

  const requestId = ++state.adminAccessPeopleRequest;
  state.adminAccessPeopleLoading = true;
  state.adminAccessPeopleError = '';
  state.adminAccessPeopleUid = uid;
  try {
    const people = [];
    let pageToken;
    do {
      const result = await callAppApi('listAdminUsers', {
        pageSize: 1000,
        ...(pageToken ? { pageToken } : {})
      });
      if (state.adminAccessPeopleRequest !== requestId || state.authUser?.uid !== uid || !canViewAdminAccessDirectory()) return;
      for (const user of Array.isArray(result?.users) ? result.users : []) {
        if (user.disabled || !['moderator', 'admin', 'owner'].includes(user.role)) continue;
        people.push({ name: String(user.displayName || '').trim() || 'مستخدم بدون اسم', role: user.role });
      }
      pageToken = result?.nextPageToken || undefined;
    } while (pageToken);
    const order = { owner: 0, admin: 1, moderator: 2 };
    state.adminAccessPeople = people.sort((first, second) => order[first.role] - order[second.role] || first.name.localeCompare(second.name, 'ar'));
  } catch (error) {
    if (state.adminAccessPeopleRequest !== requestId || state.authUser?.uid !== uid) return;
    state.adminAccessPeopleError = error?.code || error?.message || 'unknown-error';
    console.warn('Could not load Supabase admin access directory:', state.adminAccessPeopleError);
  } finally {
    if (state.adminAccessPeopleRequest !== requestId) return;
    state.adminAccessPeopleLoading = false;
    if (state.authUser?.uid === uid && state.page === 'more') render(false);
  }
}
function walletBalanceText() {
  if (state.walletStatus === 'ready') return new Intl.NumberFormat('en-US').format(state.coins);
  if (state.walletStatus === 'error') return 'غير متاح';
  return 'جار التحميل…';
}
function walletBalanceBadgeText() {
  if (state.walletStatus === 'ready') return new Intl.NumberFormat('en-US').format(state.coins);
  return state.walletStatus === 'error' ? '—' : '…';
}
function walletRetryButton(className = 'wallet-retry-btn') {
  return state.walletStatus === 'error'
    ? `<button type="button" class="${className}" data-action="wallet-retry">إعادة المحاولة</button>`
    : '';
}
function callableArabicMessage(error, fallback) {
  let message = String(error?.message || '').trim();
  const separator = message.lastIndexOf(':');
  if (separator >= 0) message = message.slice(separator + 1).trim();
  return message && message.length <= 180 && /[\u0600-\u06FF]/.test(message) ? message : fallback;
}
function morePage() {
  const accountName = currentAccountName();
  const accountAvatar = currentAccountAvatar();
  const accountCount = knownAccountsForDisplay().length;
  const canAddAccount = accountCount < MAX_KNOWN_ACCOUNTS;
  const showAdminEntry = canAccessAdminPanel() || canRequestOwnerAdminAccess();
  const isDesignatedOwner = canRequestOwnerAdminAccess();
  const ownerSetupNeeded = isDesignatedOwner && (!state.roleReady || state.userRole !== 'owner');
  const ownerSetupCard = ownerSetupNeeded
    ? `<div class="owner-setup-card"><strong>إعداد حساب المالك</strong><p>${esc(state.ownerClaimLoading ? 'جار التحقق من صلاحية المالك عبر Supabase…' : state.ownerClaimNotice || state.authError || 'يمكنك فتح لوحة الإدارة بعد التحقق من صلاحية حساب المالك في Supabase.')}</p><button data-action="retry-owner-claim" ${state.ownerClaimLoading ? 'disabled' : ''}>${state.ownerClaimLoading ? 'جار التحقق…' : 'إعادة المحاولة عبر Supabase'}</button></div>`
    : '';
  const catHTML = categories.map(cat => `<button class="mini-category" data-action="more-item" data-title="${esc(cat.name)}"><span class="category-icon" style="background:${cat.color}">${icon(cat.icon)}</span><span>${esc(cat.name)}</span></button>`).join('');
  return `<div class="more-page">
    <section class="more-account"><button class="more-avatar-button" data-action="open-own-profile" aria-label="الملف الشخصي">${avatar(accountAvatar,accountName,'more-avatar')}</button><div class="more-account-info"><button class="more-account-name" data-action="open-own-profile" style="background:transparent">${esc(accountName)}</button><div class="account-badges"><span class="crown-badge" aria-label="عضو انميسا">♛</span><span class="coin-badge gold-badge" title="${state.walletStatus === 'ready' ? 'رصيد محفظتك المرتبط بحسابك' : 'تعذر عرض رصيد المحفظة'}">${walletBalanceBadgeText()} 🪙</span></div></div><div class="account-utilities"><button type="button" data-action="open-accounts" aria-label="تبديل الحسابات" title="تبديل الحسابات">${icon('refresh')}</button><button type="button" data-action="add-account" aria-label="إضافة حساب" title="إضافة حساب ${accountCount}/${MAX_KNOWN_ACCOUNTS}" ${canAddAccount?'':'disabled'}>${icon('plus')}</button></div></section>
    <div class="profile-stats"><button type="button" class="profile-stat" data-action="open-follow-list" data-kind="followers"><span class="profile-stat-count">${profileFollowCount(state.authUser?.uid,'followers')}</span> <span class="muted">المتابعون</span></button><button type="button" class="profile-stat" data-action="open-follow-list" data-kind="following"><span class="profile-stat-count">${profileFollowCount(state.authUser?.uid,'following')}</span> <span class="muted">أتابع</span></button><button class="icon-btn" data-action="search" aria-label="بحث">${icon('search')}</button><button class="icon-btn" data-action="notifications" aria-label="الإشعارات">${icon('bell')}</button></div>
    <div class="profile-shortcuts"><button class="shortcut-card" data-action="more-item" data-title="متجر العناصر"><span class="emoji">🏪</span><span style="color:#33bae7">متجر العناصر</span></button><button class="shortcut-card" data-action="more-item" data-title="الفعاليات"><span class="emoji">📅</span><span style="color:#f16c6e">الفعاليات</span></button></div>
    ${header('الصناعة')}
    <div class="manufacture-grid">${catHTML}</div>
    ${header(showAdminEntry ? 'الإدارة' : 'التصنيفات')}
    ${showAdminEntry
      ? `<button type="button" class="classification-card admin-classification-card" data-action="open-admin" aria-label="فتح لوحة الإدارة والتحكم" ${state.ownerClaimLoading ? 'disabled' : ''}><span class="classification-admin-icon">${icon('shieldCheck')}</span><span class="classification-copy"><strong>الإدارة والتحكم</strong><small>${isDesignatedOwner && !canAccessAdminPanel() ? 'التحقق من صلاحية المالك عبر Supabase' : 'إدارة التطبيق والصفحات والمستخدمين'}</small></span>${icon('chevron')}</button>`
      : `<button type="button" class="classification-card" data-action="more-item" data-title="أعلى المساهمين"><span class="trophy-icon">♟</span><span class="classification-copy"><strong>أعلى المساهمين</strong><small>اكتشف أبرز المساهمين في المجتمع.</small></span>${icon('chevron')}</button>`}
    ${header('مكتبتي')}${listItems('مكتبتي')}
    <hr class="section-divider">
    ${header('مجتمعي')}${listItems('مجتمعي')}
    <hr class="section-divider">
    ${header('التطبيق')}${listItems('التطبيق')}
    ${adminAccessDirectory()}
    ${ownerSetupCard}
    <button class="premium-banner" data-action="more-item" data-title="اشتراك بريميوم"><span><strong>اشتراك بريميوم</strong><small>استمتع بامتيازات إضافية قريبًا.</small></span><span class="premium-crown">👑</span></button>
  </div>`;
}

const profileTabs = [
  ['posts','المنشورات'], ['mentions','الإشارات'], ['stats','إحصائيات'], ['anime','قائمة الأنمي'], ['manga','قائمة المانجا'], ['favorites','المفضلة'], ['reviews','المراجعات']
];
function profileTop(isPublic) {
  const target = isPublic
    ? (state.targetUser || { name: 'عضو انميسا', handle: '', avatar: '' })
    : { name: currentAccountName(), handle: '', avatar: currentAccountAvatar(), cover: state.profileCover, uid: state.authUser?.uid || '' };
  const name = target.name || 'عضو انميسا';
  const handle = isPublic ? (target.handle || '') : '';
  const bio = isPublic ? (target.bio || '') : (state.profileBio || '');
  const coverButtons = `<div class="cover-actions"><button data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><button data-action="more-item" data-title="الإحصائيات" aria-label="الإحصائيات">${icon('stats')}</button><button data-action="profile-options" aria-label="خيارات الملف الشخصي">${icon('more')}</button></div>`;
  const profileAvatar = !isPublic ? avatar(target.avatar, name, 'profile-main-avatar') : '';
  const countUid = isPublic ? target.uid : state.authUser?.uid;
  const followingCount = profileFollowCount(countUid, 'following');
  const followersCount = profileFollowCount(countUid, 'followers');
  const counters = `<button type="button" class="profile-counter" data-action="open-follow-list" data-kind="following" aria-label="${isPublic ? 'عرض قائمة الحسابات التي يتابعها' : 'عرض قائمة الحسابات التي أتابعها'}"><strong>${esc(followingCount)}</strong><small>${isPublic?'يتابع':'أتابع'}</small></button><button type="button" class="profile-counter" data-action="open-follow-list" data-kind="followers" aria-label="عرض قائمة المتابعين"><strong>${esc(followersCount)}</strong><small>المتابعون</small></button>`;
  const publicActions = `<div class="external-actions"><button class="follow-main" data-action="follow" data-user="${esc(name)}" data-uid="${esc(target.uid || '')}">${icon('following')}<span>${state.followed.has(name) || (target.uid && state.followedUids.has(target.uid)) ? 'إلغاء المتابعة' : 'متابعة'}</span></button><button class="external-icon" data-action="toggle-user-notifications" data-user="${esc(name)}" aria-label="${state.mutedUsers.has(name)?'تفعيل الإشعارات':'كتم الإشعارات'}" aria-pressed="${state.mutedUsers.has(name)}">${icon('bell')}</button><button class="external-icon" data-action="open-profile-chat" data-user="${esc(name)}" data-user-uid="${esc(target.uid || '')}" aria-label="مراسلة">${icon('chat')}</button><button class="external-icon gift" data-action="more-item" data-title="متجر العناصر" aria-label="إرسال هدية">🎁</button></div>${target.followsYou ? '<div class="follow-note">يتابعك</div>' : ''}`;
  const bioCard = isPublic
    ? `<div class="profile-bio-card"><div class="profile-bio-title">نبذة</div><div class="profile-bio-line">${icon('info')} <span>${esc(bio || 'لا توجد نبذة بعد.')}</span></div></div>`
    : `<div class="profile-bio-card"><div class="profile-bio-title">نبذة عني</div><div class="profile-bio-line">${icon('info')} <span>${esc(state.profileBio || 'أضف نبذة قصيرة عنك من تعديل الملف الشخصي.')}</span></div></div>`;
  return `<div class="profile-cover">${target.cover ? `<img src="${ASSET(target.cover)}" alt="غلاف الملف الشخصي">` : ''}${coverButtons}</div>
    ${profileAvatar}<div class="profile-main-info"><h1>${esc(name)}</h1>${handle ? `<div class="handle" dir="ltr">${esc(handle)}</div>` : ''}${bio ? `<div class="bio">${esc(bio).replace(/\n/g,'<br>')}</div>` : ''}</div>
    <div class="profile-counters">${counters}</div>
    ${isPublic ? publicActions : `<div class="profile-actions"><button data-action="more-item" data-title="التزيين والديكور">${icon('image')} التزيين والديكور</button><button data-action="edit-profile">${icon('user')} تعديل الملف الشخصي</button><button class="wide" data-action="settings">${icon('settings')} إعدادات الحساب</button></div>`}
    ${bioCard}`;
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
  const rows = entries.length ? `<div class="library-list profile-library-list">${entries.map((item,index)=>`<article class="library-row">${avatar(item.img||item.image||'',item.title,'library-cover')}<span><strong>${esc(item.title)}</strong><small>${esc(labels[activeIndex])}</small></span><button data-action="library-status" data-kind="${listKind}" data-index="${index}" data-item-id="${esc(item.id)}">${icon('chevronDown')}</button></article>`).join('')}</div>` : emptyState('القائمة فارغة.');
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
function ownPosts() {
  const ownerUid = state.authUser?.uid;
  const posts = [...state.userPosts, ...state.cloudPosts.filter(post => ownerUid && post.ownerUid === ownerUid)];
  const seen = new Set();
  return posts.filter(post => {
    const id = String(post.id || '');
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
function profileContent(isPublic) {
  if (state.profileTab === 'posts') {
    if (isPublic) {
      const posts=Array.isArray(state.targetUser?.posts)?state.targetUser.posts:[];
      return posts.length?posts.map(renderPost).join(''):emptyState('لا توجد منشورات عامة بعد.');
    }
    const posts = ownPosts();
    return posts.length ? posts.map(renderPost).join('') : emptyState('لم تنشر أي منشورات بعد. ابدأ بمشاركة ما تحب.');
  }
  if (state.profileTab === 'mentions') return emptyState('لا توجد منشورات.');
  if (state.profileTab === 'stats') return profileStats();
  if (state.profileTab === 'anime') return profileFilters('anime');
  if (state.profileTab === 'manga') return profileFilters('manga');
  if (state.profileTab === 'favorites') return favoritesPage();
  return reviewPage();
}
function compactPublicBar() {
  const target = state.targetUser || { name: 'عضو انميسا', avatar: '' };
  return `<div class="profile-compact"><button class="compact-control compact-back" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button>${avatar(target.avatar || '', target.name, 'compact-avatar')}<strong class="compact-name">${esc(target.name || 'عضو انميسا')}</strong><button class="compact-control" data-action="more-item" data-title="الإحصائيات" aria-label="الإحصائيات">${icon('stats')}</button><button class="compact-control" data-action="profile-options" aria-label="المزيد">${icon('more')}</button></div>`;
}
function profilePage(isPublic = false) {
  const tabsClass = isPublic ? 'profile-tabs public-tabs' : 'profile-tabs';
  return `<div class="profile-page ${isPublic ? 'public-profile-page' : ''}">${isPublic ? compactPublicBar() : ''}${profileTop(isPublic)}<div class="${tabsClass}">${profileTabs.map(([id,label])=>`<button class="profile-tab ${state.profileTab===id?'active':''}" data-action="profile-tab" data-tab="${id}">${label}</button>`).join('')}</div><section class="profile-content">${profileContent(isPublic)}</section>${!isPublic ? `<button class="profile-fab" data-action="compose" aria-label="إنشاء منشور">${icon('edit')}</button>` : ''}</div>`;
}
function followListPage() {
  const kind = state.followListKind === 'following' ? 'following' : 'followers';
  const isPublicProfileList = state.returnPage === 'public-profile';
  const title = kind === 'following' ? (isPublicProfileList ? 'يتابع' : 'أتابع') : 'المتابعون';
  const emptyMessage = isPublicProfileList
    ? (kind === 'following' ? 'لا يتابع هذا الحساب أي حسابات حتى الآن.' : 'لا يوجد متابعون لهذا الحساب حتى الآن.')
    : (kind === 'following' ? 'لا توجد حسابات تتابعها حتى الآن.' : 'لا يوجد متابعون حتى الآن.');
  const people = Array.isArray(state.followListPeople) ? state.followListPeople : null;
  let content;
  if (!state.followListUid) {
    content = '<div class="follow-list-message">لا تتوفر قائمة المتابعة لهذا الملف الشخصي.</div>';
  } else if (state.followListError) {
    content = `<div class="follow-list-message follow-list-error"><p>تعذر تحميل القائمة الآن.</p><button type="button" data-action="refresh-follow-list">إعادة المحاولة</button></div>`;
  } else if (state.followListLoading || !people) {
    content = '<div class="follow-list-message" role="status">جار تحميل القائمة…</div>';
  } else if (!people.length) {
    content = `<div class="follow-list-empty">${icon('users')}<p>${emptyMessage}</p></div>`;
  } else {
    content = `<ul class="follow-list-rows" aria-live="polite">${people.map(person => `<li class="follow-list-person">${avatar(person.photoURL, person.name, 'follow-list-avatar')}<strong>${esc(person.name)}</strong></li>`).join('')}</ul>`;
  }
  const count = people ? `<small>${people.length} حساب</small>` : '';
  return `<div class="follow-list-page"><header class="follow-list-header"><button type="button" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><div><h1>${esc(title)}</h1>${count}</div></header><main class="follow-list-content">${content}</main></div>`;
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
  recent: [],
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
    body = `<img class="chat-message-sticker" src="${esc(ASSET(message.sticker))}" alt="ملصق" loading="lazy">`;
  } else if (message.mediaURL) {
    if (message.mediaType === 'video') {
      body = `<video class="chat-message-media" src="${esc(message.mediaURL)}" controls playsinline></video>`;
    } else if (message.mediaType === 'file') {
      const fileUrl = message.downloadURL || message.mediaURL;
      body = `<a class="chat-file-attachment" href="${esc(fileUrl)}" target="_blank" rel="noopener noreferrer" download>${icon('paperclip')}<span><strong>${esc(message.fileName || 'ملف مرفق')}</strong><small>اضغط لتنزيل الملف</small></span></a>`;
    } else {
      body = `<img class="chat-message-media" src="${esc(message.mediaURL)}" alt="${esc(message.fileName || 'مرفق')}" loading="lazy">`;
    }
  } else if (message.mediaId) {
    body = `<span class="chat-media-placeholder">${message.mediaUnavailable ? 'المرفق غير متاح حاليًا' : 'جار استعادة المرفق…'}</span>`;
  } else if (message.voice) {
    body = `<div class="chat-voice-message"><span class="voice-play">${icon('play')}</span><span class="voice-wave">${Array.from({length:19},(_,i)=>`<i style="height:${8+(i*11%19)}px"></i>`).join('')}</span>${message.duration ? `<span class="voice-duration">0:${String(message.duration).padStart(2,'0')}</span>` : ''}</div>`;
  } else {
    body = `<span>${esc(message.text || '')}</span>`;
  }
  const download = message.mediaURL && message.mediaType !== 'file' && message.downloadURL
    ? `<a class="chat-media-download" href="${esc(message.downloadURL)}" target="_blank" rel="noopener noreferrer" download>↓ تنزيل</a>`
    : '';
  const remove = message.mediaId && message.mine && message.messageId
    ? `<button type="button" class="chat-media-remove" data-action="delete-chat-media" data-media-id="${esc(message.mediaId)}" data-message-id="${esc(message.messageId)}">حذف المرفق</button>`
    : '';
  const time = message.time || '';
  return `<div class="chat-bubble ${message.mine ? 'mine' : ''} ${message.sticker || message.mediaURL || message.mediaId ? 'media-bubble' : ''}">${body}${download}${remove}<div class="chat-message-time">${esc(time)}${message.mine ? ' <span aria-label="تم الإرسال">✓✓</span>' : ''}</div></div>`;
}
function chatEmojiGrid(emojis) {
  return `<div class="chat-emoji-grid">${emojis.map(emoji=>`<button type="button" class="chat-emoji" data-action="chat-insert-emoji" data-emoji="${esc(emoji)}" aria-label="${esc(emoji)}">${emoji}</button>`).join('')}</div>`;
}
function chatEmojiPicker() {
  const selected = state.chatEmojiCategory || 'recent';
  const category = chatEmojiCategories.find(item=>item.id===selected) || chatEmojiCategories[chatEmojiCategories.length-1];
  const list = chatEmojiSets[selected] || chatEmojiSets.smileys;
  const content = selected === 'recent'
    ? `<section class="emoji-section"><h3>المستخدمة حديثًا</h3>${chatEmojiSets.recent.length ? chatEmojiGrid(chatEmojiSets.recent) : '<p class="member-empty">لا توجد رموز مستخدمة حديثًا.</p>'}</section><section class="emoji-section"><h3>الوجوه المبتسمة ورموز الإيموجي</h3>${chatEmojiGrid(chatEmojiSets.smileys)}</section>`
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
    ['image','صورة','image'], ['gif','GIF','gif'], ['video','فيديو','video'], ['file','ملف','paperclip']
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
  if (!chat) return `<div class="chatroom-page"><header class="chatroom-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><strong>المحادثة</strong></header>${emptyState('لا توجد محادثة محددة.')}</div>`;
  const userHandle = chat.userHandle || (String(chat.handle || '').startsWith('@') ? chat.handle : '');
  const content = state.chatMessagesLoading
    ? '<div class="chat-empty-card" role="status"><span>جار تحميل الرسائل المشتركة…</span></div>'
    : state.chatMessagesError
      ? `<div class="chat-empty-card" role="alert"><span>تعذر تحميل الرسائل.</span><button type="button" class="more-link" data-action="refresh-chat-messages">إعادة المحاولة</button></div>`
      : state.currentMessages.length
        ? state.currentMessages.map(chatMessageHtml).join('')
        : `<div class="chat-empty-card" role="status"><svg viewBox="0 0 80 72" aria-hidden="true"><path d="M13 7h39a10 10 0 0 1 10 10v24a10 10 0 0 1-10 10H31L12 63v-9a10 10 0 0 1-9-10V17A10 10 0 0 1 13 7Z"/><path d="M49 16h13a11 11 0 0 1 11 11v28a9 9 0 0 1-9 9H44l-9-6h19a10 10 0 0 0 10-10V30"/></svg><span>لا توجد رسائل</span></div>`;
  const chatLocked = state.chatMessagesLoading || Boolean(state.chatMessagesError) || !chat.conversationId;
  return `<div class="chatroom-page ${state.chatPickerTab?'has-picker':''} ${state.recording?'is-recording':''}" data-background="${esc(state.chatBackground)}"><header class="chatroom-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><button type="button" class="chat-head-avatar" data-action="public-profile" data-user="${esc(chat.name || '')}" data-user-uid="${esc(chat.userUid || '')}" aria-label="الملف الشخصي">${avatar(chat.img,chat.name,'avatar')}</button><button type="button" class="chat-head-identity" data-action="public-profile" data-user="${esc(chat.name || '')}" data-user-uid="${esc(chat.userUid || '')}"><strong>${esc(chat.name || 'عضو انميسا')}</strong>${userHandle ? `<span dir="ltr">${esc(userHandle)}</span>` : ''}</button><button type="button" class="chat-head-action chat-head-menu" data-action="chat-options" aria-label="خيارات المحادثة">${icon('moreVertical')}</button></header><div class="chatroom-scroll" aria-live="polite">${content}</div><form class="chat-compose ${state.chatDraft?'has-draft':''}" data-form="chat"><button type="button" class="chat-round-button chat-voice-button ${state.recording?'recording':''}" data-action="chat-record" aria-label="${state.recording?'إيقاف التسجيل':'تسجيل رسالة صوتية'}" ${chatLocked?'disabled':''}>${icon('mic')}</button><button type="submit" class="chat-round-button chat-send-button" aria-label="إرسال الرسالة" ${chatLocked?'disabled':''}>${icon('send')}</button><div class="chat-input-shell"><input class="chat-message-input" name="message" value="${esc(state.chatDraft)}" placeholder="رسالة..." autocomplete="off" aria-label="رسالة" ${chatLocked?'disabled':''}><button type="button" class="chat-emoji-toggle" data-action="chat-picker-toggle" data-tab="emoji" aria-label="فتح الإيموجي" ${chatLocked?'disabled':''}>${icon('smile')}</button></div><button type="button" class="chat-round-button chat-attach-button" data-action="chat-picker-toggle" data-tab="attachments" aria-label="إرفاق ملف" ${chatLocked?'disabled':''}>${icon('paperclip')}</button></form>${state.chatPickerTab?chatPickerPanel():''}<input class="chat-file-input" type="file" id="chat-file-input" tabindex="-1" aria-hidden="true"></div>`;
}

function activeConversationMessages() {
  return state.page === 'grouproom' ? state.currentGroupMessages : state.currentMessages;
}
function currentConversationHistoryKey() {
  if (state.page === 'grouproom') return `group:${state.currentGroupData?.id || state.currentGroupData?.name || 'default'}`;
  if (state.page === 'chatroom') return `chat:${state.currentChat?.name || 'default'}`;
  return '';
}
async function refreshConversationMedia(historyKey, uid) {
  if (!historyKey || !uid) return;
  const messages = state.chatHistory[historyKey];
  if (!Array.isArray(messages)) return;
  const mediaIds = [...new Set(messages.map(message => String(message?.mediaId || '').trim()).filter(Boolean))];
  if (!mediaIds.length) return;
  const [urls, downloadUrls] = await Promise.all([
    resolveMediaUrls(mediaIds).catch(() => ({})),
    resolveMediaUrls(mediaIds, { download: true }).catch(() => ({}))
  ]);
  if (state.authUser?.uid !== uid || state.chatHistory[historyKey] !== messages) return;
  const hydrate = list => {
    for (const message of list) {
      if (!message?.mediaId) continue;
      message.mediaURL = urls[message.mediaId] || '';
      message.downloadURL = downloadUrls[message.mediaId] || '';
      message.mediaUnavailable = !message.mediaURL;
    }
  };
  hydrate(messages);
  if (currentConversationHistoryKey() === historyKey) {
    hydrate(activeConversationMessages());
    render(false);
  }
  persistUserData();
}
function formatChatTime(value) {
  const date = new Date(value || '');
  if (Number.isNaN(date.valueOf())) return '';
  return date.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
}
function activeRemoteConversationId() {
  if (state.page === 'grouproom') return String(state.currentGroupData?.conversationId || '');
  if (state.page === 'chatroom') return String(state.currentChat?.conversationId || '');
  return '';
}
function mapRemoteChatMessage(row, viewerUid) {
  const type = String(row?.message_type || 'text');
  const body = String(row?.body || '');
  const payload = row?.payload && typeof row.payload === 'object' && !Array.isArray(row.payload) ? row.payload : {};
  const validSticker = type === 'sticker' && /^chat-sticker-(?:white|hijabi)-[1-4]$/.test(body) ? body : '';
  const mediaType = ['image', 'video', 'file'].includes(type) ? type : '';
  return {
    id: String(row?.id || ''),
    messageId: String(row?.id || ''),
    conversationId: String(row?.conversation_id || ''),
    senderUid: String(row?.sender_uid || ''),
    messageType: type,
    text: type === 'text' ? body : '',
    sticker: validSticker,
    voice: type === 'voice',
    duration: Math.min(600, Math.max(0, Number(payload.duration) || 0)),
    mediaId: String(row?.media_id || ''),
    mediaType,
    fileName: String(payload.fileName || payload.file_name || '').slice(0, 120),
    mediaURL: '',
    downloadURL: '',
    mine: Boolean(viewerUid) && String(row?.sender_uid || '') === String(viewerUid),
    time: formatChatTime(row?.created_at)
  };
}
function stopChatMessageSubscription() {
  clearTimeout(chatRealtimeRefreshTimer);
  chatRealtimeRefreshTimer = null;
  if (chatRealtimeUnsubscribe) {
    try { chatRealtimeUnsubscribe(); } catch { /* Ignore a stale Realtime channel. */ }
  }
  chatRealtimeUnsubscribe = null;
  chatRealtimeConversationId = '';
}
function subscribeToCurrentChat(conversationId, uid) {
  const id = String(conversationId || '');
  if (!id || chatRealtimeConversationId === id && chatRealtimeUnsubscribe) return;
  stopChatMessageSubscription();
  chatRealtimeConversationId = id;
  chatRealtimeUnsubscribe = listenForChatMessages(id, () => {
    if (state.authUser?.uid !== uid || activeRemoteConversationId() !== id) return;
    clearTimeout(chatRealtimeRefreshTimer);
    chatRealtimeRefreshTimer = setTimeout(() => {
      void loadRemoteChatMessages(id, uid, { silent: true });
    }, 180);
  });
}
async function hydrateRemoteChatMessageMedia(messages, uid, conversationId) {
  const mediaIds = [...new Set((messages || []).map(message => String(message?.mediaId || '').trim()).filter(Boolean))];
  if (!mediaIds.length) return;
  const [urls, downloadUrls] = await Promise.all([
    resolveMediaUrls(mediaIds).catch(() => ({})),
    resolveMediaUrls(mediaIds, { download: true }).catch(() => ({}))
  ]);
  if (state.authUser?.uid !== uid || activeRemoteConversationId() !== conversationId) return;
  const activeMessages = activeConversationMessages();
  const loaded = new Map((messages || []).map(message => [message.id, message]));
  for (const message of activeMessages) {
    if (!message?.mediaId) continue;
    const hydrated = loaded.get(message.id) || message;
    hydrated.mediaURL = urls[message.mediaId] || '';
    hydrated.downloadURL = downloadUrls[message.mediaId] || '';
    hydrated.mediaUnavailable = !hydrated.mediaURL;
    if (loaded.has(message.id)) Object.assign(message, hydrated);
  }
  render(false);
}
async function loadRemoteChatMessages(conversationId, uid = state.authUser?.uid || '', { silent = false } = {}) {
  const id = String(conversationId || '');
  if (!id || !uid || state.authUser?.uid !== uid || activeRemoteConversationId() !== id) return;
  const requestId = ++state.chatMessageRequest;
  if (!silent) {
    state.chatMessagesLoading = true;
    state.chatMessagesError = '';
    render(false);
  }
  try {
    const result = await callAppApi('listChatMessages', { conversationId: id });
    if (requestId !== state.chatMessageRequest || state.authUser?.uid !== uid || activeRemoteConversationId() !== id) return;
    const messages = (Array.isArray(result?.messages) ? result.messages : [])
      .map(row => mapRemoteChatMessage(row, uid));
    if (state.page === 'grouproom') state.currentGroupMessages = messages;
    else state.currentMessages = messages;
    state.chatMessagesLoading = false;
    state.chatMessagesError = '';
    render(false);
    void hydrateRemoteChatMessageMedia(messages, uid, id);
    scrollChatToBottom();
  } catch (error) {
    if (requestId !== state.chatMessageRequest || state.authUser?.uid !== uid || activeRemoteConversationId() !== id) return;
    state.chatMessagesLoading = false;
    state.chatMessagesError = error?.code || error?.message || 'unknown-error';
    render(false);
    console.warn('Could not load Supabase chat messages:', state.chatMessagesError);
  }
}
function chatMessagePreview(message) {
  if (message?.messageType === 'text') return String(message.text || '').slice(0, 180);
  if (message?.messageType === 'sticker') return 'ملصق';
  if (message?.messageType === 'voice') return 'رسالة صوتية';
  return message?.mediaId ? 'مرفق' : '';
}
async function sendConversationMessage({ messageType = 'text', body = '', mediaId = '', payload = {} } = {}) {
  const uid = String(state.authUser?.uid || '');
  const sessionId = state.authSessionId;
  const conversationId = activeRemoteConversationId();
  if (!uid || !conversationId) throw new Error('افتح محادثة مشتركة قبل إرسال الرسالة.');
  if (state.chatMessagesLoading || state.chatMessagesError) throw new Error('انتظر حتى يتم تحميل المحادثة بنجاح.');
  const result = await callAppApi('sendChatMessage', {
    id: crypto.randomUUID(),
    conversationId,
    messageType,
    body: String(body || ''),
    ...(mediaId ? { mediaId: String(mediaId) } : {}),
    payload: payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
  });
  if (state.authUser?.uid !== uid || state.authSessionId !== sessionId || activeRemoteConversationId() !== conversationId) return null;
  const message = mapRemoteChatMessage(result, uid);
  const messages = activeConversationMessages();
  if (!messages.some(item => item.id === message.id)) messages.push(message);
  const target = state.page === 'grouproom' ? chatGroups : chats;
  const conversation = target.find(item => String(item.conversationId || item.id || '') === conversationId);
  if (conversation) {
    conversation.lastMessage = chatMessagePreview(message);
    conversation.lastMessageAt = result?.created_at || new Date().toISOString();
    conversation.time = formatChatTime(conversation.lastMessageAt);
  }
  state.chatMessagesError = '';
  render(false);
  scrollChatToBottom();
  if (message.mediaId) void hydrateRemoteChatMessageMedia([message], uid, conversationId);
  return message;
}
async function loadRemoteChatData(uid = state.authUser?.uid || '', { force = false } = {}) {
  if (!uid || state.authUser?.uid !== uid || !state.roleReady || state.userRole === 'guest') return;
  if (state.chatDataLoading && !force) return;
  const requestId = ++state.chatDataRequest;
  const sessionId = state.authSessionId;
  state.chatDataLoading = true;
  state.chatDataError = '';
  try {
    const result = await callAppApi('listChatConversations');
    const remoteGroups = Array.isArray(result?.groups) ? result.groups : [];
    const mediaIds = remoteGroups.map(group => String(group.imageMediaId || '')).filter(Boolean);
    const imageUrls = mediaIds.length ? await resolveMediaUrls(mediaIds).catch(() => ({})) : {};
    if (requestId !== state.chatDataRequest || state.authUser?.uid !== uid || state.authSessionId !== sessionId) return;
    const directRows = Array.isArray(result?.conversations) ? result.conversations : [];
    replaceUserCollection(chats, directRows.map(row => ({
      ...row,
      id: String(row.conversationId || row.id || ''),
      conversationId: String(row.conversationId || row.id || ''),
      kind: 'direct',
      name: String(row.name || 'عضو انميسا'),
      userUid: String(row.userUid || ''),
      userHandle: String(row.userHandle || ''),
      img: String(row.img || ''),
      lastMessage: String(row.lastMessage || ''),
      time: formatChatTime(row.lastMessageAt || row.createdAt)
    })));
    replaceUserCollection(chatGroups, remoteGroups.map(row => {
      const groupId = String(row.groupId || row.id || '');
      const imageMediaId = String(row.imageMediaId || '');
      return {
        ...row,
        id: groupId,
        groupId,
        conversationId: String(row.conversationId || ''),
        kind: 'group',
        name: String(row.name || row.title || 'مجموعة انميسا'),
        title: String(row.title || row.description || ''),
        description: String(row.description || ''),
        img: imageMediaId ? String(imageUrls[imageMediaId] || '') : '',
        imageUrl: imageMediaId ? String(imageUrls[imageMediaId] || '') : '',
        imageMediaId,
        memberCount: Number(row.memberCount || row.count || 0),
        count: String(row.memberCount || row.count || 0),
        members: String(row.memberCount || row.count || 0),
        ownerUid: String(row.ownerUid || ''),
        createdByUid: String(row.createdByUid || ''),
        time: formatChatTime(row.lastMessageAt || row.createdAt)
      };
    }));
    state.chatDataLoaded = true;
    state.chatDataError = '';
  } catch (error) {
    if (requestId !== state.chatDataRequest || state.authUser?.uid !== uid || state.authSessionId !== sessionId) return;
    state.chatDataError = error?.code || error?.message || 'unknown-error';
    console.warn('Could not load Supabase conversations:', state.chatDataError);
  } finally {
    if (requestId === state.chatDataRequest) {
      state.chatDataLoading = false;
      if (state.page === 'chats') render(false);
    }
  }
}
async function loadRemoteGroupMembers(group, uid = state.authUser?.uid || '') {
  const groupId = String(group?.id || '');
  if (!groupId || !uid || state.authUser?.uid !== uid) return;
  const sessionId = state.authSessionId;
  const requestId = ++state.chatGroupMembersRequest;
  state.chatGroupMembersLoading = true;
  state.chatGroupMembersError = '';
  state.chatGroupMembersGroupId = groupId;
  try {
    const result = await callAppApi('listGroupMembers', { groupId });
    const rows = Array.isArray(result?.members) ? result.members : [];
    const mediaIds = rows.map(row => String(row.avatarMediaId || '')).filter(Boolean);
    const avatarUrls = mediaIds.length ? await resolveMediaUrls(mediaIds).catch(() => ({})) : {};
    if (requestId !== state.chatGroupMembersRequest || state.authUser?.uid !== uid
      || state.authSessionId !== sessionId || String(state.currentGroupData?.id || '') !== groupId) return;
    replaceUserCollection(groupMembers, rows.map(row => {
      const avatarMediaId = String(row.avatarMediaId || '');
      const visibleAvatar = avatarMediaId ? avatarUrls[avatarMediaId] || '' : String(row.photoURL || '');
      return {
        ...row,
        uid: String(row.uid || ''),
        name: String(row.name || 'عضو انميسا'),
        handle: '',
        img: visibleAvatar,
        avatarMediaId,
        role: String(row.role || 'member'),
        following: state.followedUids.has(String(row.uid || ''))
      };
    }));
    state.chatGroupMembersError = '';
  } catch (error) {
    if (requestId !== state.chatGroupMembersRequest || state.authUser?.uid !== uid
      || String(state.currentGroupData?.id || '') !== groupId) return;
    state.chatGroupMembersError = error?.code || error?.message || 'unknown-error';
    console.warn('Could not load Supabase group members:', state.chatGroupMembersError);
  } finally {
    if (requestId === state.chatGroupMembersRequest) {
      state.chatGroupMembersLoading = false;
      if (state.page === 'group-members') render(false);
    }
  }
}
function groupRoomPage() {
  const group = state.currentGroupData || chatGroups[0];
  if (!group) return `<div class="chatroom-page group-room"><header class="chatroom-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><strong>المجموعات</strong></header>${emptyState('لا توجد مجموعة محددة.')}</div>`;
  const messages = state.currentGroupMessages || [];
  const memberCount = group.members || group.count || '';
  const membersLabel = memberCount ? `${icon('users')} مجموعة ${esc(memberCount)}` : `${icon('users')} مجموعة`;
  const content = state.chatMessagesLoading
    ? '<div class="chat-empty-card" role="status"><span>جار تحميل رسائل المجموعة…</span></div>'
    : state.chatMessagesError
      ? `<div class="chat-empty-card" role="alert"><span>تعذر تحميل الرسائل.</span><button type="button" class="more-link" data-action="refresh-chat-messages">إعادة المحاولة</button></div>`
      : messages.length
        ? messages.map(chatMessageHtml).join('')
        : `<div class="chat-empty-card" role="status"><svg viewBox="0 0 80 72" aria-hidden="true"><path d="M13 7h39a10 10 0 0 1 10 10v24a10 10 0 0 1-10 10H31L12 63v-9a10 10 0 0 1-9-10V17A10 10 0 0 1 13 7Z"/><path d="M49 16h13a11 11 0 0 1 11 11v28a9 9 0 0 1-9 9H44l-9-6h19a10 10 0 0 0 10-10V30"/></svg><span>لا توجد رسائل</span></div>`;
  const chatLocked = state.chatMessagesLoading || Boolean(state.chatMessagesError) || !group.conversationId;
  return `<div class="chatroom-page group-room ${state.chatPickerTab?'has-picker':''} ${state.recording?'is-recording':''}" data-background="${esc(group.personalBackground || group.background || 'pattern')}"><header class="chatroom-head group-room-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><button type="button" class="chat-head-avatar" data-action="group-members" aria-label="أعضاء المجموعة">${avatar(group.img || '',group.name,'avatar')}</button><button type="button" class="chat-head-identity group-head-identity" data-action="group-members"><strong>${esc(group.name || 'مجموعة')}</strong><span>${membersLabel}</span></button><button type="button" class="chat-head-action chat-head-menu" data-action="group-options" aria-label="إعدادات المجموعة">${icon('moreVertical')}</button></header><div class="chatroom-scroll" aria-live="polite">${content}</div><form class="chat-compose ${state.chatDraft?'has-draft':''}" data-form="group-chat"><button type="button" class="chat-round-button chat-voice-button ${state.recording?'recording':''}" data-action="chat-record" aria-label="تسجيل رسالة صوتية" ${chatLocked?'disabled':''}>${icon('mic')}</button><button type="submit" class="chat-round-button chat-send-button" aria-label="إرسال الرسالة" ${chatLocked?'disabled':''}>${icon('send')}</button><div class="chat-input-shell"><input class="chat-message-input" name="message" value="${esc(state.chatDraft)}" placeholder="رسالة..." autocomplete="off" aria-label="رسالة للمجموعة" ${chatLocked?'disabled':''}><button type="button" class="chat-emoji-toggle" data-action="chat-picker-toggle" data-tab="emoji" aria-label="فتح الإيموجي" ${chatLocked?'disabled':''}>${icon('smile')}</button></div><button type="button" class="chat-round-button chat-attach-button" data-action="chat-picker-toggle" data-tab="attachments" aria-label="إرفاق ملف" ${chatLocked?'disabled':''}>${icon('paperclip')}</button></form>${state.chatPickerTab?chatPickerPanel():''}<input class="chat-file-input" type="file" id="chat-file-input" tabindex="-1" aria-hidden="true"><input class="chat-file-input" type="file" id="group-file-input" accept="image/*" tabindex="-1" aria-hidden="true"></div>`;
}

function groupMemberRow(member,index) {
  return `<article class="group-member-row"><button type="button" class="group-member-avatar-button" data-action="group-member-profile" data-index="${index}">${avatar(member.img,member.name,'group-member-avatar')}</button><div class="group-member-meta"><strong>${esc(member.name)}</strong><small dir="ltr">${esc(member.handle)}</small></div>${member.role==='admin'?'<span class="group-member-medal" title="مشرف">🏅</span>':''}<button type="button" class="group-member-follow ${member.following?'following':''}" data-action="group-member-follow" data-index="${index}" aria-label="${member.following?'إلغاء المتابعة':'متابعة'}">${member.following?icon('following'):'متابعة'}</button><button type="button" class="group-member-menu" data-action="group-member-options" data-index="${index}" aria-label="خيارات العضو">${icon('moreVertical')}</button></article>`;
}
function groupMembersPage() {
  const group = state.currentGroupData || chatGroups[0];
  if (!group) return `<div class="group-members-page"><header class="group-members-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><div class="group-members-heading"><strong>أعضاء المجموعة</strong></div></header><div class="group-members-empty">لا توجد مجموعة محددة.</div></div>`;
  const query=normalizeSearchText(state.groupMemberQuery);
  const filtered = groupMembers.map((member,index)=>({member,index})).filter(({member})=>normalizeSearchText(`${member.name} ${member.handle}`).includes(query));
  const owner = filtered.find(({member})=>member.role==='owner');
  const otherMembers = filtered.filter(({member})=>member.role!=='owner');
  const memberContent = state.chatGroupMembersLoading
    ? '<div class="group-members-empty" role="status">جار تحميل أعضاء المجموعة…</div>'
    : state.chatGroupMembersError
      ? `<div class="group-members-empty" role="alert">تعذر تحميل الأعضاء. <button type="button" data-action="refresh-group-members">إعادة المحاولة</button></div>`
      : `${owner?`<div class="group-owner-row"><button type="button" class="group-member-avatar-button" data-action="group-member-profile" data-index="${owner.index}">${avatar(owner.member.img,owner.member.name,'group-member-avatar')}</button><div class="group-member-meta"><strong>${esc(owner.member.name)}</strong><small dir="ltr">${esc(owner.member.handle)}</small><span class="owner-award">🏅</span></div></div>`:''}<div class="group-member-list">${otherMembers.map(({member,index})=>groupMemberRow(member,index)).join('') || `<div class="group-members-empty">${filtered.length ? 'لا يوجد أعضاء في هذه المجموعة بعد.' : 'لا يوجد أعضاء مطابقون'}</div>`}</div>`;
  return `<div class="group-members-page"><header class="group-members-head"><button type="button" class="chat-head-action" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><div class="group-members-heading"><strong>${esc(group.name || 'مجموعة')}</strong><span>أعضاء المجموعة</span></div><button type="button" class="group-invite-button" data-action="group-invite">${icon('plus')}<span>دعوة عضو</span></button></header><div class="group-members-scroll"><label class="group-member-search">${icon('search')}<input data-bind="group-member-search" value="${esc(state.groupMemberQuery)}" placeholder="بحث" aria-label="بحث الأعضاء"></label>${memberContent}</div></div>`;
}


const pageRenderers = {
  home: homePage,
  community: communityPage,
  chats: chatsPage,
  reels: reelsPage,
  more: morePage,
  'profile-detail': () => profilePage(false),
  'public-profile': () => profilePage(true),
  'follow-list': followListPage,
  chatroom: chatroomPage,
  grouproom: groupRoomPage,
  'group-members': groupMembersPage,
  'auth-loading': authLoadingPage,
  auth: authPage,
  rules: rulesPage,
  section: sectionPage,
  admin: () => adminPanelModule?.adminPageMarkup(state.userRole)
    || '<section class="admin-panel-loading" role="status" aria-live="polite"><p>جار تحميل لوحة الإدارة…</p></section>'
};
function isFollowCountVisible(uid) {
  return (['more', 'profile-detail'].includes(state.page) && uid === state.authUser?.uid)
    || (state.page === 'public-profile' && uid === state.targetUser?.uid);
}
function ensureFollowCounts(uid) {
  const targetUid = String(uid || '').trim();
  if (!targetUid || !state.authUser?.uid || !state.roleReady || Object.hasOwn(state.followCounts, targetUid) || state.followCountsLoading.has(targetUid)) return;
  const viewerUid = state.authUser.uid;
  const requestVersion = (state.followCountsRequests[targetUid] || 0) + 1;
  state.followCountsRequests[targetUid] = requestVersion;
  state.followCountsLoading.add(targetUid);
  void loadFollowCounts(targetUid).then(counts => {
    if (state.authUser?.uid !== viewerUid || state.followCountsRequests[targetUid] !== requestVersion) return;
    state.followCounts[targetUid] = counts;
    state.followCountsLoading.delete(targetUid);
    if (isFollowCountVisible(targetUid)) render(false);
  }).catch(error => {
    if (state.authUser?.uid !== viewerUid || state.followCountsRequests[targetUid] !== requestVersion) return;
    state.followCounts[targetUid] = { error: true };
    state.followCountsLoading.delete(targetUid);
    console.warn('Could not load Supabase follow counts:', error?.code || error?.message);
    if (isFollowCountVisible(targetUid)) render(false);
  });
}
async function loadFollowListPage() {
  const targetUid = String(state.followListUid || '').trim();
  const viewerUid = String(state.authUser?.uid || '').trim();
  if (!targetUid || !viewerUid) return;
  const kind = state.followListKind === 'following' ? 'following' : 'followers';
  const requestId = ++state.followListRequest;
  state.followListLoading = true;
  state.followListError = '';
  try {
    const people = await loadFollowList(targetUid, kind);
    if (state.followListRequest !== requestId || state.authUser?.uid !== viewerUid || state.followListUid !== targetUid || state.followListKind !== kind) return;
    state.followListPeople = people;
  } catch (error) {
    if (state.followListRequest !== requestId || state.authUser?.uid !== viewerUid || state.followListUid !== targetUid) return;
    state.followListError = error?.code || error?.message || 'unknown-error';
    console.warn('Could not load Supabase follow list:', state.followListError);
  } finally {
    if (state.followListRequest !== requestId) return;
    state.followListLoading = false;
    if (state.page === 'follow-list') render(false);
  }
}
function refreshFollowCounts(...uids) {
  for (const uid of new Set(uids.map(value => String(value || '').trim()).filter(Boolean))) {
    delete state.followCounts[uid];
    state.followCountsRequests[uid] = (state.followCountsRequests[uid] || 0) + 1;
    state.followCountsLoading.delete(uid);
    ensureFollowCounts(uid);
  }
}
function needsCommunityData() {
  if (['community','reels','profile-detail','public-profile'].includes(state.page)) return true;
  return state.page === 'section' && ['المنشورات المحفوظة','الريلز المحفوظة','المنشورات المخفية','أرشيف المنشورات','الفيديوهات'].includes(state.sectionTitle);
}
function render(resetScroll = true) {
  const screen = document.getElementById('screen');
  const previousScroll = screen.scrollTop;
  if (!state.authReady) state.page = 'auth-loading';
  else if (!state.authUser) state.page = 'auth';
  else if (state.page === 'admin' && !canAccessAdminPanel()) state.page = 'more';
  if (!['chatroom', 'grouproom'].includes(state.page)) stopChatMessageSubscription();
  if (state.page === 'chats' && state.authUser && state.roleReady && state.userRole !== 'guest'
    && !state.chatDataLoaded && !state.chatDataLoading) void loadRemoteChatData();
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
  if (state.modal?.type !== 'edit-profile') renderModal();
  const followCountUid = state.page === 'public-profile'
    ? state.targetUser?.uid
    : ['more', 'profile-detail'].includes(state.page) ? state.authUser?.uid : '';
  if (followCountUid) ensureFollowCounts(followCountUid);
  if (state.page === 'admin') {
    if (adminPanelModule) void adminPanelModule.mountAdminPanel(state.userRole);
    else {
      void loadAdminPanelModule().then(() => {
        if (state.page === 'admin' && canAccessAdminPanel()) render(false);
      }).catch(error => {
        if (state.page !== 'admin') return;
        console.warn('Could not load the Supabase admin panel:', error?.message || error);
        const currentScreen = document.getElementById('screen');
        if (currentScreen) currentScreen.innerHTML = '<section class="admin-panel-error" role="alert"><p>تعذر تحميل لوحة الإدارة. أعد فتحها بعد التحقق من الاتصال.</p></section>';
      });
    }
  }
  if (state.page === 'more' && canViewAdminAccessDirectory()) void loadAdminAccessDirectory();
  if (state.authUser && state.walletStatus === 'idle') {
    const uid = state.authUser.uid;
    state.walletStatus = 'loading';
    void loadOwnWallet().then(wallet => {
      if (state.authUser?.uid !== uid) return;
      state.coins = wallet.balance;
      state.purchasedItems = new Set(wallet.purchasedItemIds);
      state.walletStatus = 'ready';
      state.walletError = '';
      render(false);
      if (wallet.granted) toast('تمت إضافة 20,000 عملة إلى محفظتك الدائمة.');
    }).catch(error => {
      if (state.authUser?.uid !== uid) return;
      state.walletStatus = 'error';
      state.walletError = error?.code || error?.message || 'unknown-error';
      console.warn('Could not load Supabase wallet:', state.walletError);
      render(false);
    });
  }
  if (needsCommunityData() && state.authUser && !state.cloudPostsLoaded && !state.cloudPostsLoading) {
    const uid = state.authUser.uid;
    state.cloudPostsLoading = true;
    void loadCommunityData().then(data => {
      if (state.authUser?.uid !== uid) return;
      const loadedPostIds = new Set(data.posts.map(post => post.id));
      const retainedCloudPosts = state.cloudPosts.filter(post => post.cloud && !loadedPostIds.has(post.id));
      state.cloudPosts = [...data.posts, ...retainedCloudPosts];
      state.followedUids = data.followedUserIds;
      if (state.page === 'public-profile' && state.targetUser) {
        const targetUid = state.targetUser.uid;
        const targetName = state.targetUser.name;
        const profilePosts = Array.isArray(state.targetUser.posts) ? state.targetUser.posts : [];
        const recentPosts = data.posts.filter(post => targetUid ? post.ownerUid === targetUid : post.name === targetName);
        const recentIds = new Set(recentPosts.map(post => post.id));
        state.targetUser.posts = [...recentPosts, ...profilePosts.filter(post => !recentIds.has(post.id))];
      }
      for (const post of data.posts) state.liked.delete(post.id);
      for (const postId of data.likedPostIds) state.liked.add(postId);
      state.cloudPostsLoaded = true;
      state.cloudPostsLoading = false;
      render(false);
    }).catch(error => {
      if (state.authUser?.uid !== uid) return;
      state.cloudPostsLoaded = true;
      state.cloudPostsLoading = false;
      console.warn('Could not load Supabase community posts:', error?.code || error?.message);
      render(false);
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
      console.warn('Could not load Supabase catalog:', error?.code || error?.message);
    });
  }
  if (state.authUser && !state.appConfigLoaded && !state.appConfigLoading) {
    const uid = state.authUser.uid;
    state.appConfigLoading = true;
    void loadPublicAppConfig().then(config => {
      if (state.authUser?.uid !== uid) return;
      const announcementUrl = String(config?.announcementUrl || '').trim();
      state.appConfig = {
        announcement: String(config?.announcement || '').trim().slice(0, 500),
        announcementUrl: /^https:\/\//i.test(announcementUrl) ? announcementUrl : ''
      };
      state.appConfigLoaded = true;
      state.appConfigLoading = false;
      render(false);
    }).catch(error => {
      if (state.authUser?.uid !== uid) return;
      state.appConfigLoaded = true;
      state.appConfigLoading = false;
      console.warn('Could not load public app settings:', error?.code || error?.message);
    });
  }
}
function navigate(page) {
  if (['chatroom', 'grouproom'].includes(state.page) && !['chatroom', 'grouproom'].includes(page)) stopChatMessageSubscription();
  if (page === 'community') state.cloudPostsLoaded = false;
  if (page === 'more') state.page = 'more';
  else state.page = page;
  if (page === 'more') refreshFollowCounts(state.authUser?.uid);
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
  refreshFollowCounts(state.authUser?.uid);
  render(true);
}
function openFollowList(kind) {
  const targetUid = state.page === 'public-profile'
    ? String(state.targetUser?.uid || '').trim()
    : String(state.authUser?.uid || '').trim();
  state.returnPage = state.page;
  state.followListRequest += 1;
  state.followListUid = targetUid;
  state.followListKind = kind === 'following' ? 'following' : 'followers';
  state.followListPeople = null;
  state.followListLoading = Boolean(targetUid && state.authUser?.uid);
  state.followListError = '';
  state.modal = null;
  state.page = 'follow-list';
  if (state.followListLoading) void loadFollowListPage();
  render(true);
}
function openPublicProfile(name) {
  const requestedName = String(name || '').trim();
  if (requestedName === currentAccountName()) return openOwnProfile();
  state.returnPage = state.page;
  const allPosts = [...state.cloudPosts, ...state.userPosts];
  const userPosts = allPosts.filter(post => post.name === requestedName);
  const sourcePost = userPosts[0];
  const directoryUser = [...members, ...groupMembers, ...chats, ...stories].find(user => user.name === requestedName);
  if (sourcePost?.ownerUid && sourcePost.ownerUid === state.authUser?.uid) return openOwnProfile();
  if (sourcePost?.ownerUid) return openPublicProfileByUid(sourcePost.ownerUid);
  state.targetUser = {
    name: requestedName || 'عضو انميسا',
    handle: directoryUser?.userHandle || ((directoryUser?.handle || '').startsWith('@') ? directoryUser.handle : '') || sourcePost?.handle || '',
    avatar: directoryUser?.avatar || directoryUser?.img || directoryUser?.src || sourcePost?.avatar || '',
    cover: '',
    uid: sourcePost?.ownerUid || '',
    posts: userPosts
  };
  state.modal = null;
  state.page = 'public-profile';
  state.profileTab = 'posts';
  render(true);
}

function openPublicProfileByUid(uid, { incoming = false } = {}) {
  const targetUid = String(uid || '').trim();
  if (!targetUid) return toast('رابط الملف الشخصي غير صالح.');
  if (targetUid === state.authUser?.uid) return openOwnProfile();
  const viewerUid = state.authUser?.uid;
  void loadPublicProfile(targetUid).then(profile => {
    if (state.authUser?.uid !== viewerUid) return;
    if (!profile) return toast('الملف الشخصي غير متاح أو خاص.');
    state.returnPage = incoming ? 'community' : state.page;
    const profilePostIds = new Set(profile.posts.map(post => post.id));
    state.cloudPosts = [...profile.posts, ...state.cloudPosts.filter(post => !profilePostIds.has(post.id))];
    state.targetUser = profile;
    state.modal = null;
    state.page = 'public-profile';
    state.profileTab = 'posts';
    refreshFollowCounts(targetUid);
    render(true);
  }).catch(error => {
    console.warn('Could not load a public profile link:', error?.code || error?.message);
    toast('تعذر فتح الملف الشخصي الآن.');
  });
}
function backFromDetail() {
  if (state.page === 'follow-list') clearFollowList();
  if (state.page === 'admin') {
    state.remoteCatalogLoaded = false;
    state.remoteCatalogLoading = false;
    state.appConfigLoaded = false;
    state.appConfigLoading = false;
  }
  if (state.page === 'chatroom' || state.page === 'grouproom') {
    stopChatMessageSubscription();
    state.page = 'chats';
  } else if (state.page === 'group-members') {
    state.page = 'grouproom';
    const group = state.currentGroupData;
    if (group?.conversationId && state.authUser?.uid) subscribeToCurrentChat(group.conversationId, state.authUser.uid);
  } else if (state.page === 'rules') state.page = 'chats';
  else state.page = state.returnPage || 'more';
  state.modal = null;
  render(true);
}
function setModal(type, data = {}) {
  if (state.modal?.type === 'edit-profile' && type !== 'edit-profile') {
    disposeProfileAvatarDraft();
    disposeProfileCoverDraft();
  }
  state.modal = { type, ...data };
  renderModal();
  if (type === 'notifications') void refreshNotificationInbox();
}
async function refreshNotificationInbox() {
  const user = state.authUser;
  const sessionId = state.authSessionId;
  if (!user?.uid || !sessionId) return;
  state.notificationsLoading = true;
  state.notificationsError = '';
  if (state.modal?.type === 'notifications') renderModal();
  try {
    const result = await callAppApi('listNotifications', { expectedUid: user.uid });
    if (state.authSessionId !== sessionId || state.authUser?.uid !== user.uid) return;
    state.notifications = Array.isArray(result?.notifications) ? result.notifications : [];
  } catch (error) {
    if (state.authSessionId !== sessionId || state.authUser?.uid !== user.uid) return;
    state.notificationsError = error?.message || 'تعذر تحميل الإشعارات.';
  } finally {
    if (state.authSessionId === sessionId && state.authUser?.uid === user.uid) {
      state.notificationsLoading = false;
      if (state.modal?.type === 'notifications') renderModal();
    }
  }
}
async function markNotificationRead(notificationId) {
  const item = state.notifications.find(row => String(row?.id || '') === String(notificationId || ''));
  const user = state.authUser;
  const sessionId = state.authSessionId;
  if (!item || item.readAt || !user?.uid || !sessionId) return;
  const previousReadAt = item.readAt || null;
  item.readAt = new Date().toISOString();
  if (state.modal?.type === 'notifications') renderModal();
  try {
    await callAppApi('markNotificationRead', { id: String(item.id), expectedUid: user.uid });
  } catch (error) {
    if (state.authSessionId === sessionId && state.authUser?.uid === user.uid) {
      const current = state.notifications.find(row => String(row?.id || '') === String(item.id));
      if (current) current.readAt = previousReadAt;
      if (state.modal?.type === 'notifications') renderModal();
      toast(error?.message || 'تعذر تحديث حالة الإشعار.');
    }
  }
}
function focusSearchInput(selector) {
  const focus=()=>document.querySelector(selector)?.focus();
  if(typeof requestAnimationFrame==='function')requestAnimationFrame(focus);
  else setTimeout(focus,0);
}
function closeModal() {
  if (state.profileCoverBusy && state.modal?.type === 'edit-profile') return;
  const wasEditingProfile = state.modal?.type === 'edit-profile';
  if (wasEditingProfile) {
    disposeProfileAvatarDraft();
    disposeProfileCoverDraft();
  }
  state.modal = null;
  renderModal();
  if (wasEditingProfile) render(false);
}
function incomingObjectLink() {
  const pathMatch = String(location.pathname || '').match(/^\/(profile|post|group)\/(.+)\/?$/);
  const hash = String(location.hash || '');
  const hashMatch = hash.match(/^#(profile|post|group)\/(.+)$/);
  const legacyPostMatch = hash.match(/^#post-(.+)$/);
  const match = pathMatch || hashMatch || (legacyPostMatch ? ['#post', 'post', legacyPostMatch[1]] : null);
  if (!match) return null;
  try { return { type: match[1], id: decodeURIComponent(match[2]) }; }
  catch { return null; }
}
function openIncomingObjectLink() {
  const target = incomingObjectLink();
  if (!target) {
    state.lastIncomingLinkKey = '';
    return false;
  }
  if (!state.authUser) return false;
  const routeKey = `${state.authUser.uid}:${target.type}:${target.id}`;
  if (state.lastIncomingLinkKey === routeKey) return false;
  state.lastIncomingLinkKey = routeKey;
  void openSharedObject(target.type, target.id, { incoming: true });
  return true;
}
window.addEventListener('hashchange', () => {
  if (state.authReady && state.authUser) openIncomingObjectLink();
});
window.addEventListener('popstate', () => {
  if (state.authReady && state.authUser) openIncomingObjectLink();
});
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
function toastAuthResult(arabic, english) {
  toast(`${arabic} · ${english}`);
}
function toastAuthError(error) {
  const copy = authErrorMessages(error);
  toast(`${copy.ar} · ${copy.en}`);
}
function clearAuthFeedback() {
  state.authError = '';
  state.authErrorEnglish = '';
  state.authNotice = '';
  state.authNoticeEnglish = '';
}
function setAuthErrorCopy(arabic, english) {
  state.authError = String(arabic || 'تعذر إتمام العملية.');
  state.authErrorEnglish = String(english || 'Could not complete the request.');
  state.authNotice = '';
  state.authNoticeEnglish = '';
}
function setAuthError(error) {
  const copy = authErrorMessages(error);
  setAuthErrorCopy(copy.ar, copy.en);
}
function setAuthNoticeCopy(arabic, english) {
  state.authNotice = String(arabic || 'تمت العملية.');
  state.authNoticeEnglish = String(english || 'The operation completed.');
  state.authError = '';
  state.authErrorEnglish = '';
}
function authFeedbackMarkup(className, arabic, english) {
  if (!arabic) return '';
  const role = className === 'auth-error' ? 'alert' : 'status';
  return `<p class="${className}" role="${role}"><span>${esc(arabic)}</span><span class="auth-message-english" lang="en" dir="ltr">${esc(english || '')}</span></p>`;
}
function consumeAuthRedirectError() {
  if (typeof window === 'undefined' || !window.location?.href) return false;
  const url = new URL(window.location.href);
  const errorCode = url.searchParams.get('error_code') || url.searchParams.get('error') || '';
  const errorDescription = url.searchParams.get('error_description') || '';
  if (!errorCode && !errorDescription) return false;
  const code = errorCode || 'access_denied';
  const recoveryLink = url.searchParams.get('type') === 'recovery' || code === 'otp_expired';
  state.authMode = recoveryLink ? 'forgot-password' : 'sign-in';
  setAuthError({ code });
  for (const key of ['error', 'error_code', 'error_description', 'error_uri', 'error_source']) url.searchParams.delete(key);
  const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
  window.history?.replaceState?.(window.history.state, '', cleanUrl);
  return true;
}
function rulesPage() {
  return `<div class="rules-page"><header class="rules-header"><span>الشروط</span><button data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button></header><div class="rules-hero"><div class="shield-big">⬟</div><h1>شروط وقوانين المحادثات</h1></div><section class="rules-section"><h2>1. شروط الاستخدام</h2><p>• التفاعل باحترام مع الآخرين والحفاظ على جو إيجابي.</p><p>• يمنع استخدام النقاشات ذات الطابع السياسي أو الديني أو الطائفي أو العرقي إذا كان من شأنها إثارة النزاعات أو التفرقة أو الإخلال بالسلم المجتمعي. يُسمح بالحوار بين أصحاب الخلفيات الفكرية المتقاربة ما دام يتم في إطار الاحترام والتفاهم المتبادل، بعيدًا عن التحزّب أو الاستفزاز أو الإساءة. تُتخذ الإجراءات المناسبة تجاه أي مخالفة تسبب توترًا أو إساءة أو انقسامًا بين المستخدمين، والتي قد تصل إلى الحظر النهائي بدون سابق إنذار.</p><p>• يُحظر استخدام اسم أو وصف مسيء أو محتوى يخالف قوانين المجتمع.</p><h2>2. الخصوصية واحترام الأعضاء</h2><p>• لا تشارك المعلومات الشخصية لأي عضو دون إذنه.</p><p>• حافظ على لغة ودودة وممتعة للجميع.</p></section><div class="rules-actions"><button class="close-rules" data-action="profile-back">إغلاق</button><button class="support-rules" data-action="more-item" data-title="الدعم والمساعدة">الدعم والمساعدة</button></div></div>`;
}
function authLoadingPage() {
  return `<div class="auth-page auth-loading-page"><img class="auth-logo" src="${ASSET('auth-logo.svg')}" alt=""><span class="loading-spinner" aria-hidden="true"></span><p>جارٍ التحقق من تسجيل الدخول…</p></div>`;
}
function authPage() {
  const mode = state.passwordRecoveryPending ? 'recovery' : state.authMode || 'sign-in';
  const busy = state.authBusy;
  const copy = {
    'sign-in': { title: 'مرحبًا بعودتك', description: 'سجّل الدخول إلى حساب انميسا.' },
    'sign-up': { title: 'أنشئ حسابك', description: 'أنشئ حسابًا جديدًا للانضمام إلى مجتمع انميسا.' },
    'forgot-password': { title: 'استعادة كلمة المرور', description: 'أدخل بريدك وسنرسل رابطًا آمنًا لإعادة تعيينها.' },
    recovery: { title: 'اختر كلمة مرور جديدة', description: 'عيّن كلمة مرور جديدة لحسابك ثم تابع تسجيل الدخول.' }
  }[mode] || { title: 'مرحبًا بك في انميسا Anmessa', description: 'سجّل الدخول إلى حسابك للمتابعة.' };
  const emailField = `<label class="auth-field"><span>البريد الإلكتروني</span><input name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required value="${esc(state.authEmail)}" ${busy?'disabled':''}></label>`;
  const passwordFields = `<label class="auth-field"><span>${mode === 'recovery' ? 'كلمة المرور الجديدة' : 'كلمة المرور'}</span><input name="password" type="password" autocomplete="${mode === 'sign-up' ? 'new-password' : mode === 'recovery' ? 'new-password' : 'current-password'}" minlength="8" required ${busy?'disabled':''}></label>`;
  const confirmationField = `<label class="auth-field"><span>تأكيد كلمة المرور</span><input name="passwordConfirm" type="password" autocomplete="new-password" minlength="8" required ${busy?'disabled':''}></label>`;
  let form = '';
  if (mode === 'sign-in') {
    form = `<form class="auth-form" data-auth-form="sign-in" novalidate>${emailField}${passwordFields}<button class="auth-submit" type="submit" ${busy?'disabled':''}>${busy?'جارٍ تسجيل الدخول…':'تسجيل الدخول'}</button></form>`;
  } else if (mode === 'sign-up') {
    form = `<form class="auth-form" data-auth-form="sign-up" novalidate><label class="auth-field"><span>الاسم الظاهر</span><input name="displayName" type="text" autocomplete="name" maxlength="60" value="${esc(state.authDisplayName)}" ${busy?'disabled':''}></label>${emailField}${passwordFields}${confirmationField}<button class="auth-submit" type="submit" ${busy?'disabled':''}>${busy?'جارٍ إنشاء الحساب…':'إنشاء حساب'}</button></form>`;
  } else if (mode === 'forgot-password') {
    form = `<form class="auth-form" data-auth-form="forgot-password" novalidate>${emailField}<button class="auth-submit" type="submit" ${busy?'disabled':''}>${busy?'جارٍ إرسال الرابط…':'إرسال رابط الاستعادة'}</button></form>`;
  } else {
    form = `<form class="auth-form" data-auth-form="recovery" novalidate>${passwordFields}${confirmationField}<button class="auth-submit" type="submit" ${busy?'disabled':''}>${busy?'جارٍ تحديث كلمة المرور…':'حفظ كلمة المرور الجديدة'}</button></form>`;
  }
  const googleButton = mode === 'recovery' ? '' : `<button type="button" class="auth-provider auth-google" data-action="auth-provider" data-provider="google" ${busy?'disabled':''}><svg class="auth-provider-icon google-mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.5 9.5 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.4-4.9l-6.6-5.1c-1.8 1.2-4.1 1.9-6.8 1.9-5.2 0-9.6-3.5-11.2-8.2H5.9v5.2C9.2 39.5 16 44 24 44Z"/><path fill="#FBBC05" d="M12.8 27.7c-.4-1.2-.7-2.4-.7-3.7s.2-2.5.7-3.7v-5.2H5.9C4.5 17.7 3.7 20.7 3.7 24s.8 6.3 2.2 8.9l6.9-5.2Z"/><path fill="#EA4335" d="M24 12.1c3 0 5.6 1 7.7 3l5.8-5.8C34.1 6.1 29.5 4 24 4 16 4 9.2 8.5 5.9 15.1l6.9 5.2c1.6-4.7 6-8.2 11.2-8.2Z"/></svg><span>${busy?'جارٍ الاتصال بجوجل…':'المتابعة باستخدام Google'}</span></button>`;
  let modeLinks = '';
  if (mode === 'sign-in') modeLinks = `<div class="auth-links"><button type="button" data-action="auth-mode" data-mode="forgot-password">نسيت كلمة المرور؟</button><span>ليس لديك حساب؟ <button type="button" data-action="auth-mode" data-mode="sign-up">إنشاء حساب</button></span></div>`;
  else if (mode === 'sign-up') modeLinks = `<div class="auth-links"><span>لديك حساب بالفعل؟ <button type="button" data-action="auth-mode" data-mode="sign-in">تسجيل الدخول</button></span></div>`;
  else if (mode === 'forgot-password') modeLinks = `<div class="auth-links"><button type="button" data-action="auth-mode" data-mode="sign-in">العودة إلى تسجيل الدخول</button></div>`;
  const authErrorMarkup = authFeedbackMarkup('auth-error', state.authError, state.authErrorEnglish);
  const authNoticeMarkup = authFeedbackMarkup('auth-notice', state.authNotice, state.authNoticeEnglish);
  const themeLabel = state.appSettings.lightMode ? 'الوضع الفاتح' : 'الوضع الداكن';
  return `<div class="auth-page"><section class="auth-card"><button type="button" class="auth-theme-toggle" data-action="toggle-theme" aria-label="تغيير المظهر">${icon(state.appSettings.lightMode ? 'sun' : 'moon')}<span>${themeLabel}</span></button><img class="auth-logo" src="${ASSET('auth-logo.svg')}" alt="انميسا Anmessa"><div class="auth-heading"><span class="auth-eyebrow">مجتمع الأنمي الذي تحبه</span><h1>${copy.title}</h1><p>${copy.description}</p></div>${form}${authErrorMarkup}${authNoticeMarkup}${modeLinks}${googleButton}<p class="auth-privacy">لا يمكن دخول صفحات التطبيق قبل إتمام تسجيل الدخول.</p></section></div>`;
}

function sectionDescription(title) {
  const descriptions = {
    'طاقم العمل':'تعرّف على الفرق المسؤولة عن تشغيل المجتمع ومساعدة أعضائه.',
    'الإعدادات':'خصّص تجربتك وإعدادات حسابك.',
    'الدعم والمساعدة':'إجابات سريعة ووسائل مساعدة لاستخدام التطبيق.',
    'المفضلة':'كل العناصر التي حفظتها للرجوع إليها لاحقًا.',
    'قائمة الأنمي والمانجا':'تابع قوائم المشاهدة والقراءة الخاصة بك.',
    'الإحصائيات':'ملخص نشاطك وقوائمك في انميسا.',
    'المراجعات':'مراجعاتك وتقييماتك للأعمال التي تابعتها.',
    'المقالات المحفوظة':'مقالات وضعتها في قائمة الحفظ.',
    'التزيين والديكور':'خصّص ألوان ومظهر التطبيق على هذا الجهاز.',
    'اشتراك بريميوم':'مزايا إضافية قيد التجهيز.',
    'متجر العناصر':'استخدم رصيدك للعناصر المتاحة في التطبيق.',
    'الفعاليات':'أنشطة وتحديات مجتمع انميسا.',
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
    'الأشخاص':'تعرّف على الأشخاص المنشورين في هذا القسم.',
    'الاقتباسات':'اقتباسات قصيرة من عالم الأنمي والمجتمع.',
    'العروض':'العروض والحملات المنشورة من لوحة الإدارة.',
    'العروض الترويجية':'العروض والحملات المنشورة من لوحة الإدارة.',
    'القصص':'قصص منشورة من فريق التطبيق.',
    'الفيديوهات':'مقاطع قصيرة وعروض ترويجية.'
  };
  return descriptions[title] || 'استكشف هذا القسم وتفاعل مع محتواه.';
}
function sectionHeader(title) {
  return `<header class="section-page-header"><button class="section-back" data-action="profile-back" aria-label="رجوع">${icon('arrow')}</button><div class="section-page-title"><h1>${esc(title)}</h1><p>${esc(sectionDescription(title))}</p></div><button class="section-search" data-action="section-search" aria-label="بحث في القسم">${icon('search')}</button></header>`;
}
function categoryCard(item, type) {
  const image = item.img || item.image || item.avatar || '';
  const title=item.title||item.name||'';
  const subtitle = item.subtitle || item.type || item.category || item.status || item.role || '';
  const action='item-detail';
  const target=`data-type="${esc(type)}" data-id="${esc(item.id||item.name||title)}"`;
  return `<button class="catalog-card" data-action="${action}" ${target}><div class="catalog-image">${image ? `<img src="${ASSET(image)}" alt="${esc(title)}" loading="lazy">` : `<span class="catalog-image-placeholder" aria-hidden="true">${icon(type === 'article' ? 'review' : type === 'person' ? 'user' : 'stack')}</span>`}</div><strong>${esc(title)}</strong><small>${esc(subtitle)}</small></button>`;
}
function catalogGrid(items, type) {
  if (!items.length) return emptyState('لا توجد عناصر هنا بعد.');
  return `<div class="catalog-grid">${items.map(item => categoryCard(item,type)).join('')}</div>`;
}
function normalizeManagedGroup(group) {
  return {
    ...group,
    name: group.title || group.name || 'مجموعة انميسا',
    title: group.description || group.summary || 'مجموعة مجتمعية',
    count: group.memberCount ?? group.count ?? group.members ?? '',
    members: group.memberCount ?? group.members ?? group.count ?? '',
    img: group.imageUrl || group.img || '',
    managed: true
  };
}
function getManagedGroups() {
  const remote = state.remoteCatalog.groups.map(normalizeManagedGroup);
  const seenIds = new Set();
  return [...remote, ...groups, ...state.customGroups].filter(group => {
    const id = String(group?.id || '');
    if (!id) return true;
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });
}
function getManagedEvents() {
  return state.remoteCatalog.events.map(event => ({
    ...event,
    date: event.startsAt || event.date || '',
    image: event.imageUrl || event.image || '',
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
  const imageFields = item => ({
    ...item,
    img: item.imageUrl || item.image || item.img || '',
    image: item.imageUrl || item.image || item.img || ''
  });
  if (type === 'anime') return state.remoteCatalog.anime.map(item => ({
    ...imageFields(item),
    type: 'أنمي',
    subtitle: [item.year, item.airingStatus === 'upcoming' ? 'قادم' : item.airingStatus === 'finished' ? 'مكتمل' : item.airingStatus === 'ongoing' ? 'مستمر' : ''].filter(Boolean).join(' · ')
  }));
  if (type === 'manga') return state.remoteCatalog.manga.map(item => ({
    ...imageFields(item),
    type: 'مانجا',
    subtitle: [item.year, item.publicationStatus].filter(Boolean).join(' · ')
  }));
  if (type === 'article') return state.remoteCatalog.news.map(item => ({
    ...imageFields(item),
    category: item.category || 'خبر',
    date: item.publishedAt || item.date || '',
    summary: item.summary || item.content || item.description || '',
    subtitle: [item.category || 'خبر', item.publishedAt || item.date].filter(Boolean).join(' · ')
  }));
  if (type === 'character') return state.remoteCatalog.characters.map(item => ({
    ...imageFields(item),
    subtitle: [item.animeTitle, item.role].filter(Boolean).join(' · '),
    type: 'شخصية'
  }));
  if (type === 'company') return state.remoteCatalog.companies.map(item => ({
    ...imageFields(item),
    subtitle: [item.country, item.website].filter(Boolean).join(' · '),
    type: 'شركة'
  }));
  if (type === 'person') return state.remoteCatalog.people.map(item => ({
    ...imageFields(item),
    name: item.title || item.name || '',
    bio: item.bio || item.description || item.summary || '',
    subtitle: [item.category, item.handle].filter(Boolean).join(' · '),
    type: 'شخص'
  }));
  if (type === 'staff') return state.remoteCatalog.staff.map(item => ({
    ...imageFields(item),
    subtitle: [item.role, item.handle].filter(Boolean).join(' · '),
    type: 'طاقم العمل'
  }));
  if (type === 'story') return state.remoteCatalog.stories.map(item => ({
    ...imageFields(item),
    name: item.authorName || item.title,
    subtitle: item.authorName || '',
    type: 'قصة'
  }));
  if (type === 'promotion') return [
    ...state.remoteCatalog.promotions.map(item => ({ ...imageFields(item), id: `promotions:${item.id}`, sourceId: item.id, sourceCollection: 'promotions', subtitle: 'عرض مميز', type: 'عرض' })),
    ...state.remoteCatalog.home_banners.map(item => ({ ...imageFields(item), id: `home_banners:${item.id}`, sourceId: item.id, sourceCollection: 'home_banners', subtitle: 'واجهة رئيسية', type: 'عرض' }))
  ];
  if (type === 'quote') return state.remoteCatalog.quotes.map(item => ({
    ...imageFields(item),
    text: item.text || item.title,
    subtitle: [item.author, item.source].filter(Boolean).join(' · '),
    type: 'اقتباس'
  }));
  return [];
}

function getManagedQuotes() { return getCatalogItems('quote'); }
function getManagedFaqs() { return state.remoteCatalog.support_faqs; }
function getManagedStoreItems() {
  return state.remoteCatalog.store_items.map(item => ({ ...item, cost: Math.max(0, Number(item.cost) || 0), icon: item.icon || 'spark' }));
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
  const sectionTypes={ 'الأنمي':['anime'],'المانجا':['manga'],'المقالات':['article'],'الشخصيات':['character'],'الشركات':['company'],'الأشخاص':['person'],'الاقتباسات':['quote'],'العروض':['promotion'],'القصص':['story'],'طاقم العمل':['staff'] };
  const types=sectionTypes[sectionTitle]||['anime','manga','article','character','company','person','quote','promotion','story','staff'];
  const results=types.flatMap(type=>getCatalogItems(type).map(item=>({type,item})))
    .map(result=>{
      const {item}=result;
      const title=normalizeSearchText(item.title||item.name||'');
      const haystack=normalizeSearchText([item.title,item.name,item.subtitle,item.status,item.category,item.handle,item.summary,item.description,item.text,item.author,item.source,item.bio].filter(Boolean).join(' '));
      return {...result,title,haystack,rank:title===term?0:title.startsWith(term)?1:title.includes(term)?2:3};
    })
    .filter(result=>result.haystack.includes(term))
    .sort((a,b)=>a.rank-b.rank)
    .slice(0,10);
  if(!results.length)return '<p class="search-empty" role="status">لا توجد نتائج مطابقة.</p>';
  return results.map(({type,item})=>{
    const title=item.title||item.name||'';
    const action='item-detail';
    const target=`data-type="${esc(type)}" data-id="${esc(item.id||item.name||title)}"`;
    return `<button type="button" class="search-result" data-action="${action}" ${target}>${avatar(item.img||item.image||item.avatar||'',title,'search-result-avatar')}<span><strong>${esc(title)}</strong><small>${esc(item.subtitle||item.type||item.handle||'')}</small></span>${icon('chevron')}</button>`;
  }).join('');
}
function sectionContent(title) {
  if (title === 'طاقم العمل') {
    const staff = getCatalogItems('staff');
    return staff.length ? catalogGrid(staff, 'staff') : emptyState('لا توجد أسماء منشورة في طاقم العمل بعد.');
  }
  if (title === 'الدعم والمساعدة') {
    const faqs = getManagedFaqs();
    return `<div class="support-card"><div class="support-intro">${icon('help')}<span>كيف نقدر نساعدك؟</span></div>${faqs.length ? faqs.map((faq,index)=>`<button class="faq-row ${state.openFaqIndex===index?'open':''}" data-action="support-faq" data-index="${index}"><span>${esc(faq.title)}</span>${icon('chevron')}<small>${state.openFaqIndex===index?esc(faq.answer || ''):''}</small></button>`).join('') : '<p class="section-note">لا توجد أسئلة شائعة منشورة بعد.</p>'}<button class="support-contact" data-action="staff-contact" data-id="support">تواصل مع الدعم</button></div>`;
  }
  if (title === 'الإعدادات') return `<div class="settings-card"><button class="settings-row" data-action="setting-toggle" data-setting="notifications"><span>${icon('bell')}<span><strong>الإشعارات</strong><small>تنبيهات التطبيق على هذا الجهاز</small></span></span><i class="setting-switch ${state.appSettings.notifications?'on':''}"></i></button><button class="settings-row" data-action="setting-toggle" data-setting="privateProfile"><span>${icon('shield')}<span><strong>حساب خاص</strong><small>تفعيل الخصوصية على هذا الجهاز</small></span></span><i class="setting-switch ${state.appSettings.privateProfile?'on':''}"></i></button><button class="settings-row" data-action="toggle-theme"><span>${icon('moon')}<span><strong>المظهر</strong><small>${state.appSettings.lightMode?'فاتح':'داكن'}</small></span></span>${icon('chevron')}</button><button class="settings-row" data-action="language"><span>${icon('globe')}<span><strong>اللغة</strong><small>${esc(state.language)}</small></span></span>${icon('chevron')}</button><button class="settings-row" data-action="auth-sign-out"><span>${icon('user')}<span><strong>تسجيل الخروج</strong><small>إنهاء الجلسة على هذا الجهاز</small></span></span>${icon('chevron')}</button></div>`;
  if (title === 'متجر العناصر') {
    const items = getManagedStoreItems();
    return `<div class="store-balance"><span>رصيدك</span><strong>${walletBalanceText()} <i>🪙</i></strong>${walletRetryButton()}</div>${items.length ? `<div class="store-grid">${items.map(item=>`<article class="store-card">${item.imageUrl ? `<img class="store-item-image" src="${ASSET(item.imageUrl)}" alt="${esc(item.title)}" loading="lazy">` : `<span class="store-item-icon">${icon(item.icon)}</span>`}<strong>${esc(item.title)}</strong><small>${item.cost} عملة</small>${item.description ? `<p>${esc(item.description)}</p>` : ''}<button data-action="buy-item" data-id="${esc(item.id)}" ${state.walletStatus !== 'ready' || state.purchasedItems.has(item.id)?'disabled':''}>${state.purchasedItems.has(item.id)?'تم الشراء ✓':state.walletStatus==='ready'?'شراء':'جار التحقق من الرصيد'}</button></article>`).join('')}</div>` : emptyState('لا توجد عناصر متاحة في المتجر بعد.')}`;
  }
  if (title === 'المقالات المحفوظة') {
    const items = getCatalogItems('article').filter(article => state.savedPosts.has(article.id));
    return items.length ? catalogGrid(items,'article') : emptyState('لم تحفظ أي مقالات بعد.');
  }
  if (title === 'التزيين والديكور') return `<div class="settings-card"><div class="settings-row"><span>${icon('moon')}<span><strong>المظهر الحالي</strong><small>${state.appSettings.lightMode?'فاتح':'داكن'}</small></span></span><button class="detail-primary" style="width:auto;padding:0 14px" data-action="toggle-theme">تغيير</button></div></div>`;
  if (title === 'اشتراك بريميوم') return `<div class="section-empty"><h2>مزايا بريميوم</h2><p>لم يتم تفعيل الاشتراكات أو الدفع داخل التطبيق بعد.</p><button data-action="more-item" data-title="متجر العناصر">استكشف متجر العناصر</button></div>`;
  if (title === 'الفعاليات') {
    const events = getManagedEvents();
    return events.length ? `<div class="events-list">${events.map(event=>`<article class="event-page-card">${event.image ? `<img src="${ASSET(event.image)}" alt="${esc(event.title)}">` : ''}<div><small>${esc(event.date)}</small><h2>${esc(event.title)}</h2><p>${esc(event.description)}</p><button data-action="join-event" data-id="${esc(event.id)}">${state.registeredEvents.has(event.id)?'تم الانضمام ✓':'انضم إلى الفعالية'}</button></div></article>`).join('')}</div>` : emptyState('لا توجد فعاليات منشورة بعد.');
  }
  if (title === 'أعلى المساهمين') return emptyState('لا توجد بيانات مساهمين بعد.');
  if (title === 'المفضلة') return state.favoriteItems.length ? `<div class="saved-grid">${state.favoriteItems.map(item=>`<article class="saved-card">${categoryCard(item,item.kind||'anime')}<button data-action="remove-favorite" data-id="${esc(item.key)}" aria-label="إزالة من المفضلة">إزالة</button></article>`).join('')}</div>` : emptyState('لم تحفظ أي عناصر في المفضلة بعد.');
  if (title === 'قائمة الأنمي والمانجا') {
    const kind = state.libraryFilter === 'manga' ? 'manga' : 'anime';
    const list = state.library[kind] || [];
    return `<div class="library-tabs"><button class="${kind==='anime'?'active':''}" data-action="library-tab" data-tab="anime">الأنمي</button><button class="${kind==='manga'?'active':''}" data-action="library-tab" data-tab="manga">المانجا</button></div>${list.length?`<div class="library-list">${list.map((item,index)=>`<article class="library-row">${avatar(item.img||item.image||'',item.title,'library-cover')}<span><strong>${esc(item.title)}</strong><small>${kind==='anime'?'أنمي':'مانجا'} · ${esc(item.status||'أشاهدها حالياً')}</small></span><button data-action="library-status" data-kind="${kind}" data-index="${index}" data-item-id="${esc(item.id)}">${icon('chevronDown')}</button><button data-action="library-remove" data-kind="${kind}" data-index="${index}" data-item-id="${esc(item.id)}" aria-label="إزالة">${icon('trash')}</button></article>`).join('')}</div>`:emptyState(kind==='anime'?'قائمة الأنمي فارغة. أضف عملًا من صفحة الأنمي.':'قائمة المانجا فارغة. أضف عنوانًا من صفحة المانجا.')}`;
  }
  if (title === 'الإحصائيات') return `<div class="stats-summary"><article><strong>${state.favoriteItems.length}</strong><span>المفضلة</span></article><article><strong>${state.library.anime.length}</strong><span>أنمي في القائمة</span></article><article><strong>${state.library.manga.length}</strong><span>مانجا في القائمة</span></article><article><strong>${ownPosts().length}</strong><span>منشوراتي</span></article></div><p class="section-note">تتحدث الأرقام تلقائيًا عند إضافة العناصر أو نشر محتوى.</p>`;
  if (title === 'المراجعات') return `<div class="review-toolbar"><p>شارك رأيك في أنمي أو مانجا.</p><button data-action="review-create">كتابة مراجعة</button></div>${state.reviews.length?`<div class="review-list">${state.reviews.map(review=>`<article class="review-card"><div><strong>${esc(review.title)}</strong><span>${'★'.repeat(review.rating)}${'☆'.repeat(5-review.rating)}</span></div><p>${esc(review.text)}</p></article>`).join('')}</div>`:emptyState('لا توجد مراجعات بعد.','review')}`;
  if (title === 'المنشورات المحفوظة' || title === 'الريلز المحفوظة' || title === 'المنشورات المخفية' || title === 'أرشيف المنشورات') {
    const allPosts = [...state.cloudPosts, ...state.userPosts];
    const wanted = title==='المنشورات المحفوظة' ? state.savedPosts : title==='المنشورات المخفية' ? state.hiddenPosts : title==='أرشيف المنشورات' ? new Set(ownPosts().map(post=>post.id)) : state.savedReels;
    const items = allPosts.filter(post => wanted.has(post.id) && (title !== 'الريلز المحفوظة' || post.mediaKind === 'video'));
    const savedArticles = title==='المنشورات المحفوظة' ? getCatalogItems('article').filter(article=>state.savedPosts.has(article.id)) : [];
    return items.length || savedArticles.length ? `${items.map(renderPost).join('')}${savedArticles.map(article=>categoryCard(article,'article')).join('')}` : emptyState('لا توجد عناصر في هذا القسم بعد.');
  }
  if (title === 'الأنمي') return `${renderManagedSeasonShelf()}${catalogGrid(getCatalogItems('anime'),'anime')}`;
  if (title === 'المانجا') return catalogGrid(getCatalogItems('manga'),'manga');
  if (title === 'المقالات') return catalogGrid(getCatalogItems('article'),'article');
  if (title === 'الشخصيات') return catalogGrid(getCatalogItems('character'),'character');
  if (title === 'الشركات') return catalogGrid(getCatalogItems('company'),'company');
  if (title === 'الأشخاص' || title === 'المتابعون' || title === 'أتابع' || title === 'الأعضاء') return catalogGrid(getCatalogItems('person'),'person');
  if (title === 'الاقتباسات') {
    const quotes = getManagedQuotes();
    return quotes.length ? `<div class="quote-list">${quotes.map((quote,index)=>`<article class="quote-card"><p>«${esc(quote.text)}»</p>${quote.author || quote.source ? `<small>${esc([quote.author,quote.source].filter(Boolean).join(' · '))}</small>` : ''}<button data-action="share-quote" data-index="${index}">${icon('share')} مشاركة الاقتباس</button></article>`).join('')}</div>` : emptyState('لا توجد اقتباسات منشورة بعد.');
  }
  if (title === 'القصص') return catalogGrid(getCatalogItems('story'), 'story');
  if (title === 'العروض' || title === 'العروض الترويجية') return catalogGrid(getCatalogItems('promotion'), 'promotion');
  if (title === 'الفيديوهات') {
    const videos = publishedVideoPosts();
    return videos.length ? videos.map(renderPost).join('') : `<div class="section-feature-card section-feature-empty">${icon('reel')}<span>لا توجد مقاطع منشورة بعد.</span></div>`;
  }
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

function composerMentionsMarkup() {
  return state.composer.mentions.map(mention => `<span class="compose-chip">${avatar(mention.avatar || '', mention.name, 'compose-chip-avatar')}<span>@${esc(mention.name)}</span><button type="button" data-action="remove-compose-mention" data-uid="${esc(mention.uid)}" aria-label="إزالة الإشارة">×</button></span>`).join('');
}
function composerLinksMarkup() {
  const labels = { profile: 'ملف', post: 'منشور', group: 'مجموعة' };
  return state.composer.links.map(link => `<span class="compose-chip compose-link-chip"><span class="compose-chip-kind">${labels[link.type] || 'رابط'}</span><span>${esc(link.title || link.id)}</span><button type="button" data-action="remove-compose-link" data-target-type="${esc(link.type)}" data-target-id="${esc(link.id)}" aria-label="إزالة الرابط">×</button></span>`).join('');
}
function composerMentionSuggestionsMarkup() {
  const composer = state.composer;
  if (!composer.mentionOpen) return '';
  if (composer.mentionLoading) return '<div class="compose-search-state">جار البحث عن ملفات عامة…</div>';
  if (composer.mentionError) return `<div class="compose-search-state error">${esc(composer.mentionError)}</div>`;
  if (!composer.mentionResults.length) return '<div class="compose-search-state">لا توجد ملفات عامة مطابقة.</div>';
  return composer.mentionResults.map(user => `<button type="button" class="compose-picker-result" data-action="compose-mention-select" data-uid="${esc(user.uid)}">${avatar(user.avatar, user.name, 'compose-picker-avatar')}<span><strong>${esc(user.name)}</strong><small>ذكر في المنشور</small></span>${icon('plus')}</button>`).join('');
}
function composerLinkResultsMarkup() {
  const composer = state.composer;
  if (composer.linkLoading) return '<div class="compose-search-state">جار البحث عن روابط عامة…</div>';
  if (composer.linkError) return `<div class="compose-search-state error">${esc(composer.linkError)}</div>`;
  if (!composer.linkResults.length) return '<div class="compose-search-state">لا توجد نتائج عامة مطابقة.</div>';
  return composer.linkResults.map(link => {
    const selected = composer.links.some(item => item.type === link.type && item.id === link.id);
    return `<button type="button" class="compose-picker-result" data-action="compose-link-select" data-target-type="${esc(link.type)}" data-target-id="${esc(link.id)}" ${selected ? 'disabled' : ''}><span class="compose-picker-icon">${link.imageUrl ? `<img src="${ASSET(link.imageUrl)}" alt="" loading="lazy">` : icon(link.type === 'profile' ? 'user' : link.type === 'post' ? 'review' : 'users')}</span><span><strong>${esc(link.title)}</strong><small>${esc(selected ? 'أُضيف بالفعل' : link.subtitle || ({ profile: 'ملف شخصي', post: 'منشور', group: 'مجموعة' })[link.type])}</small></span>${selected ? icon('check') : icon('plus')}</button>`;
  }).join('');
}
function composerLinkPickerMarkup() {
  const composer = state.composer;
  const types = [['profile', 'ملف شخصي'], ['post', 'منشور'], ['group', 'مجموعة']];
  return `<div class="compose-link-picker"><div class="compose-link-tabs">${types.map(([type, label]) => `<button type="button" class="compose-link-tab ${composer.linkType === type ? 'active' : ''}" data-action="compose-link-type" data-type="${type}">${label}</button>`).join('')}</div><label class="compose-link-search">${icon('search')}<input type="search" data-bind="compose-link-search" value="${esc(composer.linkQuery)}" placeholder="ابحث عن ${types.find(([type]) => type === composer.linkType)?.[1] || 'رابط'}" autocomplete="off"></label><div class="compose-link-results" id="compose-link-results" aria-live="polite">${composerLinkResultsMarkup()}</div></div>`;
}
function refreshComposerSelections() {
  const mentions = document.getElementById('compose-mention-selections');
  const links = document.getElementById('compose-link-selections');
  if (mentions) mentions.innerHTML = composerMentionsMarkup();
  if (links) links.innerHTML = composerLinksMarkup();
}
function refreshComposerMentionSuggestions() {
  const results = document.getElementById('compose-mention-results');
  if (results) results.innerHTML = composerMentionSuggestionsMarkup();
}
function refreshComposerLinkPicker() {
  const picker = document.getElementById('compose-link-picker');
  if (!picker) return;
  picker.innerHTML = state.composer.showLinkPicker ? composerLinkPickerMarkup() : '';
}
function refreshComposerLinkResults() {
  const results = document.getElementById('compose-link-results');
  if (results) results.innerHTML = composerLinkResultsMarkup();
}
function updateComposerMentionSearch(textarea) {
  const composer = state.composer;
  const caret = Number.isInteger(textarea.selectionStart) ? textarea.selectionStart : textarea.value.length;
  const prefix = textarea.value.slice(0, caret);
  const atIndex = prefix.lastIndexOf('@');
  const query = atIndex >= 0 ? prefix.slice(atIndex + 1) : '';
  const preceding = atIndex > 0 ? prefix[atIndex - 1] : '';
  if (atIndex < 0 || (preceding && !/\s/u.test(preceding)) || query.length > 60 || /[@\n]/u.test(query)) {
    clearTimeout(composer.mentionTimer);
    composer.mentionRequest += 1;
    composer.mentionOpen = false;
    composer.mentionLoading = false;
    composer.mentionResults = [];
    composer.mentionRange = null;
    refreshComposerMentionSuggestions();
    return;
  }
  composer.mentionOpen = true;
  composer.mentionRange = { start: atIndex, end: caret };
  composer.mentionQuery = query.trim();
  composer.mentionLoading = true;
  composer.mentionError = '';
  composer.mentionResults = [];
  const requestId = ++composer.mentionRequest;
  clearTimeout(composer.mentionTimer);
  refreshComposerMentionSuggestions();
  composer.mentionTimer = setTimeout(async () => {
    try {
      const results = await searchPublicProfiles(composer.mentionQuery);
      if (state.composer !== composer || composer.mentionRequest !== requestId || state.modal?.type !== 'compose') return;
      composer.mentionResults = results;
      composer.mentionLoading = false;
      refreshComposerMentionSuggestions();
    } catch (error) {
      if (state.composer !== composer || composer.mentionRequest !== requestId) return;
      composer.mentionLoading = false;
      composer.mentionError = error?.message || 'تعذر البحث عن الملفات العامة.';
      refreshComposerMentionSuggestions();
    }
  }, 180);
}
function selectedComposerLink(type, id) {
  return state.composer.linkResults.find(link => link.type === type && link.id === id) || null;
}
async function loadComposerLinkResults() {
  const composer = state.composer;
  if (!composer.showLinkPicker) return;
  const requestId = ++composer.linkRequest;
  const userId = state.authUser?.uid;
  composer.linkLoading = true;
  composer.linkError = '';
  refreshComposerLinkResults();
  try {
    const search = normalizeSearchText(composer.linkQuery);
    let results = [];
    if (composer.linkType === 'profile') {
      const profiles = await searchPublicProfiles(composer.linkQuery);
      results = profiles.map(profile => ({
        type: 'profile',
        id: profile.uid,
        title: profile.name,
        subtitle: 'ملف شخصي عام',
        imageUrl: profile.avatar || ''
      }));
    } else if (composer.linkType === 'post') {
      if (!Array.isArray(composer.postOptions)) composer.postOptions = await loadPublicPosts();
      results = composer.postOptions
        .filter(post => !search || normalizeSearchText(`${post.name || ''} ${post.text || ''}`).includes(search))
        .map(post => ({
          type: 'post',
          id: String(post.id || ''),
          title: String(post.text || 'منشور عام').trim().replace(/\s+/g, ' ').slice(0, 100) || 'منشور عام',
          subtitle: post.name ? `منشور بواسطة ${post.name}` : 'منشور عام',
          imageUrl: post.avatar || ''
        }));
    } else {
      if (!Array.isArray(composer.groupOptions)) {
        const groups = state.remoteCatalogLoaded ? state.remoteCatalog.groups : await loadPublicGroups();
        composer.groupOptions = groups.map(group => ({
          type: 'group',
          id: String(group.id || ''),
          title: String(group.title || group.name || 'مجموعة'),
          subtitle: String(group.description || group.summary || 'مجموعة عامة'),
          imageUrl: String(group.imageUrl || group.img || '')
        })).filter(group => group.id);
      }
      results = composer.groupOptions.filter(group => !search || normalizeSearchText(`${group.title} ${group.subtitle}`).includes(search));
    }
    if (state.composer !== composer || composer.linkRequest !== requestId || state.authUser?.uid !== userId) return;
    composer.linkResults = results.slice(0, 8);
    composer.linkLoading = false;
    refreshComposerLinkResults();
  } catch (error) {
    if (state.composer !== composer || composer.linkRequest !== requestId) return;
    composer.linkLoading = false;
    composer.linkError = error?.message || 'تعذر تحميل الروابط العامة.';
    refreshComposerLinkResults();
  }
}
function selectComposerMention(uid) {
  const composer = state.composer;
  const user = composer.mentionResults.find(item => item.uid === uid);
  const textarea = document.querySelector('[data-bind="compose-text"]');
  if (!user || !textarea) return;
  if (composer.mentions.some(item => item.uid !== user.uid && item.name === user.name)) return toast('اختر شخصًا واحدًا لكل اسم عرض لتجنّب التباس الإشارة.');
  if (!composer.mentions.some(item => item.uid === user.uid) && composer.mentions.length >= 10) return toast('يمكن ذكر عشرة أشخاص كحد أقصى.');
  const range = composer.mentionRange || { start: textarea.selectionStart, end: textarea.selectionStart };
  const token = `@${user.name}`;
  const replacement = `${token} `;
  const nextText = `${textarea.value.slice(0, range.start)}${replacement}${textarea.value.slice(range.end)}`;
  if (nextText.length > 1200) return toast('لا توجد مساحة كافية لإضافة الإشارة.');
  composer.text = nextText;
  if (!composer.mentions.some(item => item.uid === user.uid)) composer.mentions.push(user);
  textarea.value = nextText;
  textarea.focus();
  const caret = range.start + replacement.length;
  textarea.setSelectionRange(caret, caret);
  composer.mentionOpen = false;
  composer.mentionLoading = false;
  composer.mentionResults = [];
  composer.mentionRange = null;
  composer.mentionRequest += 1;
  refreshComposerMentionSuggestions();
  refreshComposerSelections();
}
function selectComposerLink(type, id) {
  const composer = state.composer;
  const link = selectedComposerLink(type, id);
  if (!link) return;
  if (composer.links.length >= 5) return toast('يمكن إضافة خمسة روابط كحد أقصى.');
  if (composer.links.some(item => item.type === type && item.id === id)) return;
  composer.links.push(link);
  composer.linkQuery = '';
  refreshComposerSelections();
  refreshComposerLinkPicker();
  void loadComposerLinkResults();
}
function profileAvatarEditorMarkup() {
  const draft = state.profileAvatarDraft || { objectUrl: currentAccountAvatar(), file: null, zoom: 1 };
  const hasImage = Boolean(draft.objectUrl);
  const canAdjust = Boolean(draft.file && !draft.error);
  const status = draft.error
    ? 'تعذر فتح الصورة المحددة؛ اختر صورة أخرى.'
    : canAdjust
      ? 'اسحب الصورة داخل الإطار الدائري لتحريك القص، واستخدم شريط التقريب لضبطه.'
      : hasImage ? 'هذه هي الصورة الحالية. اختر صورة من الهاتف لمعاينتها وقصّها.' : 'اختر صورة من الهاتف لتظهر هنا معاينة دائرية.';
  const previewImage = hasImage
    ? `<img id="profile-avatar-preview-image" class="${canAdjust?'profile-avatar-crop-image':''}" src="${esc(draft.objectUrl)}" alt="معاينة الصورة الشخصية داخل إطار دائري" draggable="false">`
    : `<div class="profile-avatar-preview-empty">${icon('user')}<span>معاينة الصورة الشخصية</span></div>`;
  return `<div class="profile-avatar-editor">
    <input class="chat-file-input" type="file" id="profile-avatar-input" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" tabindex="-1" aria-hidden="true">
    <div class="profile-avatar-preview ${hasImage?'has-image':''} ${canAdjust?'is-adjustable':''}" id="profile-avatar-preview">${previewImage}<span class="profile-avatar-crop-hint" ${canAdjust?'':'hidden'}>اسحب الصورة لتحريك القص</span></div>
    <div class="profile-avatar-editor-actions"><button type="button" class="profile-avatar-choose" data-action="profile-avatar-choose">${icon('image')}<span>${draft.file?'اختيار صورة أخرى من الهاتف':'اختيار صورة من الهاتف'}</span></button><small id="profile-avatar-status" role="status">${status}</small></div>
    <label class="profile-cover-zoom-label" for="profile-avatar-zoom"><span>ضبط التقريب</span><input type="range" id="profile-avatar-zoom" data-bind="profile-avatar-zoom" min="1" max="3" step="0.01" value="${Number(draft.zoom) || 1}" aria-label="تقريب الصورة الشخصية" ${canAdjust?'':'disabled'}></label>
    <p class="profile-cover-crop-help">حرّك الصورة داخل الدائرة لاختيار الجزء الظاهر. سيتم حفظ القصّ كما يظهر في المعاينة.</p>
  </div>`;
}
function profileCoverEditorMarkup() {
  const draft = state.profileCoverDraft || { objectUrl: state.profileCover || '', file: null, zoom: 1, remove: false };
  const hasImage = !draft.remove && Boolean(draft.objectUrl);
  const canAdjust = Boolean(draft.file && !draft.remove);
  const canRemove = Boolean(state.profileCoverMediaId || state.profileCover || draft.file);
  const status = draft.remove
    ? 'سيُحذف غلاف Supabase الحالي عند حفظ التغييرات.'
    : canAdjust
      ? 'اسحب الصورة داخل الإطار لتحريك القص، واستخدم شريط التقريب لضبطه.'
      : hasImage ? 'اختر صورة جديدة من الهاتف لمعاينة الغلاف وضبط القص.' : 'اختر صورة من الهاتف لتظهر هنا معاينة الغلاف.';
  const previewImage = hasImage
    ? `<img id="profile-cover-preview-image" class="${canAdjust?'profile-cover-crop-image':''}" src="${esc(draft.objectUrl)}" alt="معاينة غلاف الملف الشخصي" draggable="false">`
    : `<div class="profile-cover-preview-empty">${icon('background')}<span>معاينة غلاف الملف الشخصي</span></div>`;
  return `<div class="profile-cover-editor">
    <input class="chat-file-input" type="file" id="profile-cover-input" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" tabindex="-1" aria-hidden="true">
    <div class="profile-cover-preview ${hasImage?'has-image':''} ${canAdjust?'is-adjustable':''}" id="profile-cover-preview">${previewImage}<span class="profile-cover-crop-hint" ${canAdjust?'':'hidden'}>اسحب الصورة لتحريكها</span></div>
    <div class="profile-cover-editor-actions"><button type="button" class="profile-cover-choose" data-action="profile-cover-choose">${icon('image')}<span>${hasImage?'اختيار صورة أخرى من الهاتف':'اختيار صورة من الهاتف'}</span></button><button type="button" class="profile-cover-remove" data-action="profile-cover-remove" ${canRemove?'':'disabled'}>${draft.remove?'إلغاء الإزالة':'إزالة الغلاف'}</button><small id="profile-cover-status" role="status">${status}</small></div>
    <label class="profile-cover-zoom-label" for="profile-cover-zoom"><span>ضبط التقريب</span><input type="range" id="profile-cover-zoom" data-bind="profile-cover-zoom" min="1" max="3" step="0.01" value="${Number(draft.zoom) || 1}" aria-label="تقريب صورة الغلاف" ${canAdjust?'':'disabled'}></label>
    <p class="profile-cover-crop-help">حرّك الصورة داخل الإطار لاختيار الجزء الظاهر. سيتم حفظ القصّ كما يظهر في المعاينة.</p>
  </div>`;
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
    const accounts = knownAccountsForDisplay();
    const accountRows = accounts.length
      ? accounts.map(item => {
        const active = item.uid === account?.uid;
        return `<div class="account-row ${active?'current-account-row':''}"><button type="button" class="account-switch-target" data-action="switch-account" data-uid="${esc(item.uid)}" data-email="${esc(item.email)}" ${active?'aria-current="true"':''}>${avatar(item.photoURL,item.displayName||item.email,'avatar')}<span class="account-meta"><strong>${esc(item.displayName||item.email)}</strong><small dir="ltr">${esc(item.email)}</small></span><span class="account-select">${active?icon('checkCircle'):'تبديل'}</span></button>${active?'':`<button type="button" class="account-remove" data-action="remove-account" data-uid="${esc(item.uid)}" aria-label="إزالة ${esc(item.email)} من هذا الجهاز">×</button>`}</div>`;
      }).join('')
      : `<div class="account-row"><div class="account-meta"><strong>لا توجد حسابات محفوظة على هذا الجهاز.</strong><small>أضف حساب Google للمتابعة.</small></div></div>`;
    const accountAction = accounts.length < MAX_KNOWN_ACCOUNTS
      ? `<button type="button" class="account-add" data-action="add-account">${account?'إضافة حساب آخر':'تسجيل الدخول باستخدام Google'} <span>(${accounts.length}/${MAX_KNOWN_ACCOUNTS})</span></button>`
      : `<button type="button" class="account-add" disabled>اكتمل الحد الأقصى للحسابات (${MAX_KNOWN_ACCOUNTS})</button>`;
    const signOutAction = account ? `<button type="button" class="account-signout" data-action="auth-sign-out">تسجيل الخروج من الحساب الحالي</button>` : '';
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet account-sheet" data-stop><div class="sheet-handle" style="background:rgba(255,255,255,.75)"></div><div class="sheet-title"><span>تبديل الحسابات</span><button class="sheet-close" data-action="close-modal" aria-label="إغلاق الحسابات">×</button></div><p class="account-limit-note">يمكن حفظ حتى ${MAX_KNOWN_ACCOUNTS} حسابات على هذا الجهاز. الإزالة تحذف الاختصار المحلي فقط ولا تحذف حساب Google.</p><div class="account-card">${accountRows}</div>${accountAction}${signOutAction}<div class="account-privacy-note">بيانات تسجيل الدخول لا تُحفظ هنا؛ تتم المصادقة مباشرة عبر Google.</div></section></div>`;
  } else if (type === 'search') {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>بحث</span><button class="sheet-close" data-action="close-modal" aria-label="إغلاق البحث">×</button></div><label class="member-search">${icon('search')}<input type="search" data-bind="global-search" aria-label="بحث في التطبيق" autocomplete="off" autocapitalize="off" enterkeyhint="search" placeholder="ابحث عن أنمي، شخصيات، مقالات أو أعضاء..."></label><div class="search-results" id="global-search-results" aria-live="polite"></div><div class="more-list" style="padding:4px 0">${[['الأنمي','stack'],['المقالات','review'],['الشخصيات','user'],['الأشخاص','users']].map(([label,ico])=>`<button type="button" class="more-list-item" data-action="more-item" data-title="${label}">${icon(ico)}<span>${label}</span>${icon('chevron','chevron')}</button>`).join('')}</div></section></div>`;
  } else if (type === 'notifications') {
    const enabled = state.appSettings.notifications;
    const notificationRows = state.notifications.map(item => {
      const createdAt = item.createdAt && !Number.isNaN(Date.parse(item.createdAt))
        ? new Date(item.createdAt).toLocaleString()
        : '';
      return `<button type="button" class="notification-item ${item.readAt ? '' : 'unread'}" data-action="mark-notification-read" data-id="${esc(item.id)}"><span class="notification-item-icon">${icon(item.readAt ? 'checkCircle' : 'bell')}</span><span class="notification-item-copy"><strong>${esc(item.title || 'إشعار جديد')}</strong><span>${esc(item.body || '')}</span><small>${esc(createdAt)}</small></span>${item.readAt ? '' : '<i class="notification-unread-dot" aria-label="غير مقروء"></i>'}</button>`;
    }).join('');
    const notificationContent = state.notificationsLoading
      ? `<div class="notification-empty">${icon('bell')}<strong>جارٍ تحميل الإشعارات…</strong></div>`
      : state.notificationsError
        ? `<div class="notification-empty"><strong>${esc(state.notificationsError)}</strong><button type="button" class="detail-secondary" data-action="refresh-notifications">إعادة المحاولة</button></div>`
        : notificationRows
          ? `<div class="notification-list">${notificationRows}</div>`
          : `<div class="notification-empty">${icon('bell')}<strong>لا توجد إشعارات بعد</strong><span>ستظهر تحديثات نشاطك هنا.</span></div>`;
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet notifications-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>الإشعارات</span><button type="button" class="notification-refresh" data-action="refresh-notifications" aria-label="تحديث الإشعارات">تحديث</button><button class="sheet-close" data-action="close-modal" aria-label="إغلاق الإشعارات">×</button></div>${notificationContent}<button type="button" class="settings-row" data-action="setting-toggle" data-setting="notifications" aria-pressed="${enabled}"><span>${icon('bell')}<span><strong>تنبيهات التطبيق</strong><small>${enabled ? 'الإشعارات مفعّلة على هذا الجهاز' : 'الإشعارات متوقفة على هذا الجهاز'}</small></span></span><i class="setting-switch ${enabled ? 'on' : ''}"></i></button><button type="button" class="more-list-item" data-action="settings">${icon('settings')}<span>إدارة الإعدادات</span>${icon('chevron','chevron')}</button></section></div>`;
  } else if (type === 'article') {
    const article = getCatalogItems('article').find(item => String(item.id) === String(state.modal.id));
    html = article
      ? `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet detail-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${esc([article.category, article.date].filter(Boolean).join(' · '))}</span><button class="sheet-close" data-action="close-modal">×</button></div>${article.image ? `<img src="${ASSET(article.image)}" alt="${esc(article.title)}">` : ''}<h3>${esc(article.title)}</h3>${article.date || article.category ? `<p class="sheet-subtitle">${esc([article.date, article.category].filter(Boolean).join(' · '))}</p>` : ''}${article.summary ? `<p>${esc(article.summary)}</p>` : ''}<button class="detail-primary" data-action="save-article" data-id="${esc(article.id)}">${state.savedPosts.has(article.id)?'إزالة من المحفوظات':'حفظ المقال'}</button></section></div>`
      : `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>المقال</span><button class="sheet-close" data-action="close-modal">×</button></div>${emptyState('تعذر العثور على المقال.')}</section></div>`;
  } else if (type === 'item-detail') {
    const item = state.modal.item || state.selectedItem || {};
    const image = item.img || item.image || '';
    const key = item.key || `${item.kind||item.type||'item'}:${item.id||item.title}`;
    const inLibrary = item.kind==='anime' || item.kind==='manga' ? state.library[item.kind].some(entry=>entry.id===item.id) : false;
    const subtitle = item.subtitle || item.status || item.role || '';
    const description = item.summary || item.description || item.content || item.answer || item.bio || item.text || '';
    const citation = [item.author, item.source, item.country, item.animeTitle, item.voiceActor, item.category].filter(Boolean).join(' · ');
    const managedUrl = item.targetUrl || item.website || '';
    const externalLink = /^https:\/\//i.test(managedUrl)
      ? `<button type="button" class="detail-secondary" data-action="open-managed-link" data-url="${esc(managedUrl)}">فتح الرابط الخارجي</button>`
      : '';
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet detail-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${esc(item.type||item.kind||'تفاصيل')}</span><button class="sheet-close" data-action="close-modal">×</button></div>${image ? `<img src="${ASSET(image)}" alt="${esc(item.title||item.name)}">` : ''}<h3>${esc(item.title||item.name)}</h3>${subtitle ? `<p class="sheet-subtitle">${esc(subtitle)}</p>` : ''}${citation ? `<p class="sheet-subtitle">${esc(citation)}</p>` : ''}${description ? `<p>${esc(description)}</p>` : ''}<div class="detail-actions"><button class="detail-primary" data-action="toggle-favorite">${isFavorite(item)?'إزالة من المفضلة':'إضافة إلى المفضلة'}</button>${['anime','manga'].includes(item.kind)?`<button class="detail-secondary" data-action="add-to-library">${inLibrary?'موجود في قائمتك ✓':'إضافة إلى قائمتي'}</button>`:''}${externalLink}</div><small class="detail-key">${esc(key)}</small></section></div>`;
  } else if (type === 'edit-profile') {
    const name = state.authUser?.displayName || '';
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet edit-profile-sheet" data-form="edit-profile" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>تعديل الملف الشخصي</span><button type="button" class="sheet-close" data-action="close-modal" aria-label="إغلاق تعديل الملف">×</button></div><div class="form-field-label profile-avatar-field"><span>الصورة الشخصية</span>${profileAvatarEditorMarkup()}</div><label class="form-field-label">الاسم الظاهر<input name="displayName" value="${esc(name)}" maxlength="60" required></label><label class="form-field-label">نبذة قصيرة<textarea name="bio" maxlength="180" placeholder="اكتب نبذة عنك">${esc(state.profileBio)}</textarea></label><div class="form-field-label profile-cover-field"><span>غلاف الملف الشخصي</span>${profileCoverEditorMarkup()}</div><button class="detail-primary profile-save-button" type="submit">حفظ التغييرات</button></form></div>`;
  } else if (type === 'create-review') {
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="review" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>كتابة مراجعة</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><label class="form-field-label">نوع العمل<select name="kind"><option value="anime">أنمي</option><option value="manga">مانجا</option></select></label><label class="form-field-label">اسم العمل<input name="title" maxlength="100" placeholder="اسم الأنمي أو المانجا" required></label><label class="form-field-label">التقييم<select name="rating"><option value="5">٥ نجوم</option><option value="4">٤ نجوم</option><option value="3">٣ نجوم</option><option value="2">نجمتان</option><option value="1">نجمة</option></select></label><label class="form-field-label">مراجعتك<textarea name="review" maxlength="1200" placeholder="اكتب رأيك..." required></textarea></label><button class="detail-primary" type="submit">نشر المراجعة</button></form></div>`;
  } else if (type === 'section-search') {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>بحث في ${esc(state.sectionTitle)}</span><button class="sheet-close" data-action="close-modal" aria-label="إغلاق البحث">×</button></div><label class="member-search">${icon('search')}<input type="search" data-bind="section-search" aria-label="بحث في ${esc(state.sectionTitle)}" value="${esc(state.sectionQuery)}" autocomplete="off" autocapitalize="off" enterkeyhint="search" placeholder="اكتب للبحث..."></label><div class="search-results" id="section-search-results" aria-live="polite"></div></section></div>`;
  } else if (type === 'profile-options') {
    const options=[['مشاركة الملف الشخصي','share','profile-share'],['نسخ رابط الملف','copy','profile-copy'],['إعدادات الحساب','settings','settings']];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خيارات الملف الشخصي</span><button class="sheet-close" data-action="close-modal">×</button></div>${options.map(([label,ico,action])=>`<button class="more-list-item" style="margin-top:8px" data-action="${action}">${icon(ico)}<span>${label}</span></button>`).join('')}</section></div>`;
  } else if (type === 'chat-options') {
    const chat = state.currentChat || chats[0];
    if (!chat) {
      html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خيارات المحادثة</span><button class="sheet-close" data-action="close-modal">×</button></div>${emptyState('لا توجد محادثة محددة.')}</section></div>`;
    } else {
      const handle = chat.userHandle || (String(chat.handle || '').startsWith('@') ? chat.handle : '');
      const isMuted = state.chatMuted.has(chat.name);
      const isBlocked = state.chatBlocked.has(chat.name);
      const common = [
        ...(handle ? [[`نسخ ${handle}`,'copy','chat-copy-handle']] : []),
        [chat.pinned ? 'إلغاء التثبيت' : 'تثبيت','pin','chat-pin'],
        [isMuted ? 'إلغاء كتم الإشعارات' : 'كتم الإشعارات','bell','chat-mute'],
        ['تعيين خلفية','background','chat-wallpaper']
      ];
      const danger = [
        [isBlocked ? 'إلغاء الحظر' : 'حظر المستخدم','ban','chat-block'],
        ['حذف محتوى الدردشة','trash','chat-clear'],
        ['حذف جهة التواصل','trash','chat-delete-contact'],
        ['الإبلاغ عن المستخدم','flag','chat-report']
      ];
      const rows = (items, red=false) => items.map(([label,ico,action])=>`<button type="button" class="chat-option-row ${red?'danger':''}" data-action="${action}">${icon(ico)}<span>${label}</span></button>`).join('');
      html = `<div class="modal-backdrop chat-options-backdrop" data-action="close-modal"><section class="chat-options-sheet" data-stop><div class="sheet-handle"></div><div class="chat-option-group">${rows(common)}</div><div class="chat-option-group">${rows(danger,true)}</div></section></div>`;
    }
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
    if (!group) {
      html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>إعدادات المجموعة</span><button class="sheet-close" data-action="close-modal">×</button></div>${emptyState('لا توجد مجموعة محددة.')}</section></div>`;
    } else {
      const row = (label,ico,action,extra='')=>`<button type="button" class="group-option-row ${extra}" data-action="${action}">${icon(ico)}<span>${label}</span></button>`;
      const privacy = group.privacy || 'public';
      html = `<div class="modal-backdrop group-options-backdrop" data-action="close-modal"><section class="group-options-sheet" data-stop><div class="sheet-handle"></div><div class="group-option-card invite-group-card">${row('دعوة عضو','plus','group-invite','invite-action')}</div><div class="group-option-card">${row(group.pinned?'إلغاء التثبيت':'تثبيت','pin','group-toggle-pin',group.pinned?'pinned-action':'')}${row(group.muted?'إلغاء كتم الإشعارات':'كتم الإشعارات','bell','group-toggle-mute')}${row('حذف محتوى الدردشة','trash','group-delete-chat','danger')}</div><div class="group-option-card">${row('تعديل المجموعة','edit','group-edit')}${row('تعيين أيقونة المجموعة','image','group-icon')}${row('تعيين خلفية خاصة','background','group-private-wallpaper')}${row('تعيين خلفية للمجموعة (للجميع)','background','group-public-wallpaper')}${row('حذف رسائل المجموعة','trash','group-delete-messages','danger')}${row('حذف المجموعة','trash','group-delete','danger')}</div><div class="group-option-card group-privacy-card"><button type="button" class="group-permission-row" data-action="group-staff-only"><span class="group-permission-copy">${icon('chat')}<span>إتاحة الإرسال لطاقم المجموعة فقط</span></span><i class="group-switch ${group.staffOnly?'on':''}"><b></b></i></button><div class="group-privacy-title">${icon('eye')}<span>نوع المجموعة</span></div><div class="group-privacy-options"><button type="button" class="privacy-choice ${privacy==='public'?'active':''}" data-action="group-privacy" data-privacy="public"><span class="radio-dot"></span><span>عام</span></button><button type="button" class="privacy-choice ${privacy==='private'?'active':''}" data-action="group-privacy" data-privacy="private"><span class="radio-dot"></span><span>خاص</span></button></div></div><div class="group-option-card">${row('نسخ رابط المجموعة','copy','group-copy-link')}${row('عن المجموعة','info','group-about')}</div></section></div>`;
    }
  } else if (type === 'group-member-options') {
    const index = Number(state.modal.memberIndex) || 0;
    const member = groupMembers[index];
    html = member
      ? `<div class="modal-backdrop group-member-options-backdrop" data-action="close-modal"><section class="group-member-options-sheet" data-stop><div class="sheet-handle"></div><div class="group-member-option-card"><button type="button" class="group-member-option-row" data-action="group-member-toggle-role" data-index="${index}">${icon('user')}<span>${member.role==='admin'?'تعيين كعضو':'تعيين كمشرف مجموعة'}</span></button><button type="button" class="group-member-option-row transfer-option" data-action="group-member-transfer" data-index="${index}">${icon('crown')}<span>تسليم إدارة المجموعة</span></button><button type="button" class="group-member-option-row danger" data-action="group-member-remove" data-index="${index}">${icon('refresh')}<span>طرد من المجموعة</span></button></div></section></div>`
      : `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div>${emptyState('لا يوجد عضو محدد.')}</section></div>`;
  } else if (type === 'group-confirm') {
    const operation = state.modal.operation || 'delete-group';
    const member = groupMembers[Number(state.modal.memberIndex)] || null;
    const copy = operation==='delete-group'
      ? ['حذف المجموعة؟','سيتم حذف المجموعة وقائمة أعضائها من هذا النموذج.']
      : operation==='remove-member'
        ? [`${member ? `طرد ${member.name}` : 'طرد العضو'} من المجموعة؟`,'لن يعود بإمكانه الوصول إلى رسائل المجموعة.']
        : operation==='transfer-group'
          ? [`${member ? `تسليم إدارة المجموعة إلى ${member.name}` : 'تسليم إدارة المجموعة'}؟`,'سيصبح هذا العضو مالك المجموعة.']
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
    if (!group) { html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop>${emptyState('لا توجد مجموعة محددة.')}</section></div>`; root.innerHTML = html; return; }
    const selected = target==='private' ? (group.personalBackground||'pattern') : (group.background||'pattern');
    const choices = [['pattern','الرسومات','chat-wallpaper-pattern'],['plain','داكن','chat-wallpaper-plain'],['blue','كحلي','chat-wallpaper-blue']];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet chat-wallpaper-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${target==='private'?'خلفية خاصة':'خلفية المجموعة للجميع'}</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><div class="chat-wallpaper-choices">${choices.map(([id,label,cls])=>`<button type="button" class="chat-wallpaper-choice ${selected===id?'active':''}" data-action="group-background" data-background="${id}" data-target="${target}"><span class="${cls}"></span><strong>${label}</strong>${selected===id?'<i>✓</i>':''}</button>`).join('')}</div></section></div>`;
  } else if (type === 'group-about') {
    const group = state.currentGroupData || chatGroups[0];
    html = group
      ? `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>عن المجموعة</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><p class="sheet-subtitle">${esc(group.description || 'لا يوجد وصف لهذه المجموعة.')}</p><div class="group-about-stat">${icon('users')}${group.members || group.count ? ` ${esc(group.members || group.count)} عضوًا ·` : ''} ${group.privacy==='private'?'مجموعة خاصة':'مجموعة عامة'}</div></section></div>`
      : `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop>${emptyState('لا توجد مجموعة محددة.')}</section></div>`;
  } else if (type === 'create-group') {
    const pending = state.pendingGroupCreation || {};
    const createDisabled = state.walletStatus !== 'ready' || state.groupCreateBusy;
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="create-group" data-stop><div class="sheet-handle"></div><div class="create-cost">تكلفة إنشاء المجموعة: 🪙 20 · رصيدك: ${walletBalanceText()}</div>${walletRetryButton('wallet-modal-retry')}<input class="sheet-input" name="groupName" maxlength="50" placeholder="اسم المجموعة" value="${esc(pending.name || '')}" required><small class="field-hint">الحد الأقصى 50.</small><textarea class="sheet-textarea" name="groupDescription" maxlength="1000" placeholder="وصف قصير (اختياري)...">${esc(pending.description || '')}</textarea><small class="field-hint">الحد الأقصى 1000.</small><textarea class="sheet-textarea" name="keywords" maxlength="500" placeholder="كلمات مفتاحية (اختياري)..." style="min-height:75px"></textarea><small class="field-hint">افصل بين الكلمات باستخدام ، الحد الأقصى 500.</small><button class="primary-btn" type="submit" ${createDisabled?'disabled':''}>${state.groupCreateBusy?'جار إنشاء المجموعة…':'إنشاء مجموعة'}</button></form></div>`;
  } else if (type === 'members') {
    const isStartingChat = state.modal.mode === 'new-chat';
    const source = isStartingChat ? state.memberSearchResults : members;
    const memberTerm=normalizeSearchText(state.memberQuery);
    const filtered = source.map((member,index)=>({member,index})).filter(({member})=>normalizeSearchText(`${member.name} ${member.handle}`).includes(memberTerm));
    const memberContent = isStartingChat && state.memberSearchLoading
      ? '<p class="member-empty" role="status">جار البحث عن الحسابات العامة…</p>'
      : state.memberSearchError && isStartingChat
        ? `<p class="member-empty" role="alert">تعذر البحث عن الأعضاء. <button type="button" data-action="retry-member-search">إعادة المحاولة</button></p>`
        : filtered.length
          ? filtered.map(({member,index})=>`<div class="member-row">${avatar(member.img,member.name,'avatar')}<div class="member-info"><strong>${esc(member.name)}</strong><small dir="ltr">${esc(member.handle || '')}</small></div><button class="follow-btn" data-action="${isStartingChat?'start-member-chat':'follow'}" data-index="${index}" data-uid="${esc(member.uid || member.userUid || '')}" data-user="${esc(member.name)}">${isStartingChat?'مراسلة':state.followed.has(member.name)?'متابَع':'متابعة'}</button></div>`).join('')
          : '<p class="member-empty">لا يوجد أعضاء مطابقون.</p>';
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${isStartingChat?'محادثة جديدة':'الأعضاء'}</span><button class="sheet-close" data-action="close-modal">×</button></div><label class="member-search">${icon('search')}<input data-bind="member-search" value="${esc(state.memberQuery)}" placeholder="${isStartingChat?'بحث عن حساب عام...':'بحث الأعضاء...'}"></label><div class="member-list">${memberContent}</div></section></div>`;
  } else if (type === 'group-detail') {
    const group = state.currentGroupData || getManagedGroups()[state.currentGroup] || null;
    const memberCount = group?.count || group?.members || '';
    html = group
      ? `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>${esc(group.name || 'مجموعة')}</span><button class="sheet-close" data-action="close-modal">×</button></div><div class="directory-banner" style="height:150px;margin:12px 0">${groupArtwork(group)}</div><p class="sheet-subtitle">${esc(group.title || group.description || '')}${memberCount ? ` · ${esc(memberCount)} عضوًا` : ''}</p><div style="display:flex;gap:8px"><button class="primary-btn cyan-btn" data-action="join-group">انضم إلى المجموعة</button><button class="primary-btn" data-action="group-members">الأعضاء ${icon('users')}</button></div></section></div>`
      : `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>المجموعة</span><button class="sheet-close" data-action="close-modal">×</button></div>${emptyState('لا توجد مجموعة متاحة.')}</section></div>`;
  } else if (type === 'comments') {
    const id = String(state.modal.id || '');
    const starter = Array.isArray(state.comments[id]) ? state.comments[id] : [];
    const relatedPosts = [...state.cloudPosts, ...state.userPosts];
    const post = relatedPosts.find(item => item.id === id);
    const commentCount = Number(post?.comments ?? starter.length) || 0;
    const commentContent = state.cloudCommentsLoading.has(id) && !starter.length
      ? '<p class="member-empty">جار تحميل التعليقات من Supabase…</p>'
      : starter.length ? starter.map((person,index)=>{
        const commentKey=`${id}:${person.id||person.name}:${index}`;
        const time = person.time ? `<div class="post-time">${esc(person.time)}</div>` : '';
        const replyCount = Number(person.replyCount) || 0;
        return `<div class="comment-preview"><div class="post-head">${avatar(person.img || person.avatar,person.name,'avatar')}<div class="post-user"><strong>${esc(person.name)}</strong>${time}</div><button class="post-more" aria-label="خيارات التعليق">•••</button></div><p>${esc(person.text)}</p><div class="comment-actions"><button data-action="reply-comment" data-user="${esc(person.name)}">رد</button><button class="comment-like ${state.likedComments.has(commentKey)?'liked':''}" data-action="like-comment" data-comment-id="${esc(commentKey)}" aria-label="إعجاب بالتعليق" aria-pressed="${state.likedComments.has(commentKey)}">${icon('like')}</button></div>${replyCount ? `<div class="reply-count">عرض ${replyCount} ردًا</div>` : ''}</div>`;
      }).join('') : '<p class="member-empty">لا توجد تعليقات بعد.</p>';
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>جميع التعليقات</span><span class="muted" style="font-size:14px">${commentCount} ${icon('heart')}</span><button type="button" class="sheet-close" data-action="close-modal" aria-label="إغلاق التعليقات">×</button></div><div class="comment-list">${commentContent}</div><form class="chat-compose" data-form="comment"><input name="comment" placeholder="إضافة تعليق..." autocomplete="off"><button type="submit" aria-label="إرسال">${icon('send')}</button></form></section></div>`;
  } else if (type === 'compose') {
    const writerName=state.authUser?.displayName||state.authUser?.email?.split('@')[0]||'عضو انميسا';
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet compose-sheet" data-form="compose" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>إنشاء منشور</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><div class="post-head" style="margin:12px 0">${avatar(currentAccountAvatar(),writerName,'avatar')}<div><strong>${esc(writerName)}</strong><div class="post-handle">شارك ما يدور في بالك...</div></div></div><textarea class="sheet-textarea" name="postText" data-bind="compose-text" maxlength="1200" placeholder="ماذا تريد أن تشارك؟ اكتب @ لذكر شخص" required style="min-height:130px">${esc(state.composer.text)}</textarea><div class="compose-mention-results" id="compose-mention-results" aria-live="polite">${composerMentionSuggestionsMarkup()}</div><div class="compose-tools"><span>اكتب @ لذكر شخص أو أرفق صورة/فيديو للمنشور.</span><div class="compose-tools-actions"><button type="button" data-action="compose-media-pick">${icon('image')}<span>وسائط</span></button><button type="button" data-action="compose-links-toggle">${icon('paperclip')}<span>${state.composer.showLinkPicker ? 'إخفاء الروابط' : 'إضافة رابط'}</span></button></div></div><input class="compose-media-input" type="file" id="compose-media-input" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm" tabindex="-1" aria-hidden="true">${state.composer.mediaFile ? `<div class="compose-media-preview">${state.composer.mediaKind === 'video' ? `<video src="${esc(state.composer.mediaPreviewUrl)}" controls muted playsinline></video>` : `<img src="${esc(state.composer.mediaPreviewUrl)}" alt="معاينة مرفق المنشور">`}<div class="compose-media-preview-info"><strong>${esc(state.composer.mediaFile.name || 'مرفق')}</strong><button type="button" data-action="compose-media-clear">إزالة</button></div></div>` : ''}<div id="compose-link-picker">${state.composer.showLinkPicker ? composerLinkPickerMarkup() : ''}</div><div class="compose-selection-list"><div class="compose-mention-selections" id="compose-mention-selections">${composerMentionsMarkup()}</div><div class="compose-link-selections" id="compose-link-selections">${composerLinksMarkup()}</div></div><div class="compose-submit-row"><span class="field-hint">حتى 1200 حرفًا · روابط الملفات الخاصة غير متاحة</span><button type="submit" class="follow-btn">نشر</button></div></form></div>`;
  } else if (type === 'shared-post') {
    const post = findPost(state.modal.id);
    html = post
      ? `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet shared-post-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>المنشور المرتبط</span><button type="button" class="sheet-close" data-action="close-modal" aria-label="إغلاق المنشور">×</button></div>${renderPost(post)}</section></div>`
      : `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>المنشور المرتبط</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><p class="compose-search-state">جار تحميل المنشور…</p></section></div>`;
  } else if (type === 'settings') {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>إعدادات الحساب</span><button class="sheet-close" data-action="close-modal">×</button></div>${['الخصوصية والأمان','إشعارات التطبيق','اللغة','المظهر','إدارة الحساب'].map((label,i)=>`<button class="more-list-item" style="margin-top:8px" data-action="${label==='اللغة'?'language':'toast'}" data-message="${label}">${icon(['shield','bell','globe','moon','user'][i])}<span>${label}</span>${icon('chevron','chevron')}</button>`).join('')}</section></div>`;
  } else if (type === 'post-menu') {
    const postId = state.modal.id || '';
    const saved = state.savedPosts.has(postId);
    const hidden = state.hiddenPosts.has(postId);
    const options = [[saved?'إزالة من المحفوظات':'حفظ المنشور','bookmark','post-save'],['نسخ رابط المنشور','share','post-copy'],[hidden?'إظهار المنشور':'إخفاء المنشور','eyeOff','post-hide'],['الإبلاغ عن المنشور','flag','post-report']];
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خيارات المنشور</span><button class="sheet-close" data-action="close-modal">×</button></div>${options.map(([label,ico,action])=>`<button class="more-list-item" style="margin-top:8px" data-action="${action}" data-id="${esc(postId)}">${icon(ico)}<span>${label}</span></button>`).join('')}</section></div>`;
  } else if (type === 'reel-menu') {
    const reelId = String(state.modal.id || '');
    const isSaved = state.savedReels.has(reelId);
    html = reelId
      ? `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>خيارات الريلز</span><button class="sheet-close" data-action="close-modal">×</button></div><button class="more-list-item" data-action="save-reel" data-id="${esc(reelId)}">${icon('bookmark')}<span>${isSaved?'إزالة من المحفوظات':'حفظ الريلز'}</span></button><button class="more-list-item" data-action="share">${icon('share')}<span>مشاركة</span></button><button class="more-list-item" data-action="post-report" data-id="${esc(reelId)}">${icon('flag')}<span>الإبلاغ</span></button></section></div>`
      : `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet" data-stop>${emptyState('لا يوجد مقطع محدد.')}</section></div>`;
  } else if (type === 'post-report') {
    html = `<div class="modal-backdrop" data-action="close-modal"><form class="modal-sheet" data-form="post-report" data-stop><div class="sheet-handle"></div><div class="sheet-title"><span>الإبلاغ عن المنشور</span><button type="button" class="sheet-close" data-action="close-modal">×</button></div><p class="sheet-subtitle">اختر السبب المناسب، وسيصل البلاغ إلى فريق الإشراف.</p>${['محتوى مسيء','معلومات مضللة','رسائل مزعجة','سبب آخر'].map((reason,index)=>`<label class="report-reason"><input type="radio" name="reason" value="${reason}" ${index===0?'checked':''}><span>${reason}</span></label>`).join('')}<button type="submit" class="chat-report-submit">إرسال البلاغ</button></form></div>`;
  } else {
    html = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-sheet"><div class="sheet-handle"></div><div class="sheet-title">${esc(type)}</div></section></div>`;
  }
  root.innerHTML = html;
  if (type === 'edit-profile') updateProfileCoverPreview();
}

function openGroup(index, groupId = '') {
  const allGroups = getManagedGroups();
  const requested = groupId ? allGroups.find(group => String(group.id || group.name) === groupId) : null;
  state.currentGroupData = requested || allGroups[Number(index) || 0] || null;
  if (!state.currentGroupData) return toast('لا توجد مجموعة متاحة.');
  state.currentGroup = Math.max(0,allGroups.indexOf(state.currentGroupData));
  setModal('group-detail');
}
async function openSharedObject(type, id, { incoming = false } = {}) {
  const targetId = String(id || '').trim();
  if (!targetId) return toast('الرابط غير صالح.');
  if (type === 'profile') return openPublicProfileByUid(targetId, { incoming });
  if (type === 'post') return openSharedPost(targetId, { incoming });
  if (type !== 'group') return toast('نوع الرابط غير مدعوم.');
  const viewerUid = state.authUser?.uid;
  let group = getManagedGroups().find(item => item.managed && String(item.id || '') === targetId) || null;
  if (!group) {
    try {
      const publicGroups = await loadPublicGroups();
      if (state.authUser?.uid !== viewerUid) return;
      const raw = publicGroups.find(item => String(item.id || '') === targetId);
      if (raw) {
        if (!state.remoteCatalog.groups.some(item => String(item.id || '') === targetId)) {
          state.remoteCatalog.groups.unshift(raw);
        }
        group = normalizeManagedGroup(raw);
      }
    } catch (error) {
      console.warn('Could not load a public group link:', error?.code || error?.message);
    }
  }
  if (!group) group = getManagedGroups().find(item => String(item.id || item.name || '') === targetId)
    || chatGroups.find(item => String(item.id || item.name || '') === targetId)
    || null;
  if (!group) return toast('المجموعة غير موجودة أو غير متاحة للعامة.');
  if (incoming) {
    state.returnPage = 'chats';
    state.page = 'chats';
    state.chatsTab = 'directory';
    state.modal = null;
    render(true);
  } else state.returnPage = state.page;
  state.currentGroupData = group;
  const allGroups = getManagedGroups();
  state.currentGroup = Math.max(0, allGroups.findIndex(item => String(item.id || item.name) === String(group.id || group.name)));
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
    toast(authErrorMessage(error));
  });
}
function toggleFollow(name, targetUid = '') {
  if (!name && !targetUid) return;
  const actorUid = state.authUser?.uid || '';
  if (targetUid) {
    if (!state.roleReady || state.userRole === 'guest') return toast('تحتاج إلى رتبة عضو للتفاعل.');
    if (targetUid === state.authUser?.uid) return;
    const wasFollowing = state.followedUids.has(targetUid);
    if (wasFollowing) state.followedUids.delete(targetUid); else state.followedUids.add(targetUid);
    if (wasFollowing) state.followed.delete(targetUid); else state.followed.add(targetUid);
    persistUserData();
    render(false);
    void toggleCloudFollow(targetUid).then(result => {
      if (state.authUser?.uid !== actorUid) return;
      if (result.following) { state.followedUids.add(targetUid); state.followed.add(targetUid); }
      else { state.followedUids.delete(targetUid); state.followed.delete(targetUid); }
      refreshFollowCounts(targetUid, state.authUser?.uid);
      persistUserData();
      render(false);
    }).catch(error => {
      if (state.authUser?.uid !== actorUid) return;
      if (wasFollowing) state.followedUids.add(targetUid); else state.followedUids.delete(targetUid);
      if (wasFollowing) state.followed.add(targetUid); else state.followed.delete(targetUid);
      persistUserData();
      render(false);
      toast(authErrorMessage(error));
    });
    return;
  }
  if (state.followed.has(name)) state.followed.delete(name); else state.followed.add(name);
  persistUserData();
  render(false);
}
function findPost(id) {
  return [...state.cloudPosts, ...state.userPosts].find(post=>String(post.id)===String(id)) || null;
}
async function openSharedPost(id, { incoming = false } = {}) {
  const targetId = String(id || '').trim();
  const viewerUid = state.authUser?.uid;
  let post = findPost(targetId);
  try {
    if (!post?.cloud) post = await loadPublicPost(targetId);
  } catch (error) {
    console.warn('Could not load a public post link:', error?.code || error?.message);
    return toast('تعذر تحميل المنشور الآن.');
  }
  if (state.authUser?.uid !== viewerUid) return;
  if (!post?.cloud || post.status !== 'published' || post.visibility !== 'public') return toast('المنشور غير موجود أو غير متاح للعامة.');
  if (!state.cloudPosts.some(item => item.id === post.id)) state.cloudPosts.unshift(post);
  if (incoming) {
    state.returnPage = 'community';
    state.page = 'community';
    state.modal = null;
    render(true);
  } else state.returnPage = state.page;
  setModal('shared-post', { id: post.id });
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
async function loadChatMemberSearch(term = state.memberQuery) {
  const query = String(term || '').trim();
  const requestId = ++state.memberSearchRequest;
  const sessionId = state.authSessionId;
  state.memberSearchLoading = true;
  state.memberSearchError = '';
  try {
    const profiles = await searchPublicProfiles(query);
    if (requestId !== state.memberSearchRequest || state.authSessionId !== sessionId
      || state.modal?.type !== 'members' || state.modal?.mode !== 'new-chat') return;
    state.memberSearchResults = profiles.map(profile => ({
      uid: String(profile.uid || ''),
      userUid: String(profile.uid || ''),
      name: String(profile.name || 'عضو انميسا'),
      img: String(profile.avatar || ''),
      avatar: String(profile.avatar || ''),
      handle: ''
    }));
  } catch (error) {
    if (requestId !== state.memberSearchRequest || state.authSessionId !== sessionId) return;
    state.memberSearchError = error?.code || error?.message || 'unknown-error';
    console.warn('Could not search Supabase public profiles:', state.memberSearchError);
  } finally {
    if (requestId === state.memberSearchRequest && state.modal?.type === 'members' && state.modal?.mode === 'new-chat') {
      state.memberSearchLoading = false;
      renderModal();
      const input = document.querySelector('[data-bind="member-search"]');
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }
  }
}
function scheduleChatMemberSearch(term) {
  state.memberQuery = String(term || '');
  state.memberSearchRequest += 1;
  state.memberSearchResults = [];
  state.memberSearchLoading = true;
  state.memberSearchError = '';
  clearTimeout(memberSearchTimer);
  memberSearchTimer = setTimeout(() => {
    memberSearchTimer = null;
    void loadChatMemberSearch(state.memberQuery);
  }, 180);
}
async function openDirectConversation(peer, returnPage = state.page) {
  const uid = String(peer?.userUid || peer?.uid || '');
  const viewerUid = String(state.authUser?.uid || '');
  if (!uid || !viewerUid || uid === viewerUid) return toast('لا يمكن بدء محادثة مع هذا الحساب.');
  if (!state.roleReady || state.userRole === 'guest') return toast('تحتاج إلى رتبة عضو لبدء محادثة.');
  const sessionId = state.authSessionId;
  const current = chats.find(chat => String(chat.userUid || '') === uid) || {};
  const chat = {
    ...current,
    ...peer,
    id: String(peer.conversationId || current.conversationId || ''),
    conversationId: String(peer.conversationId || current.conversationId || ''),
    kind: 'direct',
    uid,
    userUid: uid,
    name: String(peer.name || current.name || 'عضو انميسا'),
    img: String(peer.img || peer.avatar || current.img || ''),
    userHandle: String(peer.userHandle || current.userHandle || '')
  };
  state.returnPage = returnPage || 'chats';
  state.currentChat = chat;
  state.currentGroupData = null;
  state.currentMessages = [];
  state.currentGroupMessages = [];
  state.chatMessagesLoading = true;
  state.chatMessagesError = '';
  state.chatMessageRequest += 1;
  state.chatDraft = '';
  state.chatPickerTab = null;
  state.chatEmojiCategory = 'recent';
  state.recording = false;
  state.page = 'chatroom';
  state.modal = null;
  render(true);
  try {
    let conversationId = chat.conversationId;
    if (!conversationId) {
      const result = await callAppApi('createChatConversation', { kind: 'direct', memberUids: [uid] });
      conversationId = String(result?.id || '');
    }
    if (state.authUser?.uid !== viewerUid || state.authSessionId !== sessionId
      || state.page !== 'chatroom' || state.currentChat?.userUid !== uid) return;
    if (!conversationId) throw new Error('تعذر إنشاء المحادثة المشتركة.');
    chat.id = conversationId;
    chat.conversationId = conversationId;
    state.currentChat = chat;
    const existingIndex = chats.findIndex(item => String(item.conversationId || item.id || '') === conversationId);
    if (existingIndex >= 0) chats.splice(existingIndex, 1);
    chats.unshift(chat);
    state.chatMessagesLoading = true;
    render(false);
    subscribeToCurrentChat(conversationId, viewerUid);
    await loadRemoteChatMessages(conversationId, viewerUid);
  } catch (error) {
    if (state.authUser?.uid !== viewerUid || state.authSessionId !== sessionId || state.currentChat?.userUid !== uid) return;
    state.chatMessagesLoading = false;
    state.chatMessagesError = error?.code || error?.message || 'unknown-error';
    render(false);
    toast(callableArabicMessage(error, 'تعذر فتح المحادثة المشتركة.'));
  }
}
function startMemberChat(index) {
  const source = state.modal?.mode === 'new-chat' ? state.memberSearchResults : members;
  const member = source[Number(index) || 0];
  if (!member?.uid && !member?.userUid) return toast('اختر حسابًا عامًا صالحًا لبدء المحادثة.');
  const returnPage = state.page;
  closeModal();
  void openDirectConversation(member, returnPage);
}
function startChatWithName(name, targetUid = '') {
  const target = state.targetUser || {};
  const member = members.find(entry => entry.name === name) || {};
  const uid = String(targetUid || target.uid || member.uid || member.userUid || '');
  const existing = uid ? chats.find(chat => chat.userUid === uid) : null;
  if (existing) return void openDirectConversation(existing, state.page);
  if (!uid) return toast('الملف الشخصي لا يتيح بدء محادثة مباشرة.');
  return void openDirectConversation({
    uid,
    userUid: uid,
    name: String(name || target.name || 'عضو انميسا'),
    img: String(target.avatar || member.img || '')
  }, state.page);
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
  const chat = chats[Number(index) || 0];
  if (!chat) { state.page = 'chats'; state.chatsTab = 'conversations'; render(true); toast('لا توجد محادثة لعرضها.'); return; }
  void openDirectConversation(chat, state.page);
}
async function enterGroupRoom(group) {
  if (!group || !group.id) return toast('لا توجد مجموعة محددة.');
  const uid = String(state.authUser?.uid || '');
  const sessionId = state.authSessionId;
  if (!uid || !state.roleReady || state.userRole === 'guest') return toast('تحتاج إلى رتبة عضو لدخول محادثات المجموعات.');
  state.returnPage = 'chats';
  state.currentGroupData = group;
  state.currentChat = null;
  state.currentGroupMessages = [];
  state.currentMessages = [];
  state.chatMessagesLoading = true;
  state.chatMessagesError = '';
  state.chatMessageRequest += 1;
  state.groupMemberQuery = '';
  state.chatDraft = '';
  state.chatPickerTab = null;
  state.chatEmojiCategory = 'recent';
  state.recording = false;
  state.page = 'grouproom';
  state.modal = null;
  render(true);
  try {
    let conversationId = String(group.conversationId || '');
    if (!conversationId) {
      const result = await callAppApi('createChatConversation', { kind: 'group', groupId: String(group.id) });
      conversationId = String(result?.id || '');
    }
    if (state.authUser?.uid !== uid || state.authSessionId !== sessionId
      || state.page !== 'grouproom' || String(state.currentGroupData?.id || '') !== String(group.id)) return;
    if (!conversationId) throw new Error('تعذر إنشاء محادثة المجموعة.');
    group.conversationId = conversationId;
    state.currentGroupData = group;
    const existingIndex = chatGroups.findIndex(item => String(item.id || '') === String(group.id));
    if (existingIndex >= 0) chatGroups.splice(existingIndex, 1);
    chatGroups.unshift(group);
    subscribeToCurrentChat(conversationId, uid);
    await loadRemoteChatMessages(conversationId, uid);
    return true;
  } catch (error) {
    if (state.authUser?.uid !== uid || state.authSessionId !== sessionId
      || String(state.currentGroupData?.id || '') !== String(group.id)) return;
    state.chatMessagesLoading = false;
    state.chatMessagesError = error?.code || error?.message || 'unknown-error';
    render(false);
    toast(callableArabicMessage(error, 'تعذر فتح محادثة المجموعة. انضم إليها أولًا.'));
  }
}
async function joinGroupAndEnter(group) {
  const groupId = String(group?.id || '');
  const uid = String(state.authUser?.uid || '');
  const sessionId = state.authSessionId;
  if (!groupId || !uid) return toast('تعذر تحديد المجموعة أو الحساب.');
  if (!state.roleReady || state.userRole === 'guest') return toast('حساب الزائر لا يستطيع الانضمام إلى المجموعات.');
  try {
    const result = await callAppApi('joinGroup', { groupId });
    if (state.authUser?.uid !== uid || state.authSessionId !== sessionId) return;
    group.conversationId = String(result?.conversationId || group.conversationId || '');
    const memberCount = Number(result?.memberCount ?? group.memberCount ?? group.count ?? 0);
    group.memberCount = memberCount;
    group.count = String(memberCount);
    group.members = String(memberCount);
    const existingIndex = chatGroups.findIndex(item => String(item.id || '') === groupId);
    if (existingIndex >= 0) chatGroups.splice(existingIndex, 1);
    chatGroups.unshift(group);
    state.chatDataLoaded = false;
    const entered = await enterGroupRoom(group);
    if (entered) toast(result?.joined ? 'تم الانضمام إلى المجموعة وفتح محادثتها.' : 'أنت عضو في المجموعة؛ فُتحت محادثتها.');
  } catch (error) {
    if (state.authUser?.uid !== uid || state.authSessionId !== sessionId) return;
    console.warn('Could not join the Supabase group:', error?.code || error?.message);
    toast(callableArabicMessage(error, 'تعذر الانضمام إلى المجموعة.'));
  }
}
function startGroupChat(index) {
  void enterGroupRoom(chatGroups[Number(index) || 0]);
}
function openGroupMembers() {
  if (!state.currentGroupData) state.currentGroupData = chatGroups[0] || null;
  if (!state.currentGroupData) return toast('لا توجد مجموعة محددة.');
  state.groupMemberQuery = '';
  state.modal = null;
  state.page = 'group-members';
  void loadRemoteGroupMembers(state.currentGroupData);
  render(true);
}
const roleBootstrapByUid = new Map();
async function bootstrapStep(stage, operation) {
  try {
    return await operation();
  } catch (error) {
    if (error && typeof error === 'object') {
      try { error.bootstrapStage = stage; } catch { /* Keep the original failure if it is immutable. */ }
    }
    throw error;
  }
}
function authSessionKey(user) {
  return String(user?.authUid || user?.id || user?.uid || '').trim();
}
function applySupabaseProfile(profile, authUser) {
  if (!profile || typeof profile !== 'object') return;
  setCurrentUserProfile({ ...profile, authUserId: authUser?.authUid || authUser?.id });
}
function mergePreferenceRows(primaryRows, legacyRows) {
  const merged = new Map();
  for (const row of [...(Array.isArray(primaryRows) ? primaryRows : []), ...(Array.isArray(legacyRows) ? legacyRows : [])]) {
    const key = row && typeof row === 'object'
      ? String(row.id || row.key || JSON.stringify(row))
      : String(row);
    if (!merged.has(key)) merged.set(key, row);
  }
  return [...merged.values()];
}
function mergeLegacyUserData(local, remote) {
  const merged = { ...local, ...remote, savedAt: remote.savedAt || local.savedAt };
  for (const name of ['liked','following','followed','likedComments','savedPosts','savedReels','hiddenPosts','registeredEvents','invitedMembers','mutedUsers','chatMuted','chatBlocked']) {
    if (Array.isArray(local[name]) || Array.isArray(remote[name])) merged[name] = [...new Set([...(remote[name] || []), ...(local[name] || [])])];
  }
  for (const name of ['userPosts','customGroups','favoriteItems','reviews']) {
    if (Array.isArray(local[name]) || Array.isArray(remote[name])) merged[name] = mergePreferenceRows(remote[name], local[name]);
  }
  for (const name of ['anime','manga']) {
    const localRows = local.library?.[name];
    const remoteRows = remote.library?.[name];
    if (Array.isArray(localRows) || Array.isArray(remoteRows)) {
      merged.library = { ...(merged.library || {}), [name]: mergePreferenceRows(remoteRows, localRows) };
    }
  }
  if (local.userCollections || remote.userCollections) {
    merged.userCollections = { ...(local.userCollections || {}), ...(remote.userCollections || {}) };
    for (const name of new Set([...Object.keys(local.userCollections || {}), ...Object.keys(remote.userCollections || {})])) {
      merged.userCollections[name] = mergePreferenceRows(remote.userCollections?.[name], local.userCollections?.[name]);
    }
  }
  if (local.chatHistory || remote.chatHistory) {
    merged.chatHistory = { ...(local.chatHistory || {}), ...(remote.chatHistory || {}) };
    for (const key of new Set([...Object.keys(local.chatHistory || {}), ...Object.keys(remote.chatHistory || {})])) {
      merged.chatHistory[key] = mergePreferenceRows(remote.chatHistory?.[key], local.chatHistory?.[key]).slice(-300);
    }
  }
  if (local.comments || remote.comments) {
    merged.comments = { ...(local.comments || {}), ...(remote.comments || {}) };
    for (const key of new Set([...Object.keys(local.comments || {}), ...Object.keys(remote.comments || {})])) {
      merged.comments[key] = mergePreferenceRows(remote.comments?.[key], local.comments?.[key]);
    }
  }
  merged.appSettings = { ...(local.appSettings || {}), ...(remote.appSettings || {}) };
  return merged;
}
async function syncSupabaseUserData(profileUid, sessionId) {
  const remote = await callAppApi('loadUserPreferences', { expectedUid: profileUid });
  if (state.authSessionId !== sessionId || state.authUser?.uid !== profileUid) return;
  const local = readUserData(profileUid) || (sessionId !== profileUid ? readUserData(sessionId) : null);
  const localSavedAt = Date.parse(local?.savedAt || '') || 0;
  const remoteSavedAt = Date.parse(remote?.updatedAt || '') || 0;
  const validRemote = remote?.data && typeof remote.data === 'object' && !Array.isArray(remote.data);
  const legacyMerge = Boolean(local && validRemote && !localSavedAt);
  const useLocal = Boolean(local && (!validRemote || localSavedAt > remoteSavedAt));
  if (legacyMerge) applyUserData(mergeLegacyUserData(local, remote.data));
  else if (useLocal) applyUserData(local);
  else if (validRemote) applyUserData(remote.data);
  state.userDataSyncReady = true;
  if (legacyMerge || useLocal || !validRemote) persistUserData();
}
function bootstrapSupabaseUser(user) {
  const sessionId = authSessionKey(user);
  if (!sessionId) return Promise.resolve('guest');
  if (roleBootstrapByUid.has(sessionId)) return roleBootstrapByUid.get(sessionId);
  const task = (async () => {
    if (String(user.email || '').trim().toLowerCase() === OWNER_ACCOUNT_EMAIL) {
      try {
        await bootstrapStep('owner-claim', () => callAppApi('claimProjectOwner'));
        state.ownerClaimNotice = '';
      } catch (error) {
        state.ownerClaimNotice = authErrorMessage(error);
        console.warn('Supabase owner bootstrap was not completed:', error?.code || error?.message);
      }
    }
    const profile = await bootstrapStep('ensure-user-profile', () => callAppApi('ensureUserProfile'));
    applySupabaseProfile(profile, user);
    const profileUid = String(profile?.uid || user.uid || '').trim();
    if (!profileUid) throw new Error('تعذر تحديد معرّف الملف الشخصي بعد تسجيل الدخول.');
    if (state.authSessionId !== sessionId) return 'guest';
    await bootstrapStep('load-user-preferences', () => syncSupabaseUserData(profileUid, sessionId));
    if (state.authSessionId !== sessionId) return 'guest';
    state.appSettings.privateProfile = profile.visibility === 'private';
    if (typeof profile.bio === 'string') state.profileBio = profile.bio;
    state.profileAvatarMediaId = typeof profile.avatarMediaId === 'string' ? profile.avatarMediaId : '';
    state.profileAvatar = state.profileAvatarMediaId
      ? await resolveMediaUrl(state.profileAvatarMediaId).catch(() => '')
      : '';
    state.profileCoverMediaId = typeof profile.coverMediaId === 'string' ? profile.coverMediaId : '';
    state.profileCover = state.profileCoverMediaId ? '' : typeof profile.coverURL === 'string' ? profile.coverURL : '';
    if (state.profileCoverMediaId) {
      state.profileCover = await resolveMediaUrl(state.profileCoverMediaId).catch(() => '');
    }
    if (state.authSessionId !== sessionId) return 'guest';
    persistUserData();
    const freshRole = await bootstrapStep('load-user-role', () => getCurrentUserRole(auth.currentUser, true)).catch(() => profile.role || 'member');
    return ['guest', 'member', 'moderator', 'admin', 'owner'].includes(freshRole) ? freshRole : 'member';
  })();
  roleBootstrapByUid.set(sessionId, task);
  void task.catch(() => {
    if (roleBootstrapByUid.get(sessionId) === task) roleBootstrapByUid.delete(sessionId);
  });
  return task;
}

function finishSupabaseAuthentication(operation) {
  if (state.authBusy) return;
  state.authBusy = true;
  clearAuthFeedback();
  render(false);
  Promise.resolve(operation).catch(error => {
    setAuthError(error);
    state.authBusy = false;
    render(false);
  });
}
function handleAction(action, button) {
  const publicAuthActions = new Set(['auth-provider', 'auth-mode', 'toggle-theme']);
  if ((!state.authReady || !state.authUser) && !publicAuthActions.has(action)) return;
  const memberActions = new Set(['compose','compose-media-pick','compose-media-clear','like-post','like-reel','follow','edit-profile','create-group','join-group','join-event','buy-item','library-remove','library-status','add-to-library','toggle-favorite','remove-favorite','save-article','save-reel','post-save','post-hide','choose-reaction','reply-comment','like-comment','delete-chat-media','new-chat','start-member-chat','open-profile-chat','open-chat','open-group-room','group-members','refresh-chat-messages','refresh-group-members','refresh-chats','retry-member-search']);
  if (memberActions.has(action) && !state.roleReady) return toast('جار التحقق من صلاحيات حسابك؛ حاول بعد لحظة.');
  if (memberActions.has(action) && state.userRole === 'guest') return toast('حساب الزائر للعرض فقط.');
  const tab = button.dataset.tab;
  const filter = button.dataset.filter;
  const id = button.dataset.id;
  switch (action) {
    case 'navigate': navigate(button.dataset.page); break;
    case 'wallet-retry':
      state.walletStatus = 'idle';
      state.walletError = '';
      render(false);
      break;
    case 'open-follow-list': openFollowList(button.dataset.kind); break;
    case 'refresh-follow-list':
      if (state.page !== 'follow-list' || !state.followListUid) return toast('قائمة المتابعة غير متاحة لهذا الحساب.');
      void loadFollowListPage();
      render(false);
      break;
    case 'refresh-admin-directory':
      if (!canViewAdminAccessDirectory()) return toast('قائمة الصلاحيات متاحة للمدير والمالك فقط.');
      void loadAdminAccessDirectory(true);
      render(false);
      break;
    case 'open-admin':
      if (canAccessAdminPanel()) openAdminPanelPage();
      else if (canRequestOwnerAdminAccess()) void requestOwnerAdminAccess();
      else return toast('لوحة الإدارة متاحة فقط للحسابات المصرّح لها.');
      break;
    case 'retry-owner-claim':
      if (!canRequestOwnerAdminAccess()) return toast('هذا الإجراء مخصص لحساب المالك الموثّق.');
      void requestOwnerAdminAccess();
      break;
    case 'home-filter': state.homeAnimeFilter = filter; render(false); break;
    case 'community-tab': state.communityTab = tab; state.showReactionFor = null; render(true); break;
    case 'chats-tab': state.chatsTab = tab; render(true); break;
    case 'profile-tab': state.profileTab = tab; state.showReactionFor = null; render(false); break;
    case 'profile-filter': state.profileFilter = filter; render(false); break;
    case 'favorite-filter': state.favoriteFilter = filter; render(false); break;
    case 'review-filter': state.reviewFilter = filter; render(false); break;
    case 'open-own-profile': openOwnProfile(); break;
    case 'public-profile':
      if (button.dataset.userUid) openPublicProfileByUid(button.dataset.userUid);
      else openPublicProfile(button.dataset.user);
      break;
    case 'profile-back': backFromDetail(); break;
    case 'follow': toggleFollow(button.dataset.user, button.dataset.uid || ''); break;
    case 'open-chat': startChat(button.dataset.index); break;
    case 'open-profile-chat': startChatWithName(button.dataset.user || state.targetUser?.name || '', button.dataset.userUid || state.targetUser?.uid || ''); break;
    case 'open-group-room': startGroupChat(button.dataset.index); break;
    case 'refresh-chats':
      state.chatDataLoaded = false;
      void loadRemoteChatData(state.authUser?.uid || '', { force: true });
      break;
    case 'refresh-chat-messages': {
      const conversationId = activeRemoteConversationId();
      if (conversationId) void loadRemoteChatMessages(conversationId, state.authUser?.uid || '');
      break;
    }
    case 'refresh-group-members':
      if (state.currentGroupData) void loadRemoteGroupMembers(state.currentGroupData);
      break;
    case 'retry-member-search':
      void loadChatMemberSearch(state.memberQuery);
      break;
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
      const group=state.currentGroupData||chatGroups[0]; if(!group)return toast('لا توجد مجموعة محددة.'); group.pinned=!group.pinned; persistUserData(); closeModal(); toast(group.pinned?'تم تثبيت المجموعة':'تم إلغاء تثبيت المجموعة'); break;
    }
    case 'group-toggle-mute': {
      const group=state.currentGroupData||chatGroups[0]; if(!group)return toast('لا توجد مجموعة محددة.'); group.muted=!group.muted; persistUserData(); closeModal(); toast(group.muted?'تم كتم إشعارات المجموعة':'تم إلغاء كتم الإشعارات'); break;
    }
    case 'group-delete-chat': setModal('group-confirm',{operation:'clear-group-chat'}); break;
    case 'group-delete-messages': setModal('group-confirm',{operation:'clear-group-messages'}); break;
    case 'group-delete': setModal('group-confirm',{operation:'delete-group'}); break;
    case 'group-edit': setModal('group-edit'); break;
    case 'group-icon':
      if (!state.currentGroupData && !chatGroups.length) return toast('لا توجد مجموعة محددة.');
      document.getElementById('group-file-input')?.click();
      break;
    case 'group-private-wallpaper': setModal('group-wallpaper',{target:'private'}); break;
    case 'group-public-wallpaper': setModal('group-wallpaper',{target:'public'}); break;
    case 'group-staff-only': {
      const group=state.currentGroupData||chatGroups[0]; if(!group)return toast('لا توجد مجموعة محددة.'); group.staffOnly=!group.staffOnly; persistUserData(); renderModal(); break;
    }
    case 'group-privacy': {
      const group=state.currentGroupData||chatGroups[0]; if(!group)return toast('لا توجد مجموعة محددة.'); group.privacy=button.dataset.privacy==='private'?'private':'public'; persistUserData(); renderModal(); break;
    }
    case 'group-copy-link': {
      const group=state.currentGroupData||chatGroups[0];
      if(!group)return toast('لا توجد مجموعة محددة.');
      const url=internalObjectUrl('group',group.id||group.name||'anmessa');
      closeModal(); void copyText(url,'تم نسخ رابط المجموعة'); break;
    }
    case 'group-about': setModal('group-about'); break;
    case 'group-background': {
      const group=state.currentGroupData||chatGroups[0];
      if(!group)return toast('لا توجد مجموعة محددة.');
      if(button.dataset.target==='private') group.personalBackground=button.dataset.background||'pattern';
      else group.background=button.dataset.background||'pattern';
      persistUserData(); closeModal(); render(false); toast('تم تحديث خلفية المجموعة'); break;
    }
    case 'group-member-options': setModal('group-member-options',{memberIndex:Number(button.dataset.index)||0}); break;
    case 'group-member-profile': {
      const member = groupMembers[Number(button.dataset.index) || 0];
      if (member?.uid) openPublicProfileByUid(member.uid);
      else openPublicProfile(member?.name || 'العضو');
      break;
    }
    case 'group-member-follow': {
      const member = groupMembers[Number(button.dataset.index) || 0];
      if (!member) return;
      if (member.uid) toggleFollow(member.name, member.uid);
      else {
        member.following = !member.following;
        persistUserData();
        render(false);
      }
      break;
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
      if(!group)return toast('لا توجد مجموعة محددة.');
      if(operation==='delete-group') {
        [chatGroups,groups,state.customGroups].forEach(list=>{const index=list.indexOf(group);if(index>=0)list.splice(index,1);});
        delete state.chatHistory[`group:${group.id||group.name||'default'}`];
        state.currentGroupData=null; state.currentGroupMessages=[]; persistUserData(); state.page='chats'; state.chatsTab='groups'; state.modal=null; render(true); toast('تم حذف المجموعة');
      } else if(operation==='remove-member') {
        const member=groupMembers[memberIndex]; if(member&&member.role!=='owner')groupMembers.splice(memberIndex,1);
        const memberCount = Number(String(group.members || group.count || '').replace(/,/g,''));
        if (Number.isFinite(memberCount) && memberCount > 0) group.members = String(memberCount - 1);
        persistUserData(); closeModal(); render(false); toast('تم طرد العضو من المجموعة');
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
    case 'chat-options':
      if (!state.currentChat && !chats.length) return toast('لا توجد محادثة محددة.');
      setModal('chat-options');
      break;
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
    case 'chat-send-sticker': {
      const sticker = String(button.dataset.sticker || '');
      if (!/^chat-sticker-(?:white|hijabi)-[1-4]$/.test(sticker)) return;
      void sendConversationMessage({ messageType: 'sticker', body: sticker }).then(message => {
        if (!message) return;
        state.chatPickerTab = null;
        render(false);
      }).catch(error => toast(callableArabicMessage(error, 'تعذر إرسال الملصق.')));
      break;
    }
    case 'chat-choose-file': {
      const fileInput = document.getElementById('chat-file-input');
      if (!fileInput || state.chatMediaBusy) break;
      const type = button.dataset.type || 'image';
      fileInput.dataset.mediaType = type;
      fileInput.accept = type === 'video'
        ? 'video/mp4,video/webm'
        : type === 'gif'
          ? 'image/gif'
          : type === 'file'
            ? '.pdf,.txt,.zip,application/pdf,text/plain,application/zip'
            : 'image/jpeg,image/png,image/webp,image/gif,image/avif';
      fileInput.click();
      break;
    }
    case 'delete-chat-media': {
      const mediaId = String(button.dataset.mediaId || '').trim();
      const messageId = String(button.dataset.messageId || '').trim();
      const conversationId = activeRemoteConversationId();
      const messages = activeConversationMessages();
      const index = messages.findIndex(message => message.mediaId === mediaId && message.messageId === messageId && message.mine);
      if (!mediaId || !messageId || !conversationId || index < 0) return toast('تعذر العثور على المرفق المطلوب حذفه.');
      const actorUid = state.authUser?.uid || '';
      button.disabled = true;
      void callAppApi('deleteChatMessage', { messageId }).then(() => {
        if (state.authUser?.uid !== actorUid || activeRemoteConversationId() !== conversationId) return;
        const currentMessages = activeConversationMessages();
        const currentIndex = currentMessages.findIndex(message => message.mediaId === mediaId && message.messageId === messageId);
        if (currentIndex >= 0) currentMessages.splice(currentIndex, 1);
        state.chatMessagesError = '';
        render(false);
        void loadRemoteChatMessages(conversationId, actorUid, { silent: true });
        toast('تم حذف الرسالة ومرفقها من المحادثة المشتركة.');
      }).catch(error => {
        button.disabled = false;
        console.warn('Could not delete a Supabase chat message:', error?.code || error?.message);
        toast(callableArabicMessage(error, 'تعذر حذف الرسالة الآن.'));
      });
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
        const duration = Math.min(600, Math.max(1, Math.round((Date.now() - (state.recordingStartedAt || Date.now())) / 1000)));
        state.recording = false;
        render(false);
        void sendConversationMessage({ messageType: 'voice', payload: { duration } })
          .then(message => { if (message) toast('تم إرسال الرسالة الصوتية'); })
          .catch(error => toast(callableArabicMessage(error, 'تعذر إرسال الرسالة الصوتية.')));
      }
      break;
    case 'chat-copy-handle': {
      const current = state.currentChat || chats[0];
      const handle = current?.userHandle || (String(current?.handle || '').startsWith('@') ? current.handle : '');
      if (!handle) return toast('لا يوجد اسم مستخدم مسجل لهذه المحادثة.');
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(handle).catch(()=>{});
      closeModal();
      toast(`تم نسخ ${handle}`);
      break;
    }
    case 'chat-pin': {
      const current = state.currentChat || chats[0];
      if (!current) return toast('لا توجد محادثة محددة.');
      current.pinned = !current.pinned;
      persistUserData();
      closeModal();
      toast(current.pinned ? 'تم تثبيت المحادثة' : 'تم إلغاء تثبيت المحادثة');
      break;
    }
    case 'chat-mute': {
      const current = state.currentChat || chats[0];
      if (!current) return toast('لا توجد محادثة محددة.');
      const name = current.name;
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
      const current = state.currentChat || chats[0];
      if (!current) return toast('لا توجد محادثة محددة.');
      const name = current.name;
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
      if (!current) return toast('لا توجد محادثة محددة.');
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
    case 'join-group':
      void joinGroupAndEnter(state.currentGroupData || getManagedGroups()[state.currentGroup] || null);
      break;
    case 'rules': state.returnPage=state.page; state.page='rules'; render(true); break;
    case 'language': state.modal?.type === 'language' ? closeModal() : setModal('language'); break;
    case 'select-language': state.language=button.dataset.language; persistUserData(); closeModal(); toast(`تم اختيار اللغة: ${state.language}`); break;
    case 'open-accounts': setModal('accounts'); break;
    case 'auth-provider':
      if (button.dataset.provider !== 'google') return toast('تسجيل الدخول متاح عبر Google فقط.');
      if (state.authUser && knownAccountsForDisplay().length >= MAX_KNOWN_ACCOUNTS) return toast(`وصلت إلى الحد الأقصى وهو ${MAX_KNOWN_ACCOUNTS} حسابات.`);
      void finishSupabaseAuthentication(signInWithProvider('google', { selectAccount: true }));
      break;
    case 'add-account': {
      if (knownAccountsForDisplay().length >= MAX_KNOWN_ACCOUNTS) return toast(`لا يمكن إضافة أكثر من ${MAX_KNOWN_ACCOUNTS} حسابات.`);
      const operation = signInWithProvider('google', { selectAccount: true });
      closeModal();
      void finishSupabaseAuthentication(operation);
      break;
    }
    case 'switch-account': {
      const selected = readKnownAccounts().find(item => item.uid === button.dataset.uid);
      if (!selected) return toast('هذا الحساب غير محفوظ على الجهاز. أعد فتح قائمة الحسابات.');
      if (selected.uid === state.authUser?.uid) return closeModal();
      const operation = signInWithProvider('google', { selectAccount: true, loginHint: selected.email });
      closeModal();
      void finishSupabaseAuthentication(operation);
      break;
    }
    case 'remove-account': removeKnownAccount(button.dataset.uid || ''); break;
    case 'auth-sign-out':
      signOutCurrentUser()
        .then(()=>{state.authUser=null;state.modal=null;render(true);toast('تم تسجيل الخروج');})
        .catch((error)=>toast(authErrorMessage(error)));
      break;
    case 'toggle-like':
    case 'like-post': toggleLike(id); break;
    case 'like-reel': if (id) toggleLike(id); break;
    case 'react': state.showReactionFor = state.showReactionFor === id ? null : id; render(false); break;
    case 'choose-reaction': {
      const reactionId=button.dataset.id||state.showReactionFor;
      if(reactionId)state.reactionByPost[reactionId]=button.dataset.emoji||'❤️';
      state.showReactionFor=null;persistUserData();render(false);toast(`تم التفاعل بـ ${button.dataset.emoji}`);break;
    }
    case 'comments': {
      const targetId = String(id || '');
      if (!targetId) return toast('تعذر العثور على المنشور.');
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
          console.warn('Could not load Supabase comments:', error?.code || error?.message);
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
    case 'compose': resetComposerState(); setModal('compose'); break;
    case 'compose-media-pick': document.getElementById('compose-media-input')?.click(); break;
    case 'compose-media-clear': {
      const previewUrl = state.composer.mediaPreviewUrl || '';
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      state.composer.mediaFile = null;
      state.composer.mediaPreviewUrl = '';
      state.composer.mediaKind = '';
      renderModal();
      break;
    }
    case 'compose-mention-select': selectComposerMention(button.dataset.uid || ''); break;
    case 'compose-links-toggle': {
      state.composer.showLinkPicker = !state.composer.showLinkPicker;
      if (!state.composer.showLinkPicker) {
        clearTimeout(state.composer.linkTimer);
        state.composer.linkRequest += 1;
      }
      const label = button.querySelector('span');
      if (label) label.textContent = state.composer.showLinkPicker ? 'إخفاء الروابط' : 'إضافة رابط';
      refreshComposerLinkPicker();
      if (state.composer.showLinkPicker) void loadComposerLinkResults();
      break;
    }
    case 'compose-link-type': {
      const type = button.dataset.type || '';
      if (!['profile', 'post', 'group'].includes(type)) break;
      state.composer.linkType = type;
      state.composer.linkQuery = '';
      state.composer.linkResults = [];
      refreshComposerLinkPicker();
      void loadComposerLinkResults();
      break;
    }
    case 'compose-link-select': selectComposerLink(button.dataset.targetType || '', button.dataset.targetId || ''); break;
    case 'remove-compose-mention':
      state.composer.mentions = state.composer.mentions.filter(mention => mention.uid !== button.dataset.uid);
      refreshComposerSelections();
      break;
    case 'remove-compose-link':
      state.composer.links = state.composer.links.filter(link => !(link.type === button.dataset.targetType && link.id === button.dataset.targetId));
      refreshComposerSelections();
      refreshComposerLinkResults();
      break;
    case 'open-mentioned-profile': openPublicProfileByUid(button.dataset.uid || ''); break;
    case 'open-shared-object': void openSharedObject(button.dataset.targetType || '', button.dataset.targetId || ''); break;
    case 'close-modal': closeModal(); break;
    case 'notifications': setModal('notifications'); break;
    case 'refresh-notifications': void refreshNotificationInbox(); break;
    case 'mark-notification-read': void markNotificationRead(id); break;
    case 'search': setModal('search'); focusSearchInput('[data-bind="global-search"]'); break;
    case 'toggle-theme':
      state.appSettings.lightMode=!state.appSettings.lightMode;
      saveAuthThemePreference(state.appSettings.lightMode);
      document.getElementById('app-shell')?.classList.toggle('light-preview',state.appSettings.lightMode);
      persistUserData();
      if(state.modal)renderModal(); else render(false);
      toast(state.appSettings.lightMode?'تم تفعيل المظهر الفاتح':'تم تفعيل المظهر الداكن');
      break;
    case 'post-menu': setModal('post-menu', { id }); break;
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
      const post=findPost(button.dataset.id);
      closeModal();
      if (post?.cloud && post.status === 'published' && post.visibility === 'public') void copyText(internalObjectUrl('post', post.id), 'تم نسخ رابط المنشور');
      else toast('سيصبح رابط المنشور متاحًا بعد نشره ومزامنته.');
      break;
    }
    case 'post-report': setModal('post-report',{id:button.dataset.id||''}); break;
    case 'toggle-user-notifications': {
      const userName=button.dataset.user||'';
      if(state.mutedUsers.has(userName))state.mutedUsers.delete(userName);else state.mutedUsers.add(userName);
      persistUserData();render(false);toast(state.mutedUsers.has(userName)?'تم كتم إشعارات هذا المستخدم':'تم تفعيل إشعارات هذا المستخدم');break;
    }
    case 'profile-share':
    case 'profile-copy': {
      const isPublicProfile = state.page === 'public-profile';
      const profileUid = isPublicProfile ? state.targetUser?.uid : state.authUser?.uid;
      const privateOwnProfile = !isPublicProfile && state.appSettings.privateProfile;
      closeModal();
      if (privateOwnProfile) toast('لا يمكن مشاركة رابط ملف شخصي خاص.');
      else if (profileUid) void copyText(internalObjectUrl('profile', profileUid), 'تم نسخ رابط الملف الشخصي');
      else toast('تعذر العثور على رابط الملف الشخصي.');
      break;
    }
    case 'share': {
      const shareId = button.dataset.id || state.currentReelId;
      const shareUrl = shareId ? `${location.origin}/#reel-${encodeURIComponent(shareId)}` : location.href;
      void copyText(shareUrl,'تم نسخ رابط الريلز');
      break;
    }
    case 'save-reel': {
      const reelId=button.dataset.id||'';
      if (!reelId) return;
      if(state.savedReels.has(reelId))state.savedReels.delete(reelId);else state.savedReels.add(reelId);
      persistUserData();render(false);toast(state.savedReels.has(reelId)?'تم حفظ الريلز':'تمت إزالة الريلز من المحفوظات');break;
    }
    case 'play-reel': state.currentReelId=button.dataset.id||''; state.page='reels'; render(true); break;
    case 'open-article': openItemDetail('article',button.dataset.id||''); break;
    case 'open-event': openSection('الفعاليات'); break;
    case 'edit-profile': beginEditProfile(); break;
    case 'profile-avatar-choose': document.getElementById('profile-avatar-input')?.click(); break;
    case 'profile-cover-choose': document.getElementById('profile-cover-input')?.click(); break;
    case 'profile-cover-remove': {
      const draft = state.profileCoverDraft;
      if (!draft) break;
      if (draft.remove) {
        draft.remove = false;
        draft.objectUrl = state.profileCover || '';
        draft.file = null;
        draft.image = null;
      } else {
        if (draft.objectUrl.startsWith('blob:')) URL.revokeObjectURL(draft.objectUrl);
        draft.remove = true;
        draft.objectUrl = '';
        draft.file = null;
        draft.image = null;
      }
      renderModal();
      break;
    }
    case 'settings': openSection('الإعدادات'); break;
    case 'profile-options': setModal('profile-options'); break;
    case 'more-item': {
      const title = button.dataset.title || 'المحتوى';
      const profileRoutes = { 'المفضلة':'favorites', 'قائمة الأنمي والمانجا':'anime', 'الإحصائيات':'stats', 'المراجعات':'reviews' };
      if (profileRoutes[title]) { openOwnProfile(); state.profileTab=profileRoutes[title]; render(true); }
      else openSection(title);
      break;
    }
    case 'open-managed-link': {
      let url;
      try { url = new URL(button.dataset.url || ''); } catch { return toast('الرابط غير صالح.'); }
      if (url.protocol !== 'https:') return toast('يُسمح بفتح روابط HTTPS فقط.');
      window.open(url.href, '_blank', 'noopener,noreferrer');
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
      const item = getManagedStoreItems().find(entry => entry.id === button.dataset.id);
      if (!item) break;
      if (state.walletStatus !== 'ready') return toast('يجب تحميل رصيد محفظتك قبل الشراء.');
      if (state.purchasedItems.has(item.id)) return toast('هذا العنصر موجود لديك بالفعل.');
      const uid = state.authUser?.uid;
      void purchaseStoreItem(item.id).then(result => {
        if (state.authUser?.uid !== uid) return;
        state.coins = result.balance;
        state.purchasedItems.add(item.id);
        render(false);
        toast(result.alreadyOwned ? 'هذا العنصر موجود لديك بالفعل.' : `تم شراء ${item.title}`);
      }).catch(error => {
        if (state.authUser?.uid !== uid) return;
        console.warn('Could not purchase a store item:', error?.code || error?.message);
        if (String(error?.code || '').endsWith('/failed-precondition')) {
          state.walletStatus = 'idle';
          state.walletError = '';
        }
        render(false);
        toast(callableArabicMessage(error, 'تعذر إتمام الشراء الآن.'));
      });
      break;
    }
    case 'setting-toggle': {
      const key=button.dataset.setting;
      if(!Object.hasOwn(state.appSettings,key))break;
      if (key === 'notifications') {
        const enable = !state.appSettings.notifications;
        if (enable) {
          void (async () => {
            let pushResult = null;
            try { pushResult = await enablePushNotifications(); }
            catch (error) { console.warn('Web Push setup failed; in-app notifications remain enabled.', error?.code || error?.message); }
            state.appSettings.notifications = true;
            persistUserData();
            void connectForegroundMessages();
            render(false);
            if (pushResult?.pushEnabled) toast('تم تفعيل إشعارات التطبيق والمتصفح لهذا الجهاز.');
            else if (pushResult?.reason === 'vapid-key-missing') toast('تم تفعيل تنبيهات التطبيق أثناء الاستخدام؛ إشعارات النظام تتطلب إعداد Web Push.');
            else if (pushResult?.reason === 'permission-denied') toast('تم تفعيل تنبيهات التطبيق أثناء الاستخدام؛ لم يمنح المتصفح إذن إشعارات النظام.');
            else if (pushResult?.reason === 'unsupported') toast('تم تفعيل تنبيهات التطبيق أثناء الاستخدام؛ هذا المتصفح لا يدعم إشعارات النظام.');
            else toast('تم تفعيل تنبيهات التطبيق؛ تعذر تسجيل إشعارات النظام على هذا الجهاز.');
          })();
        } else {
          void disablePushNotifications().then(() => {
            state.appSettings.notifications = false;
            foregroundMessageUnsubscribe?.();
            foregroundMessageUnsubscribe = null;
            persistUserData();
            render(false);
            toast('تم إيقاف الإشعارات لهذا الجهاز.');
          }).catch(error => toast(authErrorMessage(error)));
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
        void callAppApi('updateUserProfile', {
          displayName: state.authUser?.displayName || currentAccountName(),
          bio: state.profileBio || '',
          visibility: isPrivate ? 'private' : 'public'
        }).catch(error => {
          state.appSettings.privateProfile = wasPrivate;
          persistUserData();
          render(false);
          toast(`تعذر تحديث خصوصية الملف في Supabase: ${error.message || 'تحقق من الاتصال.'}`);
        });
        break;
      }
      state.appSettings[key]=!state.appSettings[key];persistUserData();render(false);break;
    }
    case 'support-faq': state.openFaqIndex=Number(button.dataset.index)===state.openFaqIndex?-1:Number(button.dataset.index);render(false);break;
    case 'staff-contact': openSection('الدعم والمساعدة');break;
    case 'section-search': state.sectionQuery='';setModal('section-search');focusSearchInput('[data-bind="section-search"]');break;
    case 'share-quote': void copyText(getManagedQuotes()[Number(button.dataset.index)||0]?.text || '','تم نسخ الاقتباس');break;
    case 'save-article': {
      const articleId=button.dataset.id||'';
      if(state.savedPosts.has(articleId))state.savedPosts.delete(articleId);else state.savedPosts.add(articleId);
      persistUserData();renderModal();toast(state.savedPosts.has(articleId)?'تم حفظ المقال':'تمت إزالة المقال من المحفوظات');break;
    }
    case 'toast': toast(button.dataset.message || 'تم'); break;
    case 'new-chat':
      state.memberQuery = '';
      state.memberSearchResults = [];
      state.memberSearchLoading = true;
      state.memberSearchError = '';
      setModal('members', { mode: 'new-chat' });
      void loadChatMemberSearch('');
      break;
    case 'auth-mode': {
      if (state.passwordRecoveryPending) return;
      const mode = button.dataset.mode || 'sign-in';
      if (!['sign-in', 'sign-up', 'forgot-password'].includes(mode)) return;
      state.authMode = mode;
      clearAuthFeedback();
      render(false);
      break;
    }
  }
}

async function handleAuthFormSubmit(event) {
  const form = event.target;
  const mode = String(form?.dataset?.authForm || '');
  if (!['sign-in', 'sign-up', 'forgot-password', 'recovery'].includes(mode)) return false;
  event.preventDefault();
  if (state.authBusy) return true;

  const values = new FormData(form);
  const email = String(values.get('email') || '').trim().toLowerCase();
  const password = String(values.get('password') || '');
  const passwordConfirm = String(values.get('passwordConfirm') || '');
  const displayName = String(values.get('displayName') || '').trim().slice(0, 60);
  state.authEmail = email;
  state.authDisplayName = displayName;
  clearAuthFeedback();

  if (mode === 'sign-up' || mode === 'recovery') {
    if (password.length < 8) {
      setAuthErrorCopy('يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.', 'Your password must be at least 8 characters long.');
      render(false);
      return true;
    }
    if (password !== passwordConfirm) {
      setAuthErrorCopy('كلمتا المرور غير متطابقتين.', 'The passwords do not match.');
      render(false);
      return true;
    }
  }

  state.authBusy = true;
  render(false);
  try {
    if (mode === 'sign-in') {
      await signInWithEmail({ email, password });
    } else if (mode === 'sign-up') {
      const result = await signUpWithEmail({ email, password, displayName });
      if (result.needsEmailConfirmation) {
        setAuthNoticeCopy(
          'إذا كان التسجيل متاحًا لهذا البريد، فستصلك رسالة لتأكيده. افتح الرابط لإكمال إنشاء الحساب.',
          'If registration is available for this email, a confirmation message will be sent. Open the link to finish creating your account.'
        );
      }
    } else if (mode === 'forgot-password') {
      await sendPasswordResetEmail(email);
      setAuthNoticeCopy(
        'إذا كان البريد مرتبطًا بحساب، فستصلك رسالة تحتوي على رابط آمن لإعادة تعيين كلمة المرور.',
        'If an account exists for this email, we will send a secure password reset link.'
      );
    } else {
      if (!state.passwordRecoveryPending && !auth.passwordRecoveryPending) {
        const error = new Error('افتح رابط الاستعادة المرسل إلى بريدك أولًا.');
        error.code = 'auth/password-recovery-session-required';
        throw error;
      }
      await updateCurrentUserPassword(password);
      try {
        await signOutCurrentUser({ scope: 'local' });
      } catch (signOutError) {
        console.warn('Password updated, but the local recovery session could not be cleared:', signOutError?.code || signOutError?.message);
      }
      state.passwordRecoveryPending = false;
      state.authMode = 'sign-in';
      setAuthNoticeCopy(
        'تم تحديث كلمة المرور بنجاح. سجّل الدخول باستخدام كلمة المرور الجديدة.',
        'Your password was updated. Sign in with your new password.'
      );
      toastAuthResult('تم تحديث كلمة المرور بنجاح.', 'Password updated successfully.');
    }
  } catch (error) {
    setAuthError(error);
  } finally {
    state.authBusy = false;
    render(false);
  }
  return true;
}

document.addEventListener('click', (event) => {
  const target=event.target?.nodeType===1?event.target:event.target?.parentElement;
  let actionable=target?.closest?.('[data-action]')||null;
  // A sheet's backdrop is only dismissible when the backdrop itself was tapped.
  if(actionable?.classList.contains('modal-backdrop')&&target!==actionable)actionable=null;
  if(actionable){
    const modifiedLinkClick = actionable.tagName === 'A' && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
    if (modifiedLinkClick) return;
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
  if (target?.closest?.('.auth-form')) {
    if (target.name === 'email') state.authEmail = String(target.value || '').slice(0, 254);
    if (target.name === 'displayName') state.authDisplayName = String(target.value || '').slice(0, 60);
  }
  if (target.id === 'profile-cover-zoom') {
    if (state.profileCoverDraft?.file) {
      state.profileCoverDraft.zoom = Math.min(3, Math.max(1, Number(target.value) || 1));
      updateProfileCoverPreview();
    }
  }
  if (target.id === 'profile-avatar-zoom') {
    if (state.profileAvatarDraft?.file) {
      state.profileAvatarDraft.zoom = Math.min(3, Math.max(1, Number(target.value) || 1));
      updateProfileAvatarPreview();
    }
  }
  if (target.dataset.bind === 'compose-text') {
    state.composer.text = target.value;
    state.composer.mentions = state.composer.mentions.filter(mention => target.value.includes(`@${mention.name}`));
    refreshComposerSelections();
    updateComposerMentionSearch(target);
  }
  if (target.dataset.bind === 'compose-link-search') {
    const composer = state.composer;
    composer.linkQuery = target.value;
    composer.linkRequest += 1;
    clearTimeout(composer.linkTimer);
    composer.linkTimer = setTimeout(() => void loadComposerLinkResults(), 180);
  }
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
    const startingChat = state.modal?.type === 'members' && state.modal?.mode === 'new-chat';
    if (startingChat) scheduleChatMemberSearch(state.memberQuery);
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
document.addEventListener('pointerdown', event => {
  if (state.profileCoverBusy) return;
  const avatarEditor = event.target?.closest?.('#profile-avatar-preview');
  if (avatarEditor) {
    const metrics = profileAvatarImageMetrics();
    const draft = state.profileAvatarDraft;
    if (!metrics || !draft) return;
    state.profileAvatarDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: draft.x,
      y: draft.y,
      overflowX: metrics.overflowX,
      overflowY: metrics.overflowY
    };
    avatarEditor.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    return;
  }
  const editor = event.target?.closest?.('#profile-cover-preview');
  const metrics = profileCoverImageMetrics();
  if (!editor || !metrics) return;
  const draft = state.profileCoverDraft;
  state.profileCoverDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x: draft.x,
    y: draft.y,
    overflowX: metrics.overflowX,
    overflowY: metrics.overflowY
  };
  editor.setPointerCapture?.(event.pointerId);
  event.preventDefault();
});
document.addEventListener('pointermove', event => {
  const avatarDrag = state.profileAvatarDrag;
  const avatarDraft = state.profileAvatarDraft;
  if (avatarDrag && avatarDraft && avatarDrag.pointerId === event.pointerId) {
    avatarDraft.x = avatarDrag.overflowX > 0 ? Math.min(1, Math.max(0, avatarDrag.x - (event.clientX - avatarDrag.startX) / avatarDrag.overflowX)) : 0.5;
    avatarDraft.y = avatarDrag.overflowY > 0 ? Math.min(1, Math.max(0, avatarDrag.y - (event.clientY - avatarDrag.startY) / avatarDrag.overflowY)) : 0.5;
    updateProfileAvatarPreview();
    event.preventDefault();
    return;
  }
  const drag = state.profileCoverDrag;
  const draft = state.profileCoverDraft;
  if (!drag || !draft || drag.pointerId !== event.pointerId) return;
  draft.x = drag.overflowX > 0 ? Math.min(1, Math.max(0, drag.x - (event.clientX - drag.startX) / drag.overflowX)) : 0.5;
  draft.y = drag.overflowY > 0 ? Math.min(1, Math.max(0, drag.y - (event.clientY - drag.startY) / drag.overflowY)) : 0.5;
  updateProfileCoverPreview();
  event.preventDefault();
});
for (const eventName of ['pointerup', 'pointercancel']) {
  document.addEventListener(eventName, event => {
    if (state.profileAvatarDrag?.pointerId === event.pointerId) state.profileAvatarDrag = null;
    if (state.profileCoverDrag?.pointerId === event.pointerId) state.profileCoverDrag = null;
  });
}
window.addEventListener('resize', () => {
  updateProfileAvatarPreview();
  updateProfileCoverPreview();
});
document.addEventListener('change', async event => {
  const input = event.target;
  if (input.id === 'profile-avatar-input') {
    const profileAvatarFile = input.files?.[0];
    input.value = '';
    if (profileAvatarFile) selectProfileAvatarFile(profileAvatarFile);
    return;
  }
  if (input.id === 'profile-cover-input') {
    const profileCoverFile = input.files?.[0];
    input.value = '';
    if (profileCoverFile) selectProfileCoverFile(profileCoverFile);
    return;
  }
  if (input.id === 'compose-media-input') {
    const composeFile = input.files?.[0];
    input.value = '';
    if (composeFile) selectComposerMediaFile(composeFile);
    return;
  }
  const file = input.files?.[0];
  if (!file) return;
  if (input.id === 'group-file-input') {
    input.value = '';
    const group = state.currentGroupData || chatGroups[0];
    if (!group) return toast('لا توجد مجموعة محددة.');
    const groupId = String(group.id || '');
    const isManagedGroup = (group.managed || group.userOwned || group.ownerUid) && /^[A-Za-z0-9_-]{1,150}$/.test(groupId);
    if (!isManagedGroup) {
      group.img = URL.createObjectURL(file);
      render(false);
      toast('تم تحديث أيقونة المجموعة لهذه الجلسة.');
      return;
    }
    if (state.chatMediaBusy) return;
    const uid = state.authUser?.uid || '';
    state.chatMediaBusy = true;
    toast('جار رفع أيقونة المجموعة إلى Supabase Storage…');
    let uploaded = null;
    try {
      uploaded = await uploadMediaFile(file, 'group-image', { conversationId: groupId });
      await callAppApi('setGroupImage', { groupId, mediaId: uploaded.mediaId });
      if (state.authUser?.uid !== uid) {
        await deleteMediaObject(uploaded.mediaId).catch(() => {});
        return;
      }
      const imageUrl = await resolveMediaUrl(uploaded.mediaId).catch(() => '');
      group.imageMediaId = uploaded.mediaId;
      group.imageUrl = uploaded.canonicalUrl;
      group.img = imageUrl;
      const remoteGroup = state.remoteCatalog.groups.find(item => String(item.id || '') === groupId);
      if (remoteGroup) {
        remoteGroup.imageMediaId = uploaded.mediaId;
        remoteGroup.imageUrl = uploaded.canonicalUrl;
      }
      persistUserData();
      render(false);
      toast('تم رفع أيقونة المجموعة وربطها بـSupabase.');
    } catch (error) {
      if (uploaded?.mediaId) await deleteMediaObject(uploaded.mediaId).catch(() => {});
      console.warn('Could not upload a group image:', error?.code || error?.message);
      toast(callableArabicMessage(error, 'تعذر رفع أيقونة المجموعة.'));
    } finally {
      state.chatMediaBusy = false;
    }
    return;
  }
  if (input.id !== 'chat-file-input') return;
  input.value = '';
  if (state.chatMediaBusy) return;
  const requestedType = input.dataset.mediaType || 'image';
  const contentType = String(file.type || '').split(';', 1)[0].trim().toLowerCase();
  const mediaType = contentType.startsWith('video/') || requestedType === 'video'
    ? 'video'
    : ['application/pdf', 'text/plain', 'application/zip'].includes(contentType) || requestedType === 'file'
      ? 'file'
      : 'image';
  const group = state.page === 'grouproom' ? state.currentGroupData : null;
  const direct = state.page === 'chatroom' ? state.currentChat : null;
  const conversationId = String(group?.conversationId || direct?.conversationId || '');
  const conversationKind = group ? 'group' : direct ? 'direct' : '';
  if (!conversationId || !conversationKind) return toast('افتح محادثة مشتركة قبل رفع المرفق.');
  const uid = state.authUser?.uid || '';
  const sessionId = state.authSessionId;
  state.chatMediaBusy = true;
  toast('جار رفع المرفق إلى Supabase Storage…');
  let uploaded = null;
  try {
    uploaded = await uploadMediaFile(file, 'chat-media', { conversationKind, conversationId });
    if (state.authUser?.uid !== uid || state.authSessionId !== sessionId
      || activeRemoteConversationId() !== conversationId) {
      await deleteMediaObject(uploaded.mediaId).catch(() => {});
      return;
    }
    const sent = await sendConversationMessage({
      messageType: uploaded.mediaKind || mediaType,
      mediaId: uploaded.mediaId,
      payload: { fileName: uploaded.fileName || String(file.name || 'مرفق') }
    });
    if (!sent || state.authUser?.uid !== uid || state.authSessionId !== sessionId) return;
    state.chatPickerTab = null;
    render(false);
    toast(mediaType === 'video' ? 'تم إرسال الفيديو' : mediaType === 'file' ? 'تم إرسال الملف' : 'تم إرسال الصورة');
  } catch (error) {
    if (uploaded?.mediaId) await deleteMediaObject(uploaded.mediaId).catch(() => {});
    console.warn('Could not upload a chat attachment:', error?.code || error?.message);
    toast(callableArabicMessage(error, 'تعذر رفع المرفق.'));
  } finally {
    state.chatMediaBusy = false;
  }
});
document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (await handleAuthFormSubmit(event)) return;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (!state.authReady || !state.authUser) return;
  const memberOnlyForms = ['create-group','compose','comment','edit-profile','review','post-report','chat','group-chat','group-edit','chat-report'];
  if (memberOnlyForms.includes(form.dataset.form) && !state.roleReady) return toast('جار التحقق من صلاحيات حسابك؛ حاول بعد لحظة.');
  if (memberOnlyForms.includes(form.dataset.form) && state.userRole === 'guest') return toast('حساب الزائر للعرض فقط.');
  if (form.dataset.form === 'create-group') {
    const data = new FormData(form);
    const name = String(data.get('groupName') || '').trim();
    const description = String(data.get('groupDescription') || '').trim();
    if (!name) return toast('اكتب اسم المجموعة أولاً');
    if (state.walletStatus !== 'ready') return toast('تعذر التحقق من محفظتك. أعد المحاولة قبل إنشاء المجموعة.');
    if (state.groupCreateBusy) return;

    let pending = state.pendingGroupCreation;
    if (!pending || pending.name !== name || pending.description !== description) {
      pending = { requestId: crypto.randomUUID(), name, description };
      state.pendingGroupCreation = pending;
    }
    const uid = state.authUser.uid;
    state.groupCreateBusy = true;
    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = 'جار إنشاء المجموعة…';
    }
    try {
      const result = await createPaidGroup({ name, description, requestId: pending.requestId });
      if (state.authUser?.uid !== uid) return;
      state.coins = result.balance;
      state.walletStatus = 'ready';
      state.walletError = '';
      const createdGroup = {
        ...result.group,
        id: String(result.group.id),
        conversationId: String(result.conversationId || ''),
        name: result.group.title,
        title: result.group.description || 'مجموعة مجتمعية',
        description: result.group.description || '',
        count: '1',
        members: '1',
        img: '',
        ownerUid: uid,
        userOwned: true
      };
      state.customGroups.unshift(createdGroup);
      const createdChatGroupIndex = chatGroups.findIndex(group => String(group.id || '') === String(createdGroup.id));
      if (createdChatGroupIndex >= 0) chatGroups.splice(createdChatGroupIndex, 1);
      chatGroups.unshift(createdGroup);
      state.chatDataLoaded = false;
      state.remoteCatalog.groups = [
        result.group,
        ...state.remoteCatalog.groups.filter(group => String(group.id || '') !== String(result.group.id))
      ];
      state.pendingGroupCreation = null;
      state.groupCreateBusy = false;
      state.groupQuery = '';
      state.chatsTab = 'directory';
      persistUserData();
      closeModal();
      render(true);
      toast(result.alreadyCreated ? 'تم تأكيد إنشاء المجموعة السابقة' : 'تم إنشاء المجموعة وخصم 20 عملة من محفظتك');
    } catch (error) {
      if (state.authUser?.uid !== uid) return;
      state.groupCreateBusy = false;
      console.warn('Could not create a paid Supabase group:', error?.code || error?.message);
      if (String(error?.code || '').endsWith('/failed-precondition')) {
        state.walletStatus = 'idle';
        state.walletError = '';
      }
      render(false);
      toast(callableArabicMessage(error, 'تعذر إنشاء المجموعة الآن. تحقق من اتصالك ورصيدك ثم حاول مجددًا.'));
    }
  } else if (form.dataset.form === 'compose') {
    const text = String(new FormData(form).get('postText') || '').trim();
    if (!text) return toast('اكتب شيئًا قبل النشر');
    const composer = state.composer;
    const mentions = composer.mentions.filter(mention => text.includes(`@${mention.name}`));
    const links = composer.links.map(({ type, id, title, subtitle, imageUrl }) => ({ type, id, title, subtitle, imageUrl }));
    const mediaFile = composer.mediaFile;
    const uid = state.authUser.uid;
    const displayName=state.authUser?.displayName||state.authUser?.email?.split('@')[0]||'عضو انميسا';
    const localId = `user-${Date.now()}`;
    const post = { id: localId, ownerUid: uid, name: displayName, handle: state.authUser?.email||'', time: 'الآن', avatar: currentAccountAvatar(), text, mentions, links, likes: 0, comments: 0, cloud: false };
    state.userPosts.unshift(post);
    state.profileTab = 'posts';
    persistUserData();
    resetComposerState();
    closeModal();
    render(false);
    void (async () => {
      let uploadedMediaId = '';
      try {
        if (mediaFile) {
          const uploaded = await uploadMediaFile(mediaFile, 'post-media');
          uploadedMediaId = uploaded.mediaId;
        }
        const remotePost = await createCommunityPost(
          text,
          mentions.map(mention => mention.uid),
          links.map(({ type, id }) => ({ type, id })),
          uploadedMediaId
        );
        if (state.authUser?.uid !== uid) return;
        const index = state.userPosts.findIndex(item => item.id === localId);
        if (index >= 0) state.userPosts.splice(index, 1, remotePost);
        state.cloudPosts = [remotePost, ...state.cloudPosts.filter(item => item.id !== remotePost.id)];
        persistUserData();
        render(false);
        toast('تم نشر المنشور في مجتمع Supabase.');
      } catch (error) {
        if (uploadedMediaId) await deleteMediaObject(uploadedMediaId).catch(() => {});
        if (state.authUser?.uid === uid) {
          toast(`حُفظ المنشور محليًا لكن تعذرت مزامنته${mediaFile ? ' أو رفع مرفقه' : ''}: ${error.message || 'تحقق من الاتصال.'}`);
        }
      }
    })();
  } else if (form.dataset.form === 'comment') {
    const value = String(new FormData(form).get('comment') || '').trim();
    if (!value) return;
    if (!state.roleReady || state.userRole === 'guest') return toast('تحتاج إلى رتبة عضو للتعليق.');
    const id = String(state.modal?.id || '');
    if (!id) return toast('تعذر العثور على المنشور.');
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
        toast('تم نشر التعليق في Supabase.');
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
    const data = new FormData(form);
    const displayName = String(data.get('displayName') || '').trim();
    const bio = String(data.get('bio') || '').trim();
    if (!displayName) return toast('اكتب اسمًا صالحًا.');
    if (state.profileCoverBusy) return;
    const uid = state.authUser.uid;
    const submitButton = form.querySelector('[type="submit"]');
    const formControls = [...form.querySelectorAll('button,input,textarea,select')];
    const previousDisabled = formControls.map(control => control.disabled);
    state.profileCoverBusy = true;
    for (const control of formControls) control.disabled = true;
    if (submitButton) submitButton.textContent = 'جارٍ رفع الصور وحفظ التغييرات…';
    void (async () => {
      const uploadedMediaIds = [];
      try {
        const avatarDraft = state.profileAvatarDraft;
        const coverDraft = state.profileCoverDraft;
        let avatarMediaId;
        let coverMediaId;
        if (avatarDraft?.file) {
          const blob = await createProfileAvatarBlob(avatarDraft);
          const file = new File([blob], 'profile-avatar.png', { type: 'image/png' });
          const uploaded = await uploadMediaFile(file, 'profile-avatar');
          if (!uploaded?.mediaId) throw new Error('تعذر رفع الصورة الشخصية إلى Supabase.');
          uploadedMediaIds.push(uploaded.mediaId);
          avatarMediaId = uploaded.mediaId;
        }
        if (coverDraft?.file) {
          const blob = await createProfileCoverBlob(coverDraft);
          const file = new File([blob], 'profile-cover.jpg', { type: 'image/jpeg' });
          const uploaded = await uploadMediaFile(file, 'profile-cover');
          if (!uploaded?.mediaId) throw new Error('تعذر رفع غلاف الملف الشخصي إلى Supabase.');
          uploadedMediaIds.push(uploaded.mediaId);
          coverMediaId = uploaded.mediaId;
        } else if (coverDraft?.remove) {
          coverMediaId = '';
        }
        if (state.authUser?.uid !== uid) {
          await Promise.all(uploadedMediaIds.map(mediaId => deleteMediaObject(mediaId).catch(() => {})));
          return;
        }
        const savedProfile = await callAppApi('updateUserProfile', {
          displayName,
          bio,
          ...(avatarMediaId === undefined ? {} : { avatarMediaId }),
          ...(coverMediaId === undefined ? {} : { coverMediaId })
        });
        if (avatarMediaId !== undefined && savedProfile?.avatarMediaId !== avatarMediaId) {
          throw new Error('لم يؤكد Supabase ربط الصورة الشخصية؛ لم يتم اعتماد التغيير.');
        }
        if (coverMediaId !== undefined && savedProfile?.coverMediaId !== coverMediaId) {
          throw new Error('لم يؤكد Supabase ربط صورة الغلاف؛ لم يتم اعتماد التغيير.');
        }
        if (state.authUser?.uid !== uid) return;
        setCurrentUserProfile({ ...savedProfile, displayName, authUserId: auth.currentUser?.authUid || auth.currentUser?.id });
        if (state.authUser?.uid !== uid) return;
        state.profileBio = bio;
        state.profileAvatarMediaId = String(savedProfile?.avatarMediaId || '');
        state.profileAvatar = state.profileAvatarMediaId
          ? await resolveMediaUrl(state.profileAvatarMediaId).catch(() => '')
          : '';
        state.profileCoverMediaId = String(savedProfile?.coverMediaId || '');
        state.profileCover = state.profileCoverMediaId
          ? await resolveMediaUrl(state.profileCoverMediaId).catch(() => '')
          : String(savedProfile?.coverURL || '');
        persistUserData();
        state.profileCoverBusy = false;
        closeModal();
        const changedFields = [
          avatarMediaId === undefined ? '' : avatarMediaId ? 'تحديث الصورة الشخصية' : 'إزالة الصورة الشخصية',
          coverMediaId === undefined ? '' : coverMediaId ? 'تحديث الغلاف' : 'إزالة الغلاف'
        ].filter(Boolean);
        toast(changedFields.length ? `تم حفظ الملف الشخصي: ${changedFields.join('، ')}.` : 'تم حفظ الملف الشخصي في Supabase.');
      } catch (error) {
        await Promise.all(uploadedMediaIds.map(mediaId => deleteMediaObject(mediaId).catch(() => {})));
        state.profileCoverBusy = false;
        if (state.authUser?.uid !== uid) return;
        formControls.forEach((control, index) => { control.disabled = previousDisabled[index]; });
        if (submitButton) submitButton.textContent = 'حفظ التغييرات';
        toast(`تعذر حفظ الملف الشخصي: ${error?.message || 'تحقق من اتصال Supabase ثم حاول مجددًا.'}`);
      }
    })();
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
      void submitContentReport('post', id, reason).then(() => toast('تم إرسال البلاغ إلى فريق الإشراف في Supabase.'))
        .catch(error => toast(`تعذر حفظ البلاغ: ${error.message || 'تحقق من الاتصال.'}`));
    } else toast('هذا المحتوى غير منشور على Supabase؛ لم يتم إرسال البلاغ.');
  } else if (form.dataset.form === 'chat' || form.dataset.form === 'group-chat') {
    const value = String(new FormData(form).get('message') || '').trim();
    if (!value) return;
    if (form.dataset.form === 'group-chat' && state.currentGroupData?.staffOnly
      && state.currentGroupData.ownerUid !== state.authUser?.uid && !['admin', 'owner'].includes(state.userRole)) {
      return toast('الإرسال متاح لطاقم المجموعة فقط.');
    }
    const activeSessionId = state.authSessionId;
    try {
      const sent = await sendConversationMessage({ messageType: 'text', body: value });
      if (!sent || state.authSessionId !== activeSessionId) return;
      state.chatDraft = '';
      state.chatPickerTab = null;
      state.recording = false;
      render(false);
      scrollChatToBottom();
    } catch (error) {
      toast(callableArabicMessage(error, 'تعذر إرسال الرسالة.'));
    }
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
  if (foregroundMessageUnsubscribe || !state.appSettings.notifications || !state.authUser?.uid) return;
  const sessionId = state.authSessionId;
  try {
    const unsubscribe = await listenForNotifications(payload => {
      if (state.authSessionId !== sessionId || !state.appSettings.notifications) return;
      const title = payload.notification?.title || 'Anmessa';
      const body = payload.notification?.body || 'لديك إشعار جديد.';
      const row = payload.data && typeof payload.data === 'object' ? payload.data : {};
      const id = String(row.id || '');
      const alreadyLoaded = id && state.notifications.some(item => String(item?.id || '') === id);
      if (id && !alreadyLoaded) {
        state.notifications = [{
          id, title, body, type: row.notification_type || 'system', readAt: row.read_at || null,
          createdAt: row.created_at || new Date().toISOString(), data: row.data || {}
        }, ...state.notifications].slice(0, 50);
        if (state.modal?.type === 'notifications') renderModal();
      }
      if (!alreadyLoaded) toast(`${title}: ${body}`);
    });
    if (state.authSessionId === sessionId && state.appSettings.notifications) foregroundMessageUnsubscribe = unsubscribe;
    else unsubscribe();
  } catch (error) { console.warn('Supabase Realtime notifications are unavailable:', error?.code || error?.message); }
}

consumeAuthRedirectError();
onAuthStateChanged(auth, (user, event) => {
  const version = ++authStateVersion;
  const nextUser = user || null;
  const nextSessionId = authSessionKey(nextUser);
  const sessionChanged = state.authSessionId !== nextSessionId;
  const previousSessionId = state.authSessionId;

  if (event === 'PASSWORD_RECOVERY' || auth.passwordRecoveryPending) {
    if (!nextUser) {
      state.passwordRecoveryPending = false;
      state.authReady = true;
      state.authUser = null;
      state.authMode = 'forgot-password';
      setAuthErrorCopy(
        'تعذر التحقق من رابط الاستعادة. اطلب رابطًا جديدًا ثم حاول مجددًا.',
        'We could not verify the recovery link. Request a new link and try again.'
      );
      state.authBusy = false;
      state.page = 'auth';
      render(true);
      return;
    }
    if (sessionChanged) {
      foregroundMessageUnsubscribe?.();
      foregroundMessageUnsubscribe = null;
      clearTimeout(remoteUserDataSaveTimer);
      remoteUserDataSaveTimer = null;
      pendingRemoteUserData = null;
      state.userDataSyncReady = false;
      clearResolvedMediaUrlCache();
      if (previousSessionId) roleBootstrapByUid.delete(previousSessionId);
      state.authSessionId = nextSessionId;
      resetUserData();
    }
    state.authReady = true;
    state.authUser = nextUser;
    state.passwordRecoveryPending = true;
    state.authMode = 'recovery';
    clearAuthFeedback();
    state.authBusy = false;
    state.userRole = 'guest';
    state.roleReady = false;
    state.modal = null;
    state.page = 'auth';
    render(true);
    return;
  }

  state.passwordRecoveryPending = false;
  if (sessionChanged) {
    foregroundMessageUnsubscribe?.();
    foregroundMessageUnsubscribe = null;
    clearTimeout(remoteUserDataSaveTimer);
    remoteUserDataSaveTimer = null;
    pendingRemoteUserData = null;
    state.userDataSyncReady = false;
    clearResolvedMediaUrlCache();
    if (previousSessionId) roleBootstrapByUid.delete(previousSessionId);
    state.authSessionId = nextSessionId;
    state.modal = null;
    resetUserData();
    state.userRole = nextUser ? 'member' : 'guest';
    state.roleReady = false;
    state.authBusy = false;
    state.ownerClaimNotice = '';
    state.ownerClaimLoading = false;
    state.lastIncomingLinkKey = '';
    if (nextUser) restoreUserData(nextUser.uid);
  }
  state.authReady = true;
  state.authUser = nextUser;
  if (nextUser) {
    rememberKnownAccount(nextUser);
    if (state.page === 'auth' || state.page === 'auth-loading') state.page = 'home';
    document.getElementById('app-shell')?.classList.toggle('light-preview', Boolean(state.appSettings.lightMode));
  } else {
    clearAdminAccessDirectory();
    clearFollowList();
    foregroundMessageUnsubscribe?.();
    foregroundMessageUnsubscribe = null;
    if (event === 'SIGNED_OUT') {
      state.authMode = 'sign-in';
      clearAuthFeedback();
      state.authDisplayName = '';
    }
    state.userRole = 'guest';
    state.roleReady = false;
    state.userDataSyncReady = false;
    state.page = 'auth';
    state.modal = null;
    state.authBusy = false;
  }
  if (nextUser && event === 'SIGNED_IN' && !auth.passwordRecoveryPending) {
    toastAuthResult('تم تسجيل الدخول بنجاح.', 'Signed in successfully.');
  }
  if (nextUser && !state.authBusy) openIncomingObjectLink();
  render(true);
  if (nextUser) {
    const sessionId = nextSessionId;
    void bootstrapSupabaseUser(nextUser).then(role => {
      if (version !== authStateVersion || state.authSessionId !== sessionId) return;
      if (!['admin', 'owner'].includes(role)) clearAdminAccessDirectory();
      state.userRole = role;
      state.roleReady = true;
      state.authBusy = false;
      if (state.page === 'admin' && !canAccessAdminPanel()) state.page = 'more';
      if (state.appSettings.notifications) void connectForegroundMessages();
      void refreshLocalPostMedia(state.authUser?.uid || nextUser.uid);
      persistUserData();
      render(true);
    }).catch(error => {
      if (version !== authStateVersion || state.authSessionId !== sessionId) return;
      state.userRole = 'guest';
      state.roleReady = false;
      state.authBusy = false;
      setAuthError(error);
      toastAuthError(error);
      console.warn('Supabase profile bootstrap failed:', error?.code || error?.message);
      render(false);
    });
  }
});
document.getElementById('app-shell')?.classList.toggle('light-preview', Boolean(state.appSettings.lightMode));
render(true);
