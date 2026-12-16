import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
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

export function signInWithEmail(email, password) {
  const normalizedEmail = String(email || '').trim();
  if (!normalizedEmail.includes('@')) {
    const error = new Error('Use the email address registered to this account.');
    error.code = 'auth/identifier-not-email';
    return Promise.reject(error);
  }
  return signInWithEmailAndPassword(auth, normalizedEmail, password);
}

export async function createEmailAccount(email, password, displayName) {
  const credential = await createUserWithEmailAndPassword(auth, String(email || '').trim(), password);
  const name = String(displayName || '').trim();
  if (name) {
    try {
      await updateProfile(credential.user, { displayName: name });
    } catch {
      // Account creation has succeeded; do not leave the user stranded on the login screen.
    }
  }
  return credential;
}

export function signInWithProvider(providerName) {
  if (providerName === 'google') {
    return signInWithPopup(auth, new GoogleAuthProvider());
  }
  if (providerName === 'apple') {
    const provider = new OAuthProvider('apple.com');
    provider.addScope('email');
    provider.addScope('name');
    return signInWithPopup(auth, provider);
  }
  const error = new Error('Unsupported sign-in provider.');
  error.code = 'auth/operation-not-allowed';
  return Promise.reject(error);
}

export function signOutCurrentUser() {
  return signOut(auth);
}

export function sendPasswordReset(email) {
  const normalizedEmail = String(email || '').trim();
  if (!normalizedEmail.includes('@')) {
    const error = new Error('Enter the email address for your account.');
    error.code = 'auth/invalid-email';
    return Promise.reject(error);
  }
  return sendPasswordResetEmail(auth, normalizedEmail);
}

export function firebaseAuthErrorMessage(error) {
  const messages = {
    'auth/identifier-not-email': 'استخدم البريد الإلكتروني المرتبط بحسابك لتسجيل الدخول.',
    'auth/invalid-email': 'أدخل بريدًا إلكترونيًا صحيحًا.',
    'auth/invalid-credential': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    'auth/user-not-found': 'لا يوجد حساب بهذا البريد الإلكتروني.',
    'auth/wrong-password': 'كلمة المرور غير صحيحة.',
    'auth/email-already-in-use': 'هذا البريد الإلكتروني مسجّل مسبقًا.',
    'auth/weak-password': 'كلمة المرور قصيرة؛ استخدم ٦ أحرف على الأقل.',
    'auth/operation-not-allowed': 'طريقة تسجيل الدخول غير مفعّلة في إعدادات Firebase Authentication.',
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
