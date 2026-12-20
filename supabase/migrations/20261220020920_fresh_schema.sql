-- Fresh Supabase schema for the NICKsd client. This migration intentionally
-- creates structure only; no legacy application rows are imported.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE public.profiles (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 128 AND position('/' IN id) = 0),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  email text,
  display_name text NOT NULL DEFAULT '',
  photo_url text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  avatar_media_id uuid,
  cover_media_id uuid,
  cover_url text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('guest','member','moderator','admin','owner')),
  disabled boolean NOT NULL DEFAULT false,
  profile_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_sign_in_at timestamptz
);
CREATE INDEX profiles_email_lower_idx ON public.profiles (lower(email));
CREATE INDEX profiles_public_name_idx ON public.profiles (display_name) WHERE visibility = 'public';

CREATE TABLE public.system_settings (
  key text PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 100),
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.catalog_items (
  collection_name text NOT NULL CHECK (collection_name IN (
    'anime','manga','seasons','news','events','characters','companies','people',
    'quotes','promotions','home_banners','stories','staff','support_faqs','store_items'
  )),
  id text NOT NULL CHECK (char_length(id) BETWEEN 1 AND 1500 AND position('/' IN id) = 0),
  title text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  position integer,
  image_media_id uuid,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_name,id)
);
CREATE INDEX catalog_items_published_idx ON public.catalog_items (collection_name,status,position,updated_at DESC);

CREATE TABLE public.groups (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 1500 AND position('/' IN id) = 0),
  title text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived','hidden')),
  privacy text NOT NULL DEFAULT 'public' CHECK (privacy IN ('public','private')),
  staff_only boolean NOT NULL DEFAULT false,
  member_count integer NOT NULL DEFAULT 0 CHECK (member_count >= 0),
  owner_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  creation_request_id uuid,
  image_media_id uuid,
  image_url text NOT NULL DEFAULT '',
  group_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (created_by_uid,creation_request_id)
);
CREATE INDEX groups_public_idx ON public.groups (status,privacy,created_at DESC);

CREATE TABLE public.group_members (
  group_id text NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','moderator','admin','owner')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  member_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (group_id,user_uid)
);
CREATE INDEX group_members_user_idx ON public.group_members (user_uid,joined_at DESC);

CREATE TABLE public.media_objects (
  media_id uuid PRIMARY KEY,
  owner_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('profile-avatar','profile-cover','post-media','chat-media','admin-asset','group-image')),
  bucket text NOT NULL DEFAULT 'anmessa-files' CHECK (bucket = 'anmessa-files'),
  path text NOT NULL UNIQUE CHECK (
    path !~ '(^/|%2[fF]|%5[cC]|(^|/)[.]{1,2}(/|$))' AND position(chr(92) in path) = 0
  ),
  canonical_url text NOT NULL DEFAULT '',
  content_type text NOT NULL,
  media_kind text NOT NULL CHECK (media_kind IN ('image','video','file')),
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  max_bytes bigint NOT NULL CHECK (max_bytes > 0),
  file_name text NOT NULL DEFAULT '',
  collection_name text NOT NULL DEFAULT '',
  record_id text NOT NULL DEFAULT '',
  conversation_id text NOT NULL DEFAULT '',
  conversation_kind text NOT NULL DEFAULT '',
  record_type text NOT NULL DEFAULT '',
  record_field text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','complete','failed','expired','rejected','deleting','deleted')),
  expires_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_owner_status_idx ON public.media_objects (owner_uid,status,created_at DESC);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_avatar_media_fk FOREIGN KEY (avatar_media_id) REFERENCES public.media_objects(media_id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_cover_media_fk FOREIGN KEY (cover_media_id) REFERENCES public.media_objects(media_id) ON DELETE SET NULL;
ALTER TABLE public.catalog_items ADD CONSTRAINT catalog_items_media_fk FOREIGN KEY (image_media_id) REFERENCES public.media_objects(media_id) ON DELETE SET NULL;
ALTER TABLE public.groups ADD CONSTRAINT groups_media_fk FOREIGN KEY (image_media_id) REFERENCES public.media_objects(media_id) ON DELETE SET NULL;

CREATE TABLE public.posts (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 1500 AND position('/' IN id) = 0),
  owner_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  text text NOT NULL DEFAULT '',
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  links jsonb NOT NULL DEFAULT '[]'::jsonb,
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','hidden','archived')),
  media_id uuid REFERENCES public.media_objects(media_id) ON DELETE SET NULL,
  media_path text NOT NULL DEFAULT '',
  media_url text NOT NULL DEFAULT '',
  media_kind text CHECK (media_kind IS NULL OR media_kind IN ('image','video','file')),
  like_count integer NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  comment_count integer NOT NULL DEFAULT 0 CHECK (comment_count >= 0),
  moderation jsonb NOT NULL DEFAULT '{}'::jsonb,
  post_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX posts_public_feed_idx ON public.posts (created_at DESC) WHERE status = 'published' AND visibility = 'public';
CREATE INDEX posts_owner_feed_idx ON public.posts (owner_uid,created_at DESC);

CREATE TABLE public.comments (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 1500 AND position('/' IN id) = 0),
  post_id text NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  owner_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  text text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden','archived')),
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  moderation jsonb NOT NULL DEFAULT '{}'::jsonb,
  comment_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_post_feed_idx ON public.comments (post_id,created_at DESC) WHERE status = 'published' AND visibility = 'public';

CREATE TABLE public.likes (
  id text PRIMARY KEY,
  user_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id text NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_uid,post_id)
);
CREATE INDEX likes_post_idx ON public.likes (post_id,created_at DESC);

CREATE TABLE public.follows (
  id text PRIMARY KEY,
  follower_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  following_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (follower_uid <> following_uid),
  UNIQUE (follower_uid,following_uid)
);
CREATE INDEX follows_following_idx ON public.follows (following_uid,created_at DESC);
CREATE INDEX follows_follower_idx ON public.follows (follower_uid,created_at DESC);

CREATE TABLE public.reports (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 1500 AND position('/' IN id) = 0),
  reporter_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (target_type IN ('post','comment','user','group')),
  target_id text NOT NULL,
  reason text NOT NULL DEFAULT '',
  details text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed','actioned','dismissed')),
  resolution text NOT NULL DEFAULT '',
  reviewed_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  report_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_recent_idx ON public.reports (created_at DESC);

CREATE TABLE public.wallets (
  user_uid text PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  balance integer NOT NULL DEFAULT 0 CHECK (balance BETWEEN 0 AND 1000000000),
  schema_version integer NOT NULL DEFAULT 1,
  initial_grant_applied boolean NOT NULL DEFAULT false,
  initial_grant_applied_at timestamptz,
  wallet_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.wallet_transactions (
  id text PRIMARY KEY,
  wallet_uid text NOT NULL REFERENCES public.wallets(user_uid) ON DELETE CASCADE,
  type text NOT NULL,
  amount integer NOT NULL,
  balance_before integer NOT NULL CHECK (balance_before BETWEEN 0 AND 1000000000),
  balance_after integer NOT NULL CHECK (balance_after BETWEEN 0 AND 1000000000),
  reason text NOT NULL DEFAULT '',
  created_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_role text,
  request_id uuid,
  reference_id text,
  transaction_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX wallet_transactions_request_idx ON public.wallet_transactions (wallet_uid,type,request_id) WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX wallet_transactions_reference_idx ON public.wallet_transactions (wallet_uid,type,reference_id) WHERE reference_id IS NOT NULL;
CREATE INDEX wallet_transactions_recent_idx ON public.wallet_transactions (wallet_uid,created_at DESC);

CREATE TABLE public.store_purchases (
  wallet_uid text NOT NULL REFERENCES public.wallets(user_uid) ON DELETE CASCADE,
  item_id text NOT NULL,
  title text NOT NULL DEFAULT '',
  cost integer NOT NULL CHECK (cost BETWEEN 0 AND 1000000),
  purchased_at timestamptz NOT NULL DEFAULT now(),
  purchase_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (wallet_uid,item_id)
);

CREATE TABLE public.admin_logs (
  id text PRIMARY KEY,
  actor_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL DEFAULT 'member',
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_logs_recent_idx ON public.admin_logs (created_at DESC);

CREATE TABLE public.user_preferences (
  user_uid text PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.notifications (
  id text PRIMARY KEY,
  recipient_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  notification_type text NOT NULL DEFAULT 'system',
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_recipient_recent_idx ON public.notifications (recipient_uid,created_at DESC);

CREATE TABLE public.push_subscriptions (
  id text PRIMARY KEY,
  owner_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint_hash text NOT NULL UNIQUE,
  subscription jsonb NOT NULL,
  platform text NOT NULL DEFAULT 'web' CHECK (platform IN ('web','android','ios')),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_owner_idx ON public.push_subscriptions (owner_uid,enabled);

CREATE TABLE public.chat_conversations (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 1500 AND position('/' IN id) = 0),
  kind text NOT NULL CHECK (kind IN ('direct','group')),
  direct_key text UNIQUE,
  group_id text REFERENCES public.groups(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT '',
  created_by text REFERENCES public.profiles(id) ON DELETE SET NULL,
  conversation_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'direct' AND group_id IS NULL) OR kind = 'group')
);
CREATE INDEX chat_conversations_recent_idx ON public.chat_conversations (last_message_at DESC NULLS LAST,updated_at DESC);

CREATE TABLE public.chat_members (
  conversation_id text NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  user_uid text NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('member','moderator','admin','owner')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_read_at timestamptz,
  muted boolean NOT NULL DEFAULT false,
  blocked boolean NOT NULL DEFAULT false,
  member_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (conversation_id,user_uid)
);
CREATE INDEX chat_members_user_idx ON public.chat_members (user_uid,joined_at DESC);

CREATE TABLE public.chat_messages (
  id text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 1500 AND position('/' IN id) = 0),
  conversation_id text NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  sender_uid text REFERENCES public.profiles(id) ON DELETE SET NULL,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text','sticker','voice','image','video','file','system')),
  body text NOT NULL DEFAULT '',
  media_id uuid REFERENCES public.media_objects(media_id) ON DELETE SET NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_feed_idx ON public.chat_messages (conversation_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.id FROM public.profiles p
  WHERE p.auth_user_id = auth.uid() AND p.disabled = false
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_profile_role()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.role FROM public.profiles p
  WHERE p.auth_user_id = auth.uid() AND p.disabled = false
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.bootstrap_profile(
  p_auth_user_id uuid,
  p_email text,
  p_display_name text,
  p_photo_url text,
  p_google_verified boolean
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_candidate_count integer := 0;
  v_email text := nullif(lower(trim(coalesce(p_email,''))),'');
  v_uid text;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE auth_user_id = p_auth_user_id FOR UPDATE;
  IF NOT FOUND AND p_google_verified AND v_email IS NOT NULL THEN
    SELECT count(*) INTO v_candidate_count FROM public.profiles p
    WHERE p.auth_user_id IS NULL AND lower(p.email) = v_email;
    IF v_candidate_count = 1 THEN
      SELECT * INTO v_profile FROM public.profiles p
      WHERE p.auth_user_id IS NULL AND lower(p.email) = v_email FOR UPDATE;
      IF v_profile.disabled THEN
        RAISE EXCEPTION USING errcode = '42501', message = 'account_disabled';
      END IF;
      UPDATE public.profiles p SET auth_user_id = p_auth_user_id,
        display_name = CASE WHEN trim(coalesce(p_display_name,'')) <> '' THEN left(trim(p_display_name),60) ELSE p.display_name END,
        photo_url = CASE WHEN trim(coalesce(p_photo_url,'')) <> '' THEN left(trim(p_photo_url),2048) ELSE p.photo_url END,
        email = coalesce(v_email,p.email), last_sign_in_at = now(), updated_at = now()
      WHERE p.id = v_profile.id RETURNING * INTO v_profile;
    ELSIF v_candidate_count > 1 THEN
      RAISE EXCEPTION USING errcode = '23505', message = 'legacy_email_not_unique';
    END IF;
  END IF;
  IF v_profile.id IS NULL THEN
    v_uid := p_auth_user_id::text;
    INSERT INTO public.profiles (id,auth_user_id,email,display_name,photo_url,last_sign_in_at)
    VALUES (v_uid,p_auth_user_id,v_email,left(trim(coalesce(p_display_name,'')),60),left(trim(coalesce(p_photo_url,'')),2048),now())
    ON CONFLICT (auth_user_id) DO UPDATE SET
      email = coalesce(EXCLUDED.email,public.profiles.email),
      display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE public.profiles.display_name END,
      photo_url = CASE WHEN EXCLUDED.photo_url <> '' THEN EXCLUDED.photo_url ELSE public.profiles.photo_url END,
      last_sign_in_at = now(), updated_at = now()
    RETURNING * INTO v_profile;
  ELSIF v_profile.disabled THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'account_disabled';
  ELSE
    UPDATE public.profiles p SET
      email = coalesce(v_email,p.email),
      display_name = CASE WHEN trim(coalesce(p_display_name,'')) <> '' THEN left(trim(p_display_name),60) ELSE p.display_name END,
      photo_url = CASE WHEN trim(coalesce(p_photo_url,'')) <> '' THEN left(trim(p_photo_url),2048) ELSE p.photo_url END,
      last_sign_in_at = now(), updated_at = now()
    WHERE p.id = v_profile.id RETURNING * INTO v_profile;
  END IF;
  RETURN jsonb_build_object(
    'uid',v_profile.id,'authUserId',v_profile.auth_user_id,'role',v_profile.role,
    'visibility',v_profile.visibility,'bio',v_profile.bio,'coverURL',v_profile.cover_url,
    'avatarMediaId',v_profile.avatar_media_id,'coverMediaId',v_profile.cover_media_id,
    'displayName',v_profile.display_name,'photoURL',v_profile.photo_url,
    'email',v_profile.email,'disabled',v_profile.disabled
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_project_owner(p_user_uid text,p_verified_google boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_previous text;
  v_previous_owners jsonb;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_uid AND disabled = false FOR UPDATE;
  IF NOT FOUND OR lower(coalesce(v_profile.email,'')) <> 'alwealialhse@gmail.com' OR NOT p_verified_google THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'designated_google_owner_required';
  END IF;
  SELECT value ->> 'uid' INTO v_previous FROM public.system_settings WHERE key = 'project_owner' FOR UPDATE;
  SELECT coalesce(jsonb_agg(id),'[]'::jsonb) INTO v_previous_owners FROM public.profiles WHERE role = 'owner' AND id <> p_user_uid;
  UPDATE public.profiles SET role = 'member',updated_at = now() WHERE role = 'owner' AND id <> p_user_uid;
  UPDATE public.profiles SET role = 'owner',updated_at = now() WHERE id = p_user_uid;
  INSERT INTO public.system_settings (key,value,updated_by)
  VALUES ('project_owner',jsonb_build_object('uid',p_user_uid,'email',lower(v_profile.email)),p_user_uid)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value,updated_by = EXCLUDED.updated_by,updated_at = now();
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,p_user_uid,'owner',CASE WHEN v_previous IS NULL THEN 'owner.bootstrap' ELSE 'owner.designated-recovery' END,
    'system_settings','project_owner',jsonb_build_object('email',lower(v_profile.email),'demotedOwnerUids',v_previous_owners));
  RETURN jsonb_build_object('uid',p_user_uid,'role','owner','previousOwnerUid',v_previous,'previousOwnersDemoted',jsonb_array_length(v_previous_owners));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_or_create_wallet(p_user_uid text,p_initial_grant boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_wallet public.wallets%ROWTYPE; v_granted boolean := false; v_after integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_uid AND disabled = false) THEN
    RAISE EXCEPTION USING errcode = '42501',message = 'account_not_available';
  END IF;
  INSERT INTO public.wallets (user_uid,balance) VALUES (p_user_uid,0) ON CONFLICT (user_uid) DO NOTHING;
  SELECT * INTO v_wallet FROM public.wallets WHERE user_uid = p_user_uid FOR UPDATE;
  IF v_wallet.balance < 0 OR v_wallet.balance > 1000000000 THEN
    RAISE EXCEPTION USING errcode = '23514',message = 'invalid_wallet_balance';
  END IF;
  IF p_initial_grant AND NOT v_wallet.initial_grant_applied
     AND NOT EXISTS (SELECT 1 FROM public.wallet_transactions WHERE wallet_uid = p_user_uid AND id = 'initial-owner-grant-v1') THEN
    v_after := v_wallet.balance + 20000;
    IF v_after > 1000000000 THEN RAISE EXCEPTION USING errcode = '23514',message = 'wallet_balance_limit'; END IF;
    UPDATE public.wallets SET balance = v_after,initial_grant_applied = true,initial_grant_applied_at = now(),updated_at = now()
    WHERE user_uid = p_user_uid RETURNING * INTO v_wallet;
    INSERT INTO public.wallet_transactions (id,wallet_uid,type,amount,balance_before,balance_after,reason,created_by,transaction_data)
    VALUES ('initial-owner-grant-v1',p_user_uid,'grant',20000,v_after-20000,v_after,'designated-owner-initial-credit',NULL,jsonb_build_object('createdBy','system'));
    v_granted := true;
  END IF;
  RETURN jsonb_build_object('balance',v_wallet.balance,'granted',v_granted);
END;
$$;

CREATE OR REPLACE FUNCTION public.purchase_store_item(p_user_uid text,p_item_id text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_wallet public.wallets%ROWTYPE; v_item public.catalog_items%ROWTYPE; v_purchase public.store_purchases%ROWTYPE; v_cost integer; v_after integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_uid AND disabled = false) THEN RAISE EXCEPTION USING errcode = '42501',message = 'account_not_available'; END IF;
  SELECT * INTO v_item FROM public.catalog_items WHERE collection_name = 'store_items' AND id = p_item_id AND status = 'published';
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002',message = 'store_item_not_found'; END IF;
  BEGIN v_cost := (v_item.data ->> 'cost')::integer; EXCEPTION WHEN others THEN RAISE EXCEPTION USING errcode = '23514',message = 'invalid_store_price'; END;
  IF v_cost < 0 OR v_cost > 1000000 THEN RAISE EXCEPTION USING errcode = '23514',message = 'invalid_store_price'; END IF;
  INSERT INTO public.wallets (user_uid,balance) VALUES (p_user_uid,0) ON CONFLICT (user_uid) DO NOTHING;
  SELECT * INTO v_wallet FROM public.wallets WHERE user_uid = p_user_uid FOR UPDATE;
  SELECT * INTO v_purchase FROM public.store_purchases WHERE wallet_uid = p_user_uid AND item_id = p_item_id;
  IF FOUND THEN RETURN jsonb_build_object('balance',v_wallet.balance,'itemId',p_item_id,'cost',v_cost,'alreadyOwned',true); END IF;
  IF v_wallet.balance < v_cost THEN RAISE EXCEPTION USING errcode = '23514',message = 'insufficient_wallet_balance'; END IF;
  v_after := v_wallet.balance - v_cost;
  UPDATE public.wallets SET balance = v_after,updated_at = now() WHERE user_uid = p_user_uid;
  INSERT INTO public.store_purchases (wallet_uid,item_id,title,cost) VALUES (p_user_uid,p_item_id,left(coalesce(v_item.title,''),500),v_cost);
  INSERT INTO public.wallet_transactions (id,wallet_uid,type,amount,balance_before,balance_after,reference_id)
  VALUES ('store-item-' || md5(p_user_uid || ':' || p_item_id),p_user_uid,'store_purchase',-v_cost,v_wallet.balance,v_after,p_item_id);
  RETURN jsonb_build_object('balance',v_after,'itemId',p_item_id,'cost',v_cost,'alreadyOwned',false);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_paid_group(p_user_uid text,p_name text,p_description text,p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_wallet public.wallets%ROWTYPE; v_group public.groups%ROWTYPE; v_existing public.wallet_transactions%ROWTYPE; v_group_id text := md5(p_user_uid || ':' || p_request_id::text); v_after integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_uid AND disabled = false) THEN RAISE EXCEPTION USING errcode = '42501',message = 'account_not_available'; END IF;
  IF char_length(trim(coalesce(p_name,''))) < 1 OR char_length(p_name) > 50 OR char_length(coalesce(p_description,'')) > 1000 THEN RAISE EXCEPTION USING errcode = '22023',message = 'invalid_group_input'; END IF;
  SELECT * INTO v_group FROM public.groups WHERE created_by_uid = p_user_uid AND creation_request_id = p_request_id;
  IF FOUND THEN
    SELECT * INTO v_wallet FROM public.wallets WHERE user_uid = p_user_uid;
    RETURN jsonb_build_object('balance',coalesce(v_wallet.balance,0),'group',jsonb_build_object('id',v_group.id,'title',v_group.title,'description',v_group.description,'status',v_group.status,'privacy',v_group.privacy,'staffOnly',v_group.staff_only,'memberCount',v_group.member_count,'count',v_group.member_count,'ownerUid',coalesce(v_group.owner_uid,v_group.created_by_uid),'createdByUid',v_group.created_by_uid),'alreadyCreated',true);
  END IF;
  INSERT INTO public.wallets (user_uid,balance) VALUES (p_user_uid,0) ON CONFLICT (user_uid) DO NOTHING;
  SELECT * INTO v_wallet FROM public.wallets WHERE user_uid = p_user_uid FOR UPDATE;
  SELECT * INTO v_existing FROM public.wallet_transactions WHERE wallet_uid = p_user_uid AND type = 'group_creation' AND request_id = p_request_id;
  IF FOUND THEN RAISE EXCEPTION USING errcode = '23514',message = 'group_request_conflict'; END IF;
  IF v_wallet.balance < 20 THEN RAISE EXCEPTION USING errcode = '23514',message = 'insufficient_wallet_balance'; END IF;
  v_after := v_wallet.balance - 20;
  INSERT INTO public.groups (id,title,description,status,privacy,staff_only,member_count,owner_uid,created_by_uid,creation_request_id,group_data)
  VALUES (v_group_id,trim(p_name),trim(coalesce(p_description,'')),'published','public',false,1,p_user_uid,p_user_uid,p_request_id,jsonb_build_object('userOwned',true,'createdByUid',p_user_uid,'creationRequestId',p_request_id));
  INSERT INTO public.group_members (group_id,user_uid,role) VALUES (v_group_id,p_user_uid,'owner');
  UPDATE public.wallets SET balance = v_after,updated_at = now() WHERE user_uid = p_user_uid;
  INSERT INTO public.wallet_transactions (id,wallet_uid,type,amount,balance_before,balance_after,reference_id,request_id)
  VALUES ('group-create-' || p_request_id::text,p_user_uid,'group_creation',-20,v_wallet.balance,v_after,v_group_id,p_request_id);
  SELECT * INTO v_group FROM public.groups WHERE id = v_group_id;
  RETURN jsonb_build_object('balance',v_after,'group',jsonb_build_object('id',v_group.id,'title',v_group.title,'description',v_group.description,'status',v_group.status,'privacy',v_group.privacy,'staffOnly',v_group.staff_only,'memberCount',v_group.member_count,'count',v_group.member_count,'ownerUid',v_group.owner_uid,'createdByUid',v_group.created_by_uid),'alreadyCreated',false);
END;
$$;

CREATE OR REPLACE FUNCTION public.add_post_comment(p_user_uid text,p_post_id text,p_text text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_post public.posts%ROWTYPE; v_profile public.profiles%ROWTYPE; v_comment_id text := gen_random_uuid()::text;
BEGIN
  IF char_length(trim(coalesce(p_text,''))) < 1 OR char_length(p_text) > 4000 THEN RAISE EXCEPTION USING errcode = '22023',message = 'invalid_comment'; END IF;
  SELECT * INTO v_post FROM public.posts WHERE id = p_post_id AND status = 'published' AND visibility = 'public' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002',message = 'public_post_not_found'; END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_uid AND disabled = false;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = '42501',message = 'account_not_available'; END IF;
  INSERT INTO public.comments (id,post_id,owner_uid,text,status,visibility) VALUES (v_comment_id,p_post_id,p_user_uid,trim(p_text),'published','public');
  UPDATE public.posts SET comment_count = comment_count + 1,updated_at = now() WHERE id = p_post_id;
  RETURN jsonb_build_object('id',v_comment_id,'ownerUid',p_user_uid,'postId',p_post_id,'name',coalesce(nullif(v_profile.display_name,''),split_part(coalesce(v_profile.email,''),'@',1),'عضو انميسا'),'img',v_profile.photo_url,'text',trim(p_text),'createdAt',now());
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_post_like(p_user_uid text,p_post_id text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_post public.posts%ROWTYPE; v_deleted text; v_liked boolean; v_count integer; v_like_id text := md5(p_user_uid || ':' || p_post_id);
BEGIN
  SELECT * INTO v_post FROM public.posts WHERE id = p_post_id AND status = 'published' AND visibility = 'public' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002',message = 'public_post_not_found'; END IF;
  DELETE FROM public.likes WHERE user_uid = p_user_uid AND post_id = p_post_id RETURNING id INTO v_deleted;
  IF v_deleted IS NOT NULL THEN v_liked := false;
  ELSE
    INSERT INTO public.likes (id,user_uid,post_id) VALUES (v_like_id,p_user_uid,p_post_id) ON CONFLICT (user_uid,post_id) DO NOTHING;
    v_liked := FOUND;
  END IF;
  SELECT count(*)::integer INTO v_count FROM public.likes WHERE post_id = p_post_id;
  UPDATE public.posts SET like_count = v_count,updated_at = now() WHERE id = p_post_id;
  RETURN jsonb_build_object('postId',p_post_id,'liked',v_liked,'likeCount',v_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_follow(p_follower_uid text,p_following_uid text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_deleted text; v_following boolean; v_follow_id text := md5(p_follower_uid || ':' || p_following_uid);
BEGIN
  IF p_follower_uid = p_following_uid THEN RAISE EXCEPTION USING errcode = '22023',message = 'cannot_follow_self'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_following_uid AND disabled = false) THEN RAISE EXCEPTION USING errcode = 'P0002',message = 'profile_not_found'; END IF;
  DELETE FROM public.follows WHERE follower_uid = p_follower_uid AND following_uid = p_following_uid RETURNING id INTO v_deleted;
  IF v_deleted IS NOT NULL THEN v_following := false;
  ELSE
    INSERT INTO public.follows (id,follower_uid,following_uid) VALUES (v_follow_id,p_follower_uid,p_following_uid) ON CONFLICT (follower_uid,following_uid) DO NOTHING;
    v_following := FOUND;
  END IF;
  RETURN jsonb_build_object('targetUid',p_following_uid,'following',v_following);
END;
$$;

CREATE VIEW public.public_profiles WITH (security_invoker = true) AS
SELECT id,display_name,photo_url,bio,visibility,avatar_media_id,cover_media_id,cover_url,created_at,updated_at
FROM public.profiles;

-- Keep the Google/Auth identifiers, email, role, and disable flags off the public client API.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles FROM anon,authenticated;
GRANT SELECT (id,display_name,photo_url,bio,visibility,avatar_media_id,cover_media_id,cover_url,created_at,updated_at) ON public.profiles TO anon,authenticated;
CREATE POLICY profiles_public_or_self_read ON public.profiles FOR SELECT TO anon,authenticated USING ((visibility = 'public' AND disabled = false) OR auth_user_id = auth.uid());
REVOKE ALL ON public.public_profiles FROM PUBLIC;
GRANT SELECT ON public.public_profiles TO anon,authenticated;

REVOKE ALL ON public.catalog_items FROM anon,authenticated;
GRANT SELECT (collection_name,id,title,status,position,image_media_id,data,created_at,updated_at) ON public.catalog_items TO anon,authenticated;
CREATE POLICY catalog_public_read ON public.catalog_items FOR SELECT TO anon,authenticated USING (status = 'published');
REVOKE ALL ON public.groups FROM anon,authenticated;
GRANT SELECT (id,title,description,status,privacy,staff_only,member_count,owner_uid,created_by_uid,image_url,created_at,updated_at) ON public.groups TO anon,authenticated;
CREATE POLICY groups_public_or_member_read ON public.groups FOR SELECT TO anon,authenticated USING (
  (status = 'published' AND privacy = 'public') OR owner_uid = public.current_profile_id()
  OR created_by_uid = public.current_profile_id()
  OR EXISTS (SELECT 1 FROM public.group_members gm WHERE gm.group_id = groups.id AND gm.user_uid = public.current_profile_id())
);
REVOKE ALL ON public.group_members FROM anon,authenticated;
GRANT SELECT ON public.group_members TO authenticated;
CREATE POLICY group_members_self_read ON public.group_members FOR SELECT TO authenticated USING (user_uid = public.current_profile_id());
REVOKE ALL ON public.posts FROM anon,authenticated;
GRANT SELECT (id,owner_uid,text,mentions,links,visibility,status,media_id,media_path,media_url,media_kind,like_count,comment_count,created_at,updated_at) ON public.posts TO anon,authenticated;
CREATE POLICY posts_public_read ON public.posts FOR SELECT TO anon,authenticated USING (
  status = 'published' AND visibility = 'public' AND EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = posts.owner_uid AND p.disabled = false
      AND (p.visibility = 'public' OR p.auth_user_id = auth.uid())
  )
);
REVOKE ALL ON public.comments FROM anon,authenticated;
GRANT SELECT (id,post_id,owner_uid,text,status,visibility,created_at,updated_at) ON public.comments TO anon,authenticated;
CREATE POLICY comments_public_read ON public.comments FOR SELECT TO anon,authenticated USING (
  status = 'published' AND visibility = 'public' AND EXISTS (
    SELECT 1 FROM public.posts p WHERE p.id = comments.post_id AND p.status = 'published' AND p.visibility = 'public'
  )
);
REVOKE ALL ON public.likes FROM anon,authenticated;
GRANT SELECT ON public.likes TO authenticated;
CREATE POLICY likes_self_read ON public.likes FOR SELECT TO authenticated USING (user_uid = public.current_profile_id());
REVOKE ALL ON public.follows FROM anon,authenticated;
GRANT SELECT ON public.follows TO authenticated;
CREATE POLICY follows_self_read ON public.follows FOR SELECT TO authenticated USING (follower_uid = public.current_profile_id() OR following_uid = public.current_profile_id());
REVOKE ALL ON public.notifications FROM anon,authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
CREATE POLICY notifications_own_read ON public.notifications FOR SELECT TO authenticated USING (recipient_uid = public.current_profile_id());
CREATE POLICY notifications_own_mark_read ON public.notifications FOR UPDATE TO authenticated USING (recipient_uid = public.current_profile_id()) WITH CHECK (recipient_uid = public.current_profile_id());
REVOKE ALL ON public.push_subscriptions FROM anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.push_subscriptions TO authenticated;
CREATE POLICY push_subscriptions_own_access ON public.push_subscriptions FOR ALL TO authenticated USING (owner_uid = public.current_profile_id()) WITH CHECK (owner_uid = public.current_profile_id());
REVOKE ALL ON public.system_settings,public.reports,public.wallets,public.wallet_transactions,public.store_purchases,public.admin_logs,public.media_objects,public.user_preferences,public.chat_conversations,public.chat_members,public.chat_messages FROM anon,authenticated;

GRANT EXECUTE ON FUNCTION public.current_profile_id() TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.current_profile_role() TO authenticated;
REVOKE ALL ON FUNCTION public.bootstrap_profile(uuid,text,text,text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.claim_project_owner(text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.get_or_create_wallet(text,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.purchase_store_item(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.create_paid_group(text,text,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.add_post_comment(text,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.toggle_post_like(text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.toggle_follow(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_profile(uuid,text,text,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_project_owner(text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_or_create_wallet(text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.purchase_store_item(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_paid_group(text,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.add_post_comment(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.toggle_post_like(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.toggle_follow(text,text) TO service_role;

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('anmessa-files','anmessa-files',false,52428800,ARRAY['image/jpeg','image/png','image/webp','image/gif','image/avif','video/mp4','video/webm','application/pdf','text/plain','application/zip']::text[])
ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name,public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;
DROP POLICY IF EXISTS app_public_catalog_media_read ON storage.objects;
CREATE POLICY app_public_catalog_media_read ON storage.objects FOR SELECT TO anon,authenticated USING (bucket_id='anmessa-files' AND split_part(name,'/',1)='admin-assets');
DROP POLICY IF EXISTS app_visible_profile_media_read ON storage.objects;
CREATE POLICY app_visible_profile_media_read ON storage.objects FOR SELECT TO anon,authenticated USING (
  bucket_id='anmessa-files' AND split_part(name,'/',1)='profiles' AND EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id=split_part(storage.objects.name,'/',2) AND p.disabled=false
      AND (p.visibility='public' OR p.auth_user_id=auth.uid())
  )
);
DROP POLICY IF EXISTS app_own_profile_media_insert ON storage.objects;
CREATE POLICY app_own_profile_media_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id='anmessa-files' AND split_part(name,'/',1)='profiles'
  AND split_part(name,'/',2)=public.current_profile_id() AND split_part(name,'/',3) LIKE 'cover-%'
);
DROP POLICY IF EXISTS app_admin_catalog_media_insert ON storage.objects;
CREATE POLICY app_admin_catalog_media_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id='anmessa-files' AND split_part(name,'/',1)='admin-assets'
  AND public.current_profile_role() IN ('admin','owner') AND name NOT LIKE '%..%'
);
GRANT SELECT ON storage.objects TO anon,authenticated;
GRANT INSERT ON storage.objects TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;
