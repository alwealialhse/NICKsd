'use strict';

const ROLES = Object.freeze(['guest', 'member', 'moderator', 'admin', 'owner']);
const ASSIGNABLE_ROLES = Object.freeze(['guest', 'member', 'moderator', 'admin']);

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

module.exports = { ROLES, ASSIGNABLE_ROLES, canAssignRole, canModerateContent };
