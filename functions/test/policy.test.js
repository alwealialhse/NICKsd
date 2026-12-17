'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { canAssignRole, canModerateContent, isDesignatedOwnerIdentity, mergeRoleClaim, canViewProfileFollowData, shouldExposeFollowListMember } = require('../policy');

test('only the verified Google account with the configured owner email is the project owner', () => {
  const googleProvider = [{ providerId: 'google.com' }];
  assert.equal(isDesignatedOwnerIdentity({ email: 'alwealialhse@gmail.com', emailVerified: true, providerData: googleProvider }), true);
  assert.equal(isDesignatedOwnerIdentity({ email: 'ALWEALIALHSE@gmail.com', emailVerified: true, providerData: googleProvider }), true);
  assert.equal(isDesignatedOwnerIdentity({ email: 'someone@example.com', emailVerified: true, providerData: googleProvider }), false);
  assert.equal(isDesignatedOwnerIdentity({ email: 'alwealialhse@gmail.com', emailVerified: false, providerData: googleProvider }), false);
  assert.equal(isDesignatedOwnerIdentity({ email: 'alwealialhse@gmail.com', emailVerified: true, providerData: [{ providerId: 'password' }] }), false);
});

test('owner custom claims require the configured verified Google identity and are cleared on demotion', () => {
  const owner = {
    email: 'alwealialhse@gmail.com',
    emailVerified: true,
    providerData: [{ providerId: 'google.com' }],
    customClaims: { role: 'member', featureFlag: true }
  };
  assert.deepEqual(mergeRoleClaim(owner, 'owner'), {
    role: 'owner',
    featureFlag: true,
    projectOwner: true
  });
  assert.deepEqual(mergeRoleClaim({ ...owner, customClaims: { role: 'owner', projectOwner: true } }, 'member'), {
    role: 'member'
  });
  assert.deepEqual(mergeRoleClaim({ ...owner, emailVerified: false }, 'owner'), {
    role: 'owner',
    featureFlag: true
  });
});

test('public follow lists are readable while private profile follow data remains owner-only', () => {
  assert.equal(canViewProfileFollowData('public', '', 'target'), true);
  assert.equal(canViewProfileFollowData('private', 'target', 'target'), true);
  assert.equal(canViewProfileFollowData('private', 'viewer', 'target'), false);
  assert.equal(canViewProfileFollowData('private', '', 'target'), false);
});

test('private accounts are hidden from public follow lists but anonymized for their owner', () => {
  assert.equal(shouldExposeFollowListMember('public', false), true);
  assert.equal(shouldExposeFollowListMember('private', false), false);
  assert.equal(shouldExposeFollowListMember('private', true), true);
});

test('only admin and owner may manage assignable roles', () => {
  assert.equal(canAssignRole('guest', 'member', 'moderator'), false);
  assert.equal(canAssignRole('member', 'member', 'moderator'), false);
  assert.equal(canAssignRole('moderator', 'member', 'guest'), false);
  assert.equal(canAssignRole('admin', 'member', 'moderator'), true);
  assert.equal(canAssignRole('owner', 'member', 'admin'), true);
});

test('administrators cannot create, replace, or modify an owner or another admin', () => {
  assert.equal(canAssignRole('admin', 'member', 'admin'), false);
  assert.equal(canAssignRole('admin', 'admin', 'moderator'), false);
  assert.equal(canAssignRole('admin', 'owner', 'member'), false);
  assert.equal(canAssignRole('owner', 'owner', 'admin'), false);
  assert.equal(canAssignRole('owner', 'member', 'owner'), false);
});

test('moderation scope distinguishes moderators from admins', () => {
  assert.equal(canModerateContent('moderator', 'hide'), true);
  assert.equal(canModerateContent('moderator', 'restore'), true);
  assert.equal(canModerateContent('moderator', 'archive'), false);
  assert.equal(canModerateContent('admin', 'archive'), true);
  assert.equal(canModerateContent('member', 'hide'), false);
});
