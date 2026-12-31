alter table public.stores add column web_enabled boolean not null default false;

-- メールアドレスは本人確認をしていない。同じアドレスでも別の行にし、鍵を持つ人だけに見せる。
create table public.web_booking_guests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  email text not null,
  name text,
  key_version integer not null default 1,
  consented_at timestamptz not null default now(),
  mail_id text,
  mail_state text check (mail_state in ('sent', 'failed', 'bounced'))
);

create table public.web_booking_limits (
  key text primary key,
  started_at timestamptz not null,
  requests integer not null
);

alter table public.web_booking_guests enable row level security;
alter table public.web_booking_limits enable row level security;
revoke all on public.web_booking_guests, public.web_booking_limits from public, anon, authenticated;
grant select, insert, update, delete on public.web_booking_guests to service_role;

-- 狭い単位から順に数え、断った要求で店舗と全体の枠を使わない。
-- 店からの連絡（p_notice）は、ページを非公開にしたあとも送れる。
create function public.web_guest_allow(p_store uuid, p_email text, p_ip text, p_notice boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  bucket text;
  count_used integer;
  window_size interval;
  max_requests integer;
begin
  if not exists (select from public.stores where id = p_store and (web_enabled or p_notice)) then
    return false;
  end if;
  foreach bucket in array array['ip:' || p_ip, 'email:' || p_email, 'store:' || p_store, 'global'] loop
    window_size := case when bucket like 'ip:%' then interval '10 minutes' else interval '1 hour' end;
    max_requests := case when bucket = 'global' then 300 when bucket like 'store:%' then 60 when bucket like 'email:%' then 5 when bucket like 'ip:%' then 5 else 1 end;
    insert into public.web_booking_limits as limits(key, started_at, requests)
    values (bucket, now(), 1)
    on conflict (key) do update set
      requests = case when limits.started_at <= now() - window_size then 1 else limits.requests + 1 end,
      started_at = case when limits.started_at <= now() - window_size then now() else limits.started_at end
    returning requests into count_used;
    if count_used > max_requests then return false; end if;
  end loop;
  return true;
end;
$$;

create function public.web_guest_create(p_store uuid, p_email text, p_name text, p_ip text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
    new_id uuid;
begin
    if not public.web_guest_allow(p_store, p_email, p_ip) then
        return null;
    end if;

    insert into public.web_booking_guests (store_id, email, name)
    values (p_store, p_email, p_name)
    returning id into new_id;

    return new_id;
end;
$$;

create function public.web_guest_email(p_guest uuid, p_store uuid, p_email text, p_ip text) returns integer
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    new_version integer;
begin
    if not public.web_guest_allow(p_store, p_email, p_ip) then
        return null;
    end if;

    update public.web_booking_guests
    set email = p_email,
        key_version = key_version + 1,
        mail_id = null,
        mail_state = null
    where id = p_guest
      and store_id = p_store
    returning key_version into new_version;

    return new_version;
end;
$$;

revoke all on function public.web_guest_allow(uuid,text,text,boolean) from public, anon, authenticated;
revoke all on function public.web_guest_create(uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.web_guest_email(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.web_guest_allow(uuid,text,text,boolean) to service_role;
grant execute on function public.web_guest_create(uuid,text,text,text) to service_role;
grant execute on function public.web_guest_email(uuid,uuid,text,text) to service_role;

-- Serialize overlapping bookings even when their start times differ.
-- A web change cancels the previous booking in the same transaction as the insert.
CREATE OR REPLACE FUNCTION public.create_reservation_atomic(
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
  p_exclude_reservation_id UUID DEFAULT NULL
) RETURNS UUID AS $$
DECLARE
  lock_key BIGINT;
  v_count INT;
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

  IF p_staff_id IS NOT NULL THEN
    SELECT COUNT(*) INTO v_count
    FROM reservations
    WHERE store_id = p_store_id
      AND staff_id = p_staff_id
      AND status != 'cancelled'
      AND status != 'temporary'
      AND start_time < p_end_time
      AND end_time > p_start_time
      AND (p_exclude_reservation_id IS NULL OR id != p_exclude_reservation_id);

    SELECT v_count + COUNT(*) INTO v_count
    FROM temporary_holds
    WHERE store_id = p_store_id
      AND staff_id = p_staff_id
      AND expires_at > NOW()
      AND start_time < p_end_time
      AND end_time > p_start_time;

    IF v_count >= 1 THEN
      RAISE EXCEPTION 'この時間帯の予約枠が埋まっています';
    END IF;
  ELSE
    SELECT COUNT(*) INTO v_count
    FROM reservations
    WHERE store_id = p_store_id
      AND status != 'cancelled'
      AND status != 'temporary'
      AND start_time < p_end_time
      AND end_time > p_start_time
      AND staff_id IS NULL
      AND (p_exclude_reservation_id IS NULL OR id != p_exclude_reservation_id);

    SELECT v_count + COUNT(*) INTO v_count
    FROM temporary_holds
    WHERE store_id = p_store_id
      AND expires_at > NOW()
      AND start_time < p_end_time
      AND end_time > p_start_time
      AND staff_id IS NULL;

    v_capacity_limit := COALESCE(v_store_settings.capacity_per_slot, 10);
    IF v_count >= v_capacity_limit THEN
      RAISE EXCEPTION 'この時間帯の予約枠が埋まっています';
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

