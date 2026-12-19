#!/usr/bin/env node
/**
 * Offline, read-only Firebase -> Supabase preflight.
 *
 * Reads only a sanitized, normalized export under --manifest. It does not import
 * data, connect to Firebase/Supabase, issue SQL, or modify its input files.
 * Reports aggregate counts and issue codes only; never source values or IDs.
 */
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { access, readFile, realpath, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
const OWNER_POLICY_SOURCE = resolve(REPO_ROOT, 'supabase/functions/app-api/index.ts');
const EXPECTED_FIREBASE_PROJECT_ID = 'animesta-60ab4';
const CATALOG_COLLECTIONS = [
  'anime', 'manga', 'seasons', 'news', 'events', 'characters', 'companies',
  'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff',
  'support_faqs', 'store_items'
];
const FIRESTORE_COLLECTIONS = [
  'users', 'roles', 'system_settings', 'groups', 'group_members', 'group_messages',
  'posts', 'comments', 'likes', 'follows', 'reports', 'wallets',
  'wallet_transactions', 'store_purchases', 'admin_logs', 'notifications', 'devices'
];
const ROLE_VALUES = new Set(['guest', 'member', 'moderator', 'admin', 'owner']);
const GROUP_ROLE_VALUES = new Set(['member', 'moderator', 'admin', 'owner']);
const REPORT_TYPES = new Set(['post', 'comment', 'user', 'group']);
const GROUP_STATUSES = new Set(['draft', 'published', 'archived', 'hidden']);
const CONTENT_STATUSES = new Set(['draft', 'published', 'archived']);
const POST_STATUSES = new Set(['draft', 'published', 'hidden', 'archived']);
const COMMENT_STATUSES = new Set(['published', 'hidden', 'archived']);
const REPORT_STATUSES = new Set(['open', 'reviewed', 'actioned', 'dismissed']);
const MESSAGE_TYPES = new Set(['text', 'sticker', 'voice', 'image', 'video', 'file', 'system']);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'video/mp4', 'video/webm', 'application/pdf', 'text/plain', 'application/zip'
]);
const MIME_KIND = new Map([
  ['image/jpeg', 'image'], ['image/png', 'image'], ['image/webp', 'image'],
  ['image/gif', 'image'], ['image/avif', 'image'], ['video/mp4', 'video'],
  ['video/webm', 'video'], ['application/pdf', 'file'], ['text/plain', 'file'],
  ['application/zip', 'file']
]);
const MAX_BUCKET_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_WALLET_BALANCE = 1_000_000_000;
const INITIAL_OWNER_GRANT_ID = 'initial-owner-grant-v1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_NDJSON_LINE_BYTES = 20 * 1024 * 1024;
const SENSITIVE_KEYS = new Set([
  'password', 'passwordhash', 'passwordsalt', 'token', 'refreshtoken', 'idtoken',
  'accesstoken', 'oauthaccesstoken', 'oauthrefreshtoken', 'clientsecret',
  'privatekey', 'apikey', 'servicerolekey'
]);
const PROFILE_FIELDS = new Set([
  'uid', 'email', 'displayname', 'photourl', 'bio', 'visibility', 'coverurl',
  'disabled', 'createdat', 'updatedat', 'lastsigninat', 'preferences',
  'avatarmediaid', 'covermediaid'
]);
const MEDIA_TARGET_FIELDS = new Map([
  ['profiles:avatar_media_id', 'profile-avatar'],
  ['profiles:cover_media_id', 'profile-cover'],
  ['catalog_items:image_media_id', 'admin-asset'],
  ['groups:image_media_id', 'group-image'],
  ['posts:media_id', 'post-media'],
  ['chat_messages:media_id', 'chat-media']
]);

function inside(base, candidate) {
  const path = relative(base, candidate);
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`));
}

async function resolveInputPath(root, value) {
  if (typeof value !== 'string' || !value.trim() || isAbsolute(value)) return null;
  const candidate = resolve(root, value);
  if (!inside(root, candidate)) return null;
  try {
    const realRoot = await realpath(root);
    const realCandidate = await realpath(candidate);
    return inside(realRoot, realCandidate) ? realCandidate : null;
  } catch {
    return null;
  }
}

function blockedReport(code, message) {
  return {
    format: 'anmessa-firebase-supabase-dry-run-report-v1',
    mode: 'offline-read-only-dry-run',
    status: 'blocked',
    source: { projectIdMatchesExpected: null, snapshotTimestampValid: null, coverage: null },
    expectedCounts: null,
    sourceCounts: null,
    plannedSupabaseRows: null,
    accounts: null,
    ownership: null,
    integrity: null,
    issues: [{ code, severity: 'blocker', count: 1, message }],
    destinationCheck: 'not-performed-by-offline-tool',
    safeguards: {
      networkRequests: 0,
      databaseWrites: 0,
      sourceMutations: 0,
      rawValuesEmitted: false,
      importAllowed: false
    }
  };
}

function makeIssueCollector() {
  const counts = new Map();
  const addIssue = (code, severity = 'warning') => {
    const key = `${severity}:${code}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  };
  const addIf = (condition, code, severity = 'warning') => {
    if (condition) addIssue(code, severity);
  };
  const toArray = () => [...counts].map(([key, count]) => {
    const [severity, code] = key.split(':');
    return { code, severity, count };
  }).sort((a, b) => (a.severity === 'blocker' ? 0 : 1) - (b.severity === 'blocker' ? 0 : 1) || a.code.localeCompare(b.code));
  const blockerCount = () => [...counts].reduce((total, [key, count]) => total + (key.startsWith('blocker:') ? count : 0), 0);
  return { addIssue, addIf, toArray, blockerCount };
}

function sourceId(row) {
  return typeof row?.id === 'string' ? row.id : '';
}

function sourceData(row) {
  return row?.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data : {};
}

function validDocumentId(value, maxLength = 1500) {
  return typeof value === 'string' && value.length >= 1 && value.length <= maxLength
    && !value.includes('/') && !/[\u0000-\u001f\u007f]/u.test(value);
}

function safeUnique(set, value, addIssue, duplicateCode, maxLength = 1500) {
  if (!validDocumentId(value, maxLength)) {
    addIssue('INVALID_DOCUMENT_ID', 'blocker');
    return false;
  }
  if (set.has(value)) {
    addIssue(duplicateCode, 'blocker');
    return false;
  }
  set.add(value);
  return true;
}

function emailKey(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : '';
}

function providerIds(row) {
  if (Array.isArray(row.providerIds)) return new Set(row.providerIds.map(value => String(value).toLowerCase()));
  if (Array.isArray(row.providers)) return new Set(row.providers.map(value => String(value).toLowerCase()));
  return new Set();
}

function timestampMillis(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 10_000_000_000 ? value * 1000 : value;
  if (typeof value === 'string' && value.trim()) {
    const result = Date.parse(value);
    return Number.isFinite(result) ? result : null;
  }
  if (value && typeof value === 'object') {
    const seconds = Number(value.seconds ?? value._seconds);
    const nanos = Number(value.nanoseconds ?? value._nanoseconds ?? 0);
    if (Number.isFinite(seconds) && Number.isFinite(nanos)) return seconds * 1000 + nanos / 1_000_000;
  }
  return null;
}

function checkTimestamp(data, field, addIssue, { required = false } = {}) {
  if (data[field] == null) {
    if (required) addIssue('REQUIRED_SOURCE_TIMESTAMP_MISSING', 'blocker');
    return null;
  }
  const value = timestampMillis(data[field]);
  if (value === null) addIssue('SOURCE_TIMESTAMP_INVALID', 'blocker');
  return value;
}

function normalizedKey(value) {
  return String(value).replace(/[^a-z0-9]/giu, '').toLowerCase();
}

function isSensitiveKey(value) {
  const key = normalizedKey(value);
  if (['passwordhashpresent', 'passwordsaltpresent', 'tokenpresent'].includes(key)) return false;
  return SENSITIVE_KEYS.has(key)
    || key.includes('password')
    || key.endsWith('token')
    || key.includes('clientsecret')
    || key.includes('privatekey')
    || key.includes('apikey');
}

function containsSensitiveMaterial(value, seen = new Set()) {
  if (typeof value === 'string') {
    return /(?:[?&](?:token|access_token|refresh_token|password|key|signature|sig)=)[^&#\s]+/iu.test(value);
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveKey(key)) return true;
    if (containsSensitiveMaterial(child, seen)) return true;
  }
  return false;
}

function findFirebaseStorageUrl(value, seen = new Set()) {
  if (typeof value === 'string') return /(?:firebasestorage\.googleapis\.com|\.firebasestorage\.app|storage\.googleapis\.com\/v0\/b\/)/iu.test(value);
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some(child => findFirebaseStorageUrl(child, seen));
}

async function readNdjson(filePath, onRecord, addIssue) {
  let count = 0;
  let stream;
  try {
    await access(filePath);
    stream = createReadStream(filePath, { encoding: 'utf8' });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      if (Buffer.byteLength(line, 'utf8') > MAX_NDJSON_LINE_BYTES) {
        addIssue('SOURCE_RECORD_EXCEEDS_SAFE_LINE_LIMIT', 'blocker');
        continue;
      }
      let row;
      try { row = JSON.parse(line); }
      catch {
        addIssue('NDJSON_INVALID_LINE', 'blocker');
        continue;
      }
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        addIssue('NDJSON_RECORD_NOT_OBJECT', 'blocker');
        continue;
      }
      count += 1;
      if (containsSensitiveMaterial(row)) addIssue('RAW_CREDENTIAL_MATERIAL_IN_NORMALIZED_EXPORT', 'blocker');
      if (Object.hasOwn(row, 'customClaims')) addIssue('RAW_AUTH_CUSTOM_CLAIMS_IN_NORMALIZED_EXPORT', 'blocker');
      try { await onRecord(row); }
      catch { addIssue('RECORD_VALIDATION_ERROR', 'blocker'); }
    }
  } catch {
    addIssue('SOURCE_FILE_UNREADABLE', 'blocker');
  } finally {
    stream?.destroy();
  }
  return count;
}

async function fileSha256(filePath) {
  const hash = createHash('sha256');
  let bytes = 0;
  await new Promise((resolvePromise, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', chunk => { bytes += chunk.length; hash.update(chunk); });
    stream.on('error', reject);
    stream.on('end', resolvePromise);
  });
  return { bytes, sha256: hash.digest('hex') };
}

function readConfiguredOwnerEmail() {
  try {
    const source = readFileSync(OWNER_POLICY_SOURCE, 'utf8');
    return source.match(/const\s+OWNER_EMAIL\s*=\s*['"]([^'"]+)['"]/u)?.[1]?.trim().toLowerCase() || '';
  } catch {
    return '';
  }
}

function makeExpectedCounts() {
  return {
    authUsers: null,
    firestore: {
      ...Object.fromEntries(FIRESTORE_COLLECTIONS.map(name => [name, null])),
      catalogItems: Object.fromEntries(CATALOG_COLLECTIONS.map(name => [name, null]))
    },
    storageObjects: null,
    storageBytes: null,
    mediaReferences: null
  };
}

function validateExpectedCounts(expected, actual, addIssue) {
  const result = makeExpectedCounts();
  const compare = (expectedValue, actualValue, code) => {
    if (!Number.isSafeInteger(expectedValue) || expectedValue < 0) {
      addIssue(`EXPECTED_SOURCE_COUNT_MISSING_${code}`, 'blocker');
      return null;
    }
    if (expectedValue !== actualValue) addIssue(`SOURCE_COUNT_MISMATCH_${code}`, 'blocker');
    return expectedValue;
  };
  result.authUsers = compare(expected?.authUsers, actual.authUsers, 'AUTH_USERS');
  for (const name of FIRESTORE_COLLECTIONS) {
    result.firestore[name] = compare(expected?.firestore?.[name], actual.firestore[name] || 0, name.toUpperCase());
  }
  for (const name of CATALOG_COLLECTIONS) {
    result.firestore.catalogItems[name] = compare(expected?.firestore?.catalogItems?.[name], actual.firestore.catalogItems[name] || 0, `CATALOG_${name.toUpperCase()}`);
  }
  result.storageObjects = compare(expected?.storageObjects, actual.storageObjects, 'STORAGE_OBJECTS');
  result.storageBytes = compare(expected?.storageBytes, actual.storageBytes, 'STORAGE_BYTES');
  result.mediaReferences = compare(expected?.mediaReferences, actual.mediaReferences, 'MEDIA_REFERENCES');
  return result;
}

function addUserReference(value, references, addIssue, code = 'USER_REFERENCE_INVALID') {
  if (!validDocumentId(value, 128)) {
    addIssue(code, 'blocker');
    return;
  }
  references.add(value);
}

function statusIsAllowed(value, allowed, addIssue, missingCode = 'SOURCE_STATUS_MISSING', invalidCode = 'SOURCE_STATUS_INVALID') {
  if (value == null || value === '') addIssue(missingCode, 'blocker');
  else if (typeof value !== 'string' || !allowed.has(value)) addIssue(invalidCode, 'blocker');
}

function mapFirestoreFileDeclarations(files) {
  const firestore = files?.firestore || {};
  const result = {
    auth_users: files?.auth_users,
    storage_objects: files?.storage_objects,
    media_references: files?.media_references
  };
  for (const name of FIRESTORE_COLLECTIONS) result[`firestore_${name}`] = firestore[name];
  for (const name of CATALOG_COLLECTIONS) result[`catalog_${name}`] = firestore.catalog?.[name];
  return result;
}

function readManifestOwnerUid(systemSettings) {
  const setting = systemSettings.get('project_owner');
  const data = setting || {};
  const owner = data.uid || data.value?.uid || '';
  return typeof owner === 'string' ? owner : '';
}

async function runDryRun(manifestArgument) {
  if (!manifestArgument) {
    return blockedReport('SOURCE_MANIFEST_MISSING', 'لا يوجد تصدير Firebase محلي مُطبّع؛ لا يمكن جرد المصدر أو محاكاة صفوفه.');
  }
  const manifestPath = resolve(process.cwd(), manifestArgument);
  let manifest;
  try {
    const manifestInfo = await stat(manifestPath);
    if (!manifestInfo.isFile() || manifestInfo.size > MAX_MANIFEST_BYTES) {
      return blockedReport('SOURCE_MANIFEST_INVALID_SIZE', 'ملف manifest غير صالح أو يتجاوز الحد المسموح.');
    }
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch {
    return blockedReport('SOURCE_MANIFEST_UNREADABLE', 'تعذر قراءة manifest المحلي أو تحليله. لم تُجر أي كتابة.');
  }
  if (!manifest || manifest.format !== 'anmessa-firebase-export-v1') {
    return blockedReport('SOURCE_FORMAT_UNSUPPORTED', 'صيغة manifest غير مدعومة؛ لم تُفسّر بيانات المصدر ولم تُجر كتابة.');
  }

  const issues = makeIssueCollector();
  const { addIssue, addIf } = issues;
  const coverage = manifest.coverage || {};
  for (const service of ['auth', 'firestore', 'storage', 'mediaReferences']) {
    if (coverage[service] !== true) addIssue(`SOURCE_${service.toUpperCase()}_COVERAGE_UNCONFIRMED`, 'blocker');
  }
  const sourceProjectIdMatches = manifest.source?.projectId === EXPECTED_FIREBASE_PROJECT_ID;
  addIf(!sourceProjectIdMatches, 'FIREBASE_PROJECT_ID_MISMATCH', 'blocker');
  const snapshotTimestampValid = typeof manifest.source?.snapshotAt === 'string' && timestampMillis(manifest.source.snapshotAt) !== null;
  addIf(!snapshotTimestampValid, 'SOURCE_SNAPSHOT_TIMESTAMP_INVALID', 'blocker');

  const root = dirname(manifestPath);
  const resolvedFiles = {};
  const declarations = mapFirestoreFileDeclarations(manifest.files);
  for (const [key, value] of Object.entries(declarations)) {
    const path = await resolveInputPath(root, value);
    if (!path) addIssue(`SOURCE_FILE_INVALID_${key.toUpperCase()}`, 'blocker');
    else {
      try {
        if (!(await stat(path)).isFile()) addIssue(`SOURCE_FILE_NOT_REGULAR_${key.toUpperCase()}`, 'blocker');
        else resolvedFiles[key] = path;
      } catch { addIssue(`SOURCE_FILE_UNREADABLE_${key.toUpperCase()}`, 'blocker'); }
    }
  }

  const counts = {
    authUsers: 0,
    firestore: Object.fromEntries([...FIRESTORE_COLLECTIONS, 'catalogItems'].map(name => [name,
      name === 'catalogItems' ? Object.fromEntries(CATALOG_COLLECTIONS.map(collection => [collection, 0])) : 0
    ])),
    storageObjects: 0,
    mediaReferences: 0,
    storageBytes: 0
  };
  const authByUid = new Map();
  const authUidSet = new Set();
  const authEmails = new Map();
  const authUidByEmail = new Map();
  const profileByUid = new Map();
  const profileUidSet = new Set();
  const profileEmails = new Map();
  const profileUidByEmail = new Map();
  const roleByUid = new Map();
  const roleCounts = { guest: 0, member: 0, moderator: 0, admin: 0, owner: 0, invalid: 0, missing: 0 };
  const systemSettings = new Map();
  const catalogIds = new Map(CATALOG_COLLECTIONS.map(name => [name, new Set()]));
  const groupIds = new Set();
  const groupMemberPairs = new Set();
  const groupOwners = new Map();
  const groupOwnerMemberCounts = new Map();
  const groupStoredMemberCounts = new Map();
  const groupActualMemberCounts = new Map();
  const postIds = new Set();
  const postStats = new Map();
  const postOwnerUids = new Map();
  const commentIds = new Set();
  const commentCounts = new Map();
  const reportIds = new Set();
  const likeIds = new Set();
  const likePairs = new Set();
  const likesPerPost = new Map();
  const followIds = new Set();
  const followPairs = new Set();
  const walletBalances = new Map();
  const walletInitialGrantFlags = new Map();
  const walletTransactionIds = new Set();
  const walletTransactionsByWallet = new Map();
  const walletTransactionsByReference = new Map();
  const storePurchasePairs = new Set();
  const storePurchaseByReference = new Map();
  const adminLogIds = new Set();
  const notificationIds = new Set();
  const deviceIds = new Set();
  const groupMessageIds = new Set();
  const groupMessageSenderUids = new Map();
  const groupMessageIdsPerGroup = new Set();
  const groupMessageGroups = new Set();
  const mediaBySourcePath = new Map();
  const mediaIds = new Set();
  const targetMediaPaths = new Set();
  const mediaReferencesSeen = new Set();
  const mediaReferenceSourcePaths = new Set();
  const userReferences = new Set();
  const profileUnknownFieldRows = new Set();
  const profileRoleFieldRows = new Set();
  let authVerified = 0;
  let authUnverified = 0;
  let authVerificationUnknown = 0;
  let authDisabled = 0;
  let authDisabledUnknown = 0;
  let googleUsers = 0;
  let passwordUsers = 0;
  let passwordHashMetadata = 0;
  let passwordHashMetadataMissing = 0;
  let rawCredentialRows = 0;
  let emailMismatchProfiles = 0;
  let disabledStatusMismatches = 0;
  let profilePreferenceRows = 0;
  let deviceRecordsWithToken = 0;
  let deviceTokenPresenceUnknown = 0;
  let roleAuditHistoryRows = 0;
  let firestoreStorageUrlRows = 0;
  let authUidWithoutProfile = 0;
  let profileUidWithoutAuth = 0;
  let missingRequiredTimestampRows = 0;
  let walletLedgerChecks = 0;

  const scan = async (fileKey, callback) => {
    const path = resolvedFiles[fileKey];
    if (!path) return 0;
    return readNdjson(path, async row => {
      if (containsSensitiveMaterial(row)) rawCredentialRows += 1;
      if (findFirebaseStorageUrl(row)) {
        firestoreStorageUrlRows += 1;
        addIssue('FIREBASE_STORAGE_URLS_REQUIRE_REWRITE', 'blocker');
      }
      if ((fileKey.startsWith('firestore_') || fileKey.startsWith('catalog_'))
        && (!row.data || typeof row.data !== 'object' || Array.isArray(row.data))) {
        addIssue('SOURCE_DOCUMENT_DATA_INVALID', 'blocker');
      }
      await callback(row);
    }, addIssue);
  };
  const requireTimestamp = (data, field) => {
    const before = issues.blockerCount();
    checkTimestamp(data, field, addIssue, { required: true });
    if (issues.blockerCount() > before) missingRequiredTimestampRows += 1;
  };

  counts.authUsers = await scan('auth_users', async row => {
    const uid = String(row.uid || '');
    if (!safeUnique(authUidSet, uid, addIssue, 'DUPLICATE_AUTH_UID', 128)) return;
    const email = emailKey(row.email);
    if (!email) addIssue('AUTH_EMAIL_MISSING', 'blocker');
    else {
      const previous = authEmails.get(email) || 0;
      if (previous) addIssue('DUPLICATE_AUTH_EMAIL', 'blocker');
      authEmails.set(email, previous + 1);
      authUidByEmail.set(email, uid);
    }
    if (typeof row.emailVerified !== 'boolean') {
      authVerificationUnknown += 1;
      addIssue('AUTH_EMAIL_VERIFICATION_UNKNOWN', 'blocker');
    } else if (row.emailVerified) authVerified += 1;
    else {
      authUnverified += 1;
      addIssue('AUTH_EMAIL_UNVERIFIED_ACCOUNT', 'blocker');
    }
    if (typeof row.disabled !== 'boolean') {
      authDisabledUnknown += 1;
      addIssue('AUTH_DISABLED_STATE_UNKNOWN', 'blocker');
    } else if (row.disabled) {
      authDisabled += 1;
      addIssue('DISABLED_AUTH_ACCOUNT_NEEDS_BLOCKING_POLICY', 'blocker');
    }
    const providers = providerIds(row);
    if (!providers.size) addIssue('AUTH_PROVIDER_MISSING', 'blocker');
    if (providers.has('google.com') || providers.has('google')) googleUsers += 1;
    const unsupportedProviders = [...providers].filter(provider => !['google.com', 'google', 'password'].includes(provider));
    if (unsupportedProviders.length) addIssue('UNSUPPORTED_AUTH_PROVIDER', 'blocker');
    const hasPassword = providers.has('password') || row.passwordHashPresent === true;
    if (hasPassword) {
      passwordUsers += 1;
      if (row.passwordHashPresent === true && typeof row.passwordSaltPresent === 'boolean') passwordHashMetadata += 1;
      else {
        passwordHashMetadataMissing += 1;
        addIssue('PASSWORD_HASH_METADATA_MISSING', 'blocker');
      }
    }
    if (row.passwordHashPresent != null && typeof row.passwordHashPresent !== 'boolean') addIssue('PASSWORD_HASH_PRESENCE_INVALID', 'blocker');
    if (row.passwordSaltPresent != null && typeof row.passwordSaltPresent !== 'boolean') addIssue('PASSWORD_SALT_PRESENCE_INVALID', 'blocker');
    if (row.customClaimsRole != null && !ROLE_VALUES.has(String(row.customClaimsRole))) addIssue('AUTH_ROLE_CLAIM_INVALID', 'blocker');
    if (row.projectOwnerClaim != null && typeof row.projectOwnerClaim !== 'boolean') addIssue('AUTH_PROJECT_OWNER_CLAIM_INVALID', 'blocker');
    if (row.extraCustomClaimsPresent === true) addIssue('UNMAPPED_AUTH_CUSTOM_CLAIMS_PRESENT', 'blocker');
    authByUid.set(uid, {
      email,
      verified: row.emailVerified === true,
      disabled: row.disabled === true,
      google: providers.has('google.com') || providers.has('google'),
      password: hasPassword,
      customRole: typeof row.customClaimsRole === 'string' ? row.customClaimsRole : '',
      projectOwnerClaim: row.projectOwnerClaim === true
    });
  });
  if (passwordUsers > 0) addIssue('PASSWORD_HASH_COMPATIBILITY_UNVERIFIED', 'blocker');

  counts.firestore.users = await scan('firestore_users', async row => {
    const uid = sourceId(row);
    if (!safeUnique(profileUidSet, uid, addIssue, 'DUPLICATE_FIRESTORE_PROFILE_UID', 128)) return;
    const data = sourceData(row);
    if (data.uid != null && data.uid !== uid) addIssue('PROFILE_DOCUMENT_UID_MISMATCH', 'blocker');
    const email = emailKey(data.email);
    if (data.email != null && typeof data.email !== 'string') addIssue('PROFILE_EMAIL_TYPE_INVALID', 'blocker');
    for (const field of ['displayName', 'photoURL', 'bio', 'coverURL']) {
      if (data[field] != null && typeof data[field] !== 'string') addIssue('PROFILE_TEXT_FIELD_INVALID', 'blocker');
    }
    if (data.visibility != null && !['public', 'private'].includes(data.visibility)) addIssue('PROFILE_VISIBILITY_INVALID', 'blocker');
    if (email) {
      const previous = profileEmails.get(email) || 0;
      if (previous) addIssue('DUPLICATE_PROFILE_EMAIL', 'blocker');
      profileEmails.set(email, previous + 1);
      profileUidByEmail.set(email, uid);
    }
    if (data.preferences != null) {
      if (typeof data.preferences !== 'object' || Array.isArray(data.preferences)) addIssue('PROFILE_PREFERENCES_INVALID', 'blocker');
      else profilePreferenceRows += 1;
    }
    if (data.disabled != null && typeof data.disabled !== 'boolean') addIssue('PROFILE_DISABLED_STATE_INVALID', 'blocker');
    if (data.role != null) {
      profileRoleFieldRows.add(uid);
      addIssue('PROFILE_ROLE_FIELD_UNTRUSTED', 'blocker');
    }
    if (Object.keys(data).some(key => !PROFILE_FIELDS.has(normalizedKey(key)))) {
      profileUnknownFieldRows.add(uid);
      addIssue('PROFILE_FIELD_MAPPING_REVIEW_REQUIRED', 'blocker');
    }
    requireTimestamp(data, 'createdAt');
    requireTimestamp(data, 'updatedAt');
    profileByUid.set(uid, { email, disabled: typeof data.disabled === 'boolean' ? data.disabled : null });
  });

  for (const uid of authByUid.keys()) {
    if (!profileByUid.has(uid)) {
      authUidWithoutProfile += 1;
      addIssue('AUTH_USER_WITHOUT_FIRESTORE_PROFILE', 'warning');
    }
  }
  for (const [uid, profile] of profileByUid) {
    const auth = authByUid.get(uid);
    if (!auth) {
      profileUidWithoutAuth += 1;
      addIssue('FIRESTORE_PROFILE_WITHOUT_AUTH_USER', 'warning');
      continue;
    }
    if (profile.email && auth.email && profile.email !== auth.email) {
      emailMismatchProfiles += 1;
      addIssue('PROFILE_AUTH_EMAIL_MISMATCH', 'blocker');
    }
    if (!profile.email && auth.email) addIssue('PROFILE_EMAIL_MISSING_AUTH_EMAIL_FALLBACK_REQUIRED', 'warning');
    if (profile.disabled !== null && profile.disabled !== auth.disabled) {
      disabledStatusMismatches += 1;
      addIssue('PROFILE_AUTH_DISABLED_STATE_MISMATCH', 'blocker');
    }
  }
  for (const [email, authCount] of authEmails) {
    const profileCount = profileEmails.get(email) || 0;
    if (authCount === 1 && profileCount === 1) {
      const authUid = authUidByEmail.get(email);
      const profileUid = profileUidByEmail.get(email);
      if (authUid && profileUid && authUid !== profileUid) addIssue('EMAIL_MATCH_WITH_DIFFERENT_UID_REQUIRES_MANUAL_REVIEW', 'blocker');
    }
  }

  counts.firestore.roles = await scan('firestore_roles', async row => {
    const uid = sourceId(row);
    if (!validDocumentId(uid, 128)) { addIssue('INVALID_ROLE_UID', 'blocker'); return; }
    const data = sourceData(row);
    const role = data.role;
    if (role == null || role === '') {
      roleCounts.missing += 1;
      addIssue('ROLE_VALUE_MISSING', 'blocker');
      return;
    }
    if (typeof role !== 'string' || !ROLE_VALUES.has(role)) {
      roleCounts.invalid += 1;
      addIssue('ROLE_VALUE_INVALID', 'blocker');
      return;
    }
    roleCounts[role] += 1;
    if (roleByUid.has(uid)) addIssue('DUPLICATE_ROLE_UID', 'blocker');
    roleByUid.set(uid, role);
    if (!authByUid.has(uid) && !profileByUid.has(uid)) addIssue('ORPHAN_ROLE_UID', 'blocker');
    if (['createdAt', 'updatedAt', 'updatedBy'].some(key => Object.hasOwn(data, key))) {
      roleAuditHistoryRows += 1;
      addIssue('ROLE_AUDIT_HISTORY_NOT_MAPPED', 'warning');
    }
    if (data.updatedBy && data.updatedBy !== 'system') addUserReference(data.updatedBy, userReferences, addIssue);
    const auth = authByUid.get(uid);
    if (auth?.customRole && auth.customRole !== role) addIssue('AUTH_TOKEN_ROLE_CLAIM_MISMATCH', 'blocker');
  });
  for (const [uid, auth] of authByUid) {
    const savedRole = roleByUid.get(uid);
    if (!savedRole && auth.customRole && auth.customRole !== 'member') addIssue('AUTH_ROLE_CLAIM_WITHOUT_FIRESTORE_ROLE', 'blocker');
    if (['moderator', 'admin', 'owner'].includes(savedRole) && !auth.customRole) addIssue('PRIVILEGED_ROLE_CLAIM_MISSING', 'blocker');
  }

  counts.firestore.system_settings = await scan('firestore_system_settings', async row => {
    const key = sourceId(row);
    if (!validDocumentId(key, 100)) { addIssue('INVALID_SETTING_KEY', 'blocker'); return; }
    if (systemSettings.has(key)) addIssue('DUPLICATE_SETTING_KEY', 'blocker');
    const data = sourceData(row);
    systemSettings.set(key, data);
    if (data.updatedBy) addUserReference(data.updatedBy, userReferences, addIssue);
    requireTimestamp(data, 'updatedAt');
  });

  const ownerSetting = readManifestOwnerUid(systemSettings);
  const configuredOwnerEmail = readConfiguredOwnerEmail();
  if (!configuredOwnerEmail) addIssue('OWNER_EMAIL_POLICY_NOT_FOUND', 'blocker');
  if (!ownerSetting) addIssue('PROJECT_OWNER_SETTING_MISSING', 'blocker');
  const ownerRoleUids = [...roleByUid].filter(([, role]) => role === 'owner').map(([uid]) => uid);
  if (ownerRoleUids.length !== 1) addIssue('OWNER_ROLE_COUNT_NOT_ONE', 'blocker');
  if (ownerSetting) {
    const owner = authByUid.get(ownerSetting);
    const role = roleByUid.get(ownerSetting);
    if (!owner) addIssue('OWNER_AUTH_ACCOUNT_MISSING', 'blocker');
    else {
      if (owner.email !== configuredOwnerEmail) addIssue('OWNER_EMAIL_MISMATCH', 'blocker');
      if (!owner.verified) addIssue('OWNER_EMAIL_NOT_VERIFIED', 'blocker');
      if (!owner.google) addIssue('OWNER_GOOGLE_PROVIDER_MISSING', 'blocker');
      if (owner.disabled) addIssue('OWNER_ACCOUNT_DISABLED', 'blocker');
      if (owner.customRole !== 'owner') addIssue('OWNER_ROLE_CLAIM_MISSING_OR_MISMATCH', 'blocker');
      if (!owner.projectOwnerClaim) addIssue('OWNER_PROJECT_CLAIM_MISSING', 'blocker');
    }
    if (role !== 'owner') addIssue('OWNER_ROLE_SETTING_MISMATCH', 'blocker');
    const storedEmail = emailKey(systemSettings.get('project_owner')?.email);
    if (!storedEmail) addIssue('OWNER_SETTING_EMAIL_MISSING', 'warning');
    if (storedEmail && storedEmail !== configuredOwnerEmail) addIssue('OWNER_SETTING_EMAIL_MISMATCH', 'blocker');
    if (storedEmail && owner?.email && storedEmail !== owner.email) addIssue('OWNER_SETTING_AUTH_EMAIL_MISMATCH', 'blocker');
    for (const [uid, account] of authByUid) {
      if (account.projectOwnerClaim && uid !== ownerSetting) addIssue('NON_OWNER_HAS_PROJECT_OWNER_CLAIM', 'blocker');
    }
  }

  for (const collection of CATALOG_COLLECTIONS) {
    const ids = catalogIds.get(collection);
    counts.firestore.catalogItems[collection] = await scan(`catalog_${collection}`, async row => {
      const id = sourceId(row);
      if (!safeUnique(ids, id, addIssue, `DUPLICATE_CATALOG_ID_${collection.toUpperCase()}`)) return;
      const data = sourceData(row);
      if (data.title != null && typeof data.title !== 'string') addIssue('CATALOG_TITLE_INVALID', 'blocker');
      statusIsAllowed(data.status, CONTENT_STATUSES, addIssue);
      if (data.position != null && !Number.isSafeInteger(data.position)) addIssue('CATALOG_POSITION_INVALID', 'blocker');
      if (data.createdBy) addUserReference(data.createdBy, userReferences, addIssue);
      if (data.updatedBy) addUserReference(data.updatedBy, userReferences, addIssue);
      requireTimestamp(data, 'createdAt');
      requireTimestamp(data, 'updatedAt');
    });
  }

  counts.firestore.groups = await scan('firestore_groups', async row => {
    const id = sourceId(row);
    if (!safeUnique(groupIds, id, addIssue, 'DUPLICATE_GROUP_ID')) return;
    const data = sourceData(row);
    for (const field of ['title', 'description', 'imageUrl']) {
      if (data[field] != null && typeof data[field] !== 'string') addIssue('GROUP_TEXT_FIELD_INVALID', 'blocker');
    }
    statusIsAllowed(data.status ?? 'published', GROUP_STATUSES, addIssue);
    if (data.privacy != null && !['public', 'private'].includes(data.privacy)) addIssue('GROUP_PRIVACY_INVALID', 'blocker');
    if (data.staffOnly != null && typeof data.staffOnly !== 'boolean') addIssue('GROUP_STAFF_ONLY_INVALID', 'blocker');
    if (data.memberCount != null && (!Number.isSafeInteger(data.memberCount) || data.memberCount < 0)) addIssue('GROUP_MEMBER_COUNT_INVALID', 'blocker');
    groupStoredMemberCounts.set(id, Number.isSafeInteger(data.memberCount) ? data.memberCount : null);
    const ownerUid = String(data.ownerUid || data.createdByUid || '');
    if (ownerUid) {
      groupOwners.set(id, ownerUid);
      addUserReference(ownerUid, userReferences, addIssue);
    }
    if (data.createdByUid && data.createdByUid !== ownerUid) addUserReference(data.createdByUid, userReferences, addIssue);
    if (data.createdBy) addUserReference(data.createdBy, userReferences, addIssue);
    if (data.updatedBy) addUserReference(data.updatedBy, userReferences, addIssue);
    requireTimestamp(data, 'createdAt');
    requireTimestamp(data, 'updatedAt');
  });

  counts.firestore.group_members = await scan('firestore_group_members', async row => {
    const groupId = String(row.groupId || '');
    const uid = sourceId(row);
    if (!validDocumentId(groupId)) addIssue('INVALID_GROUP_MEMBERSHIP_GROUP_ID', 'blocker');
    else if (!groupIds.has(groupId)) addIssue('ORPHAN_GROUP_MEMBERSHIP', 'blocker');
    if (!validDocumentId(uid, 128)) addIssue('INVALID_GROUP_MEMBER_UID', 'blocker');
    if (row.data?.uid != null && row.data.uid !== uid) addIssue('GROUP_MEMBER_UID_MISMATCH', 'blocker');
    const pair = JSON.stringify([groupId, uid]);
    if (groupMemberPairs.has(pair)) addIssue('DUPLICATE_GROUP_MEMBERSHIP', 'blocker');
    else groupMemberPairs.add(pair);
    if (groupId) groupActualMemberCounts.set(groupId, (groupActualMemberCounts.get(groupId) || 0) + 1);
    if (uid) addUserReference(uid, userReferences, addIssue, 'INVALID_GROUP_MEMBER_UID');
    const data = sourceData(row);
    const role = data.role ?? 'member';
    if (typeof role !== 'string' || !GROUP_ROLE_VALUES.has(role)) addIssue('GROUP_ROLE_INVALID', 'blocker');
    if (role === 'owner') groupOwnerMemberCounts.set(groupId, (groupOwnerMemberCounts.get(groupId) || 0) + 1);
    requireTimestamp(data, 'joinedAt');
  });

  counts.firestore.posts = await scan('firestore_posts', async row => {
    const id = sourceId(row);
    if (!safeUnique(postIds, id, addIssue, 'DUPLICATE_POST_ID')) return;
    const data = sourceData(row);
    if (!data.ownerUid) addIssue('POST_OWNER_MISSING', 'blocker');
    else {
      addUserReference(data.ownerUid, userReferences, addIssue);
      postOwnerUids.set(id, String(data.ownerUid));
    }
    if (data.text != null && typeof data.text !== 'string') addIssue('POST_TEXT_INVALID', 'blocker');
    if (data.mentions != null && !Array.isArray(data.mentions)) addIssue('POST_MENTIONS_INVALID', 'blocker');
    if (data.links != null && !Array.isArray(data.links)) addIssue('POST_LINKS_INVALID', 'blocker');
    statusIsAllowed(data.status ?? 'published', POST_STATUSES, addIssue);
    if (data.visibility != null && !['public', 'private'].includes(data.visibility)) addIssue('POST_VISIBILITY_INVALID', 'blocker');
    const likes = data.likeCount ?? 0;
    const comments = data.commentCount ?? 0;
    if (!Number.isSafeInteger(likes) || likes < 0) addIssue('POST_LIKE_COUNT_INVALID', 'blocker');
    if (!Number.isSafeInteger(comments) || comments < 0) addIssue('POST_COMMENT_COUNT_INVALID', 'blocker');
    postStats.set(id, { storedLikes: likes, storedComments: comments });
    requireTimestamp(data, 'createdAt');
    requireTimestamp(data, 'updatedAt');
  });

  counts.firestore.comments = await scan('firestore_comments', async row => {
    const id = sourceId(row);
    if (!safeUnique(commentIds, id, addIssue, 'DUPLICATE_COMMENT_ID')) return;
    const data = sourceData(row);
    const postId = String(data.postId || '');
    if (!postIds.has(postId)) addIssue('ORPHAN_COMMENT_POST', 'blocker');
    else commentCounts.set(postId, (commentCounts.get(postId) || 0) + 1);
    if (!data.ownerUid) addIssue('COMMENT_OWNER_MISSING', 'blocker');
    else addUserReference(data.ownerUid, userReferences, addIssue);
    if (data.text != null && typeof data.text !== 'string') addIssue('COMMENT_TEXT_INVALID', 'blocker');
    statusIsAllowed(data.status ?? 'published', COMMENT_STATUSES, addIssue);
    if (data.visibility != null && !['public', 'private'].includes(data.visibility)) addIssue('COMMENT_VISIBILITY_INVALID', 'blocker');
    requireTimestamp(data, 'createdAt');
    requireTimestamp(data, 'updatedAt');
  });

  counts.firestore.likes = await scan('firestore_likes', async row => {
    const id = sourceId(row);
    if (!safeUnique(likeIds, id, addIssue, 'DUPLICATE_LIKE_ID')) return;
    const data = sourceData(row);
    const uid = String(data.userUid || '');
    const postId = String(data.postId || '');
    if (!postIds.has(postId)) addIssue('ORPHAN_LIKE_POST', 'blocker');
    if (uid) addUserReference(uid, userReferences, addIssue, 'LIKE_USER_UID_INVALID');
    else addIssue('LIKE_USER_UID_MISSING', 'blocker');
    const pair = `${uid}\u0000${postId}`;
    if (likePairs.has(pair)) addIssue('DUPLICATE_LIKE_RELATION', 'blocker');
    else likePairs.add(pair);
    likesPerPost.set(postId, (likesPerPost.get(postId) || 0) + 1);
    requireTimestamp(data, 'createdAt');
  });

  counts.firestore.follows = await scan('firestore_follows', async row => {
    const id = sourceId(row);
    if (!safeUnique(followIds, id, addIssue, 'DUPLICATE_FOLLOW_ID')) return;
    const data = sourceData(row);
    const from = String(data.followerUid || '');
    const to = String(data.followingUid || '');
    if (from) addUserReference(from, userReferences, addIssue, 'FOLLOWER_UID_INVALID');
    else addIssue('FOLLOWER_UID_MISSING', 'blocker');
    if (to) addUserReference(to, userReferences, addIssue, 'FOLLOWING_UID_INVALID');
    else addIssue('FOLLOWING_UID_MISSING', 'blocker');
    const pair = `${from}\u0000${to}`;
    if (from === to || followPairs.has(pair)) addIssue('DUPLICATE_OR_SELF_FOLLOW', 'blocker');
    else followPairs.add(pair);
    requireTimestamp(data, 'createdAt');
  });

  counts.firestore.reports = await scan('firestore_reports', async row => {
    const id = sourceId(row);
    if (!safeUnique(reportIds, id, addIssue, 'DUPLICATE_REPORT_ID')) return;
    const data = sourceData(row);
    if (!data.targetType || !REPORT_TYPES.has(String(data.targetType))) addIssue('REPORT_TARGET_TYPE_INVALID', 'blocker');
    if (!validDocumentId(data.targetId)) addIssue('REPORT_TARGET_ID_INVALID', 'blocker');
    else if ((data.targetType === 'post' && !postIds.has(data.targetId))
      || (data.targetType === 'comment' && !commentIds.has(data.targetId))
      || (data.targetType === 'group' && !groupIds.has(data.targetId))) addIssue('REPORT_TARGET_NOT_IN_SOURCE', 'warning');
    else if (data.targetType === 'user' && !profileByUid.has(data.targetId) && !authByUid.has(data.targetId)) addIssue('REPORT_TARGET_NOT_IN_SOURCE', 'warning');
    if (data.reporterUid) addUserReference(data.reporterUid, userReferences, addIssue);
    else addIssue('REPORTER_UID_MISSING', 'warning');
    for (const field of ['reason', 'details', 'resolution']) {
      if (data[field] != null && typeof data[field] !== 'string') addIssue('REPORT_TEXT_FIELD_INVALID', 'blocker');
    }
    if (data.reviewedBy) addUserReference(data.reviewedBy, userReferences, addIssue);
    if (data.status != null && !REPORT_STATUSES.has(String(data.status))) addIssue('REPORT_STATUS_INVALID', 'blocker');
    requireTimestamp(data, 'createdAt');
    requireTimestamp(data, 'updatedAt');
  });

  counts.firestore.wallets = await scan('firestore_wallets', async row => {
    const uid = sourceId(row);
    if (!validDocumentId(uid, 128)) { addIssue('INVALID_WALLET_UID', 'blocker'); return; }
    if (walletBalances.has(uid)) addIssue('DUPLICATE_WALLET_UID', 'blocker');
    const data = sourceData(row);
    const balance = data.balance;
    if (!Number.isSafeInteger(balance) || balance < 0 || balance > MAX_WALLET_BALANCE) addIssue('WALLET_BALANCE_INVALID', 'blocker');
    if (data.initialGrantApplied != null && typeof data.initialGrantApplied !== 'boolean') addIssue('WALLET_INITIAL_GRANT_FLAG_INVALID', 'blocker');
    walletBalances.set(uid, balance);
    walletInitialGrantFlags.set(uid, data.initialGrantApplied === true);
    addUserReference(uid, userReferences, addIssue, 'INVALID_WALLET_UID');
    requireTimestamp(data, 'createdAt');
    requireTimestamp(data, 'updatedAt');
  });

  counts.firestore.wallet_transactions = await scan('firestore_wallet_transactions', async row => {
    const uid = String(row.walletUid || '');
    const id = sourceId(row);
    const data = sourceData(row);
    if (!validDocumentId(uid, 128) || !walletBalances.has(uid)) addIssue('ORPHAN_WALLET_TRANSACTION', 'blocker');
    if (!safeUnique(walletTransactionIds, id, addIssue, 'DUPLICATE_WALLET_TRANSACTION_ID')) return;
    const before = data.balanceBefore;
    const after = data.balanceAfter;
    const amount = data.amount;
    if (![before, after, amount].every(Number.isSafeInteger)
      || before < 0 || before > MAX_WALLET_BALANCE || after < 0 || after > MAX_WALLET_BALANCE
      || before + amount !== after) addIssue('WALLET_TRANSACTION_ARITHMETIC_INVALID', 'blocker');
    if (data.requestId != null && !UUID_PATTERN.test(String(data.requestId))) addIssue('WALLET_REQUEST_ID_INVALID', 'blocker');
    if (data.createdBy && data.createdBy !== 'system') addUserReference(data.createdBy, userReferences, addIssue);
    for (const field of ['reason', 'createdByRole']) {
      if (data[field] != null && typeof data[field] !== 'string') addIssue('WALLET_TRANSACTION_TEXT_FIELD_INVALID', 'blocker');
    }
    const stamp = checkTimestamp(data, 'createdAt', addIssue, { required: true });
    if (stamp === null) missingRequiredTimestampRows += 1;
    const transaction = {
      before, after, amount, stamp, id,
      type: String(data.type || ''), referenceId: String(data.referenceId || '')
    };
    if (!transaction.type) addIssue('WALLET_TRANSACTION_TYPE_MISSING', 'blocker');
    const rows = walletTransactionsByWallet.get(uid) || [];
    rows.push(transaction);
    walletTransactionsByWallet.set(uid, rows);
    if (transaction.referenceId) {
      const key = `${uid}\u0000${transaction.type}\u0000${transaction.referenceId}`;
      if (walletTransactionsByReference.has(key)) addIssue('DUPLICATE_WALLET_TRANSACTION_REFERENCE', 'blocker');
      else walletTransactionsByReference.set(key, transaction);
    }
  });

  counts.firestore.store_purchases = await scan('firestore_store_purchases', async row => {
    const uid = String(row.walletUid || '');
    const itemId = sourceId(row);
    const data = sourceData(row);
    if (!walletBalances.has(uid)) addIssue('ORPHAN_STORE_PURCHASE_WALLET', 'blocker');
    if (!validDocumentId(itemId)) addIssue('INVALID_STORE_PURCHASE_ID', 'blocker');
    if (data.itemId != null && data.itemId !== itemId) addIssue('STORE_PURCHASE_ITEM_ID_MISMATCH', 'blocker');
    if (data.title != null && typeof data.title !== 'string') addIssue('STORE_PURCHASE_TITLE_INVALID', 'blocker');
    if (!Number.isSafeInteger(data.cost) || data.cost < 0 || data.cost > 1_000_000) addIssue('STORE_PURCHASE_COST_INVALID', 'blocker');
    const pair = `${uid}\u0000${itemId}`;
    if (storePurchasePairs.has(pair)) addIssue('DUPLICATE_STORE_PURCHASE', 'blocker');
    else storePurchasePairs.add(pair);
    if (itemId && !catalogIds.get('store_items').has(itemId)) addIssue('STORE_PURCHASE_ITEM_NOT_IN_CATALOG', 'warning');
    const transactionKey = `${uid}\u0000store_purchase\u0000${itemId}`;
    const transaction = walletTransactionsByReference.get(transactionKey);
    if (!transaction) addIssue('STORE_PURCHASE_WITHOUT_LEDGER_ENTRY', 'blocker');
    else if (transaction.amount !== -data.cost) addIssue('STORE_PURCHASE_LEDGER_AMOUNT_MISMATCH', 'blocker');
    storePurchaseByReference.set(transactionKey, pair);
    requireTimestamp(data, 'purchasedAt');
  });

  counts.firestore.admin_logs = await scan('firestore_admin_logs', async row => {
    const id = sourceId(row);
    if (!safeUnique(adminLogIds, id, addIssue, 'DUPLICATE_ADMIN_LOG_ID')) return;
    const data = sourceData(row);
    if (data.actorUid) addUserReference(data.actorUid, userReferences, addIssue);
    requireTimestamp(data, 'createdAt');
  });

  counts.firestore.group_messages = await scan('firestore_group_messages', async row => {
    const groupId = String(row.groupId || '');
    const id = sourceId(row);
    if (!groupIds.has(groupId)) addIssue('ORPHAN_GROUP_MESSAGE', 'blocker');
    if (!safeUnique(groupMessageIds, id, addIssue, 'DUPLICATE_GROUP_MESSAGE_ID')) return;
    const pair = `${groupId}\u0000${id}`;
    if (groupMessageIdsPerGroup.has(pair)) addIssue('DUPLICATE_GROUP_MESSAGE_IN_GROUP', 'blocker');
    else groupMessageIdsPerGroup.add(pair);
    if (groupId) groupMessageGroups.add(groupId);
    const data = sourceData(row);
    if (data.senderUid) {
      addUserReference(data.senderUid, userReferences, addIssue);
      groupMessageSenderUids.set(id, String(data.senderUid));
    }
    if (data.body != null && typeof data.body !== 'string') addIssue('CHAT_MESSAGE_BODY_INVALID', 'blocker');
    if (data.messageType != null && !MESSAGE_TYPES.has(String(data.messageType))) addIssue('CHAT_MESSAGE_TYPE_INVALID', 'blocker');
    requireTimestamp(data, 'createdAt');
  });

  counts.firestore.notifications = await scan('firestore_notifications', async row => {
    const id = sourceId(row);
    if (!safeUnique(notificationIds, id, addIssue, 'DUPLICATE_NOTIFICATION_ID')) return;
    const data = sourceData(row);
    const recipient = String(row.userUid || data.recipientUid || '');
    if (!recipient) addIssue('NOTIFICATION_RECIPIENT_MISSING', 'blocker');
    else addUserReference(recipient, userReferences, addIssue);
    if (data.actorUid) addUserReference(data.actorUid, userReferences, addIssue);
    for (const field of ['title', 'body']) {
      if (data[field] != null && typeof data[field] !== 'string') addIssue('NOTIFICATION_TEXT_FIELD_INVALID', 'blocker');
    }
    requireTimestamp(data, 'createdAt');
  });

  counts.firestore.devices = await scan('firestore_devices', async row => {
    const uid = String(row.userUid || sourceData(row).uid || '');
    if (!uid) addIssue('DEVICE_OWNER_MISSING', 'blocker');
    else addUserReference(uid, userReferences, addIssue);
    const id = sourceId(row);
    if (id && !validDocumentId(id)) addIssue('INVALID_DEVICE_ID', 'blocker');
    if (id) {
      const pair = JSON.stringify([uid, id]);
      if (deviceIds.has(pair)) addIssue('DUPLICATE_DEVICE_ID', 'blocker');
      else deviceIds.add(pair);
    }
    if (Object.hasOwn(row, 'token') || Object.hasOwn(sourceData(row), 'token')) {
      deviceRecordsWithToken += 1;
      addIssue('RAW_FCM_TOKEN_IN_NORMALIZED_EXPORT', 'blocker');
    } else if (sourceData(row).tokenPresent === true) deviceRecordsWithToken += 1;
    else if (sourceData(row).tokenPresent == null) {
      deviceTokenPresenceUnknown += 1;
      addIssue('FCM_TOKEN_PRESENCE_UNKNOWN', 'warning');
    }
    if (sourceData(row).tokenPresent != null && typeof sourceData(row).tokenPresent !== 'boolean') addIssue('FCM_TOKEN_PRESENCE_INVALID', 'blocker');
  });

  const firestoreCountsComplete = [...FIRESTORE_COLLECTIONS].every(name => counts.firestore[name] >= 0);
  const catalogCountsComplete = CATALOG_COLLECTIONS.every(name => counts.firestore.catalogItems[name] >= 0);
  addIf(!firestoreCountsComplete || !catalogCountsComplete, 'SOURCE_COLLECTION_COUNTS_INCOMPLETE', 'blocker');

  counts.storageObjects = await scan('storage_objects', async row => {
    const sourcePath = String(row.sourcePath || '');
    const targetPath = String(row.targetPath || '');
    const mediaId = String(row.mediaId || '');
    const ownerUid = String(row.ownerUid || '');
    const contentType = String(row.contentType || '').split(';', 1)[0].trim().toLowerCase();
    const size = row.sizeBytes;
    const purpose = String(row.purpose || '');
    if (!sourcePath || sourcePath.startsWith('/') || sourcePath.includes('\\')
      || sourcePath.split('/').some(part => part === '.' || part === '..' || part === '')
      || /%(?:2f|5c)/iu.test(sourcePath)) addIssue('STORAGE_SOURCE_PATH_INVALID', 'blocker');
    if (!targetPath || targetPath.startsWith('/') || targetPath.includes('\\')
      || targetPath.split('/').some(part => part === '.' || part === '..' || part === '')
      || /%(?:2f|5c)/iu.test(targetPath)) addIssue('STORAGE_TARGET_PATH_INVALID', 'blocker');
    if (sourcePath && mediaBySourcePath.has(sourcePath)) addIssue('DUPLICATE_STORAGE_SOURCE_PATH', 'blocker');
    if (sourcePath) mediaBySourcePath.set(sourcePath, { mediaId, targetPath, ownerUid, purpose });
    if (targetPath && targetMediaPaths.has(targetPath)) addIssue('DUPLICATE_STORAGE_TARGET_PATH', 'blocker');
    if (targetPath) targetMediaPaths.add(targetPath);
    if (!UUID_PATTERN.test(mediaId)) addIssue('STORAGE_MEDIA_ID_INVALID', 'blocker');
    else if (mediaIds.has(mediaId)) addIssue('DUPLICATE_STORAGE_MEDIA_ID', 'blocker');
    else mediaIds.add(mediaId);
    if (!validDocumentId(ownerUid, 128)) addIssue('STORAGE_OWNER_UID_MISSING_OR_INVALID', 'blocker');
    else addUserReference(ownerUid, userReferences, addIssue, 'STORAGE_OWNER_UID_INVALID');
    if (!ALLOWED_MIME_TYPES.has(contentType)) addIssue('STORAGE_CONTENT_TYPE_UNSUPPORTED', 'blocker');
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_BUCKET_BYTES) addIssue('STORAGE_OBJECT_SIZE_INVALID', 'blocker');
    const mediaKind = MIME_KIND.get(contentType);
    const purposeAllowed = new Set(['profile-avatar', 'profile-cover', 'post-media', 'chat-media', 'admin-asset', 'group-image']);
    if (!purposeAllowed.has(purpose)) addIssue('STORAGE_PURPOSE_INVALID', 'blocker');
    if (['profile-avatar', 'profile-cover', 'admin-asset', 'group-image'].includes(purpose) && mediaKind !== 'image') addIssue('STORAGE_PURPOSE_MIME_MISMATCH', 'blocker');
    if (purpose === 'post-media' && mediaKind === 'file') addIssue('STORAGE_PURPOSE_MIME_MISMATCH', 'blocker');
    if (mediaKind === 'image' && size > MAX_IMAGE_BYTES) addIssue('STORAGE_IMAGE_SIZE_EXCEEDS_UPLOAD_LIMIT', 'blocker');
    if (mediaKind === 'file' && purpose !== 'chat-media') addIssue('STORAGE_FILE_PURPOSE_UNSUPPORTED', 'blocker');
    if (mediaKind === 'file' && size > 25 * 1024 * 1024) addIssue('STORAGE_FILE_SIZE_EXCEEDS_CHAT_LIMIT', 'blocker');
    const declaredHash = String(row.sha256 || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/u.test(declaredHash)) addIssue('STORAGE_SHA256_MISSING_OR_INVALID', 'blocker');
    const createdAt = timestampMillis(row.createdAt);
    if (createdAt === null) addIssue('STORAGE_CREATED_AT_MISSING_OR_INVALID', 'blocker');
    if (!row.localFile) {
      addIssue('STORAGE_BYTES_NOT_INCLUDED', 'blocker');
      return;
    }
    const localPath = await resolveInputPath(root, row.localFile);
    if (!localPath) { addIssue('STORAGE_LOCAL_FILE_INVALID', 'blocker'); return; }
    try {
      const actual = await fileSha256(localPath);
      counts.storageBytes += actual.bytes;
      if (actual.bytes !== size || actual.sha256 !== declaredHash) addIssue('STORAGE_BYTES_OR_HASH_MISMATCH', 'blocker');
    } catch { addIssue('STORAGE_LOCAL_FILE_UNREADABLE', 'blocker'); }
  });

  counts.mediaReferences = await scan('media_references', async row => {
    const sourcePath = String(row.sourceObjectPath || '');
    const media = mediaBySourcePath.get(sourcePath);
    if (!media) addIssue('MEDIA_REFERENCE_SOURCE_OBJECT_MISSING', 'blocker');
    else mediaReferenceSourcePaths.add(sourcePath);
    const targetTable = String(row.targetTable || '');
    const targetField = String(row.targetField || '');
    const targetType = `${targetTable}:${targetField}`;
    const expectedPurpose = MEDIA_TARGET_FIELDS.get(targetType);
    if (!expectedPurpose) addIssue('MEDIA_REFERENCE_TARGET_FIELD_UNSUPPORTED', 'blocker');
    if (media && media.purpose !== expectedPurpose) addIssue('MEDIA_REFERENCE_PURPOSE_MISMATCH', 'blocker');
    const mediaId = String(row.mediaId || '');
    if (media && media.mediaId !== mediaId) addIssue('MEDIA_REFERENCE_ID_MISMATCH', 'blocker');
    const targetId = String(row.targetId || '');
    const targetCollection = String(row.targetCollection || '');
    if (!targetId) addIssue('MEDIA_REFERENCE_TARGET_ID_MISSING', 'blocker');
    const referenceKey = JSON.stringify([targetTable, targetCollection, targetId, targetField]);
    if (mediaReferencesSeen.has(referenceKey)) addIssue('DUPLICATE_MEDIA_REFERENCE_TARGET', 'blocker');
    else mediaReferencesSeen.add(referenceKey);
    if (targetTable === 'profiles' && !profileByUid.has(targetId) && !authByUid.has(targetId)) addIssue('MEDIA_REFERENCE_PROFILE_MISSING', 'blocker');
    if (targetTable === 'profiles' && media && media.ownerUid !== targetId) addIssue('PROFILE_MEDIA_OWNER_MISMATCH', 'blocker');
    if (targetTable === 'groups' && !groupIds.has(targetId)) addIssue('MEDIA_REFERENCE_GROUP_MISSING', 'blocker');
    if (targetTable === 'posts' && !postIds.has(targetId)) addIssue('MEDIA_REFERENCE_POST_MISSING', 'blocker');
    if (targetTable === 'posts' && media && postOwnerUids.get(targetId) !== media.ownerUid) addIssue('POST_MEDIA_OWNER_MISMATCH', 'blocker');
    if (targetTable === 'catalog_items' && !catalogIds.get(targetCollection)?.has(targetId)) {
      addIssue('MEDIA_REFERENCE_CATALOG_ITEM_MISSING', 'blocker');
    }
    if (targetTable === 'chat_messages' && !groupMessageIds.has(targetId)) addIssue('MEDIA_REFERENCE_CHAT_MESSAGE_MISSING', 'blocker');
    if (targetTable === 'chat_messages' && media
      && (!groupMessageSenderUids.has(targetId) || groupMessageSenderUids.get(targetId) !== media.ownerUid)) {
      addIssue('CHAT_MEDIA_OWNER_MISMATCH_OR_UNKNOWN', 'blocker');
    }
  });

  let storageObjectsWithoutReferences = 0;
  for (const sourcePath of mediaBySourcePath.keys()) {
    if (!mediaReferenceSourcePaths.has(sourcePath)) {
      storageObjectsWithoutReferences += 1;
      addIssue('STORAGE_OBJECT_WITHOUT_MEDIA_REFERENCE', 'warning');
    }
  }

  for (const uid of userReferences) {
    if (!authByUid.has(uid) && !profileByUid.has(uid)) addIssue('ORPHAN_USER_REFERENCE', 'blocker');
  }
  for (const [groupId, stored] of groupStoredMemberCounts) {
    if (stored !== null && stored !== (groupActualMemberCounts.get(groupId) || 0)) addIssue('GROUP_MEMBER_COUNT_MISMATCH', 'warning');
    const ownerUid = groupOwners.get(groupId);
    const ownerRoleCount = groupOwnerMemberCounts.get(groupId) || 0;
    if (ownerUid && (!groupMemberPairs.has(JSON.stringify([groupId, ownerUid])) || ownerRoleCount !== 1)) {
      addIssue('GROUP_OWNER_MEMBERSHIP_MISMATCH', 'blocker');
    }
    if (!ownerUid && ownerRoleCount !== 1) addIssue('GROUP_OWNER_ROLE_COUNT_NOT_ONE', 'blocker');
  }
  for (const [postId, stored] of postStats) {
    if (stored.storedLikes !== (likesPerPost.get(postId) || 0)) addIssue('POST_LIKE_COUNT_MISMATCH', 'warning');
    if (stored.storedComments !== (commentCounts.get(postId) || 0)) addIssue('POST_COMMENT_COUNT_MISMATCH', 'warning');
  }
  for (const [uid, rows] of walletTransactionsByWallet) {
    walletLedgerChecks += 1;
    const validRows = rows.filter(row => row.stamp !== null).sort((a, b) => a.stamp - b.stamp);
    const ambiguousOrder = validRows.some((row, index) => index > 0 && row.stamp === validRows[index - 1].stamp);
    if (ambiguousOrder) addIssue('WALLET_LEDGER_EQUAL_TIMESTAMP_ORDER_AMBIGUOUS', 'warning');
    else {
      if (validRows.length && validRows[0].before !== 0) addIssue('WALLET_LEDGER_NONZERO_OPENING_BALANCE', 'blocker');
      for (let index = 1; index < validRows.length; index += 1) {
        if (validRows[index - 1].after !== validRows[index].before) addIssue('WALLET_LEDGER_DISCONTINUITY', 'blocker');
      }
    }
    if (!ambiguousOrder && validRows.length && validRows.at(-1).after !== walletBalances.get(uid)) addIssue('WALLET_FINAL_BALANCE_MISMATCH', 'blocker');
    if (rows.some(row => row.stamp === null)) addIssue('WALLET_LEDGER_ORDER_INCOMPLETE', 'blocker');
    const initialGrant = rows.some(row => row.id === INITIAL_OWNER_GRANT_ID && row.type === 'grant');
    if (walletInitialGrantFlags.get(uid) === true && !initialGrant) addIssue('WALLET_INITIAL_GRANT_FLAG_WITHOUT_LEDGER_ENTRY', 'blocker');
    if (initialGrant && walletInitialGrantFlags.get(uid) !== true) addIssue('WALLET_INITIAL_GRANT_LEDGER_FLAG_MISMATCH', 'blocker');
  }
  for (const [uid, balance] of walletBalances) {
    if (Number.isSafeInteger(balance) && balance > 0 && !walletTransactionsByWallet.has(uid)) addIssue('WALLET_BALANCE_WITHOUT_LEDGER', 'blocker');
  }
  for (const [key, transaction] of walletTransactionsByReference) {
    if (transaction.type === 'store_purchase' && !storePurchaseByReference.has(key)) addIssue('STORE_PURCHASE_LEDGER_WITHOUT_PURCHASE', 'blocker');
  }
  const expectedInputCounts = manifest.expectedCounts;
  const expectedCounts = validateExpectedCounts(expectedInputCounts, counts, addIssue);
  const totalFirestoreDocuments = FIRESTORE_COLLECTIONS.reduce((sum, name) => sum + counts.firestore[name], 0)
    + CATALOG_COLLECTIONS.reduce((sum, name) => sum + counts.firestore.catalogItems[name], 0);
  if (counts.authUsers === 0 && totalFirestoreDocuments === 0 && counts.storageObjects === 0) addIssue('SOURCE_EXPORT_EMPTY', 'blocker');
  addIf(deviceRecordsWithToken > 0, 'FCM_TOKENS_EXCLUDED_FROM_SUPABASE_PUSH_SUBSCRIPTIONS', 'warning');
  addIf(counts.storageObjects > 0 && counts.mediaReferences === 0, 'STORAGE_MEDIA_REFERENCE_CROSSWALK_EMPTY', 'blocker');
  addIssue('MANUAL_FIELD_MAPPING_AND_TARGET_REVIEW_REQUIRED', 'warning');

  const plannedProfiles = new Set([...authByUid.keys(), ...profileByUid.keys()]).size;
  const groupChatMembers = [...groupActualMemberCounts].filter(([groupId]) => groupMessageGroups.has(groupId))
    .reduce((sum, [, members]) => sum + members, 0);
  const plannedSupabaseRows = {
    auth_users_candidate: counts.authUsers,
    profiles: plannedProfiles,
    system_settings: counts.firestore.system_settings,
    catalog_items: CATALOG_COLLECTIONS.reduce((sum, name) => sum + counts.firestore.catalogItems[name], 0),
    groups: counts.firestore.groups,
    group_members: counts.firestore.group_members,
    posts: counts.firestore.posts,
    comments: counts.firestore.comments,
    likes: counts.firestore.likes,
    follows: counts.firestore.follows,
    reports: counts.firestore.reports,
    wallets: counts.firestore.wallets,
    wallet_transactions: counts.firestore.wallet_transactions,
    store_purchases: counts.firestore.store_purchases,
    admin_logs: counts.firestore.admin_logs,
    user_preferences: profilePreferenceRows,
    chat_conversations: groupMessageGroups.size,
    chat_members: groupChatMembers,
    chat_messages: counts.firestore.group_messages,
    notifications: counts.firestore.notifications,
    media_objects: counts.storageObjects,
    storage_objects: counts.storageObjects,
    push_subscriptions: 0
  };
  const finalIssues = issues.toArray();
  const hasBlockers = issues.blockerCount() > 0;
  const report = {
    format: 'anmessa-firebase-supabase-dry-run-report-v1',
    mode: 'offline-read-only-dry-run',
    status: hasBlockers ? 'blocked' : 'review_required',
    source: {
      projectIdMatchesExpected: sourceProjectIdMatches,
      snapshotTimestampValid,
      coverage: {
        auth: coverage.auth === true,
        firestore: coverage.firestore === true,
        storage: coverage.storage === true,
        mediaReferences: coverage.mediaReferences === true
      }
    },
    expectedCounts,
    sourceCounts: {
      authUsers: counts.authUsers,
      firestore: counts.firestore,
      storageObjects: counts.storageObjects,
      storageBytes: counts.storageBytes,
      mediaReferences: counts.mediaReferences,
      allFirestoreDocuments: totalFirestoreDocuments
    },
    plannedSupabaseRows,
    accounts: {
      verifiedEmail: authVerified,
      unverifiedEmail: authUnverified,
      emailVerificationUnknown: authVerificationUnknown,
      disabled: authDisabled,
      disabledStateUnknown: authDisabledUnknown,
      googleProvider: googleUsers,
      passwordCredentials: passwordUsers,
      passwordHashMetadataPresent: passwordHashMetadata,
      passwordHashMetadataMissing,
      rawCredentialRowsInNormalizedExport: rawCredentialRows,
      authUsersWithoutFirestoreProfile: authUidWithoutProfile,
      firestoreProfilesWithoutAuthUser: profileUidWithoutAuth,
      emailMismatchesByUid: emailMismatchProfiles,
      disabledStateMismatches: disabledStatusMismatches,
      supabaseAuthUuidCrosswalkCreated: false,
      actualPasswordsTested: false,
      passwordCompatibility: passwordUsers ? 'unverified' : 'not-applicable'
    },
    ownership: {
      roleCounts,
      projectOwnerSettingPresent: Boolean(ownerSetting),
      projectOwnerMatchesVerifiedGoogle: Boolean(ownerSetting
        && ownerRoleUids.length === 1
        && ownerRoleUids[0] === ownerSetting
        && authByUid.get(ownerSetting)?.email === configuredOwnerEmail
        && authByUid.get(ownerSetting)?.verified
        && authByUid.get(ownerSetting)?.google
        && !authByUid.get(ownerSetting)?.disabled
        && authByUid.get(ownerSetting)?.customRole === 'owner'
        && authByUid.get(ownerSetting)?.projectOwnerClaim)
    },
    integrity: {
      uniqueAuthUids: authUidSet.size === counts.authUsers,
      uniqueFirestoreProfileUids: profileByUid.size === counts.firestore.users,
      profileUnknownFieldRows: profileUnknownFieldRows.size,
      profileRoleFieldRows: profileRoleFieldRows.size,
      roleAuditHistoryRows,
      requiredTimestampProblems: missingRequiredTimestampRows,
      walletLedgersChecked: walletLedgerChecks,
      walletAccountCount: walletBalances.size,
      walletTransactionCount: walletTransactionIds.size,
      mediaIdsCrosswalked: mediaIds.size,
      mediaReferencesCrosswalked: mediaReferencesSeen.size,
      storageObjectsWithoutReferences,
      fcmDeviceRecords: counts.firestore.devices,
      fcmRecordsWithToken: deviceRecordsWithToken,
      fcmTokenPresenceUnknown: deviceTokenPresenceUnknown,
      firebaseStorageUrlRows: firestoreStorageUrlRows,
      localStorageIncluded: false
    },
    issues: finalIssues,
    destinationCheck: 'not-performed-by-offline-tool',
    safeguards: {
      networkRequests: 0,
      databaseWrites: 0,
      sourceMutations: 0,
      rawValuesEmitted: false,
      importAllowed: false
    }
  };
  return report;
}

function parseArguments(argv) {
  const result = { manifest: '' };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') return { help: true };
    if (argument === '--manifest' && argv[index + 1]) {
      result.manifest = argv[++index];
      continue;
    }
    return { invalid: true };
  }
  return result;
}

async function main() {
  const arguments_ = parseArguments(process.argv.slice(2));
  if (arguments_.help) {
    console.log('Usage: npm run migration:dry-run -- --manifest <private-export/manifest.json>');
    console.log('Offline only: no Firebase/Supabase connections, SQL, import, or source mutation.');
    return;
  }
  if (arguments_.invalid) {
    console.log(JSON.stringify(blockedReport('CLI_ARGUMENT_INVALID', 'استخدم --manifest مع مسار manifest محلي فقط.'), null, 2));
    process.exitCode = 2;
    return;
  }
  try {
    const report = await runDryRun(arguments_.manifest);
    console.log(JSON.stringify(report, null, 2));
    if (report.status === 'blocked') process.exitCode = 2;
  } catch {
    console.log(JSON.stringify(blockedReport('DRY_RUN_INTERNAL_ERROR', 'تعذر إكمال الفحص المحلي؛ لم تُجر كتابة إلى المصدر أو Supabase.'), null, 2));
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

export { runDryRun };
