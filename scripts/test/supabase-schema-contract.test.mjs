import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const schema = readFileSync(resolve('supabase/migrations/20261218231900_create_application_schema.sql'), 'utf8');
const accountLinkingMigration = readFileSync(resolve('supabase/migrations/20261219030344_bootstrap_verified_email_linking.sql'), 'utf8');
const cleanupMigration = readFileSync(resolve('supabase/migrations/20261219122336_remove_unused_staging_artifacts.sql'), 'utf8');
const bucket = readFileSync(resolve('supabase/migrations/20261218231845_configure_media_bucket.sql'), 'utf8');

test('all application tables enable row-level security', () => {
  const tables = [...schema.matchAll(/create table if not exists public\.([a-z_]+)/gi)].map(match => match[1]);
  const rlsTables = [...schema.matchAll(/alter table public\.([a-z_]+) enable row level security/gi)].map(match => match[1]);
  assert.equal(tables.length, 21);
  assert.deepEqual([...rlsTables].sort(), [...tables].sort());
  assert.match(schema, /create policy profiles_public_or_self_read/);
  assert.match(schema, /create policy notifications_own_read/);
  assert.match(schema, /create policy chat_messages_member_read/);
  assert.match(schema, /revoke all on public\.reports, public\.wallets, public\.wallet_transactions/);
});

test('verified email can link only one matching profile', () => {
  assert.match(schema, /if not found and p_email_verified and v_email is not null then/);
  assert.match(schema, /where p\.auth_user_id is null and lower\(p\.email\) = v_email/);
  assert.match(schema, /if v_candidate_count = 1 then/);
  assert.match(schema, /elsif v_candidate_count > 1 then/);
  assert.match(schema, /auth_user_id uuid unique references auth\.users\(id\) on delete set null/);
  assert.match(accountLinkingMigration, /p_email_verified boolean/);
  assert.match(accountLinkingMigration, /grant execute on function public\.bootstrap_profile\([\s\S]*?to service_role/);
});

test('unused import staging objects are removed without affecting application tables', () => {
  assert.match(cleanupMigration, /drop table if exists public\.legacy_documents/);
  assert.match(cleanupMigration, /drop table if exists public\.data_migration_runs/);
  assert.match(cleanupMigration, /drop column if exists legacy_uid/);
  assert.match(cleanupMigration, /drop column if exists profile_data/);
  assert.doesNotMatch(schema, /create table if not exists public\.(legacy_documents|data_migration_runs)/);
});

test('user media stays private and notification subscriptions are scoped by owner', () => {
  assert.match(bucket, /'anmessa-files'[\s\S]*?false[\s\S]*?52428800/);
  assert.match(schema, /values \('anmessa-files', 'anmessa-files', false/);
  assert.match(schema, /create policy push_subscriptions_own_access[\s\S]*?owner_uid = public\.current_profile_id\(\)/);
});
