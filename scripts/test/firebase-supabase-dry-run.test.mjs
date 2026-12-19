import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runDryRun } from '../migration/firebase-supabase-dry-run.mjs';

const firestoreCollections = [
  'users', 'roles', 'system_settings', 'groups', 'group_members', 'group_messages',
  'posts', 'comments', 'likes', 'follows', 'reports', 'wallets',
  'wallet_transactions', 'store_purchases', 'admin_logs', 'notifications', 'devices'
];
const catalogCollections = [
  'anime', 'manga', 'seasons', 'news', 'events', 'characters', 'companies',
  'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff',
  'support_faqs', 'store_items'
];
const ownerEmail = readFileSync(resolve('supabase/functions/app-api/index.ts'), 'utf8')
  .match(/const\s+OWNER_EMAIL\s*=\s*['"]([^'"]+)['"]/u)?.[1];
const testTimestamp = '2026-12-15T10:00:00.000Z';

function makeDocuments() {
  const firestore = Object.fromEntries(firestoreCollections.map(name => [name, []]));
  firestore.users = [{
    id: 'uid_fixture_owner',
    data: {
      uid: 'uid_fixture_owner',
      email: ownerEmail,
      displayName: 'Fixture Owner',
      photoURL: '',
      visibility: 'public',
      createdAt: testTimestamp,
      updatedAt: testTimestamp
    }
  }];
  firestore.roles = [{ id: 'uid_fixture_owner', data: { role: 'owner' } }];
  firestore.system_settings = [{
    id: 'project_owner',
    data: { uid: 'uid_fixture_owner', email: ownerEmail, updatedAt: testTimestamp }
  }];
  firestore.catalogItems = Object.fromEntries(catalogCollections.map(name => [name, []]));
  return {
    authUsers: [{
      uid: 'uid_fixture_owner',
      email: ownerEmail,
      emailVerified: true,
      disabled: false,
      providerIds: ['google.com'],
      customClaimsRole: 'owner',
      projectOwnerClaim: true
    }],
    firestore,
    storageObjects: [],
    mediaReferences: [],
    extraFiles: {}
  };
}

async function writeFixture(t, mutate = () => {}) {
  assert.ok(ownerEmail, 'fixture requires the owner policy email from local code');
  const directory = await mkdtemp(join(tmpdir(), 'anmessa-dry-run-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const docs = makeDocuments();
  const manifest = {
    format: 'anmessa-firebase-export-v1',
    source: { projectId: 'animesta-60ab4', snapshotAt: testTimestamp },
    coverage: { auth: true, firestore: true, storage: true, mediaReferences: true },
    files: { auth_users: '', firestore: { catalog: {} }, storage_objects: '', media_references: '' },
    expectedCounts: { authUsers: 0, firestore: {}, storageObjects: 0, storageBytes: 0, mediaReferences: 0 }
  };
  mutate(docs, manifest);

  const writeNdjson = async (relativePath, rows) => {
    const path = join(directory, relativePath);
    await mkdir(join(path, '..'), { recursive: true });
    const content = rows.map(row => JSON.stringify(row)).join('\n');
    await writeFile(path, content ? `${content}\n` : '', 'utf8');
    return relativePath;
  };
  manifest.files.auth_users = await writeNdjson('source/auth-users.ndjson', docs.authUsers);
  for (const name of firestoreCollections) {
    manifest.files.firestore[name] = await writeNdjson(`source/firestore-${name}.ndjson`, docs.firestore[name]);
  }
  for (const name of catalogCollections) {
    manifest.files.firestore.catalog[name] = await writeNdjson(`source/catalog-${name}.ndjson`, docs.firestore.catalogItems[name]);
  }
  manifest.files.storage_objects = await writeNdjson('source/storage-objects.ndjson', docs.storageObjects);
  manifest.files.media_references = await writeNdjson('source/media-references.ndjson', docs.mediaReferences);
  for (const [path, content] of Object.entries(docs.extraFiles)) {
    const target = join(directory, path);
    await mkdir(join(target, '..'), { recursive: true });
    await writeFile(target, content);
  }
  manifest.expectedCounts = {
    authUsers: docs.authUsers.length,
    firestore: {
      ...Object.fromEntries(firestoreCollections.map(name => [name, docs.firestore[name].length])),
      catalogItems: Object.fromEntries(catalogCollections.map(name => [name, docs.firestore.catalogItems[name].length]))
    },
    storageObjects: docs.storageObjects.length,
    storageBytes: docs.storageObjects.reduce((sum, object) => sum + (Number.isSafeInteger(object.sizeBytes) ? object.sizeBytes : 0), 0),
    mediaReferences: docs.mediaReferences.length
  };
  const manifestPath = join(directory, 'manifest.json');
  const saveManifest = () => writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  await saveManifest();
  return { directory, docs, manifest, manifestPath, saveManifest };
}

function issueCodes(report) {
  return new Set(report.issues.map(issue => issue.code));
}

test('missing source export blocks the run without contacting or changing either service', async () => {
  const report = await runDryRun('');
  assert.equal(report.status, 'blocked');
  assert.equal(report.issues[0].code, 'SOURCE_MANIFEST_MISSING');
  assert.deepEqual(report.safeguards, {
    networkRequests: 0,
    databaseWrites: 0,
    sourceMutations: 0,
    rawValuesEmitted: false,
    importAllowed: false
  });
});

test('complete normalized fixture reports counts only and still requires review', async t => {
  const fixture = await writeFixture(t);
  const report = await runDryRun(fixture.manifestPath);
  assert.equal(report.status, 'review_required');
  assert.equal(report.source.projectIdMatchesExpected, true);
  assert.equal(report.sourceCounts.authUsers, 1);
  assert.equal(report.sourceCounts.firestore.users, 1);
  assert.equal(report.sourceCounts.firestore.roles, 1);
  assert.equal(report.sourceCounts.firestore.system_settings, 1);
  assert.equal(report.plannedSupabaseRows.auth_users_candidate, 1);
  assert.equal(report.plannedSupabaseRows.profiles, 1);
  assert.equal(report.ownership.projectOwnerMatchesVerifiedGoogle, true);
  assert.ok(issueCodes(report).has('MANUAL_FIELD_MAPPING_AND_TARGET_REVIEW_REQUIRED'));
  assert.equal(report.destinationCheck, 'not-performed-by-offline-tool');
  assert.equal(report.safeguards.databaseWrites, 0);
  assert.equal(report.safeguards.sourceMutations, 0);
  const serialized = JSON.stringify(report);
  assert.doesNotMatch(serialized, new RegExp(ownerEmail.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
  assert.doesNotMatch(serialized, /uid_fixture_owner|Fixture Owner/u);
  assert.equal(report.safeguards.rawValuesEmitted, false);
  assert.equal(report.safeguards.importAllowed, false);
});

test('duplicate UIDs, disabled or unverified accounts, and role claim drift are blockers', async t => {
  const fixture = await writeFixture(t, docs => {
    docs.authUsers[0].emailVerified = false;
    docs.authUsers[0].customClaimsRole = 'member';
    docs.authUsers.push({
      uid: 'uid_fixture_owner',
      email: 'duplicate@example.invalid',
      emailVerified: true,
      disabled: false,
      providerIds: ['google.com'],
      customClaimsRole: 'owner',
      projectOwnerClaim: true
    });
    docs.authUsers.push({
      uid: 'uid_disabled_fixture',
      email: 'disabled@example.invalid',
      emailVerified: true,
      disabled: true,
      providerIds: ['google.com'],
      customClaimsRole: 'member',
      projectOwnerClaim: false
    });
  });
  const report = await runDryRun(fixture.manifestPath);
  const codes = issueCodes(report);
  assert.equal(report.status, 'blocked');
  assert.ok(codes.has('DUPLICATE_AUTH_UID'));
  assert.ok(codes.has('AUTH_EMAIL_UNVERIFIED_ACCOUNT'));
  assert.ok(codes.has('AUTH_TOKEN_ROLE_CLAIM_MISMATCH'));
  assert.ok(codes.has('DISABLED_AUTH_ACCOUNT_NEEDS_BLOCKING_POLICY'));
  assert.ok(!codes.has('SOURCE_COUNT_MISMATCH_AUTH_USERS'));
});

test('matching email never hides a Firebase UID mismatch or causes an automatic account merge', async t => {
  const fixture = await writeFixture(t, docs => {
    docs.firestore.users = [{
      id: 'uid_different_profile',
      data: {
        uid: 'uid_different_profile',
        email: ownerEmail,
        displayName: 'Fixture Owner',
        photoURL: '',
        visibility: 'public',
        createdAt: testTimestamp,
        updatedAt: testTimestamp
      }
    }];
  });
  const report = await runDryRun(fixture.manifestPath);
  assert.equal(report.status, 'blocked');
  assert.ok(issueCodes(report).has('EMAIL_MATCH_WITH_DIFFERENT_UID_REQUIRES_MANUAL_REVIEW'));
  assert.equal(report.accounts.supabaseAuthUuidCrosswalkCreated, false);
});

test('password hash material is rejected and never emitted; password compatibility remains unverified', async t => {
  const fixture = await writeFixture(t, docs => {
    Object.assign(docs.authUsers[0], {
      providerIds: ['google.com', 'password'],
      passwordHashPresent: true,
      passwordSaltPresent: true,
      passwordHash: 'SYNTHETIC_SECRET_HASH_MUST_NOT_APPEAR'
    });
  });
  const report = await runDryRun(fixture.manifestPath);
  const serialized = JSON.stringify(report);
  const codes = issueCodes(report);
  assert.equal(report.status, 'blocked');
  assert.ok(codes.has('RAW_CREDENTIAL_MATERIAL_IN_NORMALIZED_EXPORT'));
  assert.ok(codes.has('PASSWORD_HASH_COMPATIBILITY_UNVERIFIED'));
  assert.equal(report.accounts.passwordCredentials, 1);
  assert.equal(report.accounts.actualPasswordsTested, false);
  assert.doesNotMatch(serialized, /SYNTHETIC_SECRET_HASH_MUST_NOT_APPEAR/u);
});

test('group owner must have exactly one matching owner membership', async t => {
  const fixture = await writeFixture(t, docs => {
    docs.firestore.groups.push({
      id: 'group_fixture',
      data: {
        title: 'Fixture Group',
        description: '',
        status: 'published',
        privacy: 'public',
        ownerUid: 'uid_fixture_owner',
        memberCount: 1,
        createdAt: testTimestamp,
        updatedAt: testTimestamp
      }
    });
  });
  const report = await runDryRun(fixture.manifestPath);
  assert.equal(report.status, 'blocked');
  assert.ok(issueCodes(report).has('GROUP_OWNER_MEMBERSHIP_MISMATCH'));
});

test('FCM device records are counted but never treated as Supabase push subscriptions', async t => {
  const fixture = await writeFixture(t, docs => {
    docs.firestore.devices.push({
      id: 'device-fixture',
      userUid: 'uid_fixture_owner',
      data: { enabled: true, tokenPresent: true }
    });
  });
  const report = await runDryRun(fixture.manifestPath);
  assert.equal(report.sourceCounts.firestore.devices, 1);
  assert.equal(report.integrity.fcmRecordsWithToken, 1);
  assert.equal(report.plannedSupabaseRows.push_subscriptions, 0);
  assert.ok(issueCodes(report).has('FCM_TOKENS_EXCLUDED_FROM_SUPABASE_PUSH_SUBSCRIPTIONS'));
  assert.equal(report.safeguards.rawValuesEmitted, false);
});

test('storage bytes, SHA-256 and the media crosswalk are verified offline', async t => {
  const mediaId = 'f0f34780-5904-4000-8000-000000000001';
  const bytes = Buffer.from('synthetic-png-payload');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const fixture = await writeFixture(t, docs => {
    docs.storageObjects.push({
      sourcePath: 'profiles/uid_fixture_owner/avatar.png',
      targetPath: `profiles/uid_fixture_owner/avatars/${mediaId}.png`,
      mediaId,
      ownerUid: 'uid_fixture_owner',
      purpose: 'profile-avatar',
      contentType: 'image/png',
      sizeBytes: bytes.length,
      sha256,
      createdAt: testTimestamp,
      localFile: 'source/objects/avatar.png'
    });
    docs.mediaReferences.push({
      sourceObjectPath: 'profiles/uid_fixture_owner/avatar.png',
      mediaId,
      targetTable: 'profiles',
      targetId: 'uid_fixture_owner',
      targetField: 'avatar_media_id'
    });
    docs.extraFiles['source/objects/avatar.png'] = bytes;
  });
  const report = await runDryRun(fixture.manifestPath);
  assert.equal(report.sourceCounts.storageObjects, 1);
  assert.equal(report.sourceCounts.storageBytes, bytes.length);
  assert.equal(report.sourceCounts.mediaReferences, 1);
  assert.equal(report.plannedSupabaseRows.media_objects, 1);
  assert.equal(report.integrity.mediaReferencesCrosswalked, 1);
  assert.ok(!issueCodes(report).has('STORAGE_BYTES_OR_HASH_MISMATCH'));
  assert.ok(!issueCodes(report).has('MEDIA_REFERENCE_SOURCE_OBJECT_MISSING'));
});

test('wallet ledger discontinuity is reported before any import', async t => {
  const fixture = await writeFixture(t, docs => {
    docs.firestore.wallets.push({
      id: 'uid_fixture_owner',
      data: { balance: 20_000, initialGrantApplied: true, createdAt: testTimestamp, updatedAt: testTimestamp }
    });
    docs.firestore.wallet_transactions.push({
      id: 'initial-owner-grant-v1',
      walletUid: 'uid_fixture_owner',
      data: { type: 'grant', amount: 20_000, balanceBefore: 0, balanceAfter: 20_000, createdBy: 'system', createdAt: testTimestamp }
    });
    docs.firestore.wallet_transactions.push({
      id: 'fixture-adjustment',
      walletUid: 'uid_fixture_owner',
      data: { type: 'adjustment', amount: 1, balanceBefore: 19_999, balanceAfter: 20_000, createdAt: '2026-12-15T10:00:01.000Z' }
    });
  });
  const report = await runDryRun(fixture.manifestPath);
  assert.equal(report.status, 'blocked');
  assert.ok(issueCodes(report).has('WALLET_LEDGER_DISCONTINUITY'));
  assert.equal(report.safeguards.databaseWrites, 0);
});

test('manifest paths cannot escape the private export directory', async t => {
  const fixture = await writeFixture(t);
  fixture.manifest.files.auth_users = '../outside/auth-users.ndjson';
  await fixture.saveManifest();
  const report = await runDryRun(fixture.manifestPath);
  assert.equal(report.status, 'blocked');
  assert.ok(issueCodes(report).has('SOURCE_FILE_INVALID_AUTH_USERS'));
  assert.equal(report.safeguards.databaseWrites, 0);
});
