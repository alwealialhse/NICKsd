-- Allow one verified account to claim a matching unlinked profile safely.
-- The browser cannot choose this flag; the Edge Function derives it from Supabase Auth.
-- Drop the previous signature because PostgreSQL does not rename input parameters
-- through CREATE OR REPLACE FUNCTION.
drop function if exists public.bootstrap_profile(uuid, text, text, text, boolean);

create function public.bootstrap_profile(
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
      photo_url = case when trim(coalesce(p_photo_url, '')) <> '' then left(trim(coalesce(p_photo_url, '')), 2048) else p.photo_url end,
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

revoke all on function public.bootstrap_profile(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.bootstrap_profile(uuid, text, text, text, boolean) to service_role;
