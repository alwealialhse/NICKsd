import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const admin = readFileSync(resolve('admin.js'), 'utf8');
const app = readFileSync(resolve('script.js'), 'utf8');
const api = readFileSync(resolve('supabase/functions/app-api/index.ts'), 'utf8');

test('administration is no longer embedded in NICKsd and the standalone portal still invokes the server owner flow', () => {
  const appMarkup = readFileSync(resolve('index.html'), 'utf8');
  const portal = readFileSync(resolve('admin-portal/src/main.js'), 'utf8');
  assert.doesNotMatch(app, /import\(['"]\.\/admin\.js['"]\)|adminPageMarkup|mountAdminPanel|data-action=\"open-admin\"|adminAccessDirectory/);
  assert.doesNotMatch(appMarkup, /global-admin-control|data-action=\"open-admin\"/);
  assert.match(app, /bootstrapStep\('owner-claim', \(\) => callAppApi\('claimProjectOwner'\)\)/);
  assert.match(portal, /callAppApi\('claimProjectOwner'\)/);
  assert.match(portal, /callAppApi\('getCurrentUserRole'\)/);
  assert.match(portal, /isAdminPortalRole\(role\)/);
  assert.match(api, /if \(action === 'claimProjectOwner'\) \{\s*const \{ uid, profile, user: currentUser \} = await requireUid\(user\)/);
});

test('admin sections separate moderator powers, administrator controls, and owner-only money and settings', () => {
  assert.match(admin, /const ADMIN_ROLES = \['admin', 'owner'\]/);
  assert.match(admin, /const MODERATION_ROLES = \['moderator', 'admin', 'owner'\]/);
  assert.match(admin, /\{ id: 'wallets', label: 'المحافظ', roles: \['owner'\] \}/);
  assert.match(api, /if \(action === 'updateSystemSetting'\) \{\s*const actor = await getActor\(user, \['owner'\]\)/);
  assert.match(api, /if \(action === 'setUserRole'\) \{\s*const actor = await getActor\(user, \['owner', 'admin'\]\)/);
  assert.match(api, /if \(action === 'moderateContent'\) \{/);
});

test('owner wallet panel can read a balance and ledger without mutating them', () => {
  assert.match(admin, /data-admin-action="lookup-wallet"/);
  assert.match(admin, /callAppApi\('getAdminWallet', \{ uid: ui\.walletTargetUid \}\)/);
  assert.match(admin, /renderAdminWalletDetails\(walletDetails\)/);
  const start = api.indexOf("if (action === 'getAdminWallet') {");
  const end = api.indexOf("if (action === 'grantWalletCoins') {", start);
  assert.ok(start >= 0 && end > start, 'wallet read action should be present before coin grants');
  const block = api.slice(start, end);
  assert.match(block, /getActor\(user, \['owner'\]\)/);
  assert.match(block, /isOwner\(actor\)/);
  assert.match(block, /from\('wallet_transactions'\)[\s\S]*?limit\(25\)/);
  assert.doesNotMatch(block, /\.from\([^)]*\)\.(insert|update|upsert|delete)\(/);
});

test('coin grants remain positive, bounded, idempotent, and owner-only', () => {
  const start = api.indexOf("if (action === 'grantWalletCoins') {");
  const end = api.indexOf("if (action === 'purchaseStoreItem') {", start);
  assert.ok(start >= 0 && end > start);
  const block = api.slice(start, end);
  assert.match(block, /getActor\(user, \['owner'\]\)/);
  assert.match(block, /amount < 1 \|\| amount > 1_000_000/);
  assert.match(block, /p_request_id: requestId/);
});
