'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  INITIAL_WALLET_GRANT,
  MAX_WALLET_BALANCE,
  canReceiveInitialWalletGrant,
  isValidWalletBalance,
  shouldApplyInitialWalletGrant
} = require('../wallet-policy');

const ownerAccount = {
  email: 'alwealialhse@gmail.com',
  emailVerified: true,
  providerData: [{ providerId: 'google.com' }]
};
const ownerToken = {
  email: 'alwealialhse@gmail.com',
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' }
};

test('the initial wallet credit is a single fixed 20,000-coin grant', () => {
  assert.equal(INITIAL_WALLET_GRANT, 20_000);
});

test('only the verified designated Google identity can receive the initial wallet grant', () => {
  assert.equal(canReceiveInitialWalletGrant(ownerAccount, ownerToken), true);
  assert.equal(canReceiveInitialWalletGrant({ ...ownerAccount, email: 'someone@example.com' }, ownerToken), false);
  assert.equal(canReceiveInitialWalletGrant({ ...ownerAccount, emailVerified: false }, ownerToken), false);
  assert.equal(canReceiveInitialWalletGrant({ ...ownerAccount, providerData: [{ providerId: 'password' }] }, ownerToken), false);
  assert.equal(canReceiveInitialWalletGrant(ownerAccount, { ...ownerToken, email: 'someone@example.com' }), false);
  assert.equal(canReceiveInitialWalletGrant(ownerAccount, { ...ownerToken, email_verified: false }), false);
  assert.equal(canReceiveInitialWalletGrant(ownerAccount, { ...ownerToken, firebase: { sign_in_provider: 'password' } }), false);
});

test('the initial grant is idempotent after either the wallet marker or ledger record exists', () => {
  assert.equal(shouldApplyInitialWalletGrant(ownerAccount, ownerToken, {}, false), true);
  assert.equal(shouldApplyInitialWalletGrant(ownerAccount, ownerToken, { initialGrantApplied: true }, false), false);
  assert.equal(shouldApplyInitialWalletGrant(ownerAccount, ownerToken, {}, true), false);
  assert.equal(shouldApplyInitialWalletGrant({ ...ownerAccount, email: 'someone@example.com' }, ownerToken, {}, false), false);
});

test('wallet balances must be nonnegative safe integers within the configured limit', () => {
  assert.equal(isValidWalletBalance(0), true);
  assert.equal(isValidWalletBalance(INITIAL_WALLET_GRANT), true);
  assert.equal(isValidWalletBalance(MAX_WALLET_BALANCE), true);
  assert.equal(isValidWalletBalance(-1), false);
  assert.equal(isValidWalletBalance(1.5), false);
  assert.equal(isValidWalletBalance('20000'), false);
  assert.equal(isValidWalletBalance(MAX_WALLET_BALANCE + 1), false);
});
