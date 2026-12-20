-- Supabase-backed runtime API for the existing NICKsd client.
-- Public data remains RLS-protected; mutations use SECURITY DEFINER RPCs that
-- derive the actor from auth.uid() instead of trusting a client-supplied UID.

CREATE OR REPLACE FUNCTION public.app_require_role(p_allowed_roles text[])
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.current_profile_id();
  v_role text := public.current_profile_role();
BEGIN
  IF v_uid IS NULL OR v_role IS NULL OR NOT (v_role = ANY (p_allowed_roles)) THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'permission_denied';
  END IF;
  RETURN v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_bootstrap_profile()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user auth.users%ROWTYPE;
  v_google_verified boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'authentication_required';
  END IF;
  SELECT * INTO v_user FROM auth.users WHERE id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'authentication_required';
  END IF;
  v_google_verified := v_user.email_confirmed_at IS NOT NULL
    AND (coalesce(v_user.raw_app_meta_data -> 'providers' ? 'google', false)
      OR v_user.raw_app_meta_data ->> 'provider' = 'google');
  IF NOT v_google_verified THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'verified_google_auth_required';
  END IF;
  RETURN public.bootstrap_profile(
    v_user.id,
    v_user.email,
    coalesce(v_user.raw_user_meta_data ->> 'full_name', v_user.raw_user_meta_data ->> 'name', ''),
    coalesce(v_user.raw_user_meta_data ->> 'avatar_url', v_user.raw_user_meta_data ->> 'picture', ''),
    v_google_verified
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_claim_project_owner()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user auth.users%ROWTYPE;
  v_uid text;
  v_google boolean;
BEGIN
  v_uid := public.current_profile_id();
  IF auth.uid() IS NULL OR v_uid IS NULL THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'authentication_required';
  END IF;
  SELECT * INTO v_user FROM auth.users WHERE id = auth.uid();
  v_google := coalesce(v_user.raw_app_meta_data -> 'providers' ? 'google', false)
    OR v_user.raw_app_meta_data ->> 'provider' = 'google';
  IF v_user.id IS NULL OR v_user.email_confirmed_at IS NULL OR NOT v_google
     OR lower(trim(coalesce(v_user.email, ''))) <> 'alwealialhse@gmail.com' THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'designated_google_owner_required';
  END IF;
  RETURN public.claim_project_owner(v_uid, true);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_get_wallet()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['guest','member','moderator','admin','owner']);
  v_role text := public.current_profile_role();
  v_wallet jsonb;
  v_purchases jsonb;
BEGIN
  v_wallet := public.get_or_create_wallet(v_uid, v_role = 'owner');
  SELECT coalesce(jsonb_agg(item_id ORDER BY purchased_at DESC), '[]'::jsonb)
    INTO v_purchases
    FROM public.store_purchases WHERE wallet_uid = v_uid;
  RETURN jsonb_build_object(
    'balance', coalesce((v_wallet ->> 'balance')::integer, 0),
    'granted', coalesce((v_wallet ->> 'granted')::boolean, false),
    'purchasedItemIds', v_purchases
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_purchase_store_item(p_item_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
BEGIN
  RETURN public.purchase_store_item(v_uid, p_item_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_create_paid_group(p_name text, p_description text, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
BEGIN
  IF p_request_id IS NULL THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_request_id';
  END IF;
  RETURN public.create_paid_group(v_uid, p_name, p_description, p_request_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_add_post_comment(p_post_id text, p_text text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
BEGIN
  RETURN public.add_post_comment(v_uid, p_post_id, p_text);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_toggle_post_like(p_post_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
BEGIN
  RETURN public.toggle_post_like(v_uid, p_post_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_toggle_follow(p_target_uid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
BEGIN
  RETURN public.toggle_follow(v_uid, p_target_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_get_public_app_config()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_value jsonb;
  v_url text;
BEGIN
  SELECT value INTO v_value FROM public.system_settings WHERE key = 'app_config';
  v_url := CASE WHEN coalesce(v_value ->> 'announcementUrl', '') ~* '^https://' THEN left(v_value ->> 'announcementUrl', 2048) ELSE '' END;
  RETURN jsonb_build_object(
    'announcement', left(coalesce(v_value ->> 'announcement', ''), 500),
    'announcementUrl', v_url
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_get_follow_counts(p_target_uid text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_visibility text;
  v_followers integer;
  v_following integer;
BEGIN
  SELECT visibility INTO v_visibility FROM public.profiles WHERE id = p_target_uid AND disabled = false;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'profile_not_found';
  END IF;
  IF v_visibility = 'private' AND public.current_profile_id() IS DISTINCT FROM p_target_uid THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'private_profile';
  END IF;
  SELECT count(*)::integer INTO v_followers FROM public.follows WHERE following_uid = p_target_uid;
  SELECT count(*)::integer INTO v_following FROM public.follows WHERE follower_uid = p_target_uid;
  RETURN jsonb_build_object('targetUid', p_target_uid, 'followers', v_followers, 'following', v_following);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_get_follow_list(p_target_uid text, p_kind text DEFAULT 'followers')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_visibility text;
  v_people jsonb;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('followers','following') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_follow_direction';
  END IF;
  SELECT visibility INTO v_visibility FROM public.profiles WHERE id = p_target_uid AND disabled = false;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'profile_not_found';
  END IF;
  IF v_visibility = 'private' AND public.current_profile_id() IS DISTINCT FROM p_target_uid THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'private_profile';
  END IF;
  IF p_kind = 'followers' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'uid', q.id,
      'name', coalesce(nullif(q.display_name, ''), 'عضو انميسا'),
      'photoURL', q.photo_url
    ) ORDER BY q.created_at DESC), '[]'::jsonb)
    INTO v_people
    FROM (
      SELECT p.id,p.display_name,p.photo_url,f.created_at
      FROM public.follows f
      JOIN public.profiles p ON p.id = f.follower_uid
      WHERE f.following_uid = p_target_uid AND p.visibility = 'public' AND p.disabled = false
      ORDER BY f.created_at DESC LIMIT 100
    ) q;
  ELSE
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'uid', q.id,
      'name', coalesce(nullif(q.display_name, ''), 'عضو انميسا'),
      'photoURL', q.photo_url
    ) ORDER BY q.created_at DESC), '[]'::jsonb)
    INTO v_people
    FROM (
      SELECT p.id,p.display_name,p.photo_url,f.created_at
      FROM public.follows f
      JOIN public.profiles p ON p.id = f.following_uid
      WHERE f.follower_uid = p_target_uid AND p.visibility = 'public' AND p.disabled = false
      ORDER BY f.created_at DESC LIMIT 100
    ) q;
  END IF;
  RETURN jsonb_build_object('targetUid', p_target_uid, 'kind', p_kind, 'people', v_people);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_create_post(
  p_text text,
  p_mentions jsonb DEFAULT '[]'::jsonb,
  p_links jsonb DEFAULT '[]'::jsonb,
  p_visibility text DEFAULT 'public'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_id text := gen_random_uuid()::text;
  v_text text := trim(coalesce(p_text, ''));
  v_mentions_input jsonb := coalesce(p_mentions, '[]'::jsonb);
  v_links_input jsonb := coalesce(p_links, '[]'::jsonb);
  v_mentions jsonb := '[]'::jsonb;
  v_links jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_link_type text;
  v_link_id text;
  v_link_key text;
  v_link_title text;
  v_link_subtitle text;
  v_image_url text;
  v_seen_mentions text[] := ARRAY[]::text[];
  v_seen_links text[] := ARRAY[]::text[];
  v_profile public.profiles%ROWTYPE;
  v_post public.posts%ROWTYPE;
BEGIN
  IF char_length(v_text) < 1 OR char_length(v_text) > 12000 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_post';
  END IF;
  IF p_visibility IS DISTINCT FROM 'public' THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_visibility';
  END IF;
  IF jsonb_typeof(v_mentions_input) <> 'array' OR jsonb_array_length(v_mentions_input) > 10
     OR jsonb_typeof(v_links_input) <> 'array' OR jsonb_array_length(v_links_input) > 5 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_post_metadata';
  END IF;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(v_mentions_input) AS mention(value) LOOP
    IF jsonb_typeof(v_entry) <> 'string' THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_post_mention';
    END IF;
    v_link_id := trim(v_entry #>> '{}');
    IF char_length(v_link_id) < 1 OR char_length(v_link_id) > 128 OR position('/' IN v_link_id) > 0 THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_post_mention';
    END IF;
    IF v_link_id = ANY(v_seen_mentions) THEN CONTINUE; END IF;
    v_seen_mentions := array_append(v_seen_mentions, v_link_id);
    SELECT * INTO v_profile FROM public.profiles p
    WHERE p.id = v_link_id AND p.disabled = false AND p.visibility = 'public';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING errcode = '42501', message = 'public_mention_profile_required';
    END IF;
    v_link_title := coalesce(nullif(trim(v_profile.display_name), ''), 'عضو انميسا');
    IF position('@' || v_link_title IN v_text) = 0 THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'mentioned_name_missing_from_post';
    END IF;
    v_mentions := v_mentions || jsonb_build_array(jsonb_build_object('uid',v_profile.id,'name',left(v_link_title,60)));
  END LOOP;

  FOR v_entry IN SELECT value FROM jsonb_array_elements(v_links_input) AS link(value) LOOP
    IF jsonb_typeof(v_entry) <> 'object'
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_entry) AS key(name) WHERE key.name NOT IN ('type','id')) THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_post_link';
    END IF;
    v_link_type := v_entry ->> 'type';
    v_link_id := trim(coalesce(v_entry ->> 'id',''));
    IF v_link_type NOT IN ('profile','post','group') OR char_length(v_link_id) < 1
       OR char_length(v_link_id) > 150 OR position('/' IN v_link_id) > 0 THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_post_link';
    END IF;
    v_link_key := v_link_type || ':' || v_link_id;
    IF v_link_key = ANY(v_seen_links) THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'duplicate_post_link';
    END IF;
    v_seen_links := array_append(v_seen_links, v_link_key);

    IF v_link_type = 'profile' THEN
      SELECT * INTO v_profile FROM public.profiles p
      WHERE p.id = v_link_id AND p.disabled = false AND p.visibility = 'public';
      IF NOT FOUND THEN RAISE EXCEPTION USING errcode = '42501', message = 'public_link_profile_required'; END IF;
      v_link_title := coalesce(nullif(trim(v_profile.display_name),''),'عضو انميسا');
      v_link_subtitle := 'ملف شخصي';
      v_image_url := left(coalesce(v_profile.photo_url,''),2048);
    ELSIF v_link_type = 'post' THEN
      SELECT left(coalesce(nullif(regexp_replace(trim(p.text),'[[:space:]]+',' ','g'),''),'منشور'),120)
        INTO v_link_title FROM public.posts p
        WHERE p.id = v_link_id AND p.status = 'published' AND p.visibility = 'public';
      IF NOT FOUND THEN RAISE EXCEPTION USING errcode = '42501', message = 'public_link_post_required'; END IF;
      v_link_subtitle := 'منشور عام';
      v_image_url := '';
    ELSE
      SELECT g.title,g.description,g.image_url INTO v_link_title,v_link_subtitle,v_image_url
        FROM public.groups g WHERE g.id = v_link_id AND g.status = 'published' AND g.privacy = 'public';
      IF NOT FOUND THEN RAISE EXCEPTION USING errcode = '42501', message = 'public_link_group_required'; END IF;
      v_link_title := coalesce(nullif(v_link_title,''),'مجموعة');
      v_link_subtitle := left(coalesce(nullif(regexp_replace(trim(v_link_subtitle),'[[:space:]]+',' ','g'),''),'مجموعة عامة'),160);
      v_image_url := left(coalesce(v_image_url,''),2048);
    END IF;
    v_links := v_links || jsonb_build_array(jsonb_build_object(
      'type',v_link_type,'id',v_link_id,'title',left(v_link_title,120),
      'subtitle',v_link_subtitle,'imageUrl',v_image_url
    ));
  END LOOP;

  INSERT INTO public.posts (id,owner_uid,text,mentions,links,visibility,status,post_data)
  VALUES (v_id,v_uid,v_text,v_mentions,v_links,'public','published','{}'::jsonb)
  RETURNING * INTO v_post;
  RETURN jsonb_build_object(
    'id',v_post.id,'ownerUid',v_post.owner_uid,'text',v_post.text,
    'mentions',v_post.mentions,'links',v_post.links,'visibility',v_post.visibility,
    'status',v_post.status,'likeCount',v_post.like_count,'commentCount',v_post.comment_count,
    'createdAt',v_post.created_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_create_report(
  p_target_type text,
  p_target_id text,
  p_reason text,
  p_details text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_id text := gen_random_uuid()::text;
  v_reason text := trim(coalesce(p_reason, ''));
  v_details text := trim(coalesce(p_details, ''));
  v_exists boolean := false;
BEGIN
  IF p_target_type IS NULL OR p_target_type NOT IN ('post','comment','group','user') OR coalesce(trim(p_target_id), '') = ''
     OR char_length(p_target_id) > 150 OR char_length(v_reason) < 1 OR char_length(v_reason) > 200
     OR char_length(v_details) > 1500 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_report';
  END IF;
  IF p_target_type = 'post' THEN
    SELECT EXISTS(SELECT 1 FROM public.posts WHERE id = p_target_id) INTO v_exists;
  ELSIF p_target_type = 'comment' THEN
    SELECT EXISTS(SELECT 1 FROM public.comments WHERE id = p_target_id) INTO v_exists;
  ELSIF p_target_type = 'group' THEN
    SELECT EXISTS(SELECT 1 FROM public.groups WHERE id = p_target_id) INTO v_exists;
  ELSE
    SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id = p_target_id AND disabled = false) INTO v_exists;
  END IF;
  IF NOT v_exists THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'report_target_not_found';
  END IF;
  INSERT INTO public.reports (id, reporter_uid, target_type, target_id, reason, details, status, report_data)
  VALUES (v_id, v_uid, p_target_type, p_target_id, v_reason, v_details, 'open', '{}'::jsonb);
  RETURN jsonb_build_object('id', v_id, 'status', 'open');
END;
$$;

CREATE OR REPLACE FUNCTION public.app_update_profile(
  p_display_name text,
  p_bio text,
  p_cover_url text DEFAULT NULL,
  p_visibility text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['guest','member','moderator','admin','owner']);
  v_display_name text := trim(coalesce(p_display_name, ''));
  v_bio text := trim(coalesce(p_bio, ''));
  v_cover_url text;
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF char_length(v_display_name) < 1 OR char_length(v_display_name) > 60 OR char_length(v_bio) > 500
     OR (p_visibility IS NOT NULL AND p_visibility NOT IN ('public','private')) THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile';
  END IF;
  v_cover_url := NULLIF(trim(coalesce(p_cover_url, '')), '');
  IF v_cover_url IS NOT NULL AND v_cover_url !~ ('^supabase-storage://anmessa-files/profiles/' || v_uid || '/cover-[A-Za-z0-9_-]{8,120}[.]jpg$') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile_cover';
  END IF;
  UPDATE public.profiles
  SET display_name = v_display_name, bio = v_bio,
      cover_url = coalesce(v_cover_url, cover_url),
      visibility = coalesce(p_visibility, visibility), updated_at = now()
  WHERE id = v_uid AND disabled = false
  RETURNING * INTO v_profile;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'account_not_available';
  END IF;
  RETURN jsonb_build_object(
    'uid', v_profile.id, 'displayName', v_profile.display_name,
    'photoURL', v_profile.photo_url, 'visibility', v_profile.visibility,
    'bio', v_profile.bio, 'coverURL', v_profile.cover_url
  );
END;
$$;

-- Old RPCs accepted a user UID as an argument. Keep them available to the
-- trusted service role, but require clients to use the actor-bound app_* RPCs.
REVOKE ALL ON FUNCTION public.bootstrap_profile(uuid,text,text,text,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_project_owner(text,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_or_create_wallet(text,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.purchase_store_item(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_paid_group(text,text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.add_post_comment(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.toggle_post_like(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.toggle_follow(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_profile(uuid,text,text,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_project_owner(text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_or_create_wallet(text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.purchase_store_item(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_paid_group(text,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.add_post_comment(text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.toggle_post_like(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.toggle_follow(text,text) TO service_role;

REVOKE ALL ON FUNCTION public.app_require_role(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_bootstrap_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_claim_project_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_get_wallet() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_purchase_store_item(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_create_paid_group(text,text,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_add_post_comment(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_toggle_post_like(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_toggle_follow(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_get_public_app_config() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_get_follow_counts(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_get_follow_list(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_create_post(text,jsonb,jsonb,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_create_report(text,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_update_profile(text,text,text,text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.app_bootstrap_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_claim_project_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_get_wallet() TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_purchase_store_item(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_paid_group(text,text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_add_post_comment(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_toggle_post_like(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_toggle_follow(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_post(text,jsonb,jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_report(text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_update_profile(text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_get_public_app_config() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_get_follow_counts(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_get_follow_list(text,text) TO anon, authenticated;

-- The media bucket remains private. Signed URLs can only be minted for public
-- catalog assets or profile covers visible to the current viewer.
DROP POLICY IF EXISTS app_public_catalog_media_read ON storage.objects;
CREATE POLICY app_public_catalog_media_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'anmessa-files' AND split_part(name, '/', 1) = 'admin-assets');

DROP POLICY IF EXISTS app_visible_profile_media_read ON storage.objects;
CREATE POLICY app_visible_profile_media_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (
    bucket_id = 'anmessa-files'
    AND split_part(name, '/', 1) = 'profiles'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = split_part(storage.objects.name, '/', 2)
        AND p.disabled = false
        AND (p.visibility = 'public' OR p.auth_user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS app_own_profile_media_insert ON storage.objects;
CREATE POLICY app_own_profile_media_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'anmessa-files'
    AND split_part(name, '/', 1) = 'profiles'
    AND split_part(name, '/', 2) = public.current_profile_id()
    AND split_part(name, '/', 3) LIKE 'cover-%'
  );

DROP POLICY IF EXISTS app_admin_catalog_media_insert ON storage.objects;
CREATE POLICY app_admin_catalog_media_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'anmessa-files'
    AND split_part(name, '/', 1) = 'admin-assets'
    AND public.current_profile_role() IN ('admin','owner')
    AND name NOT LIKE '%..%'
  );

GRANT SELECT ON storage.objects TO anon, authenticated;
GRANT INSERT ON storage.objects TO authenticated;
