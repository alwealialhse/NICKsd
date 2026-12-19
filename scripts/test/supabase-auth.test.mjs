import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { authErrorMessages, createSupabaseAuthActions } from '../../supabase-auth.js';

const REDIRECT_URL = 'https://anmessa.example/';

function createHarness({ results = {}, currentUser = null, recoveryPending = false, configurationError = null } = {}) {
  const calls = [];
  let recoveryWasCleared = false;
  const methodNames = [
    'signInWithOAuth', 'signUp', 'signInWithPassword', 'resetPasswordForEmail', 'updateUser', 'signOut'
  ];
  const auth = Object.fromEntries(methodNames.map(method => [method, async (...args) => {
    calls.push({ method, args });
    const result = results[method];
    return typeof result === 'function' ? result(...args) : result || { data: {}, error: null };
  }]));
  const actions = createSupabaseAuthActions({
    client: { auth },
    ensureConfigured() { if (configurationError) throw configurationError; },
    getCurrentUser: () => currentUser,
    isRecoveryPending: () => recoveryPending,
    clearRecoveryPending() { recoveryWasCleared = true; recoveryPending = false; },
    getRedirectUrl: () => REDIRECT_URL
  });
  return {
    actions,
    calls,
    get recoveryWasCleared() { return recoveryWasCleared; }
  };
}

test('email sign-up calls Supabase Auth and requests confirmation for unverified addresses', async () => {
  const user = { id: 'auth-user-1', email: 'person@example.com', email_confirmed_at: null };
  const harness = createHarness({ results: { signUp: { data: { user, session: null }, error: null } } });
  const result = await harness.actions.signUpWithEmail({
    email: '  PERSON@Example.com ', password: 'strong-pass-123', displayName: 'Anmessa User'
  });

  assert.equal(result.needsEmailConfirmation, true);
  assert.equal(result.user, user);
  assert.equal(result.session, null);
  assert.deepEqual(harness.calls[0], {
    method: 'signUp',
    args: [{
      email: 'person@example.com',
      password: 'strong-pass-123',
      options: { emailRedirectTo: REDIRECT_URL, data: { full_name: 'Anmessa User' } }
    }]
  });
});

test('sign-up never keeps a session for an explicitly unverified email', async () => {
  const user = { id: 'auth-user-2', email: 'person@example.com', email_confirmed_at: null };
  const harness = createHarness({
    results: {
      signUp: { data: { user, session: { access_token: 'test-session' } }, error: null },
      signOut: { error: null }
    }
  });
  const result = await harness.actions.signUpWithEmail({ email: user.email, password: 'strong-pass-123' });

  assert.equal(result.needsEmailConfirmation, true);
  assert.equal(result.session, null);
  assert.deepEqual(harness.calls.at(-1), { method: 'signOut', args: [{ scope: 'local' }] });
});

test('verified email sign-up returns the Supabase session without changing Google auth', async () => {
  const user = { id: 'auth-user-3', email: 'person@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
  const session = { access_token: 'test-session' };
  const harness = createHarness({ results: { signUp: { data: { user, session }, error: null } } });
  const result = await harness.actions.signUpWithEmail({ email: user.email, password: 'strong-pass-123' });

  assert.equal(result.needsEmailConfirmation, false);
  assert.equal(result.session, session);

  await harness.actions.signInWithProvider('google', { selectAccount: true, loginHint: user.email });
  assert.deepEqual(harness.calls.at(-1), {
    method: 'signInWithOAuth',
    args: [{ provider: 'google', options: { redirectTo: REDIRECT_URL, queryParams: { prompt: 'select_account', login_hint: user.email } } }]
  });
});

test('email sign-in uses signInWithPassword and normalizes the email', async () => {
  const data = { user: { id: 'auth-user-4', email: 'person@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' }, session: {} };
  const harness = createHarness({ results: { signInWithPassword: { data, error: null } } });
  assert.equal(await harness.actions.signInWithEmail({ email: ' PERSON@Example.com ', password: 'secret' }), data);
  assert.deepEqual(harness.calls[0], {
    method: 'signInWithPassword', args: [{ email: 'person@example.com', password: 'secret' }]
  });
});

test('email sign-in rejects and locally clears a session with an unverified email', async () => {
  const user = { id: 'auth-user-5', email: 'person@example.com', email_confirmed_at: null };
  const harness = createHarness({
    results: {
      signInWithPassword: { data: { user, session: {} }, error: null },
      signOut: { error: null }
    }
  });
  await assert.rejects(harness.actions.signInWithEmail({ email: user.email, password: 'secret' }), error => {
    assert.equal(error.code, 'email-not-confirmed');
    return true;
  });
  assert.deepEqual(harness.calls.at(-1), { method: 'signOut', args: [{ scope: 'local' }] });
});

test('forgot password calls Supabase resetPasswordForEmail with the app redirect', async () => {
  const harness = createHarness({ results: { resetPasswordForEmail: { data: {}, error: null } } });
  assert.deepEqual(await harness.actions.sendPasswordResetEmail(' PERSON@Example.com '), { sent: true });
  assert.deepEqual(harness.calls[0], {
    method: 'resetPasswordForEmail', args: ['person@example.com', { redirectTo: REDIRECT_URL }]
  });
});

test('password updates require an active recovery session and use Supabase updateUser', async () => {
  const blocked = createHarness({ currentUser: { id: 'auth-user-6' } });
  await assert.rejects(blocked.actions.updateCurrentUserPassword('new-password-123'), error => {
    assert.equal(error.code, 'auth/password-recovery-session-required');
    return true;
  });
  assert.equal(blocked.calls.length, 0);

  const user = { id: 'auth-user-6', email: 'person@example.com' };
  const harness = createHarness({
    currentUser: user,
    recoveryPending: true,
    results: { updateUser: { data: { user }, error: null } }
  });
  assert.equal(await harness.actions.updateCurrentUserPassword('new-password-123'), user);
  assert.deepEqual(harness.calls[0], { method: 'updateUser', args: [{ password: 'new-password-123' }] });
  assert.equal(harness.recoveryWasCleared, true);
});

test('invalid inputs and Supabase errors are returned as coded failures', async () => {
  const harness = createHarness({ results: { signInWithPassword: { data: null, error: { code: 'invalid_credentials', message: 'raw server detail' } } } });
  await assert.rejects(harness.actions.signInWithEmail({ email: 'not-an-email', password: 'x' }), error => {
    assert.equal(error.code, 'auth/invalid-email');
    return true;
  });
  assert.equal(harness.calls.length, 0);
  await assert.rejects(harness.actions.signInWithEmail({ email: 'person@example.com', password: '' }), error => {
    assert.equal(error.code, 'auth/password-required');
    return true;
  });
  assert.equal(harness.calls.length, 0);
  await assert.rejects(harness.actions.signInWithEmail({ email: 'person@example.com', password: 'wrong' }), error => {
    assert.equal(error.code, 'invalid_credentials');
    assert.equal(error.message, 'raw server detail');
    return true;
  });
  assert.equal(authErrorMessages({ code: 'invalid_credentials' }).ar, 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
  assert.match(authErrorMessages({ code: 'invalid_credentials' }).en, /email address or password/i);
  assert.match(authErrorMessages({ code: 'otp_expired' }).ar, /انتهت صلاحية/);
  assert.match(authErrorMessages({ code: 'otp_expired' }).en, /expired/i);
});

test('Supabase bootstrap errors expose safe stage, code, and HTTP diagnostics instead of a generic retry message', () => {
  const unreachable = authErrorMessages({
    code: 'supabase/function-unreachable',
    status: 0,
    bootstrapStage: 'ensure-user-profile',
    message: 'private transport detail must not be shown'
  });
  assert.match(unreachable.ar, /تعذر الوصول/);
  assert.match(unreachable.en, /supabase\/function-unreachable/);
  assert.match(unreachable.en, /ensure-user-profile/);
  assert.doesNotMatch(unreachable.en, /private transport detail/);

  const rejectedSession = authErrorMessages({ code: 'unauthenticated', status: 401, bootstrapStage: 'ensure-user-profile' });
  assert.match(rejectedSession.ar, /سجّل الدخول ثم حاول مرة أخرى/);
  assert.match(rejectedSession.en, /HTTP 401/);
  assert.match(rejectedSession.en, /ensure-user-profile/);

  const serverFailure = authErrorMessages({ code: 'internal', status: 500, bootstrapStage: 'load-user-preferences' });
  assert.match(serverFailure.ar, /وصل الطلب إلى Supabase/);
  assert.match(serverFailure.en, /HTTP 500/);

  const proxyFailure = authErrorMessages({ code: 'supabase/proxy-upstream-unavailable', status: 502, bootstrapStage: 'ensure-user-profile' });
  assert.match(proxyFailure.ar, /خادم المعاينة/);
  assert.match(proxyFailure.en, /HTTP 502/);
});

test('missing runtime configuration blocks authentication before a request is made', async () => {
  const harness = createHarness({ configurationError: Object.assign(new Error('missing'), { code: 'supabase/configuration-missing' }) });
  await assert.rejects(harness.actions.signUpWithEmail({ email: 'person@example.com', password: 'strong-pass-123' }), error => {
    assert.equal(error.code, 'supabase/configuration-missing');
    return true;
  });
  assert.equal(harness.calls.length, 0);
});

test('authentication screens connect all forms and render bilingual feedback in both themes', () => {
  const app = readFileSync(resolve('script.js'), 'utf8');
  const styles = readFileSync(resolve('style.css'), 'utf8');
  const client = readFileSync(resolve('supabase-client.js'), 'utf8');

  for (const mode of ['sign-in', 'sign-up', 'forgot-password', 'recovery']) {
    assert.ok(app.includes(`data-auth-form="${mode}"`), `missing ${mode} form`);
  }
  assert.match(app, /sendPasswordResetEmail\(email\)/);
  assert.match(app, /updateCurrentUserPassword\(password\)/);
  assert.match(app, /passwordConfirm/);
  assert.match(app, /auth-message-english/);
  assert.match(app, /consumeAuthRedirectError\(\)/);
  assert.match(app, /data-action="toggle-theme"/);
  assert.match(client, /createSupabaseAuthActions\(/);
  assert.match(readFileSync(resolve('supabase-auth.js'), 'utf8'), /client\.auth\.signInWithOAuth/);
  assert.match(styles, /\.light-preview \.auth-page/);
  assert.match(styles, /\.auth-message-english/);
});

test('successful sign-in and automatic Supabase bootstrap failures do not show entry toasts', () => {
  const app = readFileSync(resolve('script.js'), 'utf8');
  const authListenerStart = app.indexOf('onAuthStateChanged(auth, (user, event) => {');
  const authListenerEnd = app.lastIndexOf("document.getElementById('app-shell')?.classList.toggle");
  assert.ok(authListenerStart >= 0 && authListenerEnd > authListenerStart);
  const authListener = app.slice(authListenerStart, authListenerEnd);
  assert.doesNotMatch(authListener, /toastAuthResult\(/);
  const bootstrapCatchStart = authListener.indexOf('.catch(error => {', authListener.indexOf('bootstrapSupabaseUser(nextUser)'));
  assert.ok(bootstrapCatchStart >= 0);
  const bootstrapCatch = authListener.slice(bootstrapCatchStart);
  assert.match(bootstrapCatch, /setAuthError\(error\)/);
  assert.match(bootstrapCatch, /console\.warn\('Supabase profile bootstrap failed:/);
  assert.doesNotMatch(bootstrapCatch, /toast(?:AuthError)?\(/);
});
