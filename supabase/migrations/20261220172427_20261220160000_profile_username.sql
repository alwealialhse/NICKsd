-- Add unique public usernames while keeping them unavailable on private profiles.
ALTER TABLE public.profiles
  ADD COLUMN handle text NOT NULL DEFAULT '';
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_handle_format_check
  CHECK (handle = '' OR handle ~ '^[a-z0-9_]{3,24}$');
CREATE UNIQUE INDEX profiles_handle_unique_idx
  ON public.profiles (lower(handle))
  WHERE handle <> '';

-- Preserve the existing public-profile projection and append the new field.
CREATE OR REPLACE VIEW public.public_profiles WITH (security_invoker = true) AS
SELECT id,display_name,photo_url,bio,visibility,avatar_media_id,cover_media_id,cover_url,
       created_at,updated_at,location,avatar_effect,cover_effect,handle
FROM public.profiles;
GRANT SELECT (handle) ON public.profiles TO anon,authenticated;
REVOKE ALL ON public.public_profiles FROM PUBLIC;
GRANT SELECT ON public.public_profiles TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.app_update_username(p_handle text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_handle text := lower(trim(coalesce(p_handle,'')));
BEGIN
  IF v_handle !~ '^[a-z0-9_]{3,24}$'
     OR v_handle = ANY(ARRAY['admin','administrator','anmessa','api','help','moderator','null','owner','settings','support','system','undefined']) THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_username';
  END IF;

  UPDATE public.profiles
  SET handle = v_handle,updated_at = now()
  WHERE id = v_uid AND disabled = false
  RETURNING handle INTO v_handle;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'account_not_available';
  END IF;
  RETURN jsonb_build_object('uid',v_uid,'handle',v_handle);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION USING errcode = '23505', message = 'username_taken';
END;
$$;
REVOKE ALL ON FUNCTION public.app_update_username(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.app_update_username(text) TO authenticated;

-- Return the private account's own username from the authenticated bootstrap.
CREATE OR REPLACE FUNCTION public.app_bootstrap_profile()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user auth.users%ROWTYPE;
  v_google_verified boolean;
  v_existing_photo text;
  v_profile jsonb;
  v_profile_row public.profiles%ROWTYPE;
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

  SELECT photo_url INTO v_existing_photo
  FROM public.profiles WHERE auth_user_id = auth.uid();
  v_profile := public.bootstrap_profile(
    v_user.id,
    v_user.email,
    coalesce(v_user.raw_user_meta_data ->> 'full_name', v_user.raw_user_meta_data ->> 'name', ''),
    coalesce(v_user.raw_user_meta_data ->> 'avatar_url', v_user.raw_user_meta_data ->> 'picture', ''),
    v_google_verified
  );

  IF coalesce(v_existing_photo, '') ~ '^supabase-storage://anmessa-files/profiles/[^/]+/avatar-[A-Za-z0-9_-]{8,120}[.]jpg$' THEN
    UPDATE public.profiles
    SET photo_url = v_existing_photo,updated_at = now()
    WHERE id = v_profile ->> 'uid';
    v_profile := jsonb_set(v_profile,'{photoURL}',to_jsonb(v_existing_photo),true);
  END IF;

  SELECT * INTO v_profile_row FROM public.profiles WHERE id = v_profile ->> 'uid';
  RETURN v_profile || jsonb_build_object(
    'location',v_profile_row.location,
    'birthDate',CASE WHEN v_profile_row.birth_date IS NULL THEN '' ELSE to_char(v_profile_row.birth_date,'YYYY-MM-DD') END,
    'avatarEffect',v_profile_row.avatar_effect,
    'coverEffect',v_profile_row.cover_effect,
    'handle',v_profile_row.handle
  );
END;
$$;

-- Search public chat profiles by display name or username, without exposing
-- handles of private profiles.
CREATE OR REPLACE FUNCTION public.app_search_chat_profiles(p_query text, p_limit integer DEFAULT 12)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_query text := left(trim(coalesce(p_query,'')), 80);
  v_pattern text;
  v_limit integer := least(20, greatest(1, coalesce(p_limit,12)));
  v_result jsonb;
BEGIN
  v_query := trim(regexp_replace(v_query, '[[:space:]]+', ' ', 'g'));
  v_query := regexp_replace(v_query, '^@+', '');
  IF char_length(v_query) < 2 THEN
    RETURN '[]'::jsonb;
  END IF;
  -- Escape LIKE metacharacters while preserving underscores in valid handles.
  v_pattern := replace(replace(replace(v_query, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_');

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'uid',matches.id,
    'name',coalesce(nullif(trim(matches.display_name),''),'عضو انميسا'),
    'avatar',coalesce(matches.photo_url,''),
    'handle',CASE WHEN matches.handle = '' THEN '' ELSE '@' || matches.handle END
  ) ORDER BY matches.starts_with DESC,matches.display_name),'[]'::jsonb)
  INTO v_result
  FROM (
    SELECT p.id,p.display_name,p.photo_url,p.handle,
      (lower(p.display_name) LIKE lower(v_pattern) || '%' ESCAPE chr(92)
       OR lower(p.handle) LIKE lower(v_pattern) || '%' ESCAPE chr(92)) AS starts_with
    FROM public.profiles p
    WHERE p.id <> v_uid
      AND p.visibility = 'public'
      AND p.disabled = false
      AND (p.display_name ILIKE '%' || v_pattern || '%' ESCAPE chr(92)
           OR p.handle ILIKE '%' || v_pattern || '%' ESCAPE chr(92))
    ORDER BY starts_with DESC,p.display_name
    LIMIT v_limit
  ) matches;

  RETURN v_result;
END;
$$;
