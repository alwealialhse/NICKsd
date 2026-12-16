import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
  signInWithPopup,
  updateProfile
} from 'firebase/auth';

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

// Analytics is intentionally optional (for example, when storage is unavailable).
export const analyticsReady = isSupported()
  .then((supported) => supported ? getAnalytics(app) : null)
  .catch(() => null);

export { onAuthStateChanged };

export function signInWithProvider(providerName) {
  if (providerName !== 'google') {
    const error = new Error('Google is the only supported sign-in provider.');
    error.code = 'auth/operation-not-allowed';
    return Promise.reject(error);
  }
  return signInWithPopup(auth, new GoogleAuthProvider());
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
    'auth/operation-not-supported-in-this-environment': 'طريقة تسجيل الدخول هذه غير مدعومة في هذا المتصفح.'
  };
  return messages[error?.code] || 'تعذر إتمام العملية. تحقق من إعدادات Firebase وحاول مجددًا.';
}
