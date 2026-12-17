'use strict';

const { isDesignatedOwnerIdentity, OWNER_EMAIL } = require('./policy');

const INITIAL_WALLET_GRANT = 20_000;
const MAX_WALLET_BALANCE = 1_000_000_000;
const OWNER_INITIAL_GRANT_TRANSACTION_ID = 'initial-owner-grant-v1';

function canReceiveInitialWalletGrant(account, authToken, expectedEmail = OWNER_EMAIL) {
  const configuredEmail = String(expectedEmail || OWNER_EMAIL).trim().toLowerCase();
  const tokenEmail = String(authToken?.email || '').trim().toLowerCase();
  return isDesignatedOwnerIdentity(account, configuredEmail)
    && tokenEmail === configuredEmail
    && authToken?.email_verified === true
    && authToken?.firebase?.sign_in_provider === 'google.com';
}

function shouldApplyInitialWalletGrant(account, authToken, walletData, grantTransactionExists, expectedEmail = OWNER_EMAIL) {
  return canReceiveInitialWalletGrant(account, authToken, expectedEmail)
    && walletData?.initialGrantApplied !== true
    && grantTransactionExists !== true;
}

function isValidWalletBalance(balance, maxBalance = MAX_WALLET_BALANCE) {
  return Number.isSafeInteger(balance) && balance >= 0 && balance <= maxBalance;
}

module.exports = {
  INITIAL_WALLET_GRANT,
  MAX_WALLET_BALANCE,
  OWNER_INITIAL_GRANT_TRANSACTION_ID,
  canReceiveInitialWalletGrant,
  shouldApplyInitialWalletGrant,
  isValidWalletBalance
};
