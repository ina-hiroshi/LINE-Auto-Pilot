alter table public.site_clicks drop constraint site_clicks_target_check;
alter table public.site_clicks add constraint site_clicks_target_check
  check (target in ('line_demo', 'signup', 'monitor', 'monitor_demo', 'monitor_consult'));

create or replace function public.record_site_click(
  p_target text,
  p_path text,
  p_visitor_id uuid,
  p_session_id uuid,
  p_device text default 'desktop'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_target is null or p_target not in ('line_demo', 'signup', 'monitor', 'monitor_demo', 'monitor_consult') then
    return;
  end if;
  -- 記録するのは record_site_page_view と同じ製品紹介ページだけ
  if p_path is null
     or length(p_path) > 64
     or p_path !~ '^/(feature/[a-z-]+|monitor(/demo)?|privacy|terms|specified-commercial-transactions|security|security-guide)?$' then
    return;
  end if;
  if (p_target = 'monitor_demo' and p_path <> '/monitor/demo')
     or (p_target = 'monitor_consult' and p_path <> '/monitor/demo') then
    return;
  end if;
  if p_visitor_id is null or p_session_id is null or p_device not in ('mobile', 'desktop') then
    return;
  end if;

  -- 同じブラウザから1分に10件を超える記録は捨てる（連打・スクリプトによる水増し対策）
  if (
    select count(*) from public.site_clicks
    where visitor_id = p_visitor_id and clicked_at > now() - interval '1 minute'
  ) >= 10 then
    return;
  end if;

  insert into public.site_clicks (target, path, visitor_id, session_id, device)
  values (p_target, p_path, p_visitor_id, p_session_id, p_device);
end;
$$;

revoke all on function public.record_site_click(text, text, uuid, uuid, text) from public;
grant execute on function public.record_site_click(text, text, uuid, uuid, text) to anon, authenticated;

-- 登録直後の認証済みユーザーを、同じブラウザの募集ページの閲覧に結び付ける。
create table public.monitor_visitor_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  visitor_id uuid not null,
  first_pro_at timestamptz
);
alter table public.monitor_visitor_accounts enable row level security;
create index monitor_visitor_accounts_visitor_idx on public.monitor_visitor_accounts(visitor_id);

create function public.link_monitor_visitor_account(p_visitor_id uuid)
returns void language sql security definer set search_path = ''
as $$
  insert into public.monitor_visitor_accounts (user_id, visitor_id)
  select u.id, p_visitor_id
  from auth.users u
  where u.id = auth.uid()
    and u.created_at > now() - interval '10 minutes'
    and exists (
      select 1 from public.site_page_views v
      where v.visitor_id = p_visitor_id and v.path = '/monitor'
        and v.viewed_at <= u.created_at
    )
  on conflict (user_id) do nothing;
$$;
revoke all on function public.link_monitor_visitor_account(uuid) from public, anon;
grant execute on function public.link_monitor_visitor_account(uuid) to authenticated;

create function public.record_first_monitor_pro()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.plan = 'pro' and new.subscription_id is not null
     and new.subscription_status in ('trialing', 'active', 'past_due') then
    update public.monitor_visitor_accounts
    set first_pro_at = now()
    where user_id = new.id and first_pro_at is null;
  end if;
  return new;
end;
$$;
revoke all on function public.record_first_monitor_pro() from public, anon, authenticated;
create trigger record_first_monitor_pro
  after insert or update of plan, subscription_id, subscription_status on public.profiles
  for each row execute function public.record_first_monitor_pro();

create table public.monitor_funnel_tracking (
  started_at timestamptz not null
);
alter table public.monitor_funnel_tracking enable row level security;
insert into public.monitor_funnel_tracking values (now());

create function public.monitor_funnel_stats(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from timestamptz := (((now() at time zone 'Asia/Tokyo')::date
    - (greatest(1, least(coalesce(p_days, 30), 365)) - 1))::timestamp) at time zone 'Asia/Tokyo';
  -- この migration が適用された時刻を記録する。
  v_tracking_since constant timestamptz := (select started_at from public.monitor_funnel_tracking);
  v_result jsonb;
begin
  if not coalesce(public.current_user_is_admin(), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with segments as (
    select * from (values ('all'), ('monitor_search')) s(segment)
  ), cohorts as (
    select s.segment, v.visitor_id,
      min(v.viewed_at) filter (where v.viewed_at >= v_tracking_since) as tracked_visit_at
    from segments s
    join public.site_page_views v on s.segment = 'all' or v.utm_campaign = s.segment
    where v.path = '/monitor' and v.viewed_at >= v_from
      and not exists (select 1 from public.site_excluded_visitors e where e.visitor_id = v.visitor_id)
    group by s.segment, v.visitor_id
  ), totals as (
    select s.segment, count(c.visitor_id) as visitors,
      count(c.visitor_id) filter (where c.tracked_visit_at is not null) as tracked_visitors,
      count(c.visitor_id) filter (where exists (
        select 1 from public.site_clicks e where e.visitor_id = c.visitor_id
          and e.target = 'monitor_demo' and e.clicked_at >= c.tracked_visit_at
      )) as demo,
      count(c.visitor_id) filter (where exists (
        select 1 from public.site_clicks e where e.visitor_id = c.visitor_id
          and ((e.path = '/monitor' and e.target = 'line_demo') or e.target = 'monitor_consult')
          and e.clicked_at >= c.tracked_visit_at
      )) as consult,
      count(c.visitor_id) filter (where exists (
        select 1 from public.site_clicks e where e.visitor_id = c.visitor_id
          and e.path = '/monitor' and e.target = 'signup' and e.clicked_at >= c.tracked_visit_at
      )) as signup_click,
      count(c.visitor_id) filter (where exists (
        select 1 from public.monitor_visitor_accounts a join auth.users u on u.id = a.user_id
        where a.visitor_id = c.visitor_id and u.created_at >= c.tracked_visit_at
      )) as registrations,
      count(c.visitor_id) filter (where exists (
        select 1 from public.monitor_visitor_accounts a join auth.users u on u.id = a.user_id
        join public.monitor_applications m on m.user_id = a.user_id
        where a.visitor_id = c.visitor_id and u.created_at >= c.tracked_visit_at
          and m.created_at >= u.created_at
      )) as applications,
      count(c.visitor_id) filter (where exists (
        select 1 from public.monitor_visitor_accounts a join auth.users u on u.id = a.user_id
        where a.visitor_id = c.visitor_id and u.created_at >= c.tracked_visit_at
          and a.first_pro_at >= u.created_at
      )) as pro
    from segments s left join cohorts c on s.segment = c.segment
    group by s.segment
  )
  select jsonb_build_object('from', v_tracking_since,
    'segments', jsonb_object_agg(segment, to_jsonb(totals) - 'segment'))
  into v_result from totals;
  return v_result;
end;
$$;
revoke all on function public.monitor_funnel_stats(integer) from public, anon;
grant execute on function public.monitor_funnel_stats(integer) to authenticated;

-- 管理者専用の集計。期間の決め方は site_page_view_stats と同じ（日本時間で今日を含む p_days 日）。
create or replace function public.site_click_stats(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 30), 365));
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_from timestamptz := ((v_today - (v_days - 1))::timestamp) at time zone 'Asia/Tokyo';
  v_result jsonb;
begin
  if not public.current_user_is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with cur as (
    select c.* from public.site_clicks c
    where c.clicked_at >= v_from and c.target in ('line_demo', 'signup', 'monitor')
      and not exists (select 1 from public.site_excluded_visitors e where e.visitor_id = c.visitor_id)
  )
  select jsonb_build_object(
    'targets', (
      select coalesce(jsonb_agg(jsonb_build_object('target', target, 'clicks', clicks, 'visitors', visitors) order by clicks desc, target), '[]'::jsonb)
      from (select target, count(*) as clicks, count(distinct visitor_id) as visitors from cur group by target) t
    ),
    'by_page', (
      select coalesce(jsonb_agg(jsonb_build_object('target', target, 'path', path, 'clicks', clicks) order by clicks desc, path), '[]'::jsonb)
      from (select target, path, count(*) as clicks from cur group by target, path) t
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.site_click_stats(integer) from public, anon;
grant execute on function public.site_click_stats(integer) to authenticated;
