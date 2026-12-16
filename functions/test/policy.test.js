'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { canAssignRole, canModerateContent } = require('../policy');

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
