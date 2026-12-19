-- Anmessa application schema. Profile and content identifiers remain text to support stable app references.

begin;

create table if not exists public.profiles (
  id text primary key check (char_length(id) between 1 and 128 and position('/' in id) = 0),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text,
  display_name text not null default '',
  photo_url text not null default '',
  bio text not null default '',
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  avatar_media_id uuid,
  cover_media_id uuid,
  cover_url text not null default '',
  role text not null default 'member' check (role in ('guest', 'member', 'moderator', 'admin', 'owner')),
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);
create index if not exists profiles_email_lower_idx on public.profiles (lower(email));
create index if not exists profiles_public_name_idx on public.profiles (display_name) where visibility = 'public';

create table if not exists public.system_settings (
  key text primary key check (char_length(key) between 1 and 100),
  value jsonb not null default '{}'::jsonb,
  updated_by text references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.catalog_items (
  collection_name text not null check (collection_name in (
    'anime', 'manga', 'seasons', 'news', 'events', 'characters', 'companies',
    'people', 'quotes', 'promotions', 'home_banners', 'stories', 'staff',
    'support_faqs', 'store_items'
  )),
  id text not null check (char_length(id) between 1 and 1500 and position('/' in id) = 0),
  title text not null default '',
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  position integer,
  image_media_id uuid,
  data jsonb not null default '{}'::jsonb,
  created_by text references public.profiles(id) on delete set null,
  updated_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection_name, id)
);
create index if not exists catalog_items_published_idx on public.catalog_items (collection_name, status, position, updated_at desc);

create table if not exists public.groups (
  id text primary key check (char_length(id) between 1 and 1500 and position('/' in id) = 0),
  title text not null default '',
  description text not null default '',
  status text not null default 'published' check (status in ('draft', 'published', 'archived', 'hidden')),
  privacy text not null default 'public' check (privacy in ('public', 'private')),
  staff_only boolean not null default false,
  member_count integer not null default 0 check (member_count >= 0),
  owner_uid text references public.profiles(id) on delete set null,
  created_by_uid text references public.profiles(id) on delete set null,
  creation_request_id uuid,
  image_media_id uuid,
  image_url text not null default '',
  group_data jsonb not null default '{}'::jsonb,
  created_by text references public.profiles(id) on delete set null,
  updated_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (created_by_uid, creation_request_id)
);
create index if not exists groups_public_idx on public.groups (status, privacy, created_at desc);

create table if not exists public.group_members (
  group_id text not null references public.groups(id) on delete cascade,
  user_uid text not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('member', 'moderator', 'admin', 'owner')),
  joined_at timestamptz not null default now(),
  member_data jsonb not null default '{}'::jsonb,
  primary key (group_id, user_uid)
);
create index if not exists group_members_user_idx on public.group_members (user_uid, joined_at desc);

create table if not exists public.posts (
  id text primary key check (char_length(id) between 1 and 1500 and position('/' in id) = 0),
  owner_uid text references public.profiles(id) on delete set null,
  text text not null default '',
  mentions jsonb not null default '[]'::jsonb,
  links jsonb not null default '[]'::jsonb,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  status text not null default 'published' check (status in ('draft', 'published', 'hidden', 'archived')),
  media_id uuid,
  media_path text not null default '',
  media_url text not null default '',
  media_kind text check (media_kind is null or media_kind in ('image', 'video', 'file')),
  like_count integer not null default 0 check (like_count >= 0),
  comment_count integer not null default 0 check (comment_count >= 0),
  moderation jsonb not null default '{}'::jsonb,
  post_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_public_feed_idx on public.posts (created_at desc) where status = 'published' and visibility = 'public';
create index if not exists posts_owner_feed_idx on public.posts (owner_uid, created_at desc);

create table if not exists public.comments (
  id text primary key check (char_length(id) between 1 and 1500 and position('/' in id) = 0),
  post_id text not null references public.posts(id) on delete cascade,
  owner_uid text references public.profiles(id) on delete set null,
  text text not null default '',
  status text not null default 'published' check (status in ('published', 'hidden', 'archived')),
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  moderation jsonb not null default '{}'::jsonb,
  comment_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists comments_post_feed_idx on public.comments (post_id, created_at desc) where status = 'published' and visibility = 'public';

create table if not exists public.likes (
  id text primary key,
  user_uid text not null references public.profiles(id) on delete cascade,
  post_id text not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_uid, post_id)
);
create index if not exists likes_post_idx on public.likes (post_id, created_at desc);

create table if not exists public.follows (
  id text primary key,
  follower_uid text not null references public.profiles(id) on delete cascade,
  following_uid text not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (follower_uid <> following_uid),
  unique (follower_uid, following_uid)
);
create index if not exists follows_following_idx on public.follows (following_uid, created_at desc);
create index if not exists follows_follower_idx on public.follows (follower_uid, created_at desc);

create table if not exists public.reports (
  id text primary key check (char_length(id) between 1 and 1500 and position('/' in id) = 0),
  reporter_uid text references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('post', 'comment', 'user', 'group')),
  target_id text not null,
  reason text not null default '',
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'reviewed', 'actioned', 'dismissed')),
  resolution text not null default '',
  reviewed_by text references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  report_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reports_recent_idx on public.reports (created_at desc);

create table if not exists public.wallets (
  user_uid text primary key references public.profiles(id) on delete cascade,
  balance integer not null default 0 check (balance between 0 and 1000000000),
  schema_version integer not null default 1,
  initial_grant_applied boolean not null default false,
  initial_grant_applied_at timestamptz,
  wallet_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wallet_transactions (
  id text primary key,
  wallet_uid text not null references public.wallets(user_uid) on delete cascade,
  type text not null,
  amount integer not null,
  balance_before integer not null check (balance_before between 0 and 1000000000),
  balance_after integer not null check (balance_after between 0 and 1000000000),
  reason text not null default '',
  created_by text references public.profiles(id) on delete set null,
  created_by_role text,
  request_id uuid,
  reference_id text,
  transaction_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists wallet_transactions_request_idx on public.wallet_transactions (wallet_uid, type, request_id) where request_id is not null;
create unique index if not exists wallet_transactions_reference_idx on public.wallet_transactions (wallet_uid, type, reference_id) where reference_id is not null;
create index if not exists wallet_transactions_recent_idx on public.wallet_transactions (wallet_uid, created_at desc);

create table if not exists public.store_purchases (
  wallet_uid text not null references public.wallets(user_uid) on delete cascade,
  item_id text not null,
  title text not null default '',
  cost integer not null check (cost between 0 and 1000000),
  purchased_at timestamptz not null default now(),
  purchase_data jsonb not null default '{}'::jsonb,
  primary key (wallet_uid, item_id)
);

create table if not exists public.admin_logs (
  id text primary key,
  actor_uid text references public.profiles(id) on delete set null,
  actor_role text not null default 'member',
  action text not null,
  resource_type text not null,
  resource_id text not null default '',
  details jsonb not null default '{}'::jsonb,
  request_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists admin_logs_recent_idx on public.admin_logs (created_at desc);

create table if not exists public.media_objects (
  media_id uuid primary key,
  owner_uid text not null references public.profiles(id) on delete cascade,
  purpose text not null check (purpose in ('profile-avatar', 'profile-cover', 'post-media', 'chat-media', 'admin-asset', 'group-image')),
  bucket text not null default 'anmessa-files',
  path text not null unique,
  canonical_url text not null default '',
  content_type text not null,
  media_kind text not null check (media_kind in ('image', 'video', 'file')),
  size_bytes bigint not null check (size_bytes > 0),
  max_bytes bigint not null check (max_bytes > 0),
  file_name text not null default '',
  collection_name text not null default '',
  record_id text not null default '',
  conversation_id text not null default '',
  conversation_kind text not null default '',
  record_type text not null default '',
  record_field text not null default '',
  status text not null default 'pending' check (status in ('pending', 'complete', 'failed', 'expired', 'rejected', 'deleting', 'deleted')),
  expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  check (bucket = 'anmessa-files'),
  check (path !~ '(^/|\\|%2[fF]|%5[cC]|(^|/)\.\.?(/|$))')
);
create index if not exists media_owner_status_idx on public.media_objects (owner_uid, status, created_at desc);

alter table public.profiles
  add constraint profiles_avatar_media_fk foreign key (avatar_media_id) references public.media_objects(media_id) on delete set null;
alter table public.profiles
  add constraint profiles_cover_media_fk foreign key (cover_media_id) references public.media_objects(media_id) on delete set null;
alter table public.catalog_items
  add constraint catalog_items_media_fk foreign key (image_media_id) references public.media_objects(media_id) on delete set null;
alter table public.groups
  add constraint groups_media_fk foreign key (image_media_id) references public.media_objects(media_id) on delete set null;
alter table public.posts
  add constraint posts_media_fk foreign key (media_id) references public.media_objects(media_id) on delete set null;

create table if not exists public.user_preferences (
  user_uid text primary key references public.profiles(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_conversations (
  id text primary key check (char_length(id) between 1 and 1500 and position('/' in id) = 0),
  kind text not null check (kind in ('direct', 'group')),
  direct_key text unique,
  group_id text references public.groups(id) on delete set null,
  title text not null default '',
  created_by text references public.profiles(id) on delete set null,
  conversation_data jsonb not null default '{}'::jsonb,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'direct' and group_id is null) or kind = 'group')
);
create index if not exists chat_conversations_recent_idx on public.chat_conversations (last_message_at desc nulls last, updated_at desc);

create table if not exists public.chat_members (
  conversation_id text not null references public.chat_conversations(id) on delete cascade,
  user_uid text not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('member', 'moderator', 'admin', 'owner')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  muted boolean not null default false,
  blocked boolean not null default false,
  member_data jsonb not null default '{}'::jsonb,
  primary key (conversation_id, user_uid)
);
create index if not exists chat_members_user_idx on public.chat_members (user_uid, joined_at desc);

create table if not exists public.chat_messages (
  id text primary key check (char_length(id) between 1 and 1500 and position('/' in id) = 0),
  conversation_id text not null references public.chat_conversations(id) on delete cascade,
  sender_uid text references public.profiles(id) on delete set null,
  message_type text not null default 'text' check (message_type in ('text', 'sticker', 'voice', 'image', 'video', 'file', 'system')),
  body text not null default '',
  media_id uuid references public.media_objects(media_id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_feed_idx on public.chat_messages (conversation_id, created_at desc);

create table if not exists public.notifications (
  id text primary key,
  recipient_uid text not null references public.profiles(id) on delete cascade,
  actor_uid text references public.profiles(id) on delete set null,
  notification_type text not null default 'system',
  title text not null default '',
  body text not null default '',
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_recipient_recent_idx on public.notifications (recipient_uid, created_at desc);

create table if not exists public.push_subscriptions (
  id text primary key,
  owner_uid text not null references public.profiles(id) on delete cascade,
  endpoint_hash text not null unique,
  subscription jsonb not null,
  platform text not null default 'web' check (platform in ('web', 'android', 'ios')),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_owner_idx on public.push_subscriptions (owner_uid, enabled);

create or replace function public.current_profile_id()
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.id from public.profiles p
  where p.auth_user_id = auth.uid() and p.disabled = false
  limit 1;
$$;

create or replace function public.current_profile_role()
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.role from public.profiles p
  where p.auth_user_id = auth.uid() and p.disabled = false
  limit 1;
$$;

create or replace function public.bootstrap_profile(
  p_auth_user_id uuid,
  p_email text,
  p_display_name text,
  p_photo_url text,
  p_email_verified boolean
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles%rowtype;
  v_candidate_count integer := 0;
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_uid text;
begin
  select * into v_profile from public.profiles where auth_user_id = p_auth_user_id for update;
  if not found and p_email_verified and v_email is not null then
    select count(*) into v_candidate_count
    from public.profiles p
    where p.auth_user_id is null and lower(p.email) = v_email;
    if v_candidate_count = 1 then
      select * into v_profile from public.profiles p
      where p.auth_user_id is null and lower(p.email) = v_email
      for update;
      if v_profile.disabled then
        raise exception using errcode = '42501', message = 'account_disabled';
      end if;
      update public.profiles p set auth_user_id = p_auth_user_id,
        display_name = case when trim(coalesce(p_display_name, '')) <> '' then left(trim(p_display_name), 60) else p.display_name end,
        photo_url = case when trim(coalesce(p_photo_url, '')) <> '' then left(trim(p_photo_url), 2048) else p.photo_url end,
        email = coalesce(v_email, p.email), last_sign_in_at = now(), updated_at = now()
      where p.id = v_profile.id returning * into v_profile;
    elsif v_candidate_count > 1 then
      raise exception using errcode = '23505', message = 'legacy_email_not_unique';
    end if;
  end if;

  if v_profile.id is null then
    v_uid := p_auth_user_id::text;
    insert into public.profiles (id, auth_user_id, email, display_name, photo_url, last_sign_in_at)
    values (v_uid, p_auth_user_id, v_email, left(trim(coalesce(p_display_name, '')), 60), left(trim(coalesce(p_photo_url, '')), 2048), now())
    on conflict (auth_user_id) do update set
      email = coalesce(excluded.email, profiles.email),
      display_name = case when excluded.display_name <> '' then excluded.display_name else profiles.display_name end,
      photo_url = case when excluded.photo_url <> '' then excluded.photo_url else profiles.photo_url end,
      last_sign_in_at = now(), updated_at = now()
    returning * into v_profile;
  elsif v_profile.disabled then
    raise exception using errcode = '42501', message = 'account_disabled';
  else
    update public.profiles p set
      email = coalesce(v_email, p.email),
      display_name = case when trim(coalesce(p_display_name, '')) <> '' then left(trim(p_display_name), 60) else p.display_name end,
      photo_url = case when trim(coalesce(p_photo_url, '')) <> '' then left(trim(p_photo_url), 2048) else p.photo_url end,
      last_sign_in_at = now(), updated_at = now()
    where p.id = v_profile.id returning * into v_profile;
  end if;
  return jsonb_build_object(
    'uid', v_profile.id, 'authUserId', v_profile.auth_user_id, 'role', v_profile.role,
    'visibility', v_profile.visibility, 'bio', v_profile.bio, 'coverURL', v_profile.cover_url,
    'avatarMediaId', v_profile.avatar_media_id, 'coverMediaId', v_profile.cover_media_id,
    'displayName', v_profile.display_name, 'photoURL', v_profile.photo_url,
    'email', v_profile.email, 'disabled', v_profile.disabled
  );
end;
$$;

create or replace function public.get_or_create_wallet(p_user_uid text, p_initial_grant boolean default false)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet public.wallets%rowtype;
  v_granted boolean := false;
  v_after integer;
begin
  if not exists (select 1 from public.profiles where id = p_user_uid and disabled = false) then
    raise exception using errcode = '42501', message = 'account_not_available';
  end if;
  insert into public.wallets (user_uid, balance) values (p_user_uid, 0) on conflict (user_uid) do nothing;
  select * into v_wallet from public.wallets where user_uid = p_user_uid for update;
  if v_wallet.balance < 0 or v_wallet.balance > 1000000000 then
    raise exception using errcode = '23514', message = 'invalid_wallet_balance';
  end if;
  if p_initial_grant and not v_wallet.initial_grant_applied
    and not exists (select 1 from public.wallet_transactions where wallet_uid = p_user_uid and id = 'initial-owner-grant-v1') then
    v_after := v_wallet.balance + 20000;
    if v_after > 1000000000 then raise exception using errcode = '23514', message = 'wallet_balance_limit'; end if;
    update public.wallets set balance = v_after, initial_grant_applied = true,
      initial_grant_applied_at = now(), updated_at = now()
    where user_uid = p_user_uid returning * into v_wallet;
    insert into public.wallet_transactions (id, wallet_uid, type, amount, balance_before, balance_after, reason, created_by, transaction_data)
    values ('initial-owner-grant-v1', p_user_uid, 'grant', 20000, v_after - 20000, v_after,
      'designated-owner-initial-credit', null, jsonb_build_object('createdBy', 'system'));
    v_granted := true;
  end if;
  return jsonb_build_object('balance', v_wallet.balance, 'granted', v_granted);
end;
$$;

create or replace function public.grant_wallet_coins(
  p_actor_uid text, p_target_uid text, p_amount integer, p_reason text, p_request_id uuid
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet public.wallets%rowtype;
  v_existing public.wallet_transactions%rowtype;
  v_before integer;
  v_after integer;
  v_owner text;
begin
  select value ->> 'uid' into v_owner from public.system_settings where key = 'project_owner';
  if v_owner is distinct from p_actor_uid
    or not exists (select 1 from public.profiles where id = p_actor_uid and role = 'owner' and disabled = false) then
    raise exception using errcode = '42501', message = 'owner_only';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 1000000 or p_reason is null or char_length(trim(p_reason)) < 5 or char_length(trim(p_reason)) > 200 then
    raise exception using errcode = '22023', message = 'invalid_grant';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_uid and disabled = false) then
    raise exception using errcode = 'P0002', message = 'target_not_found_or_disabled';
  end if;
  insert into public.wallets (user_uid, balance) values (p_target_uid, 0) on conflict (user_uid) do nothing;
  select * into v_wallet from public.wallets where user_uid = p_target_uid for update;
  select * into v_existing from public.wallet_transactions
    where wallet_uid = p_target_uid and type = 'admin_grant' and request_id = p_request_id;
  if found then
    if v_existing.created_by is distinct from p_actor_uid or v_existing.amount <> p_amount or v_existing.reason <> trim(p_reason) then
      raise exception using errcode = '23505', message = 'grant_request_conflict';
    end if;
    return jsonb_build_object('uid', p_target_uid, 'amount', p_amount, 'balance', v_wallet.balance, 'alreadyApplied', true);
  end if;
  v_before := v_wallet.balance;
  v_after := v_before + p_amount;
  if v_after > 1000000000 then raise exception using errcode = '23514', message = 'wallet_balance_limit'; end if;
  update public.wallets set balance = v_after, updated_at = now() where user_uid = p_target_uid;
  insert into public.wallet_transactions (id, wallet_uid, type, amount, balance_before, balance_after, reason, created_by, created_by_role, request_id)
  values ('admin-grant-' || p_request_id::text, p_target_uid, 'admin_grant', p_amount, v_before, v_after, trim(p_reason), p_actor_uid, 'owner', p_request_id);
  insert into public.admin_logs (id, actor_uid, actor_role, action, resource_type, resource_id, details, request_id)
  values (gen_random_uuid()::text, p_actor_uid, 'owner', 'wallet.coins.grant', 'wallets', p_target_uid,
    jsonb_build_object('amount', p_amount, 'balanceBefore', v_before, 'balanceAfter', v_after, 'reason', trim(p_reason), 'requestId', p_request_id), p_request_id);
  return jsonb_build_object('uid', p_target_uid, 'amount', p_amount, 'balance', v_after, 'alreadyApplied', false);
end;
$$;

create or replace function public.purchase_store_item(p_user_uid text, p_item_id text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet public.wallets%rowtype;
  v_item public.catalog_items%rowtype;
  v_purchase public.store_purchases%rowtype;
  v_cost integer;
  v_after integer;
begin
  if not exists (select 1 from public.profiles where id = p_user_uid and disabled = false) then
    raise exception using errcode = '42501', message = 'account_not_available';
  end if;
  select * into v_item from public.catalog_items where collection_name = 'store_items' and id = p_item_id and status = 'published';
  if not found then raise exception using errcode = 'P0002', message = 'store_item_not_found'; end if;
  begin v_cost := (v_item.data ->> 'cost')::integer; exception when others then raise exception using errcode = '23514', message = 'invalid_store_price'; end;
  if v_cost < 0 or v_cost > 1000000 then raise exception using errcode = '23514', message = 'invalid_store_price'; end if;
  insert into public.wallets (user_uid, balance) values (p_user_uid, 0) on conflict (user_uid) do nothing;
  select * into v_wallet from public.wallets where user_uid = p_user_uid for update;
  select * into v_purchase from public.store_purchases where wallet_uid = p_user_uid and item_id = p_item_id;
  if found then return jsonb_build_object('balance', v_wallet.balance, 'itemId', p_item_id, 'cost', v_cost, 'alreadyOwned', true); end if;
  if v_wallet.balance < v_cost then raise exception using errcode = '23514', message = 'insufficient_wallet_balance'; end if;
  v_after := v_wallet.balance - v_cost;
  update public.wallets set balance = v_after, updated_at = now() where user_uid = p_user_uid;
  insert into public.store_purchases (wallet_uid, item_id, title, cost)
  values (p_user_uid, p_item_id, left(coalesce(v_item.title, ''), 500), v_cost);
  insert into public.wallet_transactions (id, wallet_uid, type, amount, balance_before, balance_after, reference_id)
  values ('store-item-' || md5(p_user_uid || ':' || p_item_id), p_user_uid, 'store_purchase', -v_cost, v_wallet.balance, v_after, p_item_id);
  return jsonb_build_object('balance', v_after, 'itemId', p_item_id, 'cost', v_cost, 'alreadyOwned', false);
end;
$$;

create or replace function public.create_paid_group(p_user_uid text, p_name text, p_description text, p_request_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_wallet public.wallets%rowtype;
  v_group public.groups%rowtype;
  v_existing public.wallet_transactions%rowtype;
  v_group_id text := md5(p_user_uid || ':' || p_request_id::text);
  v_after integer;
begin
  if not exists (select 1 from public.profiles where id = p_user_uid and disabled = false) then
    raise exception using errcode = '42501', message = 'account_not_available';
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 1 or char_length(p_name) > 50 or char_length(coalesce(p_description, '')) > 1000 then
    raise exception using errcode = '22023', message = 'invalid_group_input';
  end if;
  select * into v_group from public.groups where created_by_uid = p_user_uid and creation_request_id = p_request_id;
  if found then
    select * into v_wallet from public.wallets where user_uid = p_user_uid;
    return jsonb_build_object('balance', coalesce(v_wallet.balance, 0), 'group', jsonb_build_object(
      'id', v_group.id, 'title', v_group.title, 'description', v_group.description,
      'status', v_group.status, 'privacy', v_group.privacy, 'staffOnly', v_group.staff_only,
      'memberCount', v_group.member_count, 'count', v_group.member_count,
      'ownerUid', coalesce(v_group.owner_uid, v_group.created_by_uid), 'createdByUid', v_group.created_by_uid
    ), 'alreadyCreated', true);
  end if;
  insert into public.wallets (user_uid, balance) values (p_user_uid, 0) on conflict (user_uid) do nothing;
  select * into v_wallet from public.wallets where user_uid = p_user_uid for update;
  select * into v_existing from public.wallet_transactions where wallet_uid = p_user_uid and type = 'group_creation' and request_id = p_request_id;
  if found then raise exception using errcode = '23514', message = 'group_request_conflict'; end if;
  if v_wallet.balance < 20 then raise exception using errcode = '23514', message = 'insufficient_wallet_balance'; end if;
  v_after := v_wallet.balance - 20;
  insert into public.groups (id, title, description, status, privacy, staff_only, member_count, owner_uid, created_by_uid, creation_request_id, group_data)
  values (v_group_id, trim(p_name), trim(coalesce(p_description, '')), 'published', 'public', false, 1, p_user_uid, p_user_uid, p_request_id,
    jsonb_build_object('userOwned', true, 'createdByUid', p_user_uid, 'creationRequestId', p_request_id));
  insert into public.group_members (group_id, user_uid, role) values (v_group_id, p_user_uid, 'owner');
  update public.wallets set balance = v_after, updated_at = now() where user_uid = p_user_uid;
  insert into public.wallet_transactions (id, wallet_uid, type, amount, balance_before, balance_after, reference_id, request_id)
  values ('group-create-' || p_request_id::text, p_user_uid, 'group_creation', -20, v_wallet.balance, v_after, v_group_id, p_request_id);
  select * into v_group from public.groups where id = v_group_id;
  return jsonb_build_object('balance', v_after, 'group', jsonb_build_object(
    'id', v_group.id, 'title', v_group.title, 'description', v_group.description,
    'status', v_group.status, 'privacy', v_group.privacy, 'staffOnly', v_group.staff_only,
    'memberCount', v_group.member_count, 'count', v_group.member_count,
    'ownerUid', v_group.owner_uid, 'createdByUid', v_group.created_by_uid
  ), 'alreadyCreated', false);
end;
$$;

create or replace function public.toggle_post_like(p_user_uid text, p_post_id text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_post public.posts%rowtype;
  v_deleted text;
  v_liked boolean;
  v_count integer;
  v_like_id text := md5(p_user_uid || ':' || p_post_id);
begin
  select * into v_post from public.posts where id = p_post_id and status = 'published' and visibility = 'public' for update;
  if not found then raise exception using errcode = 'P0002', message = 'public_post_not_found'; end if;
  delete from public.likes where user_uid = p_user_uid and post_id = p_post_id returning id into v_deleted;
  if v_deleted is not null then
    v_liked := false;
  else
    insert into public.likes (id, user_uid, post_id) values (v_like_id, p_user_uid, p_post_id)
    on conflict (user_uid, post_id) do nothing;
    v_liked := found;
  end if;
  select count(*)::integer into v_count from public.likes where post_id = p_post_id;
  update public.posts set like_count = v_count, updated_at = now() where id = p_post_id;
  return jsonb_build_object('postId', p_post_id, 'liked', v_liked, 'likeCount', v_count);
end;
$$;

create or replace function public.toggle_follow(p_follower_uid text, p_following_uid text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_deleted text;
  v_following boolean;
  v_follow_id text := md5(p_follower_uid || ':' || p_following_uid);
begin
  if p_follower_uid = p_following_uid then raise exception using errcode = '22023', message = 'cannot_follow_self'; end if;
  if not exists (select 1 from public.profiles where id = p_following_uid and disabled = false) then raise exception using errcode = 'P0002', message = 'profile_not_found'; end if;
  delete from public.follows where follower_uid = p_follower_uid and following_uid = p_following_uid returning id into v_deleted;
  if v_deleted is not null then v_following := false;
  else
    insert into public.follows (id, follower_uid, following_uid) values (v_follow_id, p_follower_uid, p_following_uid)
    on conflict (follower_uid, following_uid) do nothing;
    v_following := found;
  end if;
  return jsonb_build_object('targetUid', p_following_uid, 'following', v_following);
end;
$$;

create or replace function public.add_post_comment(p_user_uid text, p_post_id text, p_text text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_post public.posts%rowtype;
  v_profile public.profiles%rowtype;
  v_comment_id text := gen_random_uuid()::text;
begin
  if char_length(trim(coalesce(p_text, ''))) < 1 or char_length(p_text) > 4000 then raise exception using errcode = '22023', message = 'invalid_comment'; end if;
  select * into v_post from public.posts where id = p_post_id and status = 'published' and visibility = 'public' for update;
  if not found then raise exception using errcode = 'P0002', message = 'public_post_not_found'; end if;
  select * into v_profile from public.profiles where id = p_user_uid and disabled = false;
  if not found then raise exception using errcode = '42501', message = 'account_not_available'; end if;
  insert into public.comments (id, post_id, owner_uid, text, status, visibility) values (v_comment_id, p_post_id, p_user_uid, trim(p_text), 'published', 'public');
  update public.posts set comment_count = comment_count + 1, updated_at = now() where id = p_post_id;
  return jsonb_build_object('id', v_comment_id, 'ownerUid', p_user_uid, 'postId', p_post_id,
    'name', coalesce(nullif(v_profile.display_name, ''), split_part(coalesce(v_profile.email, ''), '@', 1), 'عضو انميسا'),
    'img', v_profile.photo_url, 'text', trim(p_text), 'createdAt', now());
end;
$$;

create or replace function public.claim_project_owner(p_user_uid text, p_verified_google boolean)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.profiles%rowtype;
  v_previous text;
  v_previous_owners jsonb;
begin
  select * into v_profile from public.profiles where id = p_user_uid and disabled = false for update;
  if not found or lower(coalesce(v_profile.email, '')) <> 'alwealialhse@gmail.com' or not p_verified_google then
    raise exception using errcode = '42501', message = 'designated_google_owner_required';
  end if;
  select value ->> 'uid' into v_previous from public.system_settings where key = 'project_owner' for update;
  select coalesce(jsonb_agg(id), '[]'::jsonb) into v_previous_owners from public.profiles where role = 'owner' and id <> p_user_uid;
  update public.profiles set role = 'member', updated_at = now() where role = 'owner' and id <> p_user_uid;
  update public.profiles set role = 'owner', updated_at = now() where id = p_user_uid;
  insert into public.system_settings (key, value, updated_by)
  values ('project_owner', jsonb_build_object('uid', p_user_uid, 'email', lower(v_profile.email)), p_user_uid)
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into public.admin_logs (id, actor_uid, actor_role, action, resource_type, resource_id, details)
  values (gen_random_uuid()::text, p_user_uid, 'owner', case when v_previous is null then 'owner.bootstrap' else 'owner.designated-recovery' end,
    'system_settings', 'project_owner', jsonb_build_object('email', lower(v_profile.email), 'demotedOwnerUids', v_previous_owners));
  return jsonb_build_object('uid', p_user_uid, 'role', 'owner', 'previousOwnerUid', v_previous, 'previousOwnersDemoted', jsonb_array_length(v_previous_owners));
end;
$$;

-- All privileged mutation RPCs are callable only by the Edge Function service role.
revoke all on function public.bootstrap_profile(uuid, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.get_or_create_wallet(text, boolean) from public, anon, authenticated;
revoke all on function public.grant_wallet_coins(text, text, integer, text, uuid) from public, anon, authenticated;
revoke all on function public.purchase_store_item(text, text) from public, anon, authenticated;
revoke all on function public.create_paid_group(text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.toggle_post_like(text, text) from public, anon, authenticated;
revoke all on function public.toggle_follow(text, text) from public, anon, authenticated;
revoke all on function public.add_post_comment(text, text, text) from public, anon, authenticated;
revoke all on function public.claim_project_owner(text, boolean) from public, anon, authenticated;
grant execute on function public.bootstrap_profile(uuid, text, text, text, boolean) to service_role;
grant execute on function public.get_or_create_wallet(text, boolean) to service_role;
grant execute on function public.grant_wallet_coins(text, text, integer, text, uuid) to service_role;
grant execute on function public.purchase_store_item(text, text) to service_role;
grant execute on function public.create_paid_group(text, text, text, uuid) to service_role;
grant execute on function public.toggle_post_like(text, text) to service_role;
grant execute on function public.toggle_follow(text, text) to service_role;
grant execute on function public.add_post_comment(text, text, text) to service_role;
grant execute on function public.claim_project_owner(text, boolean) to service_role;

create or replace function public.current_profile_id()
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.id from public.profiles p where p.auth_user_id = auth.uid() and p.disabled = false limit 1;
$$;
create or replace function public.current_profile_role()
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.role from public.profiles p where p.auth_user_id = auth.uid() and p.disabled = false limit 1;
$$;
revoke all on function public.current_profile_id() from public;
revoke all on function public.current_profile_role() from public;
grant execute on function public.current_profile_id() to anon, authenticated;
grant execute on function public.current_profile_role() to authenticated;

alter table public.profiles enable row level security;
alter table public.system_settings enable row level security;
alter table public.catalog_items enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;
alter table public.follows enable row level security;
alter table public.reports enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.store_purchases enable row level security;
alter table public.admin_logs enable row level security;
alter table public.media_objects enable row level security;
alter table public.user_preferences enable row level security;
alter table public.chat_conversations enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;

-- Keep profile email, role and moderation fields off the public client API.
revoke all on public.profiles from anon, authenticated;
grant select (id, display_name, photo_url, bio, visibility, avatar_media_id, cover_media_id, cover_url, created_at, updated_at) on public.profiles to anon, authenticated;
create policy profiles_public_or_self_read on public.profiles
  for select to anon, authenticated
  using (visibility = 'public' or auth_user_id = auth.uid());
create or replace view public.public_profiles with (security_invoker = true) as
  select id, display_name, photo_url, bio, visibility, avatar_media_id, cover_media_id, cover_url, created_at, updated_at
  from public.profiles;
revoke all on public.public_profiles from public;
grant select on public.public_profiles to anon, authenticated;

revoke all on public.system_settings from anon, authenticated;
revoke all on public.catalog_items from anon, authenticated;
grant select on public.catalog_items to anon, authenticated;
create policy catalog_public_read on public.catalog_items
  for select to anon, authenticated using (status = 'published');

revoke all on public.groups from anon, authenticated;
grant select on public.groups to anon, authenticated;
create policy groups_public_or_member_read on public.groups
  for select to anon, authenticated
  using (
    status = 'published' and privacy = 'public'
    or owner_uid = public.current_profile_id()
    or created_by_uid = public.current_profile_id()
    or exists (select 1 from public.group_members gm where gm.group_id = groups.id and gm.user_uid = public.current_profile_id())
  );
revoke all on public.group_members from anon, authenticated;
grant select on public.group_members to authenticated;
create policy group_members_self_read on public.group_members
  for select to authenticated using (user_uid = public.current_profile_id());

revoke all on public.posts from anon, authenticated;
grant select on public.posts to anon, authenticated;
create policy posts_public_read on public.posts
  for select to anon, authenticated
  using (status = 'published' and visibility = 'public');

revoke all on public.comments from anon, authenticated;
grant select on public.comments to anon, authenticated;
create policy comments_public_read on public.comments
  for select to anon, authenticated
  using (status = 'published' and visibility = 'public' and exists (
    select 1 from public.posts p where p.id = comments.post_id and p.status = 'published' and p.visibility = 'public'
  ));

revoke all on public.likes from anon, authenticated;
grant select on public.likes to authenticated;
create policy likes_self_read on public.likes for select to authenticated using (user_uid = public.current_profile_id());
revoke all on public.follows from anon, authenticated;
grant select on public.follows to authenticated;
create policy follows_self_read on public.follows for select to authenticated using (follower_uid = public.current_profile_id() or following_uid = public.current_profile_id());

revoke all on public.reports, public.wallets, public.wallet_transactions, public.store_purchases, public.admin_logs, public.media_objects from anon, authenticated;
revoke all on public.user_preferences from anon, authenticated;
revoke all on public.chat_conversations, public.chat_members, public.chat_messages from anon, authenticated;
grant select on public.chat_conversations, public.chat_members, public.chat_messages to authenticated;
create policy chat_conversations_member_read on public.chat_conversations
  for select to authenticated using (exists (
    select 1 from public.chat_members cm where cm.conversation_id = chat_conversations.id and cm.user_uid = public.current_profile_id()
  ));
create policy chat_members_self_read on public.chat_members
  for select to authenticated using (user_uid = public.current_profile_id());
create policy chat_messages_member_read on public.chat_messages
  for select to authenticated using (exists (
    select 1 from public.chat_members cm where cm.conversation_id = chat_messages.conversation_id and cm.user_uid = public.current_profile_id()
  ));

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_own_read on public.notifications
  for select to authenticated using (recipient_uid = public.current_profile_id());
create policy notifications_own_mark_read on public.notifications
  for update to authenticated using (recipient_uid = public.current_profile_id())
  with check (recipient_uid = public.current_profile_id());

revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
create policy push_subscriptions_own_access on public.push_subscriptions
  for all to authenticated using (owner_uid = public.current_profile_id()) with check (owner_uid = public.current_profile_id());

-- Explicit service-role privileges for the Edge Function backend.
grant all on public.profiles, public.system_settings, public.catalog_items, public.groups, public.group_members,
  public.posts, public.comments, public.likes, public.follows, public.reports, public.wallets,
  public.wallet_transactions, public.store_purchases, public.admin_logs, public.media_objects,
  public.user_preferences, public.chat_conversations, public.chat_members, public.chat_messages,
  public.notifications, public.push_subscriptions to service_role;

-- Supabase Storage remains private; Edge Functions issue signed upload/read URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('anmessa-files', 'anmessa-files', false, 52428800,
  array['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','application/pdf','text/plain','application/zip']::text[])
on conflict (id) do update set name = excluded.name, public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Publish user notifications to Realtime when the standard Supabase publication exists.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;

commit;
