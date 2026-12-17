'use strict';

const crypto = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { setGlobalOptions } = require('firebase-functions/v2');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { ASSIGNABLE_ROLES, ROLES, isDesignatedOwnerIdentity, mergeRoleClaim, canAssignRole, canModerateContent, canViewProfileFollowData, shouldExposeFollowListMember } = require('./policy');
const {
  INITIAL_WALLET_GRANT,
  MAX_WALLET_BALANCE,
  OWNER_INITIAL_GRANT_TRANSACTION_ID,
  shouldApplyInitialWalletGrant,
  isValidWalletBalance
} = require('./wallet-policy');

initializeApp();
setGlobalOptions({ region: 'us-central1', maxInstances: 20 });

const db = getFirestore();
const auth = getAuth();
const OWNER_EMAIL = 'alwealialhse@gmail.com';
const PROFILE_STORAGE_BUCKET = 'animesta-60ab4.firebasestorage.app';
const ownerRef = db.doc('system_settings/project_owner');
const roleRef = uid => db.doc(`roles/${uid}`);
const profileRef = uid => db.doc(`users/${uid}`);
const CONTENT_FIELDS = Object.freeze({
  anime: ['title', 'description', 'summary', 'imageUrl', 'status', 'year', 'seasonId', 'genres', 'rating', 'airingStatus'],
  manga: ['title', 'description', 'summary', 'imageUrl', 'status', 'year', 'genres', 'rating', 'publicationStatus'],
  seasons: ['title', 'description', 'imageUrl', 'status', 'year', 'period', 'startDate', 'endDate'],
  news: ['title', 'content', 'summary', 'imageUrl', 'status', 'publishedAt', 'category'],
  events: ['title', 'description', 'imageUrl', 'status', 'startsAt', 'endsAt', 'location'],
  groups: ['title', 'description', 'imageUrl', 'status', 'privacy', 'staffOnly'],
  characters: ['title', 'description', 'summary', 'imageUrl', 'status', 'animeTitle', 'role', 'voiceActor'],
  companies: ['title', 'description', 'summary', 'imageUrl', 'status', 'country', 'website'],
  people: ['title', 'description', 'summary', 'imageUrl', 'status', 'handle', 'bio', 'category'],
  quotes: ['title', 'text', 'imageUrl', 'status', 'author', 'source', 'category'],
  promotions: ['title', 'description', 'imageUrl', 'status', 'targetUrl', 'startsAt', 'endsAt', 'position'],
  home_banners: ['title', 'description', 'imageUrl', 'status', 'targetUrl', 'position'],
  stories: ['title', 'description', 'imageUrl', 'status', 'authorName', 'targetUrl', 'endsAt'],
  staff: ['title', 'description', 'imageUrl', 'status', 'role', 'handle', 'contact'],
  support_faqs: ['title', 'answer', 'status', 'category', 'order'],
  store_items: ['title', 'description', 'imageUrl', 'status', 'cost', 'icon']
});
const VALID_CONTENT_COLLECTIONS = new Set(Object.keys(CONTENT_FIELDS));

function error(code, message) {
  throw new HttpsError(code, message);
}

function requireAuth(request) {
  const uid = request.auth?.uid;
  if (!uid) error('unauthenticated', 'تسجيل الدخول مطلوب.');
  return uid;
}

function validRole(value) {
  return ROLES.includes(value) ? value : null;
}

function cleanString(value, field, maxLength, required = false) {
  if (value == null && !required) return undefined;
  if (typeof value !== 'string') error('invalid-argument', `الحقل ${field} يجب أن يكون نصًا.`);
  const normalized = value.trim();
  if (required && !normalized) error('invalid-argument', `الحقل ${field} مطلوب.`);
  if (normalized.length > maxLength) error('invalid-argument', `الحقل ${field} أطول من المسموح.`);
  return normalized;
}

function isValidProfileCoverUrl(value, uid) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'firebasestorage.googleapis.com') return false;
    const objectMarker = `/b/${PROFILE_STORAGE_BUCKET}/o/`;
    const markerIndex = url.pathname.indexOf(objectMarker);
    if (markerIndex < 0) return false;
    const objectPath = decodeURIComponent(url.pathname.slice(markerIndex + objectMarker.length));
    const ownPrefix = `profiles/${uid}/`;
    if (!objectPath.startsWith(ownPrefix)) return false;
    const filename = objectPath.slice(ownPrefix.length);
    return /^cover-[A-Za-z0-9_-]{8,120}\.jpg$/i.test(filename)
      && url.searchParams.get('alt') === 'media'
      && Boolean(url.searchParams.get('token'));
  } catch { return false; }
}

async function getActor(request, allowedRoles) {
  const uid = requireAuth(request);
  const [ownerSnap, actorRoleSnap, account] = await Promise.all([ownerRef.get(), roleRef(uid).get(), auth.getUser(uid)]);
  if (account.disabled) error('permission-denied', 'تم تعطيل هذا الحساب.');
  const savedRole = validRole(actorRoleSnap.data()?.role);
  const configuredOwnerIdentity = isDesignatedOwnerIdentity(account, OWNER_EMAIL);
  const storedRole = ownerSnap.exists && ownerSnap.data().uid === uid && configuredOwnerIdentity
    ? 'owner'
    : savedRole && savedRole !== 'owner' ? savedRole : 'member';
  const tokenRole = validRole(request.auth.token?.role) || 'member';
  if (storedRole !== tokenRole) {
    error('failed-precondition', 'صلاحيتك تغيرت؛ حدّث جلسة الدخول وحاول مجددًا.');
  }
  if (!allowedRoles.includes(storedRole)) error('permission-denied', 'لا تملك صلاحية تنفيذ هذه العملية.');
  return { uid, role: storedRole };
}

function adminLogData(actor, action, resourceType, resourceId, extra = {}) {
  return {
    actorUid: actor.uid,
    actorRole: actor.role,
    action,
    resourceType,
    resourceId: String(resourceId || ''),
    details: extra,
    requestId: crypto.randomUUID(),
    createdAt: FieldValue.serverTimestamp()
  };
}

exports.ensureUserProfile = onCall(async request => {
  const uid = requireAuth(request);
  const account = await auth.getUser(uid);
  if (account.disabled) error('permission-denied', 'تم تعطيل هذا الحساب.');
  const userRef = profileRef(uid);
  const userRoleRef = roleRef(uid);

  let role = 'member';
  let visibility = 'public';
  let bio;
  let coverURL = '';
  await db.runTransaction(async transaction => {
    const [ownerSnap, roleSnap, profileSnap] = await Promise.all([
      transaction.get(ownerRef), transaction.get(userRoleRef), transaction.get(userRef)
    ]);
    const configuredOwnerIdentity = isDesignatedOwnerIdentity(account, OWNER_EMAIL);
    if (ownerSnap.exists && ownerSnap.data().uid === uid && configuredOwnerIdentity) {
      role = 'owner';
    } else {
      const savedRole = validRole(roleSnap.data()?.role);
      role = savedRole && savedRole !== 'owner' ? savedRole : 'member';
    }
    visibility = profileSnap.exists && ['public', 'private'].includes(profileSnap.data().visibility)
      ? profileSnap.data().visibility
      : 'public';
    bio = typeof profileSnap.data()?.bio === 'string' ? profileSnap.data().bio : undefined;
    coverURL = typeof profileSnap.data()?.coverURL === 'string' ? profileSnap.data().coverURL : '';
    const timestamp = FieldValue.serverTimestamp();
    transaction.set(userRoleRef, {
      uid,
      role,
      createdAt: roleSnap.exists ? roleSnap.data().createdAt || timestamp : timestamp,
      updatedAt: timestamp,
      updatedBy: roleSnap.exists ? roleSnap.data().updatedBy || 'system' : 'system'
    }, { merge: true });
    transaction.set(userRef, {
      uid,
      displayName: account.displayName || '',
      photoURL: account.photoURL || '',
      visibility: profileSnap.exists ? profileSnap.data().visibility || 'public' : 'public',
      createdAt: profileSnap.exists ? profileSnap.data().createdAt || timestamp : timestamp,
      updatedAt: timestamp
    }, { merge: true });
  });

  const latestAccount = await auth.getUser(uid);
  const roleClaims = mergeRoleClaim(latestAccount, role);
  if (latestAccount.customClaims?.role !== role || Boolean(latestAccount.customClaims?.projectOwner) !== Boolean(roleClaims.projectOwner)) {
    await auth.setCustomUserClaims(uid, roleClaims);
  }
  return { uid, role, visibility, coverURL, ...(bio === undefined ? {} : { bio }) };
});

exports.claimProjectOwner = onCall(async request => {
  const uid = requireAuth(request);
  const account = await auth.getUser(uid);
  if (account.disabled) error('permission-denied', 'تم تعطيل هذا الحساب.');
  const email = String(account.email || '').trim().toLowerCase();
  if (!isDesignatedOwnerIdentity(account, OWNER_EMAIL)) {
    error('permission-denied', 'يجب تسجيل الدخول بحساب Google موثق بالبريد المحدد للمالك.');
  }

  // The configured, verified Google identity is the sole project owner. A prior
  // bootstrap owner (from older builds) is demoted instead of blocking the
  // designated owner from recovering access.
  const existingOwners = await db.collection('roles').where('role', '==', 'owner').limit(20).get();
  if (existingOwners.size >= 20) error('failed-precondition', 'تعذر تثبيت المالك بسبب سجلات أدوار مالك كثيرة؛ راجع سجلات Firebase يدويًا.');
  const initialOwnerSnap = await ownerRef.get();
  const initialOwnerUid = initialOwnerSnap.data()?.uid || '';
  const ownerUids = new Set(existingOwners.docs.map(document => document.id));
  if (initialOwnerUid) ownerUids.add(initialOwnerUid);
  ownerUids.delete(uid);
  const previousOwnerUids = [...ownerUids];
  const userRoleRef = roleRef(uid);
  const previousRoleRefs = previousOwnerUids.map(roleRef);
  const logRef = db.collection('admin_logs').doc();

  await db.runTransaction(async transaction => {
    const refs = [ownerRef, userRoleRef, profileRef(uid), ...previousRoleRefs];
    const snapshots = await Promise.all(refs.map(reference => transaction.get(reference)));
    const ownerSnap = snapshots[0];
    const roleSnap = snapshots[1];
    const userSnap = snapshots[2];
    if ((ownerSnap.data()?.uid || '') !== initialOwnerUid) {
      error('aborted', 'تغير سجل مالك المشروع أثناء العملية؛ أعد المحاولة.');
    }
    const timestamp = FieldValue.serverTimestamp();
    transaction.set(ownerRef, {
      uid,
      email: OWNER_EMAIL,
      createdAt: ownerSnap.exists ? ownerSnap.data().createdAt || timestamp : timestamp,
      updatedAt: timestamp
    }, { merge: true });
    for (let index = 0; index < previousOwnerUids.length; index += 1) {
      const previousRole = snapshots[index + 3];
      if (previousRole.exists && previousRole.data()?.role !== 'owner') continue;
      transaction.set(previousRoleRefs[index], {
        uid: previousOwnerUids[index],
        role: 'member',
        createdAt: previousRole.exists ? previousRole.data().createdAt || timestamp : timestamp,
        updatedAt: timestamp,
        updatedBy: 'designated-owner-recovery'
      }, { merge: true });
    }
    transaction.set(userRoleRef, {
      uid,
      role: 'owner',
      createdAt: roleSnap.exists ? roleSnap.data().createdAt || timestamp : timestamp,
      updatedAt: timestamp,
      updatedBy: 'designated-owner'
    }, { merge: true });
    transaction.set(profileRef(uid), {
      uid,
      displayName: account.displayName || '',
      photoURL: account.photoURL || '',
      visibility: userSnap.exists ? userSnap.data().visibility || 'public' : 'public',
      createdAt: userSnap.exists ? userSnap.data().createdAt || timestamp : timestamp,
      updatedAt: timestamp
    }, { merge: true });
    transaction.create(logRef, {
      actorUid: uid,
      actorRole: 'owner',
      action: previousOwnerUids.length ? 'owner.designated-recovery' : 'owner.bootstrap',
      resourceType: 'system_settings',
      resourceId: 'project_owner',
      details: { method: 'verified-google-account', email: OWNER_EMAIL, demotedOwnerUids: previousOwnerUids },
      requestId: crypto.randomUUID(),
      createdAt: timestamp
    });
  });

  for (const previousUid of previousOwnerUids) {
    const previousAccount = await auth.getUser(previousUid).catch(() => null);
    if (!previousAccount) continue;
    const previousClaims = mergeRoleClaim(previousAccount, 'member');
    if (previousAccount.customClaims?.role !== 'member'
      || Boolean(previousAccount.customClaims?.projectOwner) !== Boolean(previousClaims.projectOwner)) {
      await auth.setCustomUserClaims(previousUid, previousClaims);
    }
  }
  const latestAccount = await auth.getUser(uid);
  await auth.setCustomUserClaims(uid, mergeRoleClaim(latestAccount, 'owner'));
  return { uid, role: 'owner', claimsUpdated: true, previousOwnersDemoted: previousOwnerUids.length };
});

exports.setUserRole = onCall(async request => {
  const actor = await getActor(request, ['owner', 'admin']);
  const targetUid = cleanString(request.data?.uid, 'uid', 128, true);
  const nextRole = request.data?.role;
  if (!ASSIGNABLE_ROLES.includes(nextRole)) error('invalid-argument', 'لا يمكن إنشاء مالك عبر إدارة الرتب.');
  if (targetUid === actor.uid && nextRole !== actor.role) {
    error('permission-denied', 'لا يمكنك تغيير رتبتك بنفسك.');
  }
  const targetAccount = await auth.getUser(targetUid).catch(() => null);
  if (!targetAccount) error('not-found', 'لم يتم العثور على حساب المستخدم.');
  if (String(targetAccount.email || '').trim().toLowerCase() === OWNER_EMAIL) {
    error('permission-denied', 'رتبة المالك المحدد ثابتة ولا تُعدّل من إدارة الرتب.');
  }
  const targetRoleRef = roleRef(targetUid);
  const logRef = db.collection('admin_logs').doc();
  let previousRole = 'member';

  await db.runTransaction(async transaction => {
    const [ownerSnap, actorRoleSnap, targetRoleSnap] = await Promise.all([
      transaction.get(ownerRef), transaction.get(roleRef(actor.uid)), transaction.get(targetRoleRef)
    ]);
    const currentActorRole = ownerSnap.exists && ownerSnap.data().uid === actor.uid
      ? 'owner'
      : validRole(actorRoleSnap.data()?.role) || 'member';
    if (currentActorRole !== actor.role) error('permission-denied', 'لم تعد تملك صلاحية تعديل الرتب.');
    const targetIsOwner = ownerSnap.exists && ownerSnap.data().uid === targetUid;
    previousRole = targetIsOwner ? 'owner' : validRole(targetRoleSnap.data()?.role) || 'member';
    if (targetIsOwner || !canAssignRole(actor.role, previousRole, nextRole)) {
      error('permission-denied', 'لا تسمح الصلاحيات بتغيير رتبة هذا المستخدم.');
    }
    const timestamp = FieldValue.serverTimestamp();
    transaction.set(targetRoleRef, {
      uid: targetUid,
      role: nextRole,
      createdAt: targetRoleSnap.exists ? targetRoleSnap.data().createdAt || timestamp : timestamp,
      updatedAt: timestamp,
      updatedBy: actor.uid
    }, { merge: true });
    transaction.create(logRef, adminLogData(actor, 'user.role.change', 'roles', targetUid, { from: previousRole, to: nextRole }));
  });

  await auth.setCustomUserClaims(targetUid, mergeRoleClaim(targetAccount, nextRole));
  return { uid: targetUid, role: nextRole, previousRole };
});

exports.transferProjectOwner = onCall(async request => {
  const actor = await getActor(request, ['owner']);
  const nextOwnerUid = cleanString(request.data?.uid, 'uid', 128, true);
  if (nextOwnerUid === actor.uid) error('invalid-argument', 'هذا الحساب هو المالك بالفعل.');
  const nextOwner = await auth.getUser(nextOwnerUid).catch(() => null);
  if (!nextOwner) error('not-found', 'لم يتم العثور على الحساب الجديد.');
  if (nextOwner.disabled) error('failed-precondition', 'لا يمكن نقل الملكية إلى حساب معطّل.');
  if (String(nextOwner.email || '').trim().toLowerCase() !== OWNER_EMAIL) {
    error('permission-denied', `تبقى ملكية المشروع مرتبطة بالحساب المحدد ${OWNER_EMAIL}.`);
  }
  if (!nextOwner.emailVerified || !nextOwner.providerData.some(provider => provider.providerId === 'google.com')) {
    error('failed-precondition', 'يجب أن يكون الحساب الجديد نشطًا وموثقًا عبر Google.');
  }
  const nextRoleRef = roleRef(nextOwnerUid);
  const logRef = db.collection('admin_logs').doc();
  let previousRole = 'member';

  await db.runTransaction(async transaction => {
    const [ownerSnap, oldRoleSnap, nextRoleSnap] = await Promise.all([
      transaction.get(ownerRef), transaction.get(roleRef(actor.uid)), transaction.get(nextRoleRef)
    ]);
    if (!ownerSnap.exists || ownerSnap.data().uid !== actor.uid || oldRoleSnap.data()?.role !== 'owner') {
      error('permission-denied', 'لم تعد تملك ملكية المشروع.');
    }
    if (nextRoleSnap.data()?.role === 'owner') error('failed-precondition', 'يوجد سجل مالك آخر؛ أوقف العملية وراجِع سجلات الأدوار.');
    previousRole = validRole(nextRoleSnap.data()?.role) || 'member';
    const timestamp = FieldValue.serverTimestamp();
    transaction.set(ownerRef, { uid: nextOwnerUid, email: nextOwner.email || '', updatedAt: timestamp }, { merge: true });
    transaction.set(roleRef(actor.uid), { uid: actor.uid, role: 'admin', updatedAt: timestamp, updatedBy: actor.uid }, { merge: true });
    transaction.set(nextRoleRef, {
      uid: nextOwnerUid,
      role: 'owner',
      createdAt: nextRoleSnap.exists ? nextRoleSnap.data().createdAt || timestamp : timestamp,
      updatedAt: timestamp,
      updatedBy: actor.uid
    }, { merge: true });
    transaction.create(logRef, adminLogData(actor, 'owner.transfer', 'system_settings', 'project_owner', { targetUid: nextOwnerUid, previousTargetRole: previousRole }));
  });

  const oldOwner = await auth.getUser(actor.uid);
  await auth.setCustomUserClaims(nextOwnerUid, mergeRoleClaim(nextOwner, 'owner'));
  await auth.setCustomUserClaims(actor.uid, mergeRoleClaim(oldOwner, 'admin'));
  return { previousOwnerUid: actor.uid, ownerUid: nextOwnerUid };
});

exports.setUserDisabled = onCall(async request => {
  const actor = await getActor(request, ['owner', 'admin']);
  const targetUid = cleanString(request.data?.uid, 'uid', 128, true);
  const disabled = request.data?.disabled;
  if (typeof disabled !== 'boolean') error('invalid-argument', 'حدد حالة الحساب المطلوبة.');
  if (targetUid === actor.uid) error('permission-denied', 'لا يمكنك تعطيل حسابك بنفسك.');
  const [ownerSnap, targetRoleSnap, targetAccount] = await Promise.all([
    ownerRef.get(), roleRef(targetUid).get(), auth.getUser(targetUid).catch(() => null)
  ]);
  if (!targetAccount) error('not-found', 'لم يتم العثور على حساب المستخدم.');
  if (String(targetAccount.email || '').trim().toLowerCase() === OWNER_EMAIL) {
    error('permission-denied', 'لا يمكن تعطيل حساب المالك المحدد.');
  }
  const targetRole = ownerSnap.exists && ownerSnap.data().uid === targetUid ? 'owner' : validRole(targetRoleSnap.data()?.role) || 'member';
  if (targetRole === 'owner' || (actor.role === 'admin' && ['admin', 'owner'].includes(targetRole))) {
    error('permission-denied', 'لا تسمح صلاحياتك بتعطيل هذا الحساب.');
  }
  await auth.updateUser(targetUid, { disabled });
  await profileRef(targetUid).set({
    uid: targetUid,
    disabled,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  if (disabled) {
    const devices = await db.collectionGroup('devices').where('uid', '==', targetUid).limit(500).get();
    if (devices.size) {
      const batch = db.batch();
      devices.docs.forEach(document => batch.set(document.ref, { enabled: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true }));
      await batch.commit();
    }
  }
  await db.collection('admin_logs').add(adminLogData(actor, disabled ? 'user.disable' : 'user.enable', 'users', targetUid));
  return { uid: targetUid, disabled };
});

const MEMBER_ROLES = ['member', 'moderator', 'admin', 'owner'];
const GROUP_CREATION_COST = 20;

function walletBalanceFromSnapshot(snapshot) {
  const storedBalance = snapshot.exists ? snapshot.data()?.balance : 0;
  const balance = storedBalance === undefined ? 0 : storedBalance;
  if (!isValidWalletBalance(balance, MAX_WALLET_BALANCE)) error('failed-precondition', 'بيانات رصيد المحفظة غير صالحة؛ تواصل مع الدعم.');
  return balance;
}

function walletBalanceAfter(walletSnapshot, balance, timestamp, extra = {}) {
  return {
    balance,
    schemaVersion: 1,
    createdAt: walletSnapshot.exists ? walletSnapshot.data()?.createdAt || timestamp : timestamp,
    updatedAt: timestamp,
    ...extra
  };
}

function groupSummary(groupId, data) {
  return {
    id: groupId,
    title: String(data.title || ''),
    description: String(data.description || ''),
    status: data.status || 'published',
    privacy: data.privacy || 'public',
    staffOnly: data.staffOnly === true,
    memberCount: Number(data.memberCount) || 1,
    count: Number(data.memberCount) || 1,
    ownerUid: String(data.ownerUid || data.createdByUid || ''),
    createdByUid: String(data.createdByUid || '')
  };
}

exports.getWallet = onCall(async request => {
  const uid = requireAuth(request);
  const account = await auth.getUser(uid);
  if (account.disabled) error('permission-denied', 'تم تعطيل هذا الحساب.');

  const walletRef = db.collection('wallets').doc(uid);
  const grantRef = walletRef.collection('transactions').doc(OWNER_INITIAL_GRANT_TRANSACTION_ID);
  const walletResult = await db.runTransaction(async transaction => {
    const [walletSnapshot, grantSnapshot] = await Promise.all([
      transaction.get(walletRef), transaction.get(grantRef)
    ]);
    const currentBalance = walletBalanceFromSnapshot(walletSnapshot);
    const grantApplied = shouldApplyInitialWalletGrant(
      account,
      request.auth.token,
      walletSnapshot.data(),
      grantSnapshot.exists,
      OWNER_EMAIL
    );
    const nextBalance = currentBalance + (grantApplied ? INITIAL_WALLET_GRANT : 0);
    if (!isValidWalletBalance(nextBalance, MAX_WALLET_BALANCE)) error('failed-precondition', 'تعذر إضافة الرصيد بسبب تجاوز الحد المسموح.');

    const timestamp = FieldValue.serverTimestamp();
    const needsInitialization = !walletSnapshot.exists || walletSnapshot.data()?.balance === undefined;
    if (needsInitialization || grantApplied) {
      transaction.set(walletRef, walletBalanceAfter(walletSnapshot, nextBalance, timestamp, grantApplied
        ? { initialGrantApplied: true, initialGrantAppliedAt: timestamp }
        : {}), { merge: true });
    }
    if (grantApplied) {
      transaction.create(grantRef, {
        type: 'grant',
        amount: INITIAL_WALLET_GRANT,
        balanceBefore: currentBalance,
        balanceAfter: nextBalance,
        reason: 'designated-owner-initial-credit',
        createdBy: 'system',
        createdAt: timestamp
      });
    }
    return { balance: nextBalance, granted: grantApplied };
  });

  const purchaseSnapshot = await walletRef.collection('purchases').limit(500).get();
  return {
    ...walletResult,
    purchasedItemIds: purchaseSnapshot.docs.map(document => document.id)
  };
});

exports.purchaseStoreItem = onCall(async request => {
  const actor = await getActor(request, MEMBER_ROLES);
  const itemId = cleanString(request.data?.itemId, 'itemId', 150, true);
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(itemId)) error('invalid-argument', 'معرّف العنصر غير صالح.');

  const walletRef = db.collection('wallets').doc(actor.uid);
  const itemRef = db.collection('store_items').doc(itemId);
  const purchaseRef = walletRef.collection('purchases').doc(itemId);
  const transactionRef = walletRef.collection('transactions').doc(`store-item-${itemId}`);
  return db.runTransaction(async transaction => {
    const [walletSnapshot, itemSnapshot, purchaseSnapshot] = await Promise.all([
      transaction.get(walletRef), transaction.get(itemRef), transaction.get(purchaseRef)
    ]);
    if (!itemSnapshot.exists || itemSnapshot.data()?.status !== 'published') error('not-found', 'عنصر المتجر غير متاح.');
    const item = itemSnapshot.data();
    const cost = item.cost;
    if (!Number.isSafeInteger(cost) || cost < 0 || cost > 1_000_000) error('failed-precondition', 'سعر عنصر المتجر غير صالح.');
    const balance = walletBalanceFromSnapshot(walletSnapshot);
    if (purchaseSnapshot.exists) return { balance, itemId, cost, alreadyOwned: true };
    if (balance < cost) error('failed-precondition', 'رصيدك لا يكفي لشراء هذا العنصر.');

    const nextBalance = balance - cost;
    const timestamp = FieldValue.serverTimestamp();
    transaction.set(walletRef, walletBalanceAfter(walletSnapshot, nextBalance, timestamp), { merge: true });
    transaction.create(purchaseRef, {
      itemId,
      title: String(item.title || '').slice(0, 500),
      cost,
      purchasedAt: timestamp
    });
    transaction.create(transactionRef, {
      type: 'store_purchase',
      amount: -cost,
      balanceBefore: balance,
      balanceAfter: nextBalance,
      referenceId: itemId,
      createdAt: timestamp
    });
    return { balance: nextBalance, itemId, cost, alreadyOwned: false };
  });
});

exports.createPaidGroup = onCall(async request => {
  const actor = await getActor(request, MEMBER_ROLES);
  const input = request.data || {};
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !['name', 'description', 'requestId'].includes(key))) {
    error('invalid-argument', 'بيانات إنشاء المجموعة غير صالحة.');
  }
  const name = cleanString(input.name, 'name', 50, true);
  const description = cleanString(input.description ?? '', 'description', 1000) || '';
  const requestId = cleanString(input.requestId, 'requestId', 36, true);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    error('invalid-argument', 'معرّف طلب إنشاء المجموعة غير صالح.');
  }

  const walletRef = db.collection('wallets').doc(actor.uid);
  const groupId = crypto.createHash('sha256').update(`${actor.uid}:${requestId}`).digest('hex');
  const groupRef = db.collection('groups').doc(groupId);
  const transactionRef = walletRef.collection('transactions').doc(`group-create-${requestId}`);
  const memberRef = groupRef.collection('members').doc(actor.uid);

  return db.runTransaction(async transaction => {
    const [walletSnapshot, groupSnapshot, ledgerSnapshot] = await Promise.all([
      transaction.get(walletRef), transaction.get(groupRef), transaction.get(transactionRef)
    ]);
    if (groupSnapshot.exists) {
      const existingGroup = groupSnapshot.data();
      if (existingGroup.createdByUid !== actor.uid || existingGroup.creationRequestId !== requestId || !ledgerSnapshot.exists) {
        error('already-exists', 'تعذر استخدام معرّف طلب إنشاء المجموعة مرة أخرى.');
      }
      return {
        balance: walletBalanceFromSnapshot(walletSnapshot),
        group: groupSummary(groupId, existingGroup),
        alreadyCreated: true
      };
    }
    if (ledgerSnapshot.exists) error('failed-precondition', 'تعذر التحقق من سجل خصم تكلفة المجموعة.');

    const balance = walletBalanceFromSnapshot(walletSnapshot);
    if (balance < GROUP_CREATION_COST) error('failed-precondition', 'تحتاج إلى 20 عملة لإنشاء مجموعة.');
    const nextBalance = balance - GROUP_CREATION_COST;
    const timestamp = FieldValue.serverTimestamp();
    const group = {
      title: name,
      description,
      status: 'published',
      privacy: 'public',
      staffOnly: false,
      memberCount: 1,
      ownerUid: actor.uid,
      createdByUid: actor.uid,
      creationRequestId: requestId,
      createdAt: timestamp,
      updatedAt: timestamp
    };

    transaction.set(groupRef, group);
    transaction.create(memberRef, { uid: actor.uid, role: 'owner', joinedAt: timestamp });
    transaction.set(walletRef, walletBalanceAfter(walletSnapshot, nextBalance, timestamp), { merge: true });
    transaction.create(transactionRef, {
      type: 'group_creation',
      amount: -GROUP_CREATION_COST,
      balanceBefore: balance,
      balanceAfter: nextBalance,
      referenceId: groupId,
      createdAt: timestamp
    });

    return {
      balance: nextBalance,
      group: groupSummary(groupId, group),
      alreadyCreated: false
    };
  });
});

exports.updateUserProfile = onCall(async request => {
  const uid = await getActor(request, MEMBER_ROLES).then(actor => actor.uid);
  const displayName = cleanString(request.data?.displayName, 'displayName', 60, true);
  const bio = cleanString(request.data?.bio || '', 'bio', 180) || '';
  const visibility = request.data?.visibility;
  const coverURL = cleanString(request.data?.coverURL, 'coverURL', 2048);
  if (visibility !== undefined && !['public', 'private'].includes(visibility)) error('invalid-argument', 'خصوصية الملف الشخصي غير صالحة.');
  if (coverURL && !isValidProfileCoverUrl(coverURL, uid)) error('invalid-argument', 'رابط غلاف الملف الشخصي غير صالح.');
  const account = await auth.getUser(uid);
  const updatedAccount = displayName !== account.displayName ? await auth.updateUser(uid, { displayName }) : account;
  await profileRef(uid).set({
    uid,
    displayName,
    photoURL: updatedAccount.photoURL || '',
    bio,
    ...(coverURL === undefined ? {} : { coverURL }),
    ...(visibility === undefined ? {} : { visibility }),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return { uid, displayName, bio, ...(coverURL === undefined ? {} : { coverURL }), ...(visibility === undefined ? {} : { visibility }) };
});

async function sanitizePostReferences(text, mentionInput, linkInput) {
  const mentionUids = mentionInput ?? [];
  if (!Array.isArray(mentionUids) || mentionUids.length > 10) error('invalid-argument', 'يمكن ذكر ما يصل إلى 10 أشخاص في المنشور.');
  const uniqueMentionUids = [...new Set(mentionUids.map(uid => {
    const normalized = cleanString(uid, 'mentions', 128, true);
    if (normalized.includes('/')) error('invalid-argument', 'معرّف الشخص المذكور غير صالح.');
    return normalized;
  }))];
  const mentionSnapshots = uniqueMentionUids.length
    ? await db.getAll(...uniqueMentionUids.map(profileRef))
    : [];
  const mentions = mentionSnapshots.map((snapshot, index) => {
    if (!snapshot.exists || snapshot.data()?.visibility === 'private') error('permission-denied', 'لا يمكن ذكر ملف شخصي غير متاح للعامة.');
    const name = String(snapshot.data()?.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'عضو انميسا';
    if (!text.includes(`@${name}`)) error('invalid-argument', 'يجب أن يظهر اسم كل شخص مذكور في نص المنشور.');
    return { uid: uniqueMentionUids[index], name };
  });

  const rawLinks = linkInput ?? [];
  if (!Array.isArray(rawLinks) || rawLinks.length > 5) error('invalid-argument', 'يمكن إضافة ما يصل إلى 5 روابط داخلية للمنشور.');
  const links = rawLinks.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) error('invalid-argument', 'أحد روابط المنشور غير صالح.');
    const type = item.type;
    if (!['profile', 'post', 'group'].includes(type)) error('invalid-argument', 'نوع الرابط الداخلي غير مدعوم.');
    const id = cleanString(item.id, 'linkId', 150, true);
    if (id.includes('/')) error('invalid-argument', 'معرّف الرابط الداخلي غير صالح.');
    return { type, id };
  });
  const linkKeys = new Set();
  for (const link of links) {
    const key = `${link.type}:${link.id}`;
    if (linkKeys.has(key)) error('invalid-argument', 'لا يمكن تكرار الرابط نفسه في المنشور.');
    linkKeys.add(key);
  }
  const linkRefs = links.map(link => link.type === 'profile'
    ? profileRef(link.id)
    : db.collection(link.type === 'post' ? 'posts' : 'groups').doc(link.id));
  const linkSnapshots = linkRefs.length ? await db.getAll(...linkRefs) : [];
  const normalizedLinks = links.map((link, index) => {
    const snapshot = linkSnapshots[index];
    if (!snapshot.exists) error('not-found', 'لم يتم العثور على أحد الروابط المضافة.');
    const data = snapshot.data();
    if (link.type === 'profile') {
      if (data.visibility === 'private') error('permission-denied', 'لا يمكن مشاركة رابط ملف شخصي خاص.');
      return {
        type: link.type,
        id: link.id,
        title: String(data.displayName || 'عضو انميسا').slice(0, 100),
        subtitle: 'ملف شخصي',
        imageUrl: String(data.photoURL || '').slice(0, 2048)
      };
    }
    if (link.type === 'post') {
      if (data.status !== 'published' || data.visibility !== 'public') error('permission-denied', 'لا يمكن مشاركة رابط منشور غير عام.');
      return {
        type: link.type,
        id: link.id,
        title: String(data.text || 'منشور').trim().replace(/\s+/g, ' ').slice(0, 120) || 'منشور',
        subtitle: 'منشور عام',
        imageUrl: ''
      };
    }
    if (data.status !== 'published' || data.privacy !== 'public') error('permission-denied', 'لا يمكن مشاركة رابط مجموعة خاصة أو غير منشورة.');
    return {
      type: link.type,
      id: link.id,
      title: String(data.title || data.name || 'مجموعة').slice(0, 100),
      subtitle: String(data.description || data.summary || 'مجموعة عامة').trim().replace(/\s+/g, ' ').slice(0, 160),
      imageUrl: String(data.imageUrl || '').slice(0, 2048)
    };
  });
  return { mentions, links: normalizedLinks };
}

exports.createPost = onCall(async request => {
  const actor = await getActor(request, MEMBER_ROLES);
  const text = cleanString(request.data?.text, 'text', 12000, true);
  const { mentions, links } = await sanitizePostReferences(text, request.data?.mentions, request.data?.links);
  const visibility = 'public';
  const account = await auth.getUser(actor.uid);
  const postRef = db.collection('posts').doc();
  await postRef.create({
    ownerUid: actor.uid,
    text,
    mentions,
    links,
    visibility,
    status: 'published',
    likeCount: 0,
    commentCount: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });
  return {
    id: postRef.id,
    ownerUid: actor.uid,
    name: account.displayName || account.email?.split('@')[0] || 'عضو انميسا',
    handle: '',
    avatar: account.photoURL || '',
    text,
    mentions,
    links,
    likes: 0,
    comments: 0,
    visibility,
    status: 'published',
    createdAt: new Date().toISOString(),
    time: 'الآن',
    cloud: true
  };
});

exports.addComment = onCall(async request => {
  const actor = await getActor(request, MEMBER_ROLES);
  const postId = cleanString(request.data?.postId, 'postId', 150, true);
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(postId)) error('invalid-argument', 'معرّف المنشور غير صالح.');
  const text = cleanString(request.data?.text, 'text', 4000, true);
  const account = await auth.getUser(actor.uid);
  const postRef = db.collection('posts').doc(postId);
  const commentRef = db.collection('comments').doc();
  await db.runTransaction(async transaction => {
    const postSnap = await transaction.get(postRef);
    if (!postSnap.exists) error('not-found', 'لم يتم العثور على المنشور.');
    const post = postSnap.data();
    if (post.status !== 'published' || post.visibility !== 'public') {
      error('permission-denied', 'لا يمكن التعليق على هذا المنشور.');
    }
    transaction.create(commentRef, {
      ownerUid: actor.uid,
      postId,
      text,
      status: 'published',
      visibility: 'public',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    transaction.update(postRef, { commentCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() });
  });
  return {
    id: commentRef.id,
    ownerUid: actor.uid,
    postId,
    name: account.displayName || account.email?.split('@')[0] || 'عضو انميسا',
    img: account.photoURL || '',
    text,
    createdAt: new Date().toISOString()
  };
});

exports.togglePostLike = onCall(async request => {
  const actor = await getActor(request, MEMBER_ROLES);
  const postId = cleanString(request.data?.postId, 'postId', 150, true);
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(postId)) error('invalid-argument', 'معرّف المنشور غير صالح.');
  const postRef = db.collection('posts').doc(postId);
  const likeId = crypto.createHash('sha256').update(JSON.stringify([actor.uid, postId])).digest('hex');
  const likeRef = db.collection('likes').doc(likeId);
  let liked = false;
  let likeCount = 0;
  await db.runTransaction(async transaction => {
    const [postSnap, likeSnap] = await Promise.all([transaction.get(postRef), transaction.get(likeRef)]);
    if (!postSnap.exists || postSnap.data().status !== 'published' || postSnap.data().visibility !== 'public') {
      error('not-found', 'لم يتم العثور على المنشور.');
    }
    liked = !likeSnap.exists;
    likeCount = Math.max(0, Number(postSnap.data().likeCount) || 0) + (liked ? 1 : -1);
    if (liked) transaction.create(likeRef, { userUid: actor.uid, postId, createdAt: FieldValue.serverTimestamp() });
    else transaction.delete(likeRef);
    transaction.update(postRef, { likeCount, updatedAt: FieldValue.serverTimestamp() });
  });
  return { postId, liked, likeCount };
});

exports.toggleFollow = onCall(async request => {
  const actor = await getActor(request, MEMBER_ROLES);
  const targetUid = cleanString(request.data?.targetUid, 'targetUid', 128, true);
  if (targetUid === actor.uid || targetUid.includes('/')) error('invalid-argument', 'الحساب المستهدف غير صالح.');
  const targetSnap = await profileRef(targetUid).get();
  if (!targetSnap.exists) error('not-found', 'لم يتم العثور على الملف الشخصي.');
  const followId = crypto.createHash('sha256').update(JSON.stringify([actor.uid, targetUid])).digest('hex');
  const followRef = db.collection('follows').doc(followId);
  let following = false;
  await db.runTransaction(async transaction => {
    const [actorRoleSnap, ownerSnap, followSnap] = await Promise.all([
      transaction.get(roleRef(actor.uid)), transaction.get(ownerRef), transaction.get(followRef)
    ]);
    const currentRole = ownerSnap.exists && ownerSnap.data().uid === actor.uid ? 'owner' : validRole(actorRoleSnap.data()?.role) || 'member';
    if (currentRole !== actor.role) error('permission-denied', 'تغيرت رتبتك؛ أعد تحميل الجلسة.');
    following = !followSnap.exists;
    if (following) transaction.create(followRef, { followerUid: actor.uid, followingUid: targetUid, createdAt: FieldValue.serverTimestamp() });
    else transaction.delete(followRef);
  });
  return { targetUid, following };
});

exports.getFollowCounts = onCall(async request => {
  const targetUid = cleanString(request.data?.targetUid, 'targetUid', 128, true);
  if (targetUid.includes('/')) error('invalid-argument', 'معرّف الملف الشخصي غير صالح.');
  const profileSnap = await profileRef(targetUid).get();
  if (!profileSnap.exists) error('not-found', 'لم يتم العثور على الملف الشخصي.');

  const viewerUid = request.auth?.uid || '';
  if (!canViewProfileFollowData(profileSnap.data().visibility, viewerUid, targetUid)) {
    error('not-found', 'الملف الشخصي غير متاح للعامة.');
  }
  if (viewerUid) {
    const viewer = await auth.getUser(viewerUid).catch(() => null);
    if (!viewer || viewer.disabled) error('permission-denied', 'الحساب غير متاح.');
  }

  const [followersSnapshot, followingSnapshot] = await Promise.all([
    db.collection('follows').where('followingUid', '==', targetUid).count().get(),
    db.collection('follows').where('followerUid', '==', targetUid).count().get()
  ]);
  return {
    targetUid,
    followers: Math.max(0, followersSnapshot.data().count || 0),
    following: Math.max(0, followingSnapshot.data().count || 0)
  };
});

exports.getFollowList = onCall(async request => {
  const targetUid = cleanString(request.data?.targetUid, 'targetUid', 128, true);
  const kind = request.data?.kind;
  if (targetUid.includes('/')) error('invalid-argument', 'معرّف الملف الشخصي غير صالح.');
  if (!['followers', 'following'].includes(kind)) error('invalid-argument', 'نوع قائمة المتابعة غير صالح.');

  const profileSnap = await profileRef(targetUid).get();
  if (!profileSnap.exists) error('not-found', 'لم يتم العثور على الملف الشخصي.');
  const viewerUid = request.auth?.uid || '';
  if (!canViewProfileFollowData(profileSnap.data().visibility, viewerUid, targetUid)) {
    error('not-found', 'الملف الشخصي غير متاح للعامة.');
  }
  if (viewerUid) {
    const viewer = await auth.getUser(viewerUid).catch(() => null);
    if (!viewer || viewer.disabled) error('permission-denied', 'الحساب غير متاح.');
  }

  const queryField = kind === 'followers' ? 'followingUid' : 'followerUid';
  const memberField = kind === 'followers' ? 'followerUid' : 'followingUid';
  const relationshipSnapshot = await db.collection('follows')
    .where(queryField, '==', targetUid)
    .limit(500)
    .get();
  const memberUids = [...new Set(relationshipSnapshot.docs
    .map(snapshot => String(snapshot.data()?.[memberField] || '').trim())
    .filter(memberUid => memberUid && memberUid !== targetUid && !memberUid.includes('/')))];
  const profileBatches = await Promise.all(Array.from({ length: Math.ceil(memberUids.length / 100) }, (_, index) => {
    const batch = memberUids.slice(index * 100, (index + 1) * 100);
    return db.getAll(...batch.map(profileRef));
  }));
  const profilesByUid = new Map(profileBatches.flat().map(snapshot => [snapshot.id, snapshot]));
  const viewerOwnsTarget = viewerUid === targetUid;
  const people = memberUids.flatMap(memberUid => {
    const memberSnap = profilesByUid.get(memberUid);
    if (!memberSnap?.exists) return viewerOwnsTarget ? [{ name: 'عضو انميسا', photoURL: '' }] : [];
    const member = memberSnap.data();
    if (!shouldExposeFollowListMember(member.visibility, viewerOwnsTarget)) return [];
    if (member.visibility === 'private') return [{ name: 'حساب خاص', photoURL: '' }];
    return [{
      name: String(member.displayName || '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'عضو انميسا',
      photoURL: typeof member.photoURL === 'string' ? member.photoURL.slice(0, 2048) : ''
    }];
  });

  return { targetUid, kind, people };
});

exports.createReport = onCall(async request => {
  const actor = await getActor(request, MEMBER_ROLES);
  const targetType = request.data?.targetType;
  const targetId = cleanString(request.data?.targetId, 'targetId', 150, true);
  const reason = cleanString(request.data?.reason, 'reason', 120, true);
  const details = cleanString(request.data?.details || '', 'details', 1200) || '';
  if (!['post', 'comment', 'user', 'group'].includes(targetType) || targetId.includes('/')) error('invalid-argument', 'البلاغ غير صالح.');
  const collectionName = ({ post: 'posts', comment: 'comments', user: 'users', group: 'groups' })[targetType];
  const target = await db.collection(collectionName).doc(targetId).get();
  if (!target.exists) error('not-found', 'العنصر المُبلّغ عنه غير موجود.');
  const reportRef = db.collection('reports').doc();
  await reportRef.create({
    reporterUid: actor.uid,
    targetType,
    targetId,
    reason,
    details,
    status: 'open',
    createdAt: FieldValue.serverTimestamp()
  });
  return { id: reportRef.id, status: 'open' };
});

exports.moderateContent = onCall(async request => {
  const actor = await getActor(request, ['moderator', 'admin', 'owner']);
  const collectionName = request.data?.collection;
  const documentId = cleanString(request.data?.id, 'id', 150, true);
  const action = request.data?.action;
  if (!['posts', 'comments'].includes(collectionName)) error('invalid-argument', 'نوع المحتوى غير مدعوم.');
  if (!canModerateContent(actor.role, action)) error('permission-denied', 'لا تسمح رتبتك بهذا الإجراء.');
  const contentRef = db.collection(collectionName).doc(documentId);
  const logRef = db.collection('admin_logs').doc();
  await db.runTransaction(async transaction => {
    const [actorRoleSnap, ownerSnap, contentSnap] = await Promise.all([
      transaction.get(roleRef(actor.uid)), transaction.get(ownerRef), transaction.get(contentRef)
    ]);
    const currentActorRole = ownerSnap.exists && ownerSnap.data().uid === actor.uid ? 'owner' : validRole(actorRoleSnap.data()?.role) || 'member';
    if (currentActorRole !== actor.role) error('permission-denied', 'لم تعد تملك صلاحية الإشراف.');
    if (!contentSnap.exists) error('not-found', 'لم يتم العثور على المحتوى.');
    const status = action === 'hide' ? 'hidden' : action === 'restore' ? 'published' : 'archived';
    transaction.update(contentRef, {
      status,
      moderation: { action, by: actor.uid, role: actor.role, at: FieldValue.serverTimestamp() },
      updatedAt: FieldValue.serverTimestamp()
    });
    transaction.create(logRef, adminLogData(actor, `content.${action}`, collectionName, documentId));
  });
  return { id: documentId, status: action === 'hide' ? 'hidden' : action === 'restore' ? 'published' : 'archived' };
});

exports.resolveReport = onCall(async request => {
  const actor = await getActor(request, ['moderator', 'admin', 'owner']);
  const reportId = cleanString(request.data?.id, 'id', 150, true);
  const status = request.data?.status;
  const resolution = cleanString(request.data?.resolution || '', 'resolution', 1200) || '';
  if (!['reviewed', 'dismissed', 'actioned'].includes(status)) error('invalid-argument', 'حالة البلاغ غير صالحة.');
  const reportRef = db.collection('reports').doc(reportId);
  const logRef = db.collection('admin_logs').doc();
  await db.runTransaction(async transaction => {
    const [actorRoleSnap, ownerSnap, reportSnap] = await Promise.all([
      transaction.get(roleRef(actor.uid)), transaction.get(ownerRef), transaction.get(reportRef)
    ]);
    const currentActorRole = ownerSnap.exists && ownerSnap.data().uid === actor.uid ? 'owner' : validRole(actorRoleSnap.data()?.role) || 'member';
    if (currentActorRole !== actor.role) error('permission-denied', 'لم تعد تملك صلاحية مراجعة البلاغات.');
    if (!reportSnap.exists) error('not-found', 'لم يتم العثور على البلاغ.');
    transaction.update(reportRef, {
      status,
      resolution,
      reviewedBy: actor.uid,
      reviewedAt: FieldValue.serverTimestamp()
    });
    transaction.create(logRef, adminLogData(actor, 'report.review', 'reports', reportId, { status }));
  });
  return { id: reportId, status };
});

function sanitizeCatalogData(collectionName, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) error('invalid-argument', 'بيانات العنصر غير صالحة.');
  const allowed = CONTENT_FIELDS[collectionName];
  const data = {};
  for (const key of allowed) {
    if (!(key in input)) continue;
    const value = input[key];
    if (['title', 'summary', 'description', 'content', 'text', 'answer', 'period', 'startDate', 'endDate', 'publishedAt', 'startsAt', 'endsAt', 'location', 'seasonId', 'category', 'role', 'author', 'source', 'handle', 'bio', 'country', 'animeTitle', 'voiceActor', 'authorName', 'position', 'icon', 'contact', 'publicationStatus'].includes(key)) {
      const max = ['content', 'description', 'text', 'answer', 'bio'].includes(key) ? 20000 : ['summary', 'location', 'contact'].includes(key) ? 4000 : 500;
      data[key] = cleanString(value, key, max, key === 'title');
    } else if (key === 'imageUrl') {
      const url = cleanString(value, key, 2048);
      if (url && !url.startsWith('https://firebasestorage.googleapis.com/')) error('invalid-argument', 'يجب رفع الوسائط إلى Firebase Storage.');
      if (url) data[key] = url;
    } else if (key === 'website' || key === 'targetUrl') {
      const url = cleanString(value, key, 2048);
      if (url && !/^https:\/\//i.test(url)) error('invalid-argument', 'يجب أن يبدأ الرابط بـ HTTPS.');
      if (url) data[key] = url;
    } else if (key === 'status') {
      if (!['draft', 'published', 'archived'].includes(value)) error('invalid-argument', 'حالة العنصر غير صالحة.');
      data[key] = value;
    } else if (key === 'airingStatus') {
      if (!['upcoming', 'ongoing', 'finished'].includes(value)) error('invalid-argument', 'حالة عرض الأنمي غير صالحة.');
      data[key] = value;
    } else if (key === 'year') {
      const year = Number(value);
      if (!Number.isInteger(year) || year < 1900 || year > 2200) error('invalid-argument', 'السنة غير صالحة.');
      data[key] = year;
    } else if (key === 'rating') {
      const rating = Number(value);
      if (!Number.isFinite(rating) || rating < 0 || rating > 10) error('invalid-argument', 'التقييم غير صالح.');
      data[key] = rating;
    } else if (key === 'cost' || key === 'order') {
      const number = Number(value);
      if (!Number.isInteger(number) || number < 0 || number > 1000000) error('invalid-argument', `قيمة ${key} غير صالحة.`);
      data[key] = number;
    } else if (key === 'genres') {
      if (!Array.isArray(value) || value.length > 30 || value.some(item => typeof item !== 'string' || item.length > 80)) error('invalid-argument', 'قائمة التصنيفات غير صالحة.');
      data[key] = value.map(item => item.trim()).filter(Boolean);
    } else if (key === 'privacy') {
      if (!['public', 'private'].includes(value)) error('invalid-argument', 'نوع المجموعة غير صالح.');
      data[key] = value;
    } else if (key === 'staffOnly') {
      if (typeof value !== 'boolean') error('invalid-argument', 'قيمة صلاحية المجموعة غير صالحة.');
      data[key] = value;
    }
  }
  if (!data.title) error('invalid-argument', 'عنوان العنصر مطلوب.');
  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > 30000) error('invalid-argument', 'حجم بيانات العنصر أكبر من المسموح.');
  return data;
}

exports.upsertCatalogItem = onCall(async request => {
  const actor = await getActor(request, ['admin', 'owner']);
  const collectionName = request.data?.collection;
  if (!VALID_CONTENT_COLLECTIONS.has(collectionName)) error('invalid-argument', 'القسم المطلوب غير مدعوم.');
  let documentId = request.data?.id ? cleanString(request.data.id, 'id', 150, true) : db.collection(collectionName).doc().id;
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(documentId)) error('invalid-argument', 'معرّف العنصر غير صالح.');
  const data = sanitizeCatalogData(collectionName, request.data?.data);
  const contentRef = db.collection(collectionName).doc(documentId);
  const logRef = db.collection('admin_logs').doc();
  let created = false;
  await db.runTransaction(async transaction => {
    const [actorRoleSnap, ownerSnap, contentSnap] = await Promise.all([
      transaction.get(roleRef(actor.uid)), transaction.get(ownerRef), transaction.get(contentRef)
    ]);
    const currentActorRole = ownerSnap.exists && ownerSnap.data().uid === actor.uid ? 'owner' : validRole(actorRoleSnap.data()?.role) || 'member';
    if (currentActorRole !== actor.role) error('permission-denied', 'لم تعد تملك صلاحية إدارة المحتوى.');
    created = !contentSnap.exists;
    const timestamp = FieldValue.serverTimestamp();
    transaction.set(contentRef, {
      ...data,
      createdAt: created ? timestamp : contentSnap.data().createdAt || timestamp,
      updatedAt: timestamp,
      createdBy: created ? actor.uid : contentSnap.data().createdBy || actor.uid,
      updatedBy: actor.uid
    }, { merge: true });
    transaction.create(logRef, adminLogData(actor, created ? 'catalog.create' : 'catalog.update', collectionName, documentId));
  });
  return { id: documentId, created };
});

function sanitizeAppConfig(input, existingValue = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) error('invalid-argument', 'إعدادات الواجهة غير صالحة.');
  const allowed = new Set(['announcement', 'announcementUrl']);
  if (Object.keys(input).some(key => !allowed.has(key))) error('invalid-argument', 'يتضمن إعداد الواجهة حقولًا غير مدعومة.');
  const existing = existingValue && typeof existingValue === 'object' && !Array.isArray(existingValue) ? existingValue : {};
  const next = { ...existing };
  if ('announcement' in input) next.announcement = cleanString(input.announcement, 'announcement', 500) || '';
  if ('announcementUrl' in input) {
    const url = cleanString(input.announcementUrl, 'announcementUrl', 2048) || '';
    if (url && !/^https:\/\//i.test(url)) error('invalid-argument', 'يجب أن يبدأ رابط الإعلان بـHTTPS.');
    next.announcementUrl = url;
  }
  if (Buffer.byteLength(JSON.stringify(next), 'utf8') > 20000) error('invalid-argument', 'إعدادات الواجهة أكبر من المسموح.');
  return next;
}

exports.getPublicAppConfig = onCall(async request => {
  const uid = requireAuth(request);
  const account = await auth.getUser(uid);
  if (account.disabled) error('permission-denied', 'تم تعطيل هذا الحساب.');
  const snapshot = await db.doc('system_settings/app_config').get();
  const value = snapshot.data()?.value || {};
  const announcementUrl = typeof value.announcementUrl === 'string' && /^https:\/\//i.test(value.announcementUrl)
    ? value.announcementUrl.slice(0, 2048)
    : '';
  return {
    announcement: typeof value.announcement === 'string' ? value.announcement.slice(0, 500) : '',
    announcementUrl
  };
});

exports.updateSystemSetting = onCall(async request => {
  const actor = await getActor(request, ['owner']);
  const key = cleanString(request.data?.key, 'key', 100, true);
  if (!/^[A-Za-z0-9_-]+$/.test(key) || key === 'project_owner') error('invalid-argument', 'اسم الإعداد غير صالح أو محمي.');
  const value = request.data?.value;
  if (value === undefined || Buffer.byteLength(JSON.stringify(value), 'utf8') > 20000) error('invalid-argument', 'قيمة الإعداد غير صالحة.');
  const settingRef = db.collection('system_settings').doc(key);
  const logRef = db.collection('admin_logs').doc();
  await db.runTransaction(async transaction => {
    const [ownerSnap, roleSnap, settingSnap] = await Promise.all([
      transaction.get(ownerRef), transaction.get(roleRef(actor.uid)), transaction.get(settingRef)
    ]);
    if (!ownerSnap.exists || ownerSnap.data().uid !== actor.uid || roleSnap.data()?.role !== 'owner') error('permission-denied', 'المالك الوحيد يمكنه تغيير إعدادات النظام.');
    const nextValue = key === 'app_config' ? sanitizeAppConfig(value, settingSnap.data()?.value) : value;
    transaction.set(settingRef, { value: nextValue, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid }, { merge: true });
    transaction.create(logRef, adminLogData(actor, 'system.setting.update', 'system_settings', key));
  });
  return { key, updated: true };
});

exports.getAdminOverview = onCall(async request => {
  const actor = await getActor(request, ['moderator', 'admin', 'owner']);
  const names = actor.role === 'moderator'
    ? ['reports', 'posts', 'comments']
    : ['users', 'posts', 'comments', 'reports', ...VALID_CONTENT_COLLECTIONS];
  const entries = await Promise.all(names.map(async name => {
    const result = await db.collection(name).count().get();
    return [name, result.data().count];
  }));
  return { role: actor.role, counts: Object.fromEntries(entries), generatedAt: new Date().toISOString() };
});

exports.listAdminUsers = onCall(async request => {
  const actor = await getActor(request, ['admin', 'owner']);
  const pageSize = Math.min(1000, Math.max(1, Number(request.data?.pageSize) || 100));
  const pageToken = typeof request.data?.pageToken === 'string' ? request.data.pageToken : undefined;
  const search = String(request.data?.search || '').trim().toLowerCase();
  const requestedRole = validRole(request.data?.roleFilter);
  const result = await auth.listUsers(pageSize, pageToken);
  const [roleSnaps, projectOwnerSnap] = await Promise.all([
    result.users.length ? db.getAll(...result.users.map(user => roleRef(user.uid))) : Promise.resolve([]),
    ownerRef.get()
  ]);
  const projectOwnerUid = projectOwnerSnap.data()?.uid || '';
  const users = result.users.map((user, index) => {
    const roleData = roleSnaps[index]?.data();
    const isConfiguredOwner = user.uid === projectOwnerUid
      && String(user.email || '').trim().toLowerCase() === OWNER_EMAIL;
    const storedRole = validRole(roleData?.role);
    return {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || '',
      photoURL: user.photoURL || '',
      disabled: Boolean(user.disabled),
      role: isConfiguredOwner ? 'owner' : storedRole && storedRole !== 'owner' ? storedRole : 'member',
      createdAt: user.metadata.creationTime || '',
      lastSignInAt: user.metadata.lastSignInTime || ''
    };
  }).filter(user => {
    const matchesSearch = !search || `${user.uid} ${user.email} ${user.displayName}`.toLowerCase().includes(search);
    return matchesSearch && (!requestedRole || user.role === requestedRole);
  });
  return { users, nextPageToken: result.pageToken || null, actorRole: actor.role };
});

exports.registerDeviceToken = onCall(async request => {
  const uid = requireAuth(request);
  const account = await auth.getUser(uid);
  if (account.disabled) error('permission-denied', 'تم تعطيل هذا الحساب.');
  const token = cleanString(request.data?.token, 'token', 4096, true);
  if (token.length < 32) error('invalid-argument', 'رمز الجهاز غير صالح.');
  const platform = ['web', 'android', 'ios'].includes(request.data?.platform) ? request.data.platform : 'web';
  const id = crypto.createHash('sha256').update(token).digest('hex');
  const deviceRef = profileRef(uid).collection('devices').doc(id);
  const existing = await db.collectionGroup('devices').where('token', '==', token).limit(499).get();
  const batch = db.batch();
  for (const document of existing.docs) {
    if (document.ref.path !== deviceRef.path) batch.set(document.ref, { enabled: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  batch.set(deviceRef, {
    uid,
    token,
    platform,
    enabled: true,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  await batch.commit();
  return { registered: true };
});

exports.unregisterDeviceToken = onCall(async request => {
  const uid = requireAuth(request);
  const account = await auth.getUser(uid);
  if (account.disabled) error('permission-denied', 'تم تعطيل هذا الحساب.');
  const token = cleanString(request.data?.token, 'token', 4096, true);
  if (token.length < 32) error('invalid-argument', 'رمز الجهاز غير صالح.');
  const id = crypto.createHash('sha256').update(token).digest('hex');
  await profileRef(uid).collection('devices').doc(id).set({
    uid,
    enabled: false,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return { unregistered: true };
});

exports.sendAdminNotification = onCall(async request => {
  const actor = await getActor(request, ['admin', 'owner']);
  const title = cleanString(request.data?.title, 'title', 120, true);
  const body = cleanString(request.data?.body, 'body', 1500, true);
  const audience = request.data?.audience || 'all';
  if (!['all', 'members', 'moderators', 'admins'].includes(audience)) error('invalid-argument', 'الجمهور المحدد غير صالح.');
  const snapshot = await db.collectionGroup('devices').where('enabled', '==', true).limit(500).get();
  const deviceRows = snapshot.docs.map(document => ({ ...document.data(), ref: document.ref })).filter(row => typeof row.token === 'string' && row.uid);
  let selected = deviceRows;
  if (audience !== 'all') {
    const roles = await Promise.all([...new Set(deviceRows.map(row => row.uid))].map(async uid => {
      const snap = await roleRef(uid).get();
      return [uid, validRole(snap.data()?.role) || 'member'];
    }));
    const roleMap = new Map(roles);
    const allowed = audience === 'admins' ? ['admin', 'owner'] : audience === 'moderators' ? ['moderator'] : ['member'];
    selected = deviceRows.filter(row => allowed.includes(roleMap.get(row.uid)));
  }
  const results = [];
  const invalidDeviceRefs = [];
  for (let offset = 0; offset < selected.length; offset += 500) {
    const batchRows = selected.slice(offset, offset + 500);
    const tokens = batchRows.map(row => row.token);
    if (!tokens.length) continue;
    const result = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title, body },
      data: { type: 'admin-announcement' }
    });
    results.push(result);
    result.responses.forEach((response, index) => {
      if (!response.success && ['messaging/invalid-registration-token', 'messaging/registration-token-not-registered'].includes(response.error?.code)) {
        invalidDeviceRefs.push(batchRows[index].ref);
      }
    });
  }
  for (let offset = 0; offset < invalidDeviceRefs.length; offset += 500) {
    const batch = db.batch();
    invalidDeviceRefs.slice(offset, offset + 500).forEach(ref => batch.set(ref, { enabled: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true }));
    await batch.commit();
  }
  const sent = results.reduce((sum, result) => sum + result.successCount, 0);
  const logRef = db.collection('admin_logs').doc();
  await logRef.set(adminLogData(actor, 'notification.send', 'devices', audience, { sent, audience, title }));
  return { sent, attempted: selected.length };
});
