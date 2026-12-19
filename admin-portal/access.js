const DESIGNATED_OWNER_EMAIL = 'alwealialhse@gmail.com';
const ADMIN_PORTAL_ROLES = new Set(['moderator', 'admin', 'owner']);

export function isAdminPortalRole(role) {
  return ADMIN_PORTAL_ROLES.has(String(role || ''));
}

// This only decides whether to ask the server to run its existing owner-claim flow.
// It never makes a browser-side permission decision or assigns a role.
export function shouldAttemptOwnerClaim(user) {
  return Boolean(user?.emailVerified === true
    && String(user?.email || '').trim().toLowerCase() === DESIGNATED_OWNER_EMAIL);
}
