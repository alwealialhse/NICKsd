-- Secure Supabase-backed direct and group messaging.
-- Every read/write derives the current profile from auth.uid(); clients never
-- receive table-level access to conversation membership or private profiles.

ALTER TABLE public.chat_conversations
  ADD CONSTRAINT chat_conversations_chat_key_check CHECK (
    (kind = 'direct' AND direct_key IS NOT NULL AND group_id IS NULL)
    OR (kind = 'group' AND direct_key IS NULL AND group_id IS NOT NULL)
  );
CREATE UNIQUE INDEX chat_conversations_group_unique_idx
  ON public.chat_conversations (group_id) WHERE kind = 'group' AND group_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.app_is_chat_member(p_conversation_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_conversations c
    JOIN public.chat_members cm ON cm.conversation_id = c.id
    WHERE c.id = p_conversation_id
      AND cm.user_uid = public.current_profile_id()
      AND (
        c.kind = 'direct'
        OR (
          c.kind = 'group'
          AND EXISTS (
            SELECT 1
            FROM public.groups g
            JOIN public.group_members gm ON gm.group_id = g.id
            WHERE g.id = c.group_id
              AND g.status = 'published'
              AND gm.user_uid = cm.user_uid
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.app_chat_upload_path_allowed(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.media_objects mo
    WHERE mo.path = p_path
      AND mo.owner_uid = public.current_profile_id()
      AND mo.purpose = 'chat-media'
      AND mo.status = 'pending'
      AND mo.expires_at > now()
      AND public.app_is_chat_member(mo.conversation_id)
      AND p_path = 'chat-media/' || mo.conversation_id || '/' || mo.owner_uid || '/' || mo.media_id::text || '.' || split_part(mo.path,'.',2)
  );
$$;

CREATE OR REPLACE FUNCTION public.app_search_chat_profiles(p_query text, p_limit integer DEFAULT 12)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_query text := left(trim(regexp_replace(coalesce(p_query,''), '[%_]+', ' ', 'g')), 80);
  v_limit integer := least(20, greatest(1, coalesce(p_limit,12)));
  v_result jsonb;
BEGIN
  v_query := trim(regexp_replace(v_query, '[[:space:]]+', ' ', 'g'));
  IF char_length(v_query) < 2 THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'uid',matches.id,
    'name',coalesce(nullif(trim(matches.display_name),''),'عضو انميسا'),
    'avatar',coalesce(matches.photo_url,'')
  ) ORDER BY matches.starts_with DESC,matches.display_name),'[]'::jsonb)
  INTO v_result
  FROM (
    SELECT p.id,p.display_name,p.photo_url,(lower(p.display_name) LIKE lower(v_query) || '%') AS starts_with
    FROM public.profiles p
    WHERE p.id <> v_uid
      AND p.visibility = 'public'
      AND p.disabled = false
      AND p.display_name ILIKE '%' || v_query || '%'
    ORDER BY starts_with DESC,p.display_name
    LIMIT v_limit
  ) matches;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_open_direct_chat(p_target_uid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_target_uid text := trim(coalesce(p_target_uid,''));
  v_direct_key text;
  v_conversation_id text;
  v_target public.profiles%ROWTYPE;
BEGIN
  IF char_length(v_target_uid) < 1 OR char_length(v_target_uid) > 128 OR position('/' IN v_target_uid) > 0 OR v_target_uid = v_uid THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_target';
  END IF;

  SELECT * INTO v_target
  FROM public.profiles p
  WHERE p.id = v_target_uid AND p.visibility = 'public' AND p.disabled = false;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'public_chat_profile_not_found';
  END IF;

  v_direct_key := least(v_uid,v_target_uid) || ':' || greatest(v_uid,v_target_uid);
  INSERT INTO public.chat_conversations (id,kind,direct_key,title,created_by,conversation_data)
  VALUES ('dm_' || md5(v_direct_key),'direct',v_direct_key,'',v_uid,'{}'::jsonb)
  ON CONFLICT (direct_key) DO UPDATE SET direct_key = EXCLUDED.direct_key
  RETURNING id INTO v_conversation_id;

  INSERT INTO public.chat_members (conversation_id,user_uid,role,last_read_at)
  VALUES (v_conversation_id,v_uid,'member',now()),(v_conversation_id,v_target_uid,'member',now())
  ON CONFLICT (conversation_id,user_uid) DO NOTHING;

  UPDATE public.chat_members
  SET member_data = member_data - 'archived'
  WHERE conversation_id = v_conversation_id AND user_uid = v_uid;

  RETURN jsonb_build_object(
    'id',v_conversation_id,
    'conversationId',v_conversation_id,
    'kind','direct',
    'targetUid',v_target.id,
    'name',coalesce(nullif(trim(v_target.display_name),''),'عضو انميسا'),
    'avatar',v_target.photo_url
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_join_chat_group(p_group_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_group public.groups%ROWTYPE;
  v_role text;
  v_added integer := 0;
  v_conversation_id text;
BEGIN
  IF char_length(trim(coalesce(p_group_id,''))) < 1 OR position('/' IN p_group_id) > 0 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_group';
  END IF;

  SELECT * INTO v_group
  FROM public.groups g
  WHERE g.id = trim(p_group_id) AND g.status = 'published'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'chat_group_not_found';
  END IF;

  IF v_group.privacy = 'private'
     AND v_group.owner_uid IS DISTINCT FROM v_uid
     AND v_group.created_by_uid IS DISTINCT FROM v_uid
     AND NOT EXISTS (SELECT 1 FROM public.group_members gm WHERE gm.group_id = v_group.id AND gm.user_uid = v_uid) THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'private_chat_group';
  END IF;

  v_role := CASE WHEN v_group.owner_uid = v_uid OR v_group.created_by_uid = v_uid THEN 'owner' ELSE 'member' END;
  INSERT INTO public.group_members (group_id,user_uid,role)
  VALUES (v_group.id,v_uid,v_role)
  ON CONFLICT (group_id,user_uid) DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;
  IF v_added > 0 THEN
    UPDATE public.groups SET member_count = member_count + 1,updated_at = now() WHERE id = v_group.id;
  END IF;

  v_conversation_id := 'group_' || md5(v_group.id);
  INSERT INTO public.chat_conversations (id,kind,direct_key,group_id,title,created_by,conversation_data)
  VALUES (v_conversation_id,'group',NULL,v_group.id,v_group.title,coalesce(v_group.owner_uid,v_group.created_by_uid,v_uid),'{}'::jsonb)
  ON CONFLICT (id) DO UPDATE
  SET title = EXCLUDED.title
  WHERE public.chat_conversations.kind = 'group' AND public.chat_conversations.group_id = EXCLUDED.group_id
  RETURNING id INTO v_conversation_id;
  IF v_conversation_id IS NULL THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'chat_group_conversation_conflict';
  END IF;

  INSERT INTO public.chat_members (conversation_id,user_uid,role,last_read_at)
  SELECT v_conversation_id,gm.user_uid,gm.role,now()
  FROM public.group_members gm
  WHERE gm.group_id = v_group.id
  ON CONFLICT (conversation_id,user_uid) DO UPDATE SET role = EXCLUDED.role;

  UPDATE public.chat_members
  SET member_data = member_data - 'archived'
  WHERE conversation_id = v_conversation_id AND user_uid = v_uid;

  SELECT * INTO v_group FROM public.groups WHERE id = v_group.id;
  RETURN jsonb_build_object(
    'id',v_conversation_id,
    'conversationId',v_conversation_id,
    'kind','group',
    'groupId',v_group.id,
    'name',v_group.title,
    'description',v_group.description,
    'avatar',v_group.image_url,
    'members',v_group.member_count,
    'staffOnly',v_group.staff_only,
    'privacy',v_group.privacy,
    'role',v_role,
    'canSend',NOT v_group.staff_only OR v_role IN ('owner','admin','moderator')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_list_chat_conversations()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_result jsonb;
BEGIN
  -- Materialize one chat room per group that the current profile has joined.
  INSERT INTO public.chat_conversations (id,kind,direct_key,group_id,title,created_by,conversation_data)
  SELECT 'group_' || md5(g.id),'group',NULL,g.id,g.title,coalesce(g.owner_uid,g.created_by_uid,v_uid),'{}'::jsonb
  FROM public.group_members viewer
  JOIN public.groups g ON g.id = viewer.group_id AND g.status = 'published'
  WHERE viewer.user_uid = v_uid
  ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title
  WHERE public.chat_conversations.kind = 'group' AND public.chat_conversations.group_id = EXCLUDED.group_id;

  INSERT INTO public.chat_members (conversation_id,user_uid,role,last_read_at)
  SELECT c.id,gm.user_uid,gm.role,now()
  FROM public.chat_conversations c
  JOIN public.group_members viewer ON viewer.group_id = c.group_id AND viewer.user_uid = v_uid
  JOIN public.groups g ON g.id = c.group_id AND g.status = 'published'
  JOIN public.group_members gm ON gm.group_id = c.group_id
  WHERE c.kind = 'group'
  ON CONFLICT (conversation_id,user_uid) DO UPDATE SET role = EXCLUDED.role;

  WITH inbox AS (
    SELECT
      c.id,c.kind,c.group_id,c.title,
      cm.muted,cm.blocked,cm.member_data,
      coalesce(lm.created_at,c.last_message_at,c.updated_at) AS last_activity,
      lm.message_type AS last_message_type,lm.body AS last_message_body,lm.created_at AS last_message_at,
      g.description AS group_description,g.image_url AS group_image,g.member_count,g.staff_only,
      gm.role AS group_role,
      other_cm.blocked AS blocked_by_other,
      other.user_uid AS target_uid,
      p.display_name AS target_name,p.photo_url AS target_photo,p.visibility AS target_visibility,
      (SELECT count(*)::integer
       FROM public.chat_messages unread
       WHERE unread.conversation_id = c.id
         AND unread.sender_uid IS DISTINCT FROM v_uid
         AND unread.deleted_at IS NULL
         AND (cm.last_read_at IS NULL OR unread.created_at > cm.last_read_at)) AS unread_count
    FROM public.chat_conversations c
    JOIN public.chat_members cm ON cm.conversation_id = c.id AND cm.user_uid = v_uid
    LEFT JOIN public.groups g ON g.id = c.group_id
    LEFT JOIN public.group_members gm ON gm.group_id = c.group_id AND gm.user_uid = v_uid
    LEFT JOIN LATERAL (
      SELECT m.message_type,m.body,m.created_at
      FROM public.chat_messages m
      WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
        AND CASE
          WHEN coalesce(cm.member_data ->> 'clearedBefore','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
            THEN m.created_at > (cm.member_data ->> 'clearedBefore')::timestamptz
          ELSE true
        END
      ORDER BY m.created_at DESC,m.id DESC LIMIT 1
    ) lm ON true
    LEFT JOIN LATERAL (
      SELECT member.user_uid,member.blocked
      FROM public.chat_members member
      WHERE member.conversation_id = c.id AND member.user_uid <> v_uid
      ORDER BY member.joined_at LIMIT 1
    ) other ON c.kind = 'direct'
    LEFT JOIN public.chat_members other_cm
      ON other_cm.conversation_id = c.id AND other_cm.user_uid = other.user_uid
    LEFT JOIN public.profiles p ON p.id = other.user_uid
    WHERE (c.kind = 'direct' OR (c.kind = 'group' AND gm.user_uid IS NOT NULL AND g.status = 'published'))
      AND coalesce(cm.member_data ->> 'archived','false') <> 'true'
    ORDER BY coalesce(lm.created_at,c.last_message_at,c.updated_at) DESC
    LIMIT 200
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,
    'conversationId',i.id,
    'kind',i.kind,
    'groupId',i.group_id,
    'targetUid',i.target_uid,
    'name',CASE WHEN i.kind = 'group' THEN coalesce(nullif(i.title,''),'مجموعة')
      WHEN i.target_visibility = 'private' THEN 'حساب خاص'
      ELSE coalesce(nullif(trim(i.target_name),''),'عضو انميسا') END,
    'avatar',CASE WHEN i.kind = 'group' THEN coalesce(i.group_image,'')
      WHEN i.target_visibility = 'private' THEN '' ELSE coalesce(i.target_photo,'') END,
    'description',coalesce(i.group_description,''),
    'members',coalesce(i.member_count,0),
    'role',i.group_role,
    'staffOnly',coalesce(i.staff_only,false),
    'preview',CASE i.last_message_type
      WHEN 'text' THEN coalesce(i.last_message_body,'')
      WHEN 'sticker' THEN 'أرسل ملصقًا'
      WHEN 'voice' THEN 'رسالة صوتية'
      WHEN 'image' THEN 'صورة'
      WHEN 'video' THEN 'فيديو'
      WHEN 'file' THEN 'ملف'
      ELSE '' END,
    'lastMessageAt',i.last_message_at,
    'time',i.last_message_at,
    'unread',i.unread_count,
    'pinned',coalesce((i.member_data ->> 'pinned')::boolean,false),
    'muted',i.muted,
    'blocked',i.blocked,
    'blockedByOther',coalesce(i.blocked_by_other,false),
    'canSend',CASE WHEN i.kind = 'direct' THEN NOT i.blocked AND NOT coalesce(i.blocked_by_other,false)
      ELSE NOT coalesce(i.staff_only,false) OR i.group_role IN ('owner','admin','moderator') END
  ) ORDER BY i.last_activity DESC),'[]'::jsonb)
  INTO v_result
  FROM inbox i;

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_list_chat_group_members(p_group_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_result jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.group_members gm
    JOIN public.groups g ON g.id = gm.group_id AND g.status = 'published'
    WHERE gm.group_id = p_group_id AND gm.user_uid = v_uid
  ) THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_group_membership_required';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'uid',rows.id,
    'name',CASE WHEN rows.visibility = 'private' THEN 'حساب خاص' ELSE coalesce(nullif(trim(rows.display_name),''),'عضو انميسا') END,
    'avatar',CASE WHEN rows.visibility = 'private' THEN '' ELSE coalesce(rows.photo_url,'') END,
    'role',rows.role
  ) ORDER BY CASE rows.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END,rows.display_name),'[]'::jsonb)
  INTO v_result
  FROM (
    SELECT p.id,p.display_name,p.photo_url,p.visibility,gm.role
    FROM public.group_members gm
    JOIN public.profiles p ON p.id = gm.user_uid AND p.disabled = false
    WHERE gm.group_id = p_group_id
    ORDER BY CASE gm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END,p.display_name
    LIMIT 200
  ) rows;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_list_chat_messages(
  p_conversation_id text,
  p_before timestamptz DEFAULT NULL,
  p_limit integer DEFAULT 80
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_kind text;
  v_member_data jsonb;
  v_cleared_at timestamptz;
  v_limit integer := least(100,greatest(1,coalesce(p_limit,80)));
  v_messages jsonb;
BEGIN
  SELECT c.kind,cm.member_data INTO v_kind,v_member_data
  FROM public.chat_conversations c
  JOIN public.chat_members cm ON cm.conversation_id = c.id AND cm.user_uid = v_uid
  WHERE c.id = p_conversation_id AND public.app_is_chat_member(c.id);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_membership_required';
  END IF;

  BEGIN
    v_cleared_at := nullif(v_member_data ->> 'clearedBefore','')::timestamptz;
  EXCEPTION WHEN invalid_datetime_format THEN
    v_cleared_at := NULL;
  END;
  UPDATE public.chat_members SET last_read_at = now()
  WHERE conversation_id = p_conversation_id AND user_uid = v_uid;

  WITH recent AS (
    SELECT m.id,m.sender_uid,m.message_type,m.body,m.payload,m.media_id,m.created_at,
           mo.path AS media_path,mo.file_name,p.display_name,p.photo_url,p.visibility
    FROM public.chat_messages m
    LEFT JOIN public.media_objects mo ON mo.media_id = m.media_id AND mo.status = 'complete'
    LEFT JOIN public.profiles p ON p.id = m.sender_uid
    WHERE m.conversation_id = p_conversation_id
      AND m.deleted_at IS NULL
      AND (v_cleared_at IS NULL OR m.created_at > v_cleared_at)
      AND (p_before IS NULL OR m.created_at < p_before)
    ORDER BY m.created_at DESC,m.id DESC
    LIMIT v_limit
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,
    'conversationId',p_conversation_id,
    'senderUid',r.sender_uid,
    'name',CASE WHEN r.sender_uid = v_uid THEN coalesce(nullif(trim(r.display_name),''),'أنت')
      WHEN r.visibility = 'private' THEN 'حساب خاص' ELSE coalesce(nullif(trim(r.display_name),''),'عضو انميسا') END,
    'avatar',CASE WHEN r.visibility = 'private' AND r.sender_uid <> v_uid THEN '' ELSE coalesce(r.photo_url,'') END,
    'messageType',r.message_type,
    'text',CASE WHEN r.message_type = 'text' THEN r.body ELSE '' END,
    'sticker',CASE WHEN r.message_type = 'sticker' THEN r.body ELSE '' END,
    'voice',r.message_type = 'voice',
    'duration',coalesce(nullif(r.payload ->> 'duration','')::integer,0),
    'mediaURL',CASE WHEN r.media_path IS NULL THEN '' ELSE 'supabase-storage://anmessa-files/' || r.media_path END,
    'mediaType',CASE WHEN r.message_type = 'voice' THEN 'voice' ELSE r.message_type END,
    'fileName',coalesce(r.file_name,r.payload ->> 'fileName',''),
    'mine',r.sender_uid = v_uid,
    'createdAt',r.created_at
  ) ORDER BY r.created_at,r.id),'[]'::jsonb)
  INTO v_messages
  FROM recent r;

  RETURN jsonb_build_object('conversationId',p_conversation_id,'messages',v_messages);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_send_chat_message(
  p_conversation_id text,
  p_message_type text,
  p_body text DEFAULT '',
  p_payload jsonb DEFAULT '{}'::jsonb,
  p_media_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_conversation public.chat_conversations%ROWTYPE;
  v_membership public.chat_members%ROWTYPE;
  v_group_role text;
  v_staff_only boolean := false;
  v_other_blocked boolean := false;
  v_body text := coalesce(p_body,'');
  v_payload jsonb := '{}'::jsonb;
  v_media public.media_objects%ROWTYPE;
  v_duration integer;
  v_message public.chat_messages%ROWTYPE;
BEGIN
  IF jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object'
     OR EXISTS (SELECT 1 FROM jsonb_object_keys(coalesce(p_payload,'{}'::jsonb)) AS item(key_name) WHERE item.key_name <> 'duration') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_payload';
  END IF;
  IF p_message_type NOT IN ('text','sticker','voice','image','video') THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_message_type';
  END IF;

  SELECT c.* INTO v_conversation
  FROM public.chat_conversations c
  JOIN public.chat_members cm ON cm.conversation_id = c.id AND cm.user_uid = v_uid
  WHERE c.id = p_conversation_id AND public.app_is_chat_member(c.id)
  FOR UPDATE OF cm;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_membership_required';
  END IF;
  SELECT cm.* INTO v_membership
  FROM public.chat_members cm
  WHERE cm.conversation_id = p_conversation_id AND cm.user_uid = v_uid;

  IF v_conversation.kind = 'direct' THEN
    IF v_membership.blocked THEN
      RAISE EXCEPTION USING errcode = '42501', message = 'chat_user_blocked';
    END IF;
    SELECT coalesce(bool_or(cm.blocked),false) INTO v_other_blocked
    FROM public.chat_members cm
    WHERE cm.conversation_id = p_conversation_id AND cm.user_uid <> v_uid;
    IF v_other_blocked THEN
      RAISE EXCEPTION USING errcode = '42501', message = 'chat_recipient_blocked';
    END IF;
  ELSE
    SELECT g.staff_only,gm.role INTO v_staff_only,v_group_role
    FROM public.groups g
    JOIN public.group_members gm ON gm.group_id = g.id AND gm.user_uid = v_uid
    WHERE g.id = v_conversation.group_id AND g.status = 'published';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING errcode = '42501', message = 'chat_group_membership_required';
    END IF;
    IF v_staff_only AND v_group_role NOT IN ('owner','admin','moderator') THEN
      RAISE EXCEPTION USING errcode = '42501', message = 'chat_group_staff_only';
    END IF;
  END IF;

  IF p_message_type = 'text' THEN
    IF p_media_id IS NOT NULL OR char_length(trim(v_body)) < 1 OR char_length(v_body) > 4000 OR coalesce(p_payload,'{}'::jsonb) <> '{}'::jsonb THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_text';
    END IF;
  ELSIF p_message_type = 'sticker' THEN
    IF p_media_id IS NOT NULL OR v_body !~ '^chat-sticker-(white|hijabi)-[1-4]$' OR coalesce(p_payload,'{}'::jsonb) <> '{}'::jsonb THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_sticker';
    END IF;
  ELSE
    IF p_media_id IS NULL OR v_body <> '' THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'chat_media_required';
    END IF;
    SELECT * INTO v_media FROM public.media_objects mo
    WHERE mo.media_id = p_media_id
      AND mo.owner_uid = v_uid
      AND mo.conversation_id = p_conversation_id
      AND mo.purpose = 'chat-media'
      AND mo.status = 'complete';
    IF NOT FOUND THEN
      RAISE EXCEPTION USING errcode = '42501', message = 'chat_media_not_available';
    END IF;
    IF p_message_type = 'image' AND v_media.media_kind <> 'image'
       OR p_message_type = 'video' AND v_media.media_kind <> 'video'
       OR p_message_type = 'voice' AND (v_media.media_kind <> 'file' OR v_media.content_type NOT LIKE 'audio/%') THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'chat_media_type_mismatch';
    END IF;
    IF p_message_type = 'voice' THEN
      IF coalesce(p_payload ->> 'duration','') !~ '^[0-9]{1,3}$' THEN
        RAISE EXCEPTION USING errcode = '22023', message = 'invalid_voice_duration';
      END IF;
      v_duration := (p_payload ->> 'duration')::integer;
      IF v_duration < 1 OR v_duration > 600 THEN
        RAISE EXCEPTION USING errcode = '22023', message = 'invalid_voice_duration';
      END IF;
      v_payload := jsonb_build_object('duration',v_duration);
    ELSE
      v_payload := jsonb_build_object('fileName',v_media.file_name);
    END IF;
  END IF;

  INSERT INTO public.chat_messages (id,conversation_id,sender_uid,message_type,body,media_id,payload)
  VALUES (gen_random_uuid()::text,p_conversation_id,v_uid,p_message_type,v_body,p_media_id,v_payload)
  RETURNING * INTO v_message;

  UPDATE public.chat_conversations
  SET last_message_at = v_message.created_at,updated_at = now()
  WHERE id = p_conversation_id;
  UPDATE public.chat_members SET last_read_at = now()
  WHERE conversation_id = p_conversation_id AND user_uid = v_uid;

  RETURN jsonb_build_object('id',v_message.id,'conversationId',v_message.conversation_id,'messageType',v_message.message_type,'createdAt',v_message.created_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_set_chat_preferences(
  p_conversation_id text,
  p_muted boolean DEFAULT NULL,
  p_blocked boolean DEFAULT NULL,
  p_pinned boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_kind text;
  v_member public.chat_members%ROWTYPE;
BEGIN
  SELECT c.kind INTO v_kind
  FROM public.chat_conversations c
  JOIN public.chat_members cm ON cm.conversation_id = c.id AND cm.user_uid = v_uid
  WHERE c.id = p_conversation_id AND public.app_is_chat_member(c.id)
  FOR UPDATE OF cm;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_membership_required';
  END IF;
  SELECT cm.* INTO v_member
  FROM public.chat_members cm
  WHERE cm.conversation_id = p_conversation_id AND cm.user_uid = v_uid;
  IF p_blocked IS NOT NULL AND v_kind <> 'direct' THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'cannot_block_group';
  END IF;

  UPDATE public.chat_members
  SET muted = coalesce(p_muted,muted),
      blocked = coalesce(p_blocked,blocked),
      member_data = CASE WHEN p_pinned IS NULL THEN member_data
        ELSE jsonb_set(coalesce(member_data,'{}'::jsonb),'{pinned}',to_jsonb(p_pinned),true) END
  WHERE conversation_id = p_conversation_id AND user_uid = v_uid;

  RETURN jsonb_build_object('conversationId',p_conversation_id,'muted',coalesce(p_muted,v_member.muted),'blocked',coalesce(p_blocked,v_member.blocked),'pinned',coalesce(p_pinned,coalesce((v_member.member_data ->> 'pinned')::boolean,false)));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_clear_chat_history(p_conversation_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
BEGIN
  UPDATE public.chat_members cm
  SET member_data = jsonb_set(coalesce(cm.member_data,'{}'::jsonb),'{clearedBefore}',to_jsonb(now()),true),
      last_read_at = now()
  WHERE cm.conversation_id = p_conversation_id AND cm.user_uid = v_uid AND public.app_is_chat_member(cm.conversation_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_membership_required';
  END IF;
  RETURN jsonb_build_object('conversationId',p_conversation_id,'cleared',true);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_archive_chat(p_conversation_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
BEGIN
  UPDATE public.chat_members cm
  SET member_data = jsonb_set(coalesce(cm.member_data,'{}'::jsonb),'{archived}','true'::jsonb,true),
      last_read_at = now()
  WHERE cm.conversation_id = p_conversation_id AND cm.user_uid = v_uid AND public.app_is_chat_member(cm.conversation_id);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_membership_required';
  END IF;
  RETURN jsonb_build_object('conversationId',p_conversation_id,'archived',true);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_prepare_chat_media(
  p_conversation_id text,
  p_media_kind text,
  p_content_type text,
  p_size_bytes bigint,
  p_file_name text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_conversation_kind text;
  v_type text := lower(trim(coalesce(p_content_type,'')));
  v_extension text;
  v_storage_kind text;
  v_max_bytes bigint;
  v_media_id uuid := gen_random_uuid();
  v_path text;
  v_file_name text := left(trim(regexp_replace(coalesce(p_file_name,''),'[[:cntrl:]]','','g')),180);
BEGIN
  SELECT c.kind INTO v_conversation_kind
  FROM public.chat_conversations c
  WHERE c.id = p_conversation_id AND public.app_is_chat_member(c.id);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_membership_required';
  END IF;
  IF p_size_bytes IS NULL OR p_size_bytes < 1 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_media_size';
  END IF;

  IF p_media_kind = 'image' THEN
    v_storage_kind := 'image'; v_max_bytes := 15728640;
    v_extension := CASE v_type WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' WHEN 'image/webp' THEN 'webp' WHEN 'image/gif' THEN 'gif' WHEN 'image/avif' THEN 'avif' ELSE NULL END;
  ELSIF p_media_kind = 'video' THEN
    v_storage_kind := 'video'; v_max_bytes := 41943040;
    v_extension := CASE v_type WHEN 'video/mp4' THEN 'mp4' WHEN 'video/webm' THEN 'webm' ELSE NULL END;
  ELSIF p_media_kind = 'voice' THEN
    v_storage_kind := 'file'; v_max_bytes := 10485760;
    v_extension := CASE v_type WHEN 'audio/webm' THEN 'webm' WHEN 'audio/ogg' THEN 'ogg' WHEN 'audio/mp4' THEN 'm4a' ELSE NULL END;
  ELSE
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_chat_media_kind';
  END IF;
  IF v_extension IS NULL OR p_size_bytes > v_max_bytes THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'chat_media_type_or_size_not_allowed';
  END IF;

  v_path := 'chat-media/' || p_conversation_id || '/' || v_uid || '/' || v_media_id::text || '.' || v_extension;
  INSERT INTO public.media_objects (
    media_id,owner_uid,purpose,bucket,path,content_type,media_kind,size_bytes,max_bytes,file_name,
    collection_name,record_id,conversation_id,conversation_kind,record_type,record_field,status,expires_at,metadata
  ) VALUES (
    v_media_id,v_uid,'chat-media','anmessa-files',v_path,v_type,v_storage_kind,p_size_bytes,v_max_bytes,
    coalesce(nullif(v_file_name,''),'مرفق'),'', '',p_conversation_id,v_conversation_kind,'chat_message','media','pending',now()+interval '1 hour',
    jsonb_build_object('messageType',p_media_kind)
  );

  RETURN jsonb_build_object('mediaId',v_media_id,'path',v_path,'maxBytes',v_max_bytes,'contentType',v_type);
END;
$$;

CREATE OR REPLACE FUNCTION public.app_complete_chat_media(p_media_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_media public.media_objects%ROWTYPE;
BEGIN
  SELECT * INTO v_media
  FROM public.media_objects mo
  WHERE mo.media_id = p_media_id AND mo.owner_uid = v_uid AND mo.purpose = 'chat-media' AND mo.status = 'pending'
  FOR UPDATE;
  IF NOT FOUND OR v_media.expires_at <= now() OR NOT public.app_is_chat_member(v_media.conversation_id) THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_media_not_available';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'anmessa-files' AND o.name = v_media.path) THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'chat_media_upload_missing';
  END IF;

  UPDATE public.media_objects
  SET status = 'complete',completed_at = now(),expires_at = NULL,updated_at = now()
  WHERE media_id = p_media_id;
  RETURN jsonb_build_object('mediaId',p_media_id,'conversationId',v_media.conversation_id,'path',v_media.path,'status','complete');
END;
$$;

-- Chat data is visible only through the actor-bound RPCs. Realtime needs a
-- SELECT policy on messages; the membership predicate also checks group joins.
REVOKE ALL ON public.chat_conversations,public.chat_members,public.chat_messages FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.chat_messages TO authenticated;
DROP POLICY IF EXISTS chat_messages_member_read ON public.chat_messages;
CREATE POLICY chat_messages_member_read ON public.chat_messages
  FOR SELECT TO authenticated USING (public.app_is_chat_member(conversation_id));

REVOKE ALL ON FUNCTION public.app_is_chat_member(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_chat_upload_path_allowed(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_search_chat_profiles(text,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_open_direct_chat(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_join_chat_group(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_list_chat_conversations() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_list_chat_group_members(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_list_chat_messages(text,timestamptz,integer) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_send_chat_message(text,text,text,jsonb,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_set_chat_preferences(text,boolean,boolean,boolean) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_clear_chat_history(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_archive_chat(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_prepare_chat_media(text,text,text,bigint,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_complete_chat_media(uuid) FROM PUBLIC,anon,authenticated;

GRANT EXECUTE ON FUNCTION public.app_is_chat_member(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_chat_upload_path_allowed(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_search_chat_profiles(text,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_open_direct_chat(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_join_chat_group(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_list_chat_conversations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_list_chat_group_members(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_list_chat_messages(text,timestamptz,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_send_chat_message(text,text,text,jsonb,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_set_chat_preferences(text,boolean,boolean,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_clear_chat_history(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_archive_chat(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_prepare_chat_media(text,text,text,bigint,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_complete_chat_media(uuid) TO authenticated;

UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'image/jpeg','image/png','image/webp','image/gif','image/avif',
  'video/mp4','video/webm','audio/webm','audio/ogg','audio/mp4',
  'application/pdf','text/plain','application/zip'
]::text[]
WHERE id = 'anmessa-files';

DROP POLICY IF EXISTS app_chat_media_read ON storage.objects;
CREATE POLICY app_chat_media_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'anmessa-files'
    AND split_part(name,'/',1) = 'chat-media'
    AND public.app_is_chat_member(split_part(name,'/',2))
  );
DROP POLICY IF EXISTS app_chat_media_insert ON storage.objects;
CREATE POLICY app_chat_media_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'anmessa-files'
    AND split_part(name,'/',1) = 'chat-media'
    AND split_part(name,'/',3) = public.current_profile_id()
    AND public.app_chat_upload_path_allowed(name)
  );
GRANT SELECT,INSERT ON storage.objects TO authenticated;

ALTER TABLE public.chat_messages REPLICA IDENTITY FULL;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'chat_messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
  END IF;
END;
$$;
