-- Complete profile editor: photo, cover, public location, private birthday,
-- and one-time animated display effects purchased with wallet coins.
ALTER TABLE public.profiles
  ADD COLUMN location text NOT NULL DEFAULT '',
  ADD COLUMN birth_date date,
  ADD COLUMN avatar_effect text NOT NULL DEFAULT 'default',
  ADD COLUMN cover_effect text NOT NULL DEFAULT 'default';

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_location_length_check CHECK (char_length(location) <= 120),
  ADD CONSTRAINT profiles_avatar_effect_check CHECK (avatar_effect IN ('default','animated')),
  ADD CONSTRAINT profiles_cover_effect_check CHECK (cover_effect IN ('default','animated'));

-- Only location and display effects are public; birth dates remain RPC-only.
CREATE OR REPLACE VIEW public.public_profiles WITH (security_invoker = true) AS
SELECT id,display_name,photo_url,bio,visibility,avatar_media_id,cover_media_id,cover_url,
       created_at,updated_at,location,avatar_effect,cover_effect
FROM public.profiles;
GRANT SELECT (location,avatar_effect,cover_effect) ON public.profiles TO anon,authenticated;
REVOKE ALL ON public.public_profiles FROM PUBLIC;
GRANT SELECT ON public.public_profiles TO anon,authenticated;

-- Permit each signed-in user to upload both their avatar and their cover.
DROP POLICY IF EXISTS app_own_profile_media_insert ON storage.objects;
CREATE POLICY app_own_profile_media_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'anmessa-files'
    AND split_part(name, '/', 1) = 'profiles'
    AND split_part(name, '/', 2) = public.current_profile_id()
    AND (
      split_part(name, '/', 3) LIKE 'cover-%'
      OR split_part(name, '/', 3) LIKE 'avatar-%'
    )
  );

-- Keep an uploaded avatar across later Google sign-ins, which refresh the
-- provider's avatar URL in raw_user_meta_data. Return the extra profile fields
-- to the authenticated client without exposing birthday through public views.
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
    SET photo_url = v_existing_photo, updated_at = now()
    WHERE id = v_profile ->> 'uid';
    v_profile := jsonb_set(v_profile, '{photoURL}', to_jsonb(v_existing_photo), true);
  END IF;

  SELECT * INTO v_profile_row FROM public.profiles WHERE id = v_profile ->> 'uid';
  RETURN v_profile || jsonb_build_object(
    'location', v_profile_row.location,
    'birthDate', CASE WHEN v_profile_row.birth_date IS NULL THEN '' ELSE to_char(v_profile_row.birth_date, 'YYYY-MM-DD') END,
    'avatarEffect', v_profile_row.avatar_effect,
    'coverEffect', v_profile_row.cover_effect
  );
END;
$$;

-- Extend the actor-bound profile RPC; empty image fields are changed only when
-- the explicit clear flags are set. Effect purchases are verified server-side.
DROP FUNCTION public.app_update_profile(text,text,text,text);
CREATE FUNCTION public.app_update_profile(
  p_display_name text,
  p_bio text,
  p_cover_url text DEFAULT NULL,
  p_visibility text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL,
  p_clear_cover boolean DEFAULT false,
  p_clear_avatar boolean DEFAULT false,
  p_location text DEFAULT NULL,
  p_birth_date text DEFAULT NULL,
  p_avatar_effect text DEFAULT NULL,
  p_cover_effect text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['guest','member','moderator','admin','owner']);
  v_display_name text := trim(coalesce(p_display_name, ''));
  v_bio text := trim(coalesce(p_bio, ''));
  v_location text := trim(coalesce(p_location, ''));
  v_cover_url text := NULLIF(trim(coalesce(p_cover_url, '')), '');
  v_avatar_url text := NULLIF(trim(coalesce(p_avatar_url, '')), '');
  v_birth_date date;
  v_google_photo text;
  v_profile public.profiles%ROWTYPE;
BEGIN
  IF char_length(v_display_name) < 1 OR char_length(v_display_name) > 60 OR char_length(v_bio) > 500
     OR char_length(v_location) > 120
     OR (p_visibility IS NOT NULL AND p_visibility NOT IN ('public','private'))
     OR (p_avatar_effect IS NOT NULL AND p_avatar_effect NOT IN ('default','animated'))
     OR (p_cover_effect IS NOT NULL AND p_cover_effect NOT IN ('default','animated'))
     OR (p_clear_avatar AND v_avatar_url IS NOT NULL)
     OR (p_clear_cover AND v_cover_url IS NOT NULL) THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile';
  END IF;

  IF v_cover_url IS NOT NULL AND v_cover_url !~ ('^supabase-storage://anmessa-files/profiles/' || v_uid || '/cover-[A-Za-z0-9_-]{8,120}[.]jpg$') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile_cover';
  END IF;
  IF v_avatar_url IS NOT NULL AND v_avatar_url !~ ('^supabase-storage://anmessa-files/profiles/' || v_uid || '/avatar-[A-Za-z0-9_-]{8,120}[.]jpg$') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile_avatar';
  END IF;

  IF p_birth_date IS NOT NULL AND trim(p_birth_date) <> '' THEN
    IF trim(p_birth_date) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile_birth_date';
    END IF;
    BEGIN
      v_birth_date := trim(p_birth_date)::date;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile_birth_date';
    END;
    IF to_char(v_birth_date, 'YYYY-MM-DD') <> trim(p_birth_date)
       OR v_birth_date < DATE '1900-01-01' OR v_birth_date > current_date THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_profile_birth_date';
    END IF;
  END IF;

  IF p_avatar_effect = 'animated' AND NOT EXISTS (
    SELECT 1 FROM public.store_purchases
    WHERE wallet_uid = v_uid AND item_id = 'profile-avatar-motion'
  ) THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'profile_effect_not_owned';
  END IF;
  IF p_cover_effect = 'animated' AND NOT EXISTS (
    SELECT 1 FROM public.store_purchases
    WHERE wallet_uid = v_uid AND item_id = 'profile-cover-motion'
  ) THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'profile_effect_not_owned';
  END IF;

  IF p_clear_avatar THEN
    SELECT coalesce(raw_user_meta_data ->> 'avatar_url', raw_user_meta_data ->> 'picture', '')
    INTO v_google_photo FROM auth.users WHERE id = auth.uid();
  END IF;

  UPDATE public.profiles
  SET display_name = v_display_name,
      bio = v_bio,
      photo_url = CASE
        WHEN p_clear_avatar THEN left(coalesce(v_google_photo, ''), 2048)
        WHEN v_avatar_url IS NOT NULL THEN v_avatar_url
        ELSE photo_url
      END,
      cover_url = CASE
        WHEN p_clear_cover THEN ''
        WHEN v_cover_url IS NOT NULL THEN v_cover_url
        ELSE cover_url
      END,
      location = CASE WHEN p_location IS NOT NULL THEN v_location ELSE location END,
      birth_date = CASE WHEN p_birth_date IS NULL THEN birth_date ELSE v_birth_date END,
      avatar_effect = coalesce(p_avatar_effect, avatar_effect),
      cover_effect = coalesce(p_cover_effect, cover_effect),
      visibility = coalesce(p_visibility, visibility),
      updated_at = now()
  WHERE id = v_uid AND disabled = false
  RETURNING * INTO v_profile;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'account_not_available';
  END IF;

  RETURN jsonb_build_object(
    'uid', v_profile.id,
    'displayName', v_profile.display_name,
    'photoURL', v_profile.photo_url,
    'visibility', v_profile.visibility,
    'bio', v_profile.bio,
    'coverURL', v_profile.cover_url,
    'location', v_profile.location,
    'birthDate', CASE WHEN v_profile.birth_date IS NULL THEN '' ELSE to_char(v_profile.birth_date, 'YYYY-MM-DD') END,
    'avatarEffect', v_profile.avatar_effect,
    'coverEffect', v_profile.cover_effect
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_update_profile(text,text,text,text,text,boolean,boolean,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.app_update_profile(text,text,text,text,text,boolean,boolean,text,text,text,text) TO authenticated;

-- These effects are one-time unlocks. The selected effect itself is stored on
-- the profile and can be switched back to the default without another charge.
INSERT INTO public.catalog_items (collection_name,id,title,status,position,data)
VALUES
  ('store_items','profile-avatar-motion','تأثير متحرك للصورة الشخصية','published',1000000,
   jsonb_build_object('cost',50,'icon','spark','description','إطار هالة متحرك حول صورتك الشخصية. يُشترى مرة واحدة.')),
  ('store_items','profile-cover-motion','تأثير متحرك لغلاف الملف','published',1000001,
   jsonb_build_object('cost',100,'icon','background','description','لمعة وحركة هادئة على غلاف ملفك. يُشترى مرة واحدة.'))
ON CONFLICT (collection_name,id) DO UPDATE
SET title = EXCLUDED.title, status = EXCLUDED.status, position = EXCLUDED.position,
    data = EXCLUDED.data, updated_at = now();
