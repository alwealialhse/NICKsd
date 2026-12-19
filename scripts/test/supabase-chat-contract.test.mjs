import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const api = readFileSync(resolve('supabase/functions/app-api/index.ts'), 'utf8');
const client = readFileSync(resolve('script.js'), 'utf8');
const supabaseClient = readFileSync(resolve('supabase-client.js'), 'utf8');
const realtimeMigration = readFileSync(resolve('supabase/migrations/20261219131440_configure_chat_realtime.sql'), 'utf8');
const groupJoinMigration = readFileSync(resolve('supabase/migrations/20261219131655_join_public_group.sql'), 'utf8');

test('chat tables are published to Supabase Realtime idempotently', () => {
  for (const table of ['chat_conversations', 'chat_members', 'chat_messages', 'notifications']) {
    assert.match(realtimeMigration, new RegExp(`'${table}'`));
  }
  assert.match(realtimeMigration, /not exists\s*\([\s\S]*?pg_publication_tables/);
  assert.match(realtimeMigration, /alter publication supabase_realtime add table/);
});

test('Edge Function CORS includes the exact Arena preview-host pattern', () => {
  assert.ok(api.includes("const arenaPreview = parsed.protocol === 'https:' && /^\\d+-[a-z0-9-]+\\.e2b\\.app$/i.test(parsed.hostname);"));
});

test('group membership is server-authoritative and retry-safe', () => {
  assert.match(groupJoinMigration, /function public\.join_public_group\(p_user_uid text, p_group_id text\)/);
  assert.match(groupJoinMigration, /v_group\.status <> 'published'/);
  assert.match(groupJoinMigration, /on conflict \(group_id, user_uid\) do nothing/);
  assert.match(groupJoinMigration, /member_count = member_count \+ 1/);
  assert.match(groupJoinMigration, /grant execute on function public\.join_public_group\(text, text\) to service_role/);
  assert.match(api, /action === 'joinGroup'[\s\S]*?admin\.rpc\('join_public_group'/);
});

test('chat APIs authorize membership, synchronize groups, and validate messages and attachments', () => {
  for (const action of ['createChatConversation', 'joinGroup', 'listGroupMembers', 'listChatConversations', 'listChatMessages', 'sendChatMessage', 'deleteChatMessage']) {
    assert.ok(api.includes(`action === '${action}'`), `missing app-api action: ${action}`);
  }
  assert.match(api, /async function ensureDirectConversation/);
  assert.match(api, /const participants = \[actor\.uid, targetUid\]\.sort\(\)/);
  assert.match(api, /async function ensureGroupConversation/);
  assert.match(api, /async function getConversationMembership/);
  assert.match(api, /admin\.from\('chat_members'\)\.delete\(\)/);
  assert.match(api, /onConflict: 'conversation_id,user_uid'\s*\n\s*\}\);/);
  assert.match(api, /if \(!groupMember\)[\s\S]*?لا تملك صلاحية الوصول إلى هذه المجموعة/);
  assert.match(api, /getConversationMembership\(actor, conversationId\)/);
  assert.match(api, /group\?\.staff_only === true/);
  assert.match(api, /media\.owner_uid !== actor\.uid[\s\S]*?media\.status !== 'complete'[\s\S]*?media\.purpose !== 'chat-media'[\s\S]*?media\.conversation_id !== conversationId[\s\S]*?media\.conversation_kind !== access\.conversation\.kind[\s\S]*?media\.media_kind !== messageType/);
  assert.match(api, /chat-sticker-\(\?:white\|hijabi\)-\[1-4\]/);
  assert.match(api, /\.is\('deleted_at', null\)\.order\('created_at', \{ ascending: false \}\)\.limit\(300\)/);
  assert.match(api, /\.reverse\(\)/);
  assert.match(api, /matchesExisting = \(row: any\)/);
  assert.match(api, /status: 'deleting'/);
});

test('chat UI sends and reloads shared messages instead of saving them as local-only history', () => {
  assert.match(client, /callAppApi\('listChatConversations'/);
  assert.match(client, /callAppApi\('listGroupMembers'/);
  assert.match(client, /callAppApi\('joinGroup'/);
  assert.match(client, /callAppApi\('createChatConversation'/);
  assert.match(client, /callAppApi\('sendChatMessage'/);
  assert.match(client, /callAppApi\('listChatMessages'/);
  assert.match(client, /listenForChatMessages/);
  assert.doesNotMatch(client, /function appendConversationMessage/);
  assert.match(supabaseClient, /table: 'chat_messages'/);
});
