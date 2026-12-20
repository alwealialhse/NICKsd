-- Enforce chat media size and declared MIME limits against the object that
-- Storage actually accepted, not only values supplied to the preparation RPC.
CREATE OR REPLACE FUNCTION public.app_complete_chat_media(p_media_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
DECLARE
  v_uid text := public.app_require_role(ARRAY['member','moderator','admin','owner']);
  v_media public.media_objects%ROWTYPE;
  v_object_metadata jsonb;
  v_actual_size bigint;
  v_actual_content_type text;
BEGIN
  SELECT * INTO v_media
  FROM public.media_objects mo
  WHERE mo.media_id = p_media_id AND mo.owner_uid = v_uid AND mo.purpose = 'chat-media' AND mo.status = 'pending'
  FOR UPDATE;
  IF NOT FOUND OR v_media.expires_at <= now() OR NOT public.app_is_chat_member(v_media.conversation_id) THEN
    RAISE EXCEPTION USING errcode = '42501', message = 'chat_media_not_available';
  END IF;

  SELECT o.metadata INTO v_object_metadata
  FROM storage.objects o
  WHERE o.bucket_id = 'anmessa-files' AND o.name = v_media.path;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'chat_media_upload_missing';
  END IF;
  IF coalesce(v_object_metadata ->> 'size','') !~ '^[0-9]{1,15}$' THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'chat_media_invalid_storage_metadata';
  END IF;
  v_actual_size := (v_object_metadata ->> 'size')::bigint;
  v_actual_content_type := lower(coalesce(v_object_metadata ->> 'mimetype',''));
  IF v_actual_size < 1 OR v_actual_size > v_media.max_bytes OR v_actual_size <> v_media.size_bytes
     OR v_actual_content_type <> v_media.content_type THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'chat_media_size_or_type_mismatch';
  END IF;

  UPDATE public.media_objects
  SET status = 'complete',completed_at = now(),expires_at = NULL,updated_at = now()
  WHERE media_id = p_media_id;
  RETURN jsonb_build_object('mediaId',p_media_id,'conversationId',v_media.conversation_id,'path',v_media.path,'status','complete');
END;
$$;
