import { createClient } from '@supabase/supabase-js';
import { authErrorMessages as localizedAuthErrorMessages, createSupabaseAuthActions } from './supabase-auth.js';

const SUPABASE_URL = String(import.meta.env?.VITE_SUPABASE_URL || '').trim();
const SUPABASE_PUBLISHABLE_KEY = String(import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
const WEB_PUSH_PUBLIC_KEY = String(import.meta.env?.VITE_WEB_PUSH_PUBLIC_KEY || '').trim();

// The browser client contains no server credentials. The invalid sentinel URL prevents
// an unset VITE_SUPABASE_URL from silently targeting another project; configuration
// errors are reported when a Supabase operation is attempted, so static builds still work.
export const hasSupabaseConfiguration = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
export const supabase = createClient(
  SUPABASE_URL || 'https://unconfigured.invalid',
  SUPABASE_PUBLISHABLE_KEY || 'missing-publishable-key',
  {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: 'pkce'
    }
  }
);

let activeUser = null;
let activeAuthEvent = 'INITIAL_SESSION';
let passwordRecoveryPending = false;
const PASSWORD_RECOVERY_PENDING_KEY = 'anmessa-password-recovery-pending';
const appProfilesByAuthId = new Map();
const listeners = new Set();
let authSubscription = null;

function setPasswordRecoveryPending(pending) {
  passwordRecoveryPending = Boolean(pending);
  try {
    if (passwordRecoveryPending) sessionStorage.setItem(PASSWORD_RECOVERY_PENDING_KEY, '1');
    else sessionStorage.removeItem(PASSWORD_RECOVERY_PENDING_KEY);
  } catch { /* The in-memory marker still protects the active recovery flow. */ }
}

function hasPasswordRecoveryPending() {
  if (passwordRecoveryPending) return true;
  try { return sessionStorage.getItem(PASSWORD_RECOVERY_PENDING_KEY) === '1'; }
  catch { return false; }
}

function normalizedUser(user) {
  if (!user) return null;
  const profile = appProfilesByAuthId.get(user.id) || {};
  const metadata = user.user_metadata || {};
  return {
    id: user.id,
    authUid: user.id,
    profileReady: appProfilesByAuthId.has(user.id),
    uid: profile.uid || user.id,
    email: user.email || profile.email || '',
    displayName: profile.displayName || metadata.full_name || metadata.name || metadata.display_name || '',
    photoURL: profile.photoURL || metadata.avatar_url || metadata.picture || metadata.photo_url || '',
    emailVerified: Boolean(user.email_confirmed_at || user.confirmed_at),
    role: profile.role || 'member',
    disabled: profile.disabled === true,
    providerData: Array.isArray(user.identities) ? user.identities.map(identity => ({ providerId: identity.provider })) : []
  };
}

function broadcastUser(user, event = activeAuthEvent) {
  activeUser = user || null;
  activeAuthEvent = String(event || 'INITIAL_SESSION');
  const normalized = normalizedUser(activeUser);
  for (const listener of [...listeners]) {
    try { listener(normalized, activeAuthEvent); } catch (error) { console.error('Auth state listener failed:', error); }
  }
}

function attachAuthListener() {
  if (authSubscription) return;
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') setPasswordRecoveryPending(true);
    else if (event === 'SIGNED_OUT') setPasswordRecoveryPending(false);
    // Avoid making Supabase requests from inside the auth callback; Supabase warns
    // that doing so can deadlock the auth lock. App API calls are made after this tick.
    queueMicrotask(() => broadcastUser(session?.user || null, event));
  });
  authSubscription = data.subscription;
}

attachAuthListener();

export const auth = {
  get currentUser() {
    return normalizedUser(activeUser);
  },
  get passwordRecoveryPending() {
    return hasPasswordRecoveryPending();
  }
};

export function setCurrentUserProfile(profile) {
  if (!profile || typeof profile !== 'object') return auth.currentUser;
  const authId = String(profile.authUserId || activeUser?.id || '').trim();
  if (!authId) return auth.currentUser;
  const previous = appProfilesByAuthId.get(authId) || {};
  appProfilesByAuthId.set(authId, {
    ...previous,
    uid: String(profile.uid || previous.uid || authId),
    email: String(profile.email || previous.email || activeUser?.email || ''),
    displayName: String(profile.displayName ?? previous.displayName ?? ''),
    photoURL: String(profile.photoURL ?? previous.photoURL ?? ''),
    role: ['guest', 'member', 'moderator', 'admin', 'owner'].includes(profile.role) ? profile.role : previous.role || 'member',
    disabled: profile.disabled === true || (profile.disabled === undefined && previous.disabled === true)
  });
  const nextUser = normalizedUser(activeUser);
  for (const listener of [...listeners]) {
    try { listener(nextUser); } catch (error) { console.error('Auth state listener failed:', error); }
  }
  return nextUser;
}

export function onAuthStateChanged(_auth, callback) {
  if (typeof callback !== 'function') return () => {};
  attachAuthListener();
  listeners.add(callback);
  queueMicrotask(() => {
    if (listeners.has(callback)) callback(normalizedUser(activeUser), activeAuthEvent);
  });
  return () => listeners.delete(callback);
}

function configured() {
  if (!hasSupabaseConfiguration) {
    const error = new Error('Supabase public configuration is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the deployment environment.');
    error.code = 'supabase/configuration-missing';
    throw error;
  }
}

function shouldUseVercelAppApiProxy() {
  if (typeof window === 'undefined') return false;
  const hostname = String(window.location?.hostname || '').toLowerCase();
  return hostname.endsWith('.vercel.app');
}

async function invokeVercelAppApiProxy(body) {
  let sessionResult;
  try { sessionResult = await supabase.auth.getSession(); }
  catch (error) { return { data: null, error }; }
  if (sessionResult?.error) return { data: null, error: sessionResult.error };

  const headers = { 'Content-Type': 'application/json' };
  const accessToken = sessionResult?.data?.session?.access_token;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  try {
    const response = await fetch('/api/app-api', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store'
    });
    const responseText = await response.text();
    let responseBody = null;
    try { responseBody = responseText ? JSON.parse(responseText) : null; }
    catch {
      responseBody = { error: { code: 'supabase/proxy-invalid-response', message: 'تعذر قراءة استجابة خادم المعاينة.' } };
    }
    if (!response.ok) {
      const error = new Error('Edge Function returned a non-2xx status code');
      error.name = 'FunctionsHttpError';
      error.context = { status: response.status, json: async () => responseBody };
      return { data: null, error };
    }
    return { data: responseBody, error: null };
  } catch (cause) {
    const error = new Error('Failed to send a request to the same-origin Supabase proxy');
    error.name = 'FunctionsFetchError';
    error.context = cause;
    return { data: null, error };
  }
}

export async function callAppApi(name, payload = {}) {
  configured();
  const body = { action: String(name), payload: payload && typeof payload === 'object' ? payload : {} };
  const { data, error } = shouldUseVercelAppApiProxy()
    ? await invokeVercelAppApiProxy(body)
    : await supabase.functions.invoke('app-api', { body });
  if (error) {
    let responseBody = null;
    try {
      const context = error.context;
      if (context && typeof context.json === 'function') responseBody = await context.json();
    } catch { /* Keep the generic SDK error when the edge response is not JSON. */ }
    const details = responseBody?.error || responseBody || {};
    const fetchFailed = error.name === 'FunctionsFetchError'
      || /failed to send a request to the edge function/i.test(String(error.message || ''));
    const wrapped = new Error(fetchFailed
      ? 'تعذر الاتصال بخدمة Supabase. تحقق من اتصال الإنترنت ثم حاول مجددًا.'
      : String(details.message || error.message || 'تعذر إتمام العملية.'));
    wrapped.code = fetchFailed
      ? 'supabase/function-unreachable'
      : String(details.code || error.name || 'supabase/function-error');
    wrapped.status = Number(error.context?.status) || 0;
    throw wrapped;
  }
  if (data?.error) {
    const wrapped = new Error(String(data.error.message || 'تعذر إتمام العملية.'));
    wrapped.code = String(data.error.code || 'supabase/function-error');
    throw wrapped;
  }
  return data && Object.prototype.hasOwnProperty.call(data, 'data') ? data.data : data;
}

export async function getCurrentUserRole(user = auth.currentUser, forceRefresh = false) {
  if (!user) return 'guest';
  const cached = appProfilesByAuthId.get(user.authUid || user.id);
  if (cached?.role && !forceRefresh) return cached.role;
  const profile = await callAppApi('getCurrentUserRole');
  if (profile?.uid) setCurrentUserProfile({ ...profile, authUserId: user.authUid || user.id });
  return ['guest', 'member', 'moderator', 'admin', 'owner'].includes(profile?.role) ? profile.role : 'member';
}

function currentRedirectUrl() {
  if (typeof window === 'undefined') return undefined;
  return `${window.location.origin}${window.location.pathname}${window.location.search}`;
}

const supabaseAuthActions = createSupabaseAuthActions({
  client: supabase,
  ensureConfigured: configured,
  getCurrentUser: () => auth.currentUser,
  isRecoveryPending: hasPasswordRecoveryPending,
  clearRecoveryPending: () => setPasswordRecoveryPending(false),
  getRedirectUrl: currentRedirectUrl
});

export const signInWithProvider = (...args) => supabaseAuthActions.signInWithProvider(...args);
export const signUpWithEmail = (...args) => supabaseAuthActions.signUpWithEmail(...args);
export const signInWithEmail = (...args) => supabaseAuthActions.signInWithEmail(...args);
export const sendPasswordResetEmail = (...args) => supabaseAuthActions.sendPasswordResetEmail(...args);
export const updateCurrentUserPassword = (...args) => supabaseAuthActions.updateCurrentUserPassword(...args);

export async function signOutCurrentUser({ scope = 'global' } = {}) {
  const signOutScope = ['global', 'local', 'others'].includes(scope) ? scope : 'global';
  const { error } = await supabase.auth.signOut({ scope: signOutScope });
  if (error) {
    const wrapped = new Error(error.message || 'تعذر تسجيل الخروج.');
    wrapped.code = error.code || 'auth/sign-out-failed';
    throw wrapped;
  }
  setPasswordRecoveryPending(false);
  appProfilesByAuthId.clear();
}

export async function updateCurrentUserProfile(displayName) {
  configured();
  const current = auth.currentUser;
  if (!current) {
    const error = new Error('سجّل الدخول لتحديث الملف الشخصي.');
    error.code = 'auth/no-current-user';
    throw error;
  }
  const { data, error } = await supabase.auth.updateUser({ data: { full_name: String(displayName || '').trim() } });
  if (error) {
    const wrapped = new Error(error.message || 'تعذر تحديث الاسم.');
    wrapped.code = error.code || 'auth/update-user-failed';
    throw wrapped;
  }
  return data.user;
}

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - base64Url.length % 4) % 4);
  const base64 = `${base64Url.replace(/-/g, '+').replace(/_/g, '/')}${padding}`;
  const raw = typeof atob === 'function' ? atob(base64) : '';
  return Uint8Array.from(raw, character => character.charCodeAt(0));
}

const PUSH_ENDPOINT_KEY = 'anmessa-webpush-endpoint';

export async function enablePushNotifications() {
  configured();
  if (!WEB_PUSH_PUBLIC_KEY) return { pushEnabled: false, reason: 'vapid-key-missing' };
  if (typeof window === 'undefined' || !('Notification' in window) || !navigator.serviceWorker || !('PushManager' in window)) {
    return { pushEnabled: false, reason: 'unsupported' };
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { pushEnabled: false, reason: 'permission-denied' };
  const registration = await navigator.serviceWorker.register('/service-worker.js');
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: base64UrlToUint8Array(WEB_PUSH_PUBLIC_KEY)
  });
  const serializable = subscription.toJSON();
  await callAppApi('registerDeviceToken', { subscription: serializable, platform: 'web' });
  try { localStorage.setItem(PUSH_ENDPOINT_KEY, subscription.endpoint); } catch { /* Keep the push subscription even when storage is disabled. */ }
  return { pushEnabled: true, endpoint: subscription.endpoint };
}

export async function disablePushNotifications() {
  if (typeof window === 'undefined' || !navigator.serviceWorker) return false;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager?.getSubscription();
  const endpoint = subscription?.endpoint || (() => { try { return localStorage.getItem(PUSH_ENDPOINT_KEY) || ''; } catch { return ''; } })();
  if (endpoint && auth.currentUser) await callAppApi('unregisterDeviceToken', { endpoint });
  if (subscription) await subscription.unsubscribe();
  try { localStorage.removeItem(PUSH_ENDPOINT_KEY); } catch { /* Ignore unavailable local storage. */ }
  return true;
}

export function listenForChatMessages(conversationId, callback) {
  const id = String(conversationId || '').trim();
  if (!hasSupabaseConfiguration || typeof callback !== 'function' || !auth.currentUser
    || !/^[A-Za-z0-9_-]{1,150}$/.test(id)) return () => {};
  const channel = supabase.channel(`chat-messages:${id}`)
    .on('postgres_changes', {
      event: '*', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${id}`
    }, payload => callback(payload))
    .subscribe((status, error) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        console.warn('Supabase chat Realtime subscription is unavailable:', error?.message || status);
      }
    });
  return () => { void supabase.removeChannel(channel); };
}

export async function listenForNotifications(callback) {
  if (typeof callback !== 'function' || !auth.currentUser) return () => {};
  const uid = auth.currentUser.uid;
  const channel = supabase.channel(`notifications:${uid}`)
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_uid=eq.${uid}`
    }, payload => {
      const row = payload.new || {};
      callback({
        notification: { title: row.title || 'Anmessa', body: row.body || 'لديك إشعار جديد.' },
        data: row
      });
    })
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}

export function authErrorMessages(error) {
  return localizedAuthErrorMessages(error);
}

export function authErrorMessage(error) {
  return authErrorMessages(error).ar;
}
