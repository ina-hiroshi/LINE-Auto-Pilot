-- LINE・Web・店の手動登録・Google カレンダーの予定を同じ基準で数え、店ごとの排他の中で最終確認する。
-- p_external は、予約表にない予定の担当者ID（担当が分からない予定は NULL）。
DROP FUNCTION public.create_reservation_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, UUID, UUID, TEXT, TEXT, INTEGER, UUID);

CREATE FUNCTION public.create_reservation_atomic(
  p_store_id UUID,
  p_line_account_id UUID,
  p_line_user_id TEXT,
  p_start_time TIMESTAMPTZ,
  p_end_time TIMESTAMPTZ,
  p_staff_id UUID DEFAULT NULL,
  p_menu_id UUID DEFAULT NULL,
  p_memo TEXT DEFAULT '',
  p_registration_type TEXT DEFAULT 'line',
  p_quoted_amount INTEGER DEFAULT NULL,
  p_exclude_reservation_id UUID DEFAULT NULL,
  p_staff_mode BOOLEAN DEFAULT NULL,
  p_working UUID[] DEFAULT NULL,
  p_external UUID[] DEFAULT NULL
) RETURNS UUID AS $$
DECLARE
  lock_key BIGINT;
  v_staff_mode BOOLEAN := COALESCE(p_staff_mode, p_staff_id IS NOT NULL);
  v_busy UUID[];
  v_free INT;
  v_unassigned INT;
  v_reservation_id UUID;
  v_capacity_limit INT;
  v_store_settings RECORD;
BEGIN
  lock_key := hashtext(p_store_id::text);
  PERFORM pg_advisory_xact_lock(lock_key);

  SELECT slot_interval_minutes, capacity_per_slot, max_booking_days
  INTO v_store_settings
  FROM stores
  WHERE id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Store not found';
  END IF;

  IF p_registration_type = 'web' THEN
    IF p_line_account_id IS NOT NULL OR p_start_time <= now() OR p_end_time <= p_start_time
       OR NOT EXISTS (SELECT FROM stores WHERE id = p_store_id AND web_enabled)
       OR NOT EXISTS (SELECT FROM web_booking_guests WHERE store_id = p_store_id
                      AND 'MANUAL_WEB_' || id::text = p_line_user_id) THEN
      RAISE EXCEPTION 'Web booking not allowed';
    END IF;
    IF p_exclude_reservation_id IS NOT NULL THEN
      UPDATE reservations SET status = 'cancelled'
      WHERE id = p_exclude_reservation_id AND store_id = p_store_id
        AND line_user_id = p_line_user_id AND registration_type = 'web'
        AND status = 'confirmed' AND start_time > now();
      IF NOT FOUND THEN RAISE EXCEPTION 'Web booking unavailable'; END IF;
    END IF;
    IF EXISTS (SELECT FROM reservations WHERE store_id = p_store_id
       AND line_user_id = p_line_user_id AND status = 'confirmed'
       AND start_time < p_end_time AND end_time > p_start_time) THEN
      RAISE EXCEPTION 'Web booking already exists';
    END IF;
  END IF;

  IF p_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM staff_members
    WHERE id = p_staff_id
      AND store_id = p_store_id
  ) THEN
    RAISE EXCEPTION '選んだ担当者は予約できません';
  END IF;

  v_busy := ARRAY(
    SELECT staff_id FROM reservations
    WHERE store_id = p_store_id
      AND status NOT IN ('cancelled', 'temporary')
      AND start_time < p_end_time
      AND end_time > p_start_time
      AND (p_exclude_reservation_id IS NULL OR id <> p_exclude_reservation_id)
    UNION ALL
    SELECT staff_id FROM temporary_holds
    WHERE store_id = p_store_id
      AND line_user_id <> p_line_user_id
      AND expires_at > now()
      AND start_time < p_end_time
      AND end_time > p_start_time
  ) || COALESCE(p_external, '{}'::uuid[]);

  IF NOT v_staff_mode THEN
    v_capacity_limit := COALESCE(v_store_settings.capacity_per_slot, 10);
    IF cardinality(v_busy) >= v_capacity_limit OR EXISTS (SELECT FROM unnest(v_busy) AS b(id) WHERE b.id = p_staff_id) THEN
      RAISE EXCEPTION 'この時間帯の予約枠が埋まっています';
    END IF;
  ELSE
    SELECT count(*) INTO v_unassigned FROM unnest(v_busy) AS b(id) WHERE b.id IS NULL;
    SELECT count(*) INTO v_free FROM unnest(p_working) AS w(id)
    WHERE w.id IS DISTINCT FROM p_staff_id
      AND NOT EXISTS (SELECT FROM unnest(v_busy) AS b(id) WHERE b.id = w.id);

    IF p_staff_id IS NULL THEN
      IF v_free <= v_unassigned THEN
        RAISE EXCEPTION 'この時間帯の予約枠が埋まっています';
      END IF;
    ELSE
      IF EXISTS (SELECT FROM unnest(v_busy) AS b(id) WHERE b.id = p_staff_id)
         OR EXISTS (SELECT FROM unnest(p_external) AS e(id) WHERE e.id IS NULL)
         OR (p_working IS NOT NULL AND v_free < v_unassigned) THEN
        RAISE EXCEPTION 'この時間帯の予約枠が埋まっています';
      END IF;
    END IF;
  END IF;

  INSERT INTO reservations (
    store_id,
    line_account_id,
    line_user_id,
    reservation_datetime,
    start_time,
    end_time,
    status,
    memo,
    staff_id,
    menu_id,
    registration_type,
    quoted_amount
  ) VALUES (
    p_store_id,
    p_line_account_id,
    p_line_user_id,
    p_start_time,
    p_start_time,
    p_end_time,
    'confirmed',
    p_memo,
    p_staff_id,
    p_menu_id,
    p_registration_type,
    p_quoted_amount
  ) RETURNING id INTO v_reservation_id;

  RETURN v_reservation_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.create_reservation_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, UUID, UUID, TEXT, TEXT, INTEGER, UUID, BOOLEAN, UUID[], UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_reservation_atomic(UUID, UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, UUID, UUID, TEXT, TEXT, INTEGER, UUID, BOOLEAN, UUID[], UUID[]) TO service_role;
