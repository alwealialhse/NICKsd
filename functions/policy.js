'use strict';

const ROLES = Object.freeze(['guest', 'member', 'moderator', 'admin', 'owner']);
const ASSIGNABLE_ROLES = Object.freeze(['guest', 'member', 'moderator', 'admin']);
const OWNER_EMAIL = 'alwealialhse@gmail.com';

function isDesignatedOwnerIdentity(account, expectedEmail = OWNER_EMAIL) {
  const email = String(account?.email || '').trim().toLowerCase();
  const googleProvider = Array.isArray(account?.providerData)
    && account.providerData.some(provider => provider?.providerId === 'google.com');
  return email === String(expectedEmail || OWNER_EMAIL).trim().toLowerCase()
    && account?.emailVerified === true
    && googleProvider;
}

function mergeRoleClaim(user, role, expectedEmail = OWNER_EMAIL) {
  const claims = { ...(user?.customClaims || {}), role };
  if (role === 'owner' && isDesignatedOwnerIdentity(user, expectedEmail)) claims.projectOwner = true;
  else delete claims.projectOwner;
  return claims;
}

function canAssignRole(actorRole, currentTargetRole, nextRole) {
  if (!['owner', 'admin'].includes(actorRole)) return false;
  if (!ASSIGNABLE_ROLES.includes(nextRole)) return false;
  if (currentTargetRole === 'owner') return false;
  if (actorRole === 'admin') {
    return ['guest', 'member', 'moderator'].includes(nextRole) && currentTargetRole !== 'admin';
  }
  return true;
}

function canModerateContent(actorRole, action) {
  if (!['moderator', 'admin', 'owner'].includes(actorRole)) return false;
  if (action === 'hide' || action === 'restore') return true;
  return action === 'archive' && ['admin', 'owner'].includes(actorRole);
}

function canViewProfileFollowData(visibility, viewerUid, profileUid) {
  return visibility !== 'private' || (Boolean(viewerUid) && viewerUid === profileUid);
}

function shouldExposeFollowListMember(visibility, viewerOwnsTarget) {
  return visibility !== 'private' || viewerOwnsTarget;
}

module.exports = {
  ROLES,
  ASSIGNABLE_ROLES,
  OWNER_EMAIL,
  isDesignatedOwnerIdentity,
  mergeRoleClaim,
  canAssignRole,
  canModerateContent,
  canViewProfileFollowData,
  shouldExposeFollowListMember
};
