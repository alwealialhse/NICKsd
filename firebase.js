import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import {
  getAuth,
  getIdTokenResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
  signInWithPopup,
  updateProfile
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getStorage } from 'firebase/storage';
import { deleteToken, getMessaging, getToken, isSupported as isMessagingSupported, onMessage } from 'firebase/messaging';

// Firebase web config is public client configuration; security belongs in Firebase rules.
export const firebaseConfig = {
  apiKey: 'AIzaSyCmjs_dYF2D47LTWAzWYhDv1e5-0hDq8Nc',
  authDomain: 'animesta-60ab4.firebaseapp.com',
  projectId: 'animesta-60ab4',
  storageBucket: 'animesta-60ab4.firebasestorage.app',
  messagingSenderId: '522533122032',
  appId: '1:522533122032:web:f76a3acabbd2c96b7d7735',
  measurementId: 'G-BX1V292JLG'
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const cloudFunctions = getFunctions(app, 'us-central1');

export async function callFirebaseFunction(name, payload = {}) {
  const callable = httpsCallable(cloudFunctions, String(name));
  const result = await callable(payload);
  return result.data;
}

export async function getCurrentUserRole(user = auth.currentUser, forceRefresh = false) {
  if (!user) return 'guest';
  const token = await getIdTokenResult(user, forceRefresh);
  const role = token.claims?.role;
  return ['guest','member','moderator','admin','owner'].includes(role) ? role : 'member';
}

export async function enableFirebaseMessaging() {
  const vapidKey = String(import.meta.env?.VITE_FIREBASE_VAPID_KEY || '').trim();
  if (!vapidKey) {
    const error = new Error('A Firebase Web Push VAPID key is required.');
    error.code = 'messaging/vapid-key-missing';
    throw error;
  }
  if (typeof window === 'undefined' || !('Notification' in window) || !navigator.serviceWorker) {
    const error = new Error('Push notifications are not supported in this browser.');
    error.code = 'messaging/unsupported';
    throw error;
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    const error = new Error('Notification permission was not granted.');
    error.code = 'messaging/permission-denied';
    throw error;
  }
  if (!(await isMessagingSupported())) {
    const error = new Error('Firebase Messaging is not supported in this browser.');
    error.code = 'messaging/unsupported';
    throw error;
  }
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
  if (!token) {
    const error = new Error('Firebase did not return a messaging token.');
    error.code = 'messaging/token-unavailable';
    throw error;
  }
  await callFirebaseFunction('registerDeviceToken', { token, platform: 'web' });
  try { localStorage.setItem('animeira-fcm-token', token); } catch { /* Token registration still works if local storage is unavailable. */ }
  return token;
}

export async function disableFirebaseMessaging() {
  if (typeof window === 'undefined' || !(await isMessagingSupported())) return false;
  const messaging = getMessaging(app);
  let token = '';
  try { token = localStorage.getItem('animeira-fcm-token') || ''; } catch { /* Fall back to Firebase Messaging token storage. */ }
  if (!token && typeof navigator !== 'undefined' && navigator.serviceWorker) {
    try {
      const vapidKey = String(import.meta.env?.VITE_FIREBASE_VAPID_KEY || '').trim();
      token = await getToken(messaging, vapidKey ? { vapidKey } : undefined);
    } catch { /* A previously registered token can still be removed from the local client. */ }
  }
  if (token && auth.currentUser) await callFirebaseFunction('unregisterDeviceToken', { token });
  await deleteToken(messaging);
  try { localStorage.removeItem('animeira-fcm-token'); } catch { /* Ignore unavailable storage. */ }
  return true;
}

export async function listenForFirebaseMessages(callback) {
  if (typeof callback !== 'function' || !(await isMessagingSupported())) return () => {};
  return onMessage(getMessaging(app), callback);
}

// Analytics is intentionally optional (for example, when storage is unavailable).
export const analyticsReady = isSupported()
  .then((supported) => supported ? getAnalytics(app) : null)
  .catch(() => null);

export { onAuthStateChanged };

export function signInWithProvider(providerName, options = {}) {
  if (providerName !== 'google') {
    const error = new Error('Google is the only supported sign-in provider.');
    error.code = 'auth/operation-not-allowed';
    return Promise.reject(error);
  }
  const provider = new GoogleAuthProvider();
  const customParameters = {};
  if (options.selectAccount) customParameters.prompt = 'select_account';
  if (typeof options.loginHint === 'string' && options.loginHint.trim()) {
    customParameters.login_hint = options.loginHint.trim().slice(0, 254);
  }
  if (Object.keys(customParameters).length) provider.setCustomParameters(customParameters);
  return signInWithPopup(auth, provider);
}

export function signOutCurrentUser() {
  return signOut(auth);
}

export function updateCurrentUserProfile(displayName) {
  if (!auth.currentUser) {
    const error = new Error('You must be signed in to update your profile.');
    error.code = 'auth/no-current-user';
    return Promise.reject(error);
  }
  return updateProfile(auth.currentUser, { displayName: String(displayName || '').trim() });
}

export function firebaseAuthErrorMessage(error) {
  const messages = {
    'auth/no-current-user': 'سجّل الدخول مجددًا ثم حاول تحديث الملف الشخصي.',
    'auth/operation-not-allowed': 'فعّل مزوّد Google في إعدادات Firebase Authentication.',
    'auth/user-disabled': 'تم تعطيل هذا الحساب.',
    'auth/popup-closed-by-user': 'أُغلقت نافذة تسجيل الدخول قبل اكتمال العملية.',
    'auth/popup-blocked': 'اسمح بالنوافذ المنبثقة ثم حاول مجددًا.',
    'auth/unauthorized-domain': 'أضف نطاق الموقع إلى النطاقات المصرح بها في Firebase Authentication.',
    'auth/account-exists-with-different-credential': 'يوجد حساب بهذا البريد بطريقة تسجيل دخول مختلفة.',
    'auth/network-request-failed': 'تعذر الاتصال بخدمة Firebase؛ تحقق من الإنترنت وحاول مجددًا.',
    'auth/too-many-requests': 'محاولات كثيرة؛ انتظر قليلًا ثم حاول مجددًا.',
    'auth/internal-error': 'حدث خطأ داخلي في خدمة المصادقة؛ حاول مجددًا.',
    'auth/operation-not-supported-in-this-environment': 'طريقة تسجيل الدخول هذه غير مدعومة في هذا المتصفح.',
    'functions/unauthenticated': 'سجّل الدخول ثم حاول مرة أخرى.',
    'functions/permission-denied': 'لا تملك الصلاحية اللازمة لتنفيذ هذا الإجراء.',
    'functions/failed-precondition': 'يلزم إكمال إعداد آمن في Firebase قبل تنفيذ هذا الإجراء.',
    'functions/not-found': 'الخدمة غير منشورة في Firebase بعد.',
    'functions/unavailable': 'خدمة Firebase غير متاحة مؤقتًا؛ حاول لاحقًا.',
    'functions/invalid-argument': 'تحقق من البيانات المدخلة ثم أعد المحاولة.',
    'messaging/vapid-key-missing': 'أضف مفتاح Web Push من إعدادات Firebase قبل تفعيل الإشعارات.',
    'messaging/unsupported': 'إشعارات الويب غير مدعومة في هذا المتصفح.',
    'messaging/permission-denied': 'لم يتم منح إذن الإشعارات لهذا الموقع.',
    'messaging/token-unavailable': 'تعذر إنشاء رمز الإشعارات؛ تحقق من إعدادات Firebase.'
  };
  return messages[error?.code] || 'تعذر إتمام العملية. تحقق من إعدادات Firebase وحاول مجددًا.';
}
