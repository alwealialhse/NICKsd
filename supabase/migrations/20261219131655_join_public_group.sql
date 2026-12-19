create or replace function public.join_public_group(p_user_uid text, p_group_id text)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_group public.groups%rowtype;
  v_role text := 'member';
  v_inserted integer := 0;
begin
  if not exists (select 1 from public.profiles where id = p_user_uid and disabled = false) then
    raise exception using errcode = '42501', message = 'account_not_available';
  end if;
  select * into v_group from public.groups where id = p_group_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'group_not_found'; end if;
  if v_group.status <> 'published' then raise exception using errcode = '42501', message = 'group_not_joinable'; end if;
  if v_group.owner_uid = p_user_uid or v_group.created_by_uid = p_user_uid then
    v_role := 'owner';
  elsif v_group.privacy <> 'public'
    and not exists (select 1 from public.group_members where group_id = p_group_id and user_uid = p_user_uid) then
    raise exception using errcode = '42501', message = 'private_group_membership_required';
  end if;
  insert into public.group_members (group_id, user_uid, role)
  values (p_group_id, p_user_uid, v_role)
  on conflict (group_id, user_uid) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 1 then
    update public.groups set member_count = member_count + 1, updated_at = now()
    where id = p_group_id returning * into v_group;
  end if;
  return jsonb_build_object(
    'groupId', v_group.id,
    'memberCount', v_group.member_count,
    'joined', v_inserted = 1,
    'role', v_role
  );
end;
$$;

revoke all on function public.join_public_group(text, text) from public, anon, authenticated;
grant execute on function public.join_public_group(text, text) to service_role;
