-- Admin-only search and audited adjustments for user coin wallets.
CREATE OR REPLACE FUNCTION public.app_admin_search_wallet_users(
  p_search text,
  p_page_size integer DEFAULT 25,
  p_page_token text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['admin','owner']);
  v_search text := lower(trim(coalesce(p_search,'')));
  v_size integer := least(100, greatest(1, coalesce(p_page_size,25)));
  v_offset integer := 0;
  v_seen integer := 0;
  v_users jsonb := '[]'::jsonb;
  v_row record;
BEGIN
  IF v_search = '' OR char_length(v_search) > 128 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_wallet_search';
  END IF;
  BEGIN
    v_offset := greatest(0, coalesce(nullif(p_page_token,''),'0')::integer);
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_page_token';
  END;

  FOR v_row IN
    SELECT p.id, p.email, p.display_name, p.role, p.disabled,
           coalesce(w.balance,0)::integer AS balance
    FROM public.profiles p
    LEFT JOIN public.wallets w ON w.user_uid = p.id
    WHERE lower(coalesce(p.id,'') || ' ' || coalesce(p.email,'') || ' ' || coalesce(p.display_name,''))
      LIKE '%' || v_search || '%'
    ORDER BY
      CASE
        WHEN lower(coalesce(p.display_name,'')) = v_search THEN 0
        WHEN lower(coalesce(p.display_name,'')) LIKE v_search || '%' THEN 1
        ELSE 2
      END,
      lower(coalesce(p.display_name,'')), p.id
    LIMIT v_size + 1 OFFSET v_offset
  LOOP
    v_seen := v_seen + 1;
    IF v_seen <= v_size THEN
      v_users := v_users || jsonb_build_array(jsonb_build_object(
        'uid',v_row.id,
        'displayName',coalesce(v_row.display_name,''),
        'email',coalesce(v_row.email,''),
        'role',v_row.role,
        'disabled',v_row.disabled,
        'balance',v_row.balance
      ));
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'users',v_users,
    'nextPageToken',CASE WHEN v_seen > v_size THEN (v_offset + v_size)::text ELSE NULL END,
    'actorRole',public.current_profile_role()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_admin_adjust_wallet(
  p_target_uid text,
  p_action text,
  p_amount integer,
  p_reason text,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor text := public.app_require_role(ARRAY['admin','owner']);
  v_actor_role text := public.current_profile_role();
  v_target_uid text := trim(coalesce(p_target_uid,''));
  v_reason text := trim(coalesce(p_reason,''));
  v_target public.profiles%ROWTYPE;
  v_wallet public.wallets%ROWTYPE;
  v_existing public.wallet_transactions%ROWTYPE;
  v_delta integer;
  v_before integer;
  v_after integer;
BEGIN
  IF v_target_uid = '' OR p_action IS NULL OR p_action NOT IN ('add','deduct')
     OR p_amount IS NULL OR p_amount < 1 OR p_amount > 1000000000
     OR p_request_id IS NULL OR char_length(v_reason) < 1 OR char_length(v_reason) > 250 THEN
    RAISE EXCEPTION USING errcode = '22023', message = 'invalid_wallet_adjustment';
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE id = v_target_uid
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING errcode = 'P0002', message = 'profile_not_found';
  END IF;

  INSERT INTO public.wallets (user_uid,balance)
  VALUES (v_target_uid,0)
  ON CONFLICT (user_uid) DO NOTHING;
  SELECT * INTO v_wallet
  FROM public.wallets
  WHERE user_uid = v_target_uid
  FOR UPDATE;

  v_delta := CASE WHEN p_action = 'add' THEN p_amount ELSE -p_amount END;

  -- Replayed requests return the current balance without creating another ledger entry.
  SELECT * INTO v_existing
  FROM public.wallet_transactions
  WHERE wallet_uid = v_target_uid
    AND type = 'admin_adjustment'
    AND request_id = p_request_id;
  IF FOUND THEN
    IF v_existing.amount <> v_delta OR v_existing.reason <> v_reason THEN
      RAISE EXCEPTION USING errcode = '22023', message = 'wallet_request_conflict';
    END IF;
    RETURN jsonb_build_object(
      'uid',v_target_uid,
      'amount',v_existing.amount,
      'balanceBefore',v_existing.balance_before,
      'balance',v_wallet.balance,
      'action',CASE WHEN v_existing.amount > 0 THEN 'add' ELSE 'deduct' END,
      'duplicate',true
    );
  END IF;

  v_before := v_wallet.balance;
  v_after := v_before + v_delta;
  IF v_after < 0 THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'insufficient_wallet_balance';
  END IF;
  IF v_after > 1000000000 THEN
    RAISE EXCEPTION USING errcode = '23514', message = 'wallet_balance_limit';
  END IF;

  UPDATE public.wallets
  SET balance = v_after, updated_at = now()
  WHERE user_uid = v_target_uid
  RETURNING * INTO v_wallet;

  INSERT INTO public.wallet_transactions (
    id,wallet_uid,type,amount,balance_before,balance_after,reason,
    created_by,created_by_role,request_id,transaction_data
  ) VALUES (
    gen_random_uuid()::text,v_target_uid,'admin_adjustment',v_delta,v_before,v_after,v_reason,
    v_actor,v_actor_role,p_request_id,
    jsonb_build_object('action',p_action,'targetUid',v_target_uid)
  );

  INSERT INTO public.admin_logs (
    id,actor_uid,actor_role,action,resource_type,resource_id,details,request_id
  ) VALUES (
    gen_random_uuid()::text,v_actor,v_actor_role,'wallet.admin_adjustment','wallets',v_target_uid,
    jsonb_build_object(
      'amount',v_delta,
      'balanceBefore',v_before,
      'balanceAfter',v_after,
      'reason',v_reason,
      'requestId',p_request_id
    ),
    p_request_id
  );

  RETURN jsonb_build_object(
    'uid',v_target_uid,
    'amount',v_delta,
    'balanceBefore',v_before,
    'balance',v_after,
    'action',p_action,
    'duplicate',false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_admin_search_wallet_users(text,integer,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.app_admin_adjust_wallet(text,text,integer,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_search_wallet_users(text,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.app_admin_adjust_wallet(text,text,integer,text,uuid) TO authenticated;
