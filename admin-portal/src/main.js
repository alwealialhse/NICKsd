import {
  auth,
  authErrorMessage,
  callAppApi,
  onAuthStateChanged,
  setCurrentUserProfile,
  signInWithProvider,
  signOutCurrentUser
} from '../../supabase-client.js';
import { adminPageMarkup, mountAdminPanel } from '../../admin.js';
import { isAdminPortalRole, shouldAttemptOwnerClaim } from '../access.js';
import '../../style.css';
import './admin.css';
import './portal.css';

const elements = {
  loading: document.getElementById('portal-loading'),
  login: document.getElementById('portal-login'),
  loginButton: document.getElementById('portal-google-sign-in'),
  loginError: document.getElementById('portal-login-error'),
  problem: document.getElementById('portal-problem'),
  problemTitle: document.getElementById('portal-problem-title'),
  problemMessage: document.getElementById('portal-problem-message'),
  retry: document.getElementById('portal-retry'),
  problemSignOut: document.getElementById('portal-problem-sign-out'),
  denied: document.getElementById('portal-denied'),
  deniedEmail: document.getElementById('portal-denied-email'),
  deniedRole: document.getElementById('portal-denied-role'),
  deniedSignOut: document.getElementById('portal-denied-sign-out'),
  admin: document.getElementById('portal-admin'),
  adminMount: document.getElementById('portal-admin-mount'),
  signOut: document.getElementById('portal-sign-out')
};

const ROLE_LABELS = { owner: 'مالك', admin: 'مدير', moderator: 'مشرف', member: 'عضو', guest: 'زائر' };
const state = { generation: 0, authKey: '', busy: false, roleReady: false };

function resetPanels() {
  elements.loading.hidden = true;
  elements.login.hidden = true;
  elements.problem.hidden = true;
  elements.denied.hidden = true;
  elements.admin.hidden = true;
  elements.signOut.hidden = true;
  elements.adminMount.replaceChildren();
}

function showLoading(message) {
  resetPanels();
  elements.loading.querySelector('h1').textContent = message || 'جار التحقق من جلسة الدخول';
  elements.loading.hidden = false;
  elements.signOut.hidden = !auth.currentUser;
}

function showLogin(message = '') {
  resetPanels();
  elements.login.hidden = false;
  elements.signOut.hidden = true;
  elements.loginError.textContent = message;
  elements.loginError.hidden = !message;
  elements.loginButton.disabled = false;
}

function showProblem(error, title = 'تعذر التحقق من الصلاحية') {
  resetPanels();
  elements.problemTitle.textContent = title;
  elements.problemMessage.textContent = authErrorMessage(error);
  elements.problem.hidden = false;
  elements.signOut.hidden = false;
}

function showDenied(user, role) {
  resetPanels();
  elements.deniedEmail.textContent = String(user?.email || '—');
  elements.deniedRole.textContent = ROLE_LABELS[role] || 'غير معروفة';
  elements.denied.hidden = false;
  elements.signOut.hidden = false;
}

function currentRequest(requestId, userKey) {
  const current = auth.currentUser;
  return state.generation === requestId
    && state.authKey === userKey
    && String(current?.authUid || current?.id || '') === userKey;
}

async function bootstrapPortalUser(user, requestId, userKey) {
  state.busy = true;
  state.roleReady = false;
  showLoading('جار التحقق من حسابك وصلاحياته');
  try {
    let ownerClaimError = null;
    if (shouldAttemptOwnerClaim(user)) {
      try {
        await callAppApi('claimProjectOwner');
      } catch (error) {
        ownerClaimError = error;
      }
      if (!currentRequest(requestId, userKey)) return;
    }

    const profile = await callAppApi('ensureUserProfile');
    if (!currentRequest(requestId, userKey)) return;
    if (!profile?.uid) throw new Error('تعذر التحقق من ملف الحساب في Supabase.');
    setCurrentUserProfile({ ...profile, authUserId: user.authUid || user.id });

    // Authorization is based only on the role returned by the authenticated server API.
    // An email address, cached browser profile, or visible UI state never grants a role.
    const serverProfile = await callAppApi('getCurrentUserRole');
    if (!currentRequest(requestId, userKey)) return;
    const role = ['guest', 'member', 'moderator', 'admin', 'owner'].includes(serverProfile?.role)
      ? serverProfile.role
      : 'member';
    state.roleReady = true;
    state.busy = false;

    if (!isAdminPortalRole(role)) {
      showDenied(user, role);
      if (shouldAttemptOwnerClaim(user) && ownerClaimError) {
        elements.denied.querySelector('p').textContent = `لم تُمنح هذه الجلسة صلاحية إدارية من الخادم. ${authErrorMessage(ownerClaimError)}`;
      }
      return;
    }

    resetPanels();
    elements.adminMount.innerHTML = adminPageMarkup(role, 'overview');
    // The embedded app's back button is not meaningful on a separate site.
    elements.adminMount.querySelector('.admin-back')?.remove();
    elements.admin.hidden = false;
    elements.signOut.hidden = false;
    await mountAdminPanel(role, 'overview');
  } catch (error) {
    if (!currentRequest(requestId, userKey)) return;
    state.busy = false;
    state.roleReady = true;
    showProblem(error);
  }
}

function handleAuthState(user) {
  const userKey = String(user?.authUid || user?.id || '');
  if (!userKey) {
    state.generation += 1;
    state.authKey = '';
    state.busy = false;
    state.roleReady = false;
    showLogin();
    return;
  }

  if (state.authKey === userKey && (state.busy || state.roleReady)) return;
  state.authKey = userKey;
  const requestId = ++state.generation;
  void bootstrapPortalUser(user, requestId, userKey);
}

async function signOut() {
  elements.signOut.disabled = true;
  elements.problemSignOut.disabled = true;
  elements.deniedSignOut.disabled = true;
  try {
    await signOutCurrentUser();
  } catch (error) {
    showProblem(error, 'تعذر تسجيل الخروج');
  } finally {
    elements.signOut.disabled = false;
    elements.problemSignOut.disabled = false;
    elements.deniedSignOut.disabled = false;
  }
}

elements.loginButton.addEventListener('click', async () => {
  elements.loginError.textContent = '';
  elements.loginError.hidden = true;
  elements.loginButton.disabled = true;
  try {
    await signInWithProvider('google', { selectAccount: true });
  } catch (error) {
    elements.loginButton.disabled = false;
    elements.loginError.textContent = authErrorMessage(error);
    elements.loginError.hidden = false;
  }
});

elements.retry.addEventListener('click', () => {
  const user = auth.currentUser;
  const userKey = String(user?.authUid || user?.id || '');
  if (!userKey) return showLogin();
  state.busy = false;
  state.roleReady = false;
  const requestId = ++state.generation;
  void bootstrapPortalUser(user, requestId, userKey);
});

elements.signOut.addEventListener('click', () => void signOut());
elements.problemSignOut.addEventListener('click', () => void signOut());
elements.deniedSignOut.addEventListener('click', () => void signOut());

onAuthStateChanged(auth, user => handleAuthState(user));
