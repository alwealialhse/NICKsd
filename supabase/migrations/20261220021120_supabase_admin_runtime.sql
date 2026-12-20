-- Admin operations for the Supabase-backed app. These RPCs enforce the role
-- again in Postgres; the client-side admin UI is never an authorization layer.

CREATE OR REPLACE FUNCTION public.app_admin_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['moderator','admin','owner']);
  v_role text := public.current_profile_role();
  v_users integer;
  v_posts integer;
  v_comments integer;
  v_reports integer;
  v_groups integer;
  v_catalog jsonb;
  v_counts jsonb;
BEGIN
  SELECT count(*)::integer INTO v_posts FROM public.posts;
  SELECT count(*)::integer INTO v_comments FROM public.comments;
  SELECT count(*)::integer INTO v_reports FROM public.reports;
  SELECT count(*)::integer INTO v_groups FROM public.groups;
  IF v_role = 'moderator' THEN
    v_counts := jsonb_build_object('posts',v_posts,'comments',v_comments,'reports',v_reports);
  ELSE
    SELECT count(*)::integer INTO v_users FROM public.profiles;
    SELECT coalesce(jsonb_object_agg(names.name, coalesce(c.total,0)), '{}'::jsonb)
      INTO v_catalog
      FROM unnest(ARRAY[
        'anime','manga','seasons','news','events','characters','companies',
        'people','quotes','promotions','home_banners','stories','staff','support_faqs','store_items'
      ]) AS names(name)
      LEFT JOIN (
        SELECT collection_name, count(*)::integer AS total
        FROM public.catalog_items GROUP BY collection_name
      ) c ON c.collection_name = names.name;
    v_counts := jsonb_build_object(
      'users',v_users,'posts',v_posts,'comments',v_comments,'reports',v_reports
    ) || v_catalog || jsonb_build_object('groups',v_groups);
  END IF;
  RETURN jsonb_build_object('role',v_role,'counts',v_counts,'generatedAt',now());
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_list_users(
  p_search text DEFAULT '',
  p_page_size integer DEFAULT 100,
  p_page_token text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['admin','owner']);
  v_role text := public.current_profile_role();
  v_search text := lower(trim(coalesce(p_search,'')));
  v_size integer := least(1000, greatest(1, coalesce(p_page_size,100)));
  v_offset integer := 0;
  v_seen integer := 0;
  v_users jsonb := '[]'::jsonb;
  v_row record;
BEGIN
  BEGIN
    v_offset := greatest(0, coalesce(nullif(p_page_token,''),'0')::integer);
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_page_token';
  END;
  FOR v_row IN
    SELECT p.id, p.email, p.display_name, p.photo_url, p.role, p.disabled,
           p.created_at, p.last_sign_in_at
    FROM public.profiles p
    WHERE v_search = '' OR lower(coalesce(p.id,'') || ' ' || coalesce(p.email,'') || ' ' || coalesce(p.display_name,'')) LIKE '%' || v_search || '%'
    ORDER BY p.created_at DESC, p.id
    LIMIT v_size + 1 OFFSET v_offset
  LOOP
    v_seen := v_seen + 1;
    IF v_seen <= v_size THEN
      v_users := v_users || jsonb_build_array(jsonb_build_object(
        'uid',v_row.id,'email',coalesce(v_row.email,''),
        'displayName',coalesce(v_row.display_name,''),'photoURL',coalesce(v_row.photo_url,''),
        'role',v_row.role,'disabled',v_row.disabled,
        'createdAt',v_row.created_at,'lastSignInAt',v_row.last_sign_in_at
      ));
    END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'users',v_users,
    'nextPageToken',CASE WHEN v_seen > v_size THEN (v_offset + v_size)::text ELSE NULL END,
    'actorRole',v_role
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_read_collection(p_collection text, p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text;
  v_role text := public.current_profile_role();
  v_limit integer := least(500, greatest(1, coalesce(p_limit,100)));
  v_rows jsonb := '[]'::jsonb;
BEGIN
  IF p_collection IS NULL OR p_collection NOT IN (
    'posts','comments','reports','admin_logs','system_settings',
    'anime','manga','seasons','news','events','groups','characters','companies',
    'people','quotes','promotions','home_banners','stories','staff','support_faqs','store_items'
  ) THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_admin_collection';
  END IF;
  IF p_collection IN ('posts','comments','reports') THEN
    v_actor := public.app_require_role(ARRAY['moderator','admin','owner']);
  ELSIF p_collection IN ('admin_logs','system_settings') THEN
    v_actor := public.app_require_role(ARRAY['owner']);
  ELSE
    v_actor := public.app_require_role(ARRAY['admin','owner']);
  END IF;

  IF p_collection = 'posts' THEN
    SELECT coalesce(jsonb_agg(row_data ORDER BY sort_at DESC),'[]'::jsonb) INTO v_rows
    FROM (
      SELECT p.created_at AS sort_at,
        p.post_data || jsonb_build_object(
          'id',p.id,'ownerUid',p.owner_uid,'text',p.text,'mentions',p.mentions,'links',p.links,
          'visibility',p.visibility,'status',p.status,'mediaUrl',p.media_url,'mediaKind',p.media_kind,
          'likeCount',p.like_count,'commentCount',p.comment_count,'createdAt',p.created_at,'updatedAt',p.updated_at
        ) AS row_data
      FROM public.posts p ORDER BY p.created_at DESC LIMIT v_limit
    ) q;
  ELSIF p_collection = 'comments' THEN
    SELECT coalesce(jsonb_agg(row_data ORDER BY sort_at DESC),'[]'::jsonb) INTO v_rows
    FROM (
      SELECT c.created_at AS sort_at,
        c.comment_data || jsonb_build_object(
          'id',c.id,'postId',c.post_id,'ownerUid',c.owner_uid,'text',c.text,
          'status',c.status,'visibility',c.visibility,'moderation',c.moderation,
          'createdAt',c.created_at,'updatedAt',c.updated_at
        ) AS row_data
      FROM public.comments c ORDER BY c.created_at DESC LIMIT v_limit
    ) q;
  ELSIF p_collection = 'reports' THEN
    SELECT coalesce(jsonb_agg(row_data ORDER BY sort_at DESC),'[]'::jsonb) INTO v_rows
    FROM (
      SELECT r.created_at AS sort_at,
        r.report_data || jsonb_build_object(
          'id',r.id,'reporterUid',r.reporter_uid,'targetType',r.target_type,'targetId',r.target_id,
          'reason',r.reason,'details',r.details,'status',r.status,'resolution',r.resolution,
          'reviewedBy',r.reviewed_by,'reviewedAt',r.reviewed_at,'createdAt',r.created_at,'updatedAt',r.updated_at
        ) AS row_data
      FROM public.reports r ORDER BY r.created_at DESC LIMIT v_limit
    ) q;
  ELSIF p_collection = 'admin_logs' THEN
    SELECT coalesce(jsonb_agg(row_data ORDER BY sort_at DESC),'[]'::jsonb) INTO v_rows
    FROM (
      SELECT l.created_at AS sort_at, jsonb_build_object(
        'id',l.id,'actorUid',l.actor_uid,'actorRole',l.actor_role,'action',l.action,
        'resourceType',l.resource_type,'resourceId',l.resource_id,'details',l.details,
        'requestId',l.request_id,'createdAt',l.created_at
      ) AS row_data
      FROM public.admin_logs l ORDER BY l.created_at DESC LIMIT v_limit
    ) q;
  ELSIF p_collection = 'system_settings' THEN
    SELECT coalesce(jsonb_agg(row_data ORDER BY sort_key),'[]'::jsonb) INTO v_rows
    FROM (
      SELECT s.key AS sort_key, jsonb_build_object(
        'id',s.key,'value',s.value,'updatedBy',s.updated_by,'updatedAt',s.updated_at
      ) AS row_data
      FROM public.system_settings s ORDER BY s.key LIMIT v_limit
    ) q;
  ELSIF p_collection = 'groups' THEN
    SELECT coalesce(jsonb_agg(row_data ORDER BY sort_at DESC),'[]'::jsonb) INTO v_rows
    FROM (
      SELECT g.updated_at AS sort_at,
        g.group_data || jsonb_build_object(
          'id',g.id,'title',g.title,'description',g.description,'status',g.status,
          'privacy',g.privacy,'staffOnly',g.staff_only,'memberCount',g.member_count,
          'ownerUid',coalesce(g.owner_uid,g.created_by_uid),'createdByUid',g.created_by_uid,
          'imageUrl',g.image_url,'createdAt',g.created_at,'updatedAt',g.updated_at
        ) AS row_data
      FROM public.groups g ORDER BY g.updated_at DESC LIMIT v_limit
    ) q;
  ELSE
    SELECT coalesce(jsonb_agg(row_data ORDER BY sort_at DESC),'[]'::jsonb) INTO v_rows
    FROM (
      SELECT c.updated_at AS sort_at,
        c.data || jsonb_build_object(
          'id',c.id,'title',c.title,'status',c.status,'position',c.position,
          'createdAt',c.created_at,'updatedAt',c.updated_at
        ) AS row_data
      FROM public.catalog_items c
      WHERE c.collection_name = p_collection
      ORDER BY c.updated_at DESC LIMIT v_limit
    ) q;
  END IF;
  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_set_user_role(p_target_uid text, p_role text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['owner','admin']);
  v_actor_role text := public.current_profile_role();
  v_target public.profiles%ROWTYPE;
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('guest','member','moderator','admin') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_role';
  END IF;
  IF p_target_uid = v_actor AND p_role <> v_actor_role THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'cannot_change_own_role';
  END IF;
  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002', message = 'profile_not_found'; END IF;
  IF v_target.role = 'owner' OR lower(coalesce(v_target.email,'')) = 'alwealialhse@gmail.com' THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'designated_owner_role_protected';
  END IF;
  IF v_actor_role = 'admin' AND (v_target.role = 'admin' OR p_role = 'admin') THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'admin_cannot_assign_admin';
  END IF;
  UPDATE public.profiles SET role = p_role, updated_at = now() WHERE id = p_target_uid;
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_actor_role,'user.role.change','profiles',p_target_uid,
    jsonb_build_object('from',v_target.role,'to',p_role));
  RETURN jsonb_build_object('uid',p_target_uid,'role',p_role,'previousRole',v_target.role);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_set_user_disabled(p_target_uid text, p_disabled boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['owner','admin']);
  v_actor_role text := public.current_profile_role();
  v_target public.profiles%ROWTYPE;
BEGIN
  IF p_disabled IS NULL OR p_target_uid = v_actor THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'cannot_change_account_state';
  END IF;
  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002', message = 'profile_not_found'; END IF;
  IF v_target.role = 'owner' OR lower(coalesce(v_target.email,'')) = 'alwealialhse@gmail.com'
     OR (v_actor_role = 'admin' AND v_target.role = 'admin') THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'protected_account';
  END IF;
  UPDATE public.profiles SET disabled = p_disabled, updated_at = now() WHERE id = p_target_uid;
  IF p_disabled THEN
    UPDATE public.push_subscriptions SET enabled = false, updated_at = now() WHERE owner_uid = p_target_uid;
  END IF;
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_actor_role,
    CASE WHEN p_disabled THEN 'user.disable' ELSE 'user.enable' END,
    'profiles',p_target_uid,jsonb_build_object('disabled',p_disabled));
  RETURN jsonb_build_object('uid',p_target_uid,'disabled',p_disabled);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_moderate_content(p_collection text, p_id text, p_action text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['moderator','admin','owner']);
  v_role text := public.current_profile_role();
  v_status text;
BEGIN
  IF p_collection IS NULL OR p_collection NOT IN ('posts','comments') OR p_action IS NULL OR p_action NOT IN ('hide','restore','archive') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_moderation_action';
  END IF;
  IF p_action = 'archive' AND v_role NOT IN ('admin','owner') THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'archive_requires_admin';
  END IF;
  v_status := CASE p_action WHEN 'hide' THEN 'hidden' WHEN 'archive' THEN 'archived' ELSE 'published' END;
  IF p_collection = 'posts' THEN
    UPDATE public.posts SET status = v_status,
      moderation = coalesce(moderation,'{}'::jsonb) || jsonb_build_object('lastAction',p_action,'actorUid',v_actor,'at',now()),
      updated_at = now()
    WHERE id = p_id;
  ELSE
    UPDATE public.comments SET status = v_status,
      moderation = coalesce(moderation,'{}'::jsonb) || jsonb_build_object('lastAction',p_action,'actorUid',v_actor,'at',now()),
      updated_at = now()
    WHERE id = p_id;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002', message = 'content_not_found'; END IF;
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_role,'content.' || p_action,p_collection,p_id,'{}'::jsonb);
  RETURN jsonb_build_object('id',p_id,'collection',p_collection,'status',v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_resolve_report(p_id text, p_status text, p_resolution text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['moderator','admin','owner']);
  v_role text := public.current_profile_role();
  v_resolution text := left(trim(coalesce(p_resolution,'')),1000);
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('reviewed','actioned','dismissed') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_report_status';
  END IF;
  UPDATE public.reports SET status = p_status, resolution = v_resolution,
    reviewed_by = v_actor, reviewed_at = now(), updated_at = now()
  WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION USING errcode = 'P0002', message = 'report_not_found'; END IF;
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_role,'report.resolve','reports',p_id,
    jsonb_build_object('status',p_status,'resolution',v_resolution));
  RETURN jsonb_build_object('id',p_id,'status',p_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_transfer_owner(p_target_uid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['owner']);
  v_actor_role text := public.current_profile_role();
  v_target public.profiles%ROWTYPE;
  v_auth_user auth.users%ROWTYPE;
  v_previous text;
BEGIN
  IF p_target_uid = v_actor THEN RAISE EXCEPTION USING errcode = '22023', message = 'already_owner'; END IF;
  SELECT * INTO v_target FROM public.profiles WHERE id = p_target_uid AND disabled = false FOR UPDATE;
  IF NOT FOUND OR v_target.auth_user_id IS NULL THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'owner_account_not_found';
  END IF;
  SELECT * INTO v_auth_user FROM auth.users WHERE id = v_target.auth_user_id;
  IF v_auth_user.email_confirmed_at IS NULL
     OR lower(trim(coalesce(v_auth_user.email,''))) <> 'alwealialhse@gmail.com'
     OR NOT (coalesce(v_auth_user.raw_app_meta_data -> 'providers' ? 'google', false)
             OR v_auth_user.raw_app_meta_data ->> 'provider' = 'google') THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'designated_google_owner_required';
  END IF;
  SELECT value ->> 'uid' INTO v_previous FROM public.system_settings WHERE key = 'project_owner' FOR UPDATE;
  UPDATE public.profiles SET role = 'member', updated_at = now() WHERE role = 'owner' AND id <> p_target_uid;
  UPDATE public.profiles SET role = 'owner', updated_at = now() WHERE id = p_target_uid;
  INSERT INTO public.system_settings (key,value,updated_by)
  VALUES ('project_owner',jsonb_build_object('uid',p_target_uid,'email',lower(v_auth_user.email)),p_target_uid)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now();
  UPDATE public.profiles SET role = 'admin', updated_at = now() WHERE id = v_actor;
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_actor_role,'owner.transfer','system_settings','project_owner',
    jsonb_build_object('targetUid',p_target_uid,'previousOwnerUid',v_previous));
  RETURN jsonb_build_object('previousOwnerUid',v_actor,'ownerUid',p_target_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_upsert_catalog_item(p_collection text, p_id text, p_data jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['admin','owner']);
  v_role text := public.current_profile_role();
  v_id text := nullif(trim(coalesce(p_id,'')),'');
  v_title text := trim(coalesce(p_data ->> 'title',''));
  v_status text := coalesce(nullif(p_data ->> 'status',''),'published');
  v_position integer;
  v_description text;
  v_privacy text;
  v_staff_only boolean;
  v_image_url text;
  v_data jsonb;
  v_created boolean;
BEGIN
  IF p_collection = 'groups' THEN
    IF p_data IS NULL OR jsonb_typeof(p_data) <> 'object' OR octet_length(p_data::text) > 30000
       OR EXISTS (
         SELECT 1 FROM jsonb_object_keys(p_data) AS k(key)
         WHERE k.key NOT IN ('title','description','status','privacy','staffOnly','imageUrl')
       ) THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_group_item';
    END IF;
    v_id := nullif(trim(coalesce(p_id,'')),'');
    IF v_id IS NULL THEN v_id := gen_random_uuid()::text; END IF;
    v_title := trim(coalesce(p_data ->> 'title',''));
    v_description := trim(coalesce(p_data ->> 'description',''));
    v_status := coalesce(nullif(p_data ->> 'status',''),'published');
    v_privacy := coalesce(nullif(p_data ->> 'privacy',''),'public');
    v_image_url := CASE WHEN p_data ? 'imageUrl' THEN trim(coalesce(p_data ->> 'imageUrl','')) ELSE NULL END;
    IF v_id !~ '^[A-Za-z0-9_-]{1,150}$' OR char_length(v_title) < 1 OR char_length(v_title) > 160
       OR char_length(v_description) > 4000 OR v_status NOT IN ('draft','published','archived')
       OR v_privacy NOT IN ('public','private') OR coalesce(char_length(v_image_url),0) > 2048
       OR (v_image_url IS NOT NULL AND v_image_url <> '' AND v_image_url !~* '^https://'
           AND (v_image_url NOT LIKE 'supabase-storage://anmessa-files/admin-assets/%' OR v_image_url LIKE '%..%'))
       OR (p_data ? 'staffOnly' AND jsonb_typeof(p_data -> 'staffOnly') <> 'boolean') THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_group_item';
    END IF;
    v_staff_only := coalesce((p_data ->> 'staffOnly')::boolean,false);
    SELECT EXISTS(SELECT 1 FROM public.groups WHERE id = v_id) INTO v_created;
    v_data := p_data - 'id' - 'title' - 'description' - 'status' - 'privacy' - 'staffOnly' - 'imageUrl';
    INSERT INTO public.groups (id,title,description,status,privacy,staff_only,member_count,image_url,group_data,created_by,updated_by)
    VALUES (v_id,v_title,v_description,v_status,v_privacy,v_staff_only,0,coalesce(v_image_url,''),v_data,v_actor,v_actor)
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      status = EXCLUDED.status,
      privacy = EXCLUDED.privacy,
      staff_only = EXCLUDED.staff_only,
      image_url = CASE WHEN p_data ? 'imageUrl' THEN EXCLUDED.image_url ELSE public.groups.image_url END,
      group_data = public.groups.group_data || EXCLUDED.group_data,
      updated_by = EXCLUDED.updated_by,
      updated_at = now();
    INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
    VALUES (gen_random_uuid()::text,v_actor,v_role,
      CASE WHEN v_created THEN 'catalog.update' ELSE 'catalog.create' END,
      'groups',v_id,'{}'::jsonb);
    RETURN jsonb_build_object('id',v_id,'created',NOT v_created);
  END IF;
  IF p_collection IS NULL OR p_collection NOT IN (
    'anime','manga','seasons','news','events','characters','companies',
    'people','quotes','promotions','home_banners','stories','staff','support_faqs','store_items'
  ) OR p_data IS NULL OR jsonb_typeof(p_data) <> 'object' OR octet_length(p_data::text) > 30000
     OR EXISTS (
       SELECT 1 FROM jsonb_object_keys(p_data) AS k(key)
       WHERE k.key NOT IN (
         'title','description','summary','content','imageUrl','status','year','seasonId','genres','rating',
         'airingStatus','publicationStatus','publishedAt','category','startsAt','endsAt','location','period',
         'startDate','endDate','answer','authorName','author','source','role','handle','bio','country',
         'animeTitle','voiceActor','website','targetUrl','position','order','cost','icon','contact','text'
       )
     )
     OR v_title = '' OR char_length(v_title) > 500 OR v_status NOT IN ('draft','published','archived')
     OR (p_data ? 'imageUrl' AND (jsonb_typeof(p_data -> 'imageUrl') <> 'string'
         OR (coalesce(p_data ->> 'imageUrl','') <> '' AND p_data ->> 'imageUrl' !~* '^https://'
             AND ((p_data ->> 'imageUrl') NOT LIKE 'supabase-storage://anmessa-files/admin-assets/%'
                  OR (p_data ->> 'imageUrl') LIKE '%..%'))))
     OR (p_data ? 'website' AND coalesce(p_data ->> 'website','') <> '' AND p_data ->> 'website' !~* '^https://')
     OR (p_data ? 'targetUrl' AND coalesce(p_data ->> 'targetUrl','') <> '' AND p_data ->> 'targetUrl' !~* '^https://') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_catalog_item';
  END IF;
  IF v_id IS NULL THEN v_id := gen_random_uuid()::text; END IF;
  IF char_length(v_id) > 150 OR v_id LIKE '%/%' THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_catalog_id';
  END IF;
  BEGIN
    v_position := nullif(coalesce(p_data ->> 'position',p_data ->> 'order'),'')::integer;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_catalog_position';
  END;
  v_data := p_data - 'id' - 'title' - 'status';
  SELECT EXISTS(SELECT 1 FROM public.catalog_items WHERE collection_name = p_collection AND id = v_id) INTO v_created;
  INSERT INTO public.catalog_items (collection_name,id,title,status,position,data,created_by,updated_by)
  VALUES (p_collection,v_id,v_title,v_status,v_position,v_data,v_actor,v_actor)
  ON CONFLICT (collection_name,id) DO UPDATE SET
    title = EXCLUDED.title,
    status = EXCLUDED.status,
    position = EXCLUDED.position,
    data = public.catalog_items.data || EXCLUDED.data,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_role,
    CASE WHEN v_created THEN 'catalog.update' ELSE 'catalog.create' END,
    p_collection,v_id,'{}'::jsonb);
  RETURN jsonb_build_object('id',v_id,'created',NOT v_created);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_update_system_setting(p_key text, p_value jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['owner']);
  v_role text := public.current_profile_role();
  v_value jsonb := p_value;
  v_existing jsonb;
  v_key text;
BEGIN
  IF coalesce(p_key,'') !~ '^[A-Za-z0-9_-]{1,100}$' OR p_key = 'project_owner'
     OR p_value IS NULL OR octet_length(p_value::text) > 20000 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_system_setting';
  END IF;
  IF p_key = 'app_config' THEN
    IF jsonb_typeof(p_value) <> 'object' THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_app_config';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_object_keys(p_value) AS k(key)
      WHERE k.key NOT IN ('announcement','announcementUrl')
    ) THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_app_config';
    END IF;
    IF char_length(coalesce(p_value ->> 'announcement','')) > 500
       OR char_length(coalesce(p_value ->> 'announcementUrl','')) > 2048
       OR (coalesce(p_value ->> 'announcementUrl','') <> '' AND p_value ->> 'announcementUrl' !~* '^https://') THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_app_config';
    END IF;
    SELECT value INTO v_existing FROM public.system_settings WHERE key = p_key;
    v_value := coalesce(v_existing,'{}'::jsonb) || p_value;
  END IF;
  INSERT INTO public.system_settings (key,value,updated_by)
  VALUES (p_key,v_value,v_actor)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now();
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_role,'system.setting.update','system_settings',p_key,'{}'::jsonb);
  RETURN jsonb_build_object('key',p_key,'updated',true);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_send_notification(p_title text, p_body text, p_audience text DEFAULT 'all')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['admin','owner']);
  v_role text := public.current_profile_role();
  v_title text := trim(coalesce(p_title,''));
  v_body text := trim(coalesce(p_body,''));
  v_attempted integer;
  v_sent integer;
BEGIN
  IF char_length(v_title) < 1 OR char_length(v_title) > 120 OR char_length(v_body) < 1 OR char_length(v_body) > 1500
     OR p_audience IS NULL OR p_audience NOT IN ('all','members','moderators','admins') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_notification';
  END IF;
  WITH recipients AS (
    SELECT id FROM public.profiles
    WHERE disabled = false AND CASE p_audience
      WHEN 'members' THEN role = 'member'
      WHEN 'moderators' THEN role = 'moderator'
      WHEN 'admins' THEN role IN ('admin','owner')
      ELSE true
    END
  )
  SELECT count(*)::integer INTO v_attempted FROM recipients;
  INSERT INTO public.notifications (id,recipient_uid,actor_uid,notification_type,title,body,data)
  SELECT gen_random_uuid()::text,p.id,v_actor,'admin_announcement',v_title,v_body,
         jsonb_build_object('audience',p_audience)
  FROM public.profiles p
  WHERE p.disabled = false AND CASE p_audience
    WHEN 'members' THEN p.role = 'member'
    WHEN 'moderators' THEN p.role = 'moderator'
    WHEN 'admins' THEN p.role IN ('admin','owner')
    ELSE true
  END;
  GET DIAGNOSTICS v_sent = ROW_COUNT;
  INSERT INTO public.admin_logs (id,actor_uid,actor_role,action,resource_type,resource_id,details)
  VALUES (gen_random_uuid()::text,v_actor,v_role,'notification.create','notifications',p_audience,
    jsonb_build_object('title',v_title,'sent',v_sent));
  RETURN jsonb_build_object('sent',v_sent,'attempted',v_attempted,'channel','in_app');
END;
$$;

REVOKE ALL ON FUNCTION public.app_admin_overview() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_list_users(text,integer,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_read_collection(text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_set_user_role(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_set_user_disabled(text,boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_moderate_content(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_resolve_report(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_transfer_owner(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_upsert_catalog_item(text,text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_update_system_setting(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_admin_send_notification(text,text,text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.app_admin_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_list_users(text,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_read_collection(text,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_set_user_role(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_set_user_disabled(text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_moderate_content(text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_resolve_report(text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_transfer_owner(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_upsert_catalog_item(text,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_update_system_setting(text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_send_notification(text,text,text) TO authenticated;
