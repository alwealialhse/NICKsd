const DEFAULT_AUTH_ERROR = {
  ar: 'تعذر إتمام العملية. تحقق من اتصالك وإعدادات Supabase ثم حاول مجددًا.',
  en: 'Could not complete the request. Check your connection and Supabase settings, then try again.'
};

const AUTH_ERROR_MESSAGES = {
  'auth/no-current-user': {
    ar: 'سجّل الدخول أو افتح رابط استعادة كلمة المرور قبل تنفيذ هذا الإجراء.',
    en: 'Sign in or open the password recovery link before continuing.'
  },
  'auth/operation-not-allowed': {
    ar: 'طريقة تسجيل الدخول هذه غير مفعّلة في إعدادات Supabase Auth.',
    en: 'This sign-in method is not enabled in Supabase Auth settings.'
  },
  'auth/invalid-email': {
    ar: 'أدخل بريدًا إلكترونيًا صالحًا.',
    en: 'Enter a valid email address.'
  },
  'email_address_invalid': {
    ar: 'تحقق من عنوان البريد الإلكتروني وحاول مجددًا.',
    en: 'Check the email address and try again.'
  },
  'auth/invalid-credentials': {
    ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    en: 'The email address or password is incorrect.'
  },
  'auth/password-required': {
    ar: 'أدخل كلمة المرور.',
    en: 'Enter your password.'
  },
  'invalid_credentials': {
    ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    en: 'The email address or password is incorrect.'
  },
  'auth/weak-password': {
    ar: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.',
    en: 'Your password must be at least 8 characters long.'
  },
  'weak_password': {
    ar: 'اختر كلمة مرور أقوى تتكون من 8 أحرف على الأقل.',
    en: 'Choose a stronger password with at least 8 characters.'
  },
  'email-not-confirmed': {
    ar: 'تحقق من بريدك الإلكتروني عبر رابط التأكيد ثم سجّل الدخول.',
    en: 'Confirm your email using the link we sent, then sign in.'
  },
  'email_not_confirmed': {
    ar: 'تحقق من بريدك الإلكتروني عبر رابط التأكيد ثم سجّل الدخول.',
    en: 'Confirm your email using the link we sent, then sign in.'
  },
  'auth/email-verification-required': {
    ar: 'تحقق من بريدك الإلكتروني قبل استخدام الحساب.',
    en: 'Verify your email before using your account.'
  },
  'auth/password-recovery-session-required': {
    ar: 'افتح رابط الاستعادة المرسل إلى بريدك أولًا.',
    en: 'Open the password recovery link sent to your email first.'
  },
  'auth/user-already-exists': {
    ar: 'قد يكون لهذا البريد حساب موجود. جرّب تسجيل الدخول أو استعادة كلمة المرور.',
    en: 'An account may already exist for this email. Try signing in or resetting your password.'
  },
  'user_already_exists': {
    ar: 'إذا كان لهذا البريد حساب، فسجّل الدخول أو اطلب إعادة تعيين كلمة المرور.',
    en: 'If an account exists for this email, sign in or request a password reset.'
  },
  'email_exists': {
    ar: 'قد يكون لهذا البريد حساب موجود. جرّب تسجيل الدخول أو استعادة كلمة المرور.',
    en: 'An account may already exist for this email. Try signing in or resetting your password.'
  },
  'otp_expired': {
    ar: 'انتهت صلاحية الرابط أو استُخدم من قبل. اطلب رابطًا جديدًا.',
    en: 'This link has expired or was already used. Request a new link.'
  },
  'flow_state_expired': {
    ar: 'انتهت صلاحية جلسة التحقق. ابدأ العملية من جديد.',
    en: 'The verification session expired. Start the process again.'
  },
  'flow_state_not_found': {
    ar: 'تعذر العثور على جلسة التحقق. اطلب رابطًا جديدًا ثم حاول مجددًا.',
    en: 'The verification session could not be found. Request a new link and try again.'
  },
  access_denied: {
    ar: 'أُلغيت عملية تسجيل الدخول أو تعذر إكمالها. حاول مرة أخرى.',
    en: 'Sign-in was cancelled or could not be completed. Please try again.'
  },
  bad_oauth_state: {
    ar: 'تعذر التحقق من طلب تسجيل الدخول. أعد المحاولة من التطبيق.',
    en: 'The sign-in request could not be verified. Start again from the app.'
  },
  bad_oauth_callback: {
    ar: 'تعذر إكمال تسجيل الدخول عبر المزوّد. حاول مرة أخرى.',
    en: 'Could not complete sign-in with the provider. Please try again.'
  },
  bad_jwt: {
    ar: 'رابط المصادقة غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا.',
    en: 'This authentication link is invalid or expired. Request a new link.'
  },
  'over_email_send_rate_limit': {
    ar: 'تم إرسال رسائل كثيرة مؤخرًا. انتظر قليلًا ثم حاول مجددًا.',
    en: 'Too many emails were sent recently. Wait a little and try again.'
  },
  'auth/too-many-requests': {
    ar: 'محاولات كثيرة؛ انتظر قليلًا ثم حاول مجددًا.',
    en: 'Too many attempts. Wait a little and try again.'
  },
  'too_many_requests': {
    ar: 'محاولات كثيرة؛ انتظر قليلًا ثم حاول مجددًا.',
    en: 'Too many attempts. Wait a little and try again.'
  },
  'signup_disabled': {
    ar: 'إنشاء الحسابات الجديدة غير متاح حاليًا.',
    en: 'New account registration is currently unavailable.'
  },
  'provider_disabled': {
    ar: 'مزوّد تسجيل الدخول غير مفعّل في Supabase Auth.',
    en: 'This sign-in provider is not enabled in Supabase Auth.'
  },
  'auth/unauthorized-domain': {
    ar: 'أضف نطاق الموقع إلى قائمة إعادة التوجيه المسموحة في Supabase Auth.',
    en: 'Add this site domain to the allowed redirect URLs in Supabase Auth.'
  },
  'auth/account-exists-with-different-credential': {
    ar: 'يوجد حساب بهذا البريد باستخدام طريقة تسجيل دخول مختلفة.',
    en: 'An account with this email already uses a different sign-in method.'
  },
  'auth/network-request-failed': {
    ar: 'تعذر الاتصال بخدمة Supabase؛ تحقق من الإنترنت وحاول مجددًا.',
    en: 'Could not connect to Supabase. Check your internet connection and try again.'
  },
  'auth/user-disabled': {
    ar: 'تم تعطيل هذا الحساب.',
    en: 'This account has been disabled.'
  },
  'auth/popup-closed-by-user': {
    ar: 'أُغلقت نافذة تسجيل الدخول قبل اكتمال العملية.',
    en: 'The sign-in window was closed before the operation finished.'
  },
  'failed-precondition': {
    ar: 'تعذر تنفيذ العملية بسبب حالة الحساب أو البيانات.',
    en: 'The account or data is not in a state that allows this operation.'
  },
  'not-found': {
    ar: 'لم يتم العثور على السجل المطلوب.',
    en: 'The requested record could not be found.'
  },
  'invalid-argument': {
    ar: 'تحقق من البيانات المدخلة ثم أعد المحاولة.',
    en: 'Check the information you entered and try again.'
  },
  'notifications/vapid-key-missing': {
    ar: 'إشعارات الويب تتطلب إعداد مفتاح Web Push العام في Vercel.',
    en: 'Web notifications require a public Web Push key in Vercel.'
  },
  'notifications/unsupported': {
    ar: 'إشعارات الويب غير مدعومة في هذا المتصفح.',
    en: 'Web notifications are not supported in this browser.'
  },
  'notifications/permission-denied': {
    ar: 'لم يتم منح إذن الإشعارات لهذا الموقع.',
    en: 'Notification permission was not granted for this site.'
  },
  'supabase/configuration-missing': {
    ar: 'إعدادات Supabase العامة غير مضبوطة في بيئة التشغيل.',
    en: 'The public Supabase settings are missing from this environment.'
  },
  'auth/password-update-failed': {
    ar: 'تعذر تحديث كلمة المرور. افتح رابط استعادة صالحًا وحاول مجددًا.',
    en: 'Could not update the password. Open a valid recovery link and try again.'
  },
  unauthenticated: {
    ar: 'سجّل الدخول ثم حاول مرة أخرى.',
    en: 'Sign in, then try again.'
  },
  'permission-denied': {
    ar: 'لا تملك الصلاحية اللازمة لتنفيذ هذا الإجراء.',
    en: 'You do not have permission to perform this action.'
  },
  unavailable: {
    ar: 'الخدمة غير متاحة مؤقتًا؛ حاول لاحقًا.',
    en: 'The service is temporarily unavailable. Please try again later.'
  }
};

function codedError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function normalizeEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw codedError('Enter a valid email address.', 'auth/invalid-email');
  }
  return normalized;
}

function wrapAuthError(error, fallback) {
  const wrapped = new Error(error?.message || fallback);
  wrapped.code = error?.code || error?.name || 'auth/unknown';
  wrapped.status = Number(error?.status) || 0;
  if (error?.cause) wrapped.cause = error.cause;
  return wrapped;
}

function hasVerifiedEmail(user) {
  return Boolean(user?.email_confirmed_at || user?.confirmed_at);
}

function isExplicitlyUnverifiedEmail(user) {
  if (!user?.email || hasVerifiedEmail(user)) return false;
  return Object.hasOwn(user, 'email_confirmed_at') || Object.hasOwn(user, 'confirmed_at');
}

export function authErrorMessages(error) {
  const code = String(error?.code || '');
  const status = Number(error?.status) || 0;
  const stage = String(error?.bootstrapStage || '');
  const safeCode = /^[a-z0-9][a-z0-9_/-]{0,63}$/i.test(code) ? code : '';
  const safeStage = /^[a-z0-9][a-z0-9-]{0,63}$/i.test(stage) ? stage : '';
  const diagnostic = [safeCode, status >= 100 && status <= 599 ? `HTTP ${status}` : '', safeStage ? `stage ${safeStage}` : '']
    .filter(Boolean).join(' · ');
  const exposeDiagnostic = Boolean(safeStage || status >= 100 && status <= 599 || code.startsWith('supabase/'));
  const withDiagnostic = (copy) => diagnostic && exposeDiagnostic
    ? { ar: `${copy.ar} (تفاصيل: ${diagnostic})`, en: `${copy.en} (Details: ${diagnostic})` }
    : { ...copy };

  if (code === 'supabase/configuration-missing' || code === 'supabase/proxy-configuration-missing') {
    return withDiagnostic({
      ar: 'إعدادات Supabase العامة غير موجودة في هذه المعاينة.',
      en: 'Public Supabase configuration is missing from this Preview deployment.'
    });
  }
  if (code === 'supabase/proxy-upstream-unavailable') {
    return withDiagnostic({
      ar: 'وصل الطلب إلى خادم المعاينة لكن الخادم لم يتمكن من الوصول إلى Supabase.',
      en: 'The Preview server received the request but could not reach Supabase.'
    });
  }
  if (code === 'supabase/proxy-invalid-response') {
    return withDiagnostic({
      ar: 'وصل الطلب إلى المعاينة لكن استجابة واجهة الخادم غير صالحة.',
      en: 'The request reached the Preview, but its API response was invalid.'
    });
  }
  if (code === 'supabase/function-unreachable' || error?.name === 'FunctionsFetchError' || error?.name === 'FunctionsRelayError') {
    return withDiagnostic({
      ar: 'تعذر الوصول إلى واجهة Supabase app-api. تحقق من اتصال المتصفح وإعدادات CORS ثم أعد المحاولة.',
      en: 'The Supabase app-api could not be reached. Check browser connectivity and CORS settings, then retry.'
    });
  }
  if (Object.hasOwn(AUTH_ERROR_MESSAGES, code)) return withDiagnostic(AUTH_ERROR_MESSAGES[code]);
  if (code === 'unauthenticated' || status === 401) {
    return withDiagnostic({
      ar: 'رفضت Supabase جلسة الدخول. سجّل الخروج ثم ادخل مجددًا.',
      en: 'Supabase rejected the current session. Sign out and sign in again.'
    });
  }
  if (code === 'permission-denied' || status === 403) {
    return withDiagnostic({
      ar: 'رفضت Supabase هذا الإجراء لعدم تطابق صلاحية الحساب.',
      en: 'Supabase denied the action because the account does not have the required permission.'
    });
  }
  if (code === 'internal' || status >= 500) {
    return withDiagnostic({
      ar: 'وصل الطلب إلى Supabase لكن تعذرت معالجته على الخادم. أعد المحاولة لاحقًا.',
      en: 'Supabase received the request but could not process it on the server. Try again shortly.'
    });
  }
  if (error?.name === 'AuthRetryableFetchError' || /fetch|network/i.test(String(error?.message || ''))) {
    return withDiagnostic({
      ar: 'تعذر الاتصال بخدمة Supabase؛ تحقق من الإنترنت وحاول مجددًا.',
      en: 'Could not connect to Supabase. Check your internet connection and try again.'
    });
  }
  return withDiagnostic(DEFAULT_AUTH_ERROR);
}

export function createSupabaseAuthActions({
  client,
  ensureConfigured = () => {},
  getCurrentUser = () => null,
  isRecoveryPending = () => false,
  clearRecoveryPending = () => {},
  getRedirectUrl = () => undefined
} = {}) {
  if (!client?.auth) throw new TypeError('A Supabase client with an auth API is required.');

  async function clearUnverifiedLocalSession() {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) throw wrapAuthError(error, 'Could not end the unverified session.');
  }

  return {
    async signInWithProvider(providerName, options = {}) {
      ensureConfigured();
      if (providerName !== 'google') {
        throw codedError('Google is the only supported sign-in provider.', 'auth/operation-not-allowed');
      }
      const queryParams = {};
      if (options.selectAccount) queryParams.prompt = 'select_account';
      if (typeof options.loginHint === 'string' && options.loginHint.trim()) {
        queryParams.login_hint = options.loginHint.trim().slice(0, 254);
      }
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: getRedirectUrl(), queryParams }
      });
      if (error) throw wrapAuthError(error, 'Could not start Google sign-in.');
    },

    async signUpWithEmail({ email, password, displayName = '' } = {}) {
      ensureConfigured();
      const normalizedEmail = normalizeEmail(email);
      const nextPassword = String(password || '');
      if (nextPassword.length < 8) {
        throw codedError('Choose a password with at least 8 characters.', 'auth/weak-password');
      }
      const name = String(displayName || '').trim().slice(0, 60);
      const { data, error } = await client.auth.signUp({
        email: normalizedEmail,
        password: nextPassword,
        options: {
          emailRedirectTo: getRedirectUrl(),
          data: name ? { full_name: name } : {}
        }
      });
      if (error) throw wrapAuthError(error, 'Could not create the account.');
      const user = data?.user || null;
      if (!user) throw codedError('Supabase did not return a user after sign-up.', 'auth/signup-failed');

      const needsEmailConfirmation = !data?.session || isExplicitlyUnverifiedEmail(user);
      if (needsEmailConfirmation && data?.session) await clearUnverifiedLocalSession();
      return {
        user,
        session: needsEmailConfirmation ? null : data?.session || null,
        needsEmailConfirmation
      };
    },

    async signInWithEmail({ email, password } = {}) {
      ensureConfigured();
      const normalizedEmail = normalizeEmail(email);
      if (!String(password || '')) {
        throw codedError('Enter your password.', 'auth/password-required');
      }
      const { data, error } = await client.auth.signInWithPassword({
        email: normalizedEmail,
        password: String(password)
      });
      if (error) throw wrapAuthError(error, 'Could not sign in.');
      if (isExplicitlyUnverifiedEmail(data?.user)) {
        await clearUnverifiedLocalSession();
        throw codedError('Confirm your email before signing in.', 'email-not-confirmed');
      }
      return data;
    },

    async sendPasswordResetEmail(email) {
      ensureConfigured();
      const normalizedEmail = normalizeEmail(email);
      const { error } = await client.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: getRedirectUrl()
      });
      if (error) throw wrapAuthError(error, 'Could not send the password recovery email.');
      return { sent: true };
    },

    async updateCurrentUserPassword(password) {
      ensureConfigured();
      if (!getCurrentUser()) {
        throw codedError('Open the password recovery link from your email first.', 'auth/no-current-user');
      }
      if (!isRecoveryPending()) {
        throw codedError('A valid password recovery session is required.', 'auth/password-recovery-session-required');
      }
      const nextPassword = String(password || '');
      if (nextPassword.length < 8) {
        throw codedError('Choose a password with at least 8 characters.', 'auth/weak-password');
      }
      const { data, error } = await client.auth.updateUser({ password: nextPassword });
      if (error) throw wrapAuthError(error, 'Could not update the password.');
      clearRecoveryPending();
      return data?.user || null;
    }
  };
}
