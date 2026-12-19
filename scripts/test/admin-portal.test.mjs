import test from 'node:test';
import assert from 'node:assert/strict';
import { isAdminPortalRole, shouldAttemptOwnerClaim } from '../../admin-portal/access.js';

test('the portal only opens for server-recognized administrative roles', () => {
  assert.equal(isAdminPortalRole('owner'), true);
  assert.equal(isAdminPortalRole('admin'), true);
  assert.equal(isAdminPortalRole('moderator'), true);
  assert.equal(isAdminPortalRole('member'), false);
  assert.equal(isAdminPortalRole('guest'), false);
  assert.equal(isAdminPortalRole('Owner'), false);
  assert.equal(isAdminPortalRole(undefined), false);
});

test('the owner bootstrap request is limited to the verified designated account', () => {
  assert.equal(shouldAttemptOwnerClaim({ email: 'alwealialhse@gmail.com', emailVerified: true }), true);
  assert.equal(shouldAttemptOwnerClaim({ email: ' ALWEALIALHSE@GMAIL.COM ', emailVerified: true }), true);
  assert.equal(shouldAttemptOwnerClaim({ email: 'alwealialhse@gmail.com', emailVerified: false }), false);
  assert.equal(shouldAttemptOwnerClaim({ email: 'someone-else@example.com', emailVerified: true }), false);
  assert.equal(shouldAttemptOwnerClaim(null), false);
});
