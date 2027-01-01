alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check check (plan in ('free', 'web', 'pro'));

-- AIの回答の上限。直近の時間で数え、時間がたつと自動で使えるようになる。回数はこの表で変えられる。
create table public.ai_reply_limits (
  channel text not null check (channel in ('web', 'line')),
  hours integer not null check (hours between 1 and 24),
  max_count integer not null check (max_count > 0),
  primary key (channel, hours)
);
insert into public.ai_reply_limits (channel, hours, max_count) values ('web', 1, 30), ('web', 24, 100), ('line', 24, 200);
create table public.ai_reply_usage (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  channel text not null check (channel in ('web', 'line')),
  created_at timestamptz not null default clock_timestamp()
);
create index ai_reply_usage_lookup on public.ai_reply_usage (store_id, channel, created_at desc);
alter table public.ai_reply_limits enable row level security;
alter table public.ai_reply_usage enable row level security;
revoke all on public.ai_reply_limits, public.ai_reply_usage from public, anon, authenticated;
grant select on public.ai_reply_limits, public.ai_reply_usage to service_role;

-- 止まっているときは、使えるようになる時刻を返す。使えるときは null を返す。
create function public.ai_reply_resume_at(p_store_id uuid, p_channel text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  result timestamptz;
begin
  select max(u.created_at + make_interval(hours => l.hours)) into result
  from public.ai_reply_limits l
  cross join lateral (
    select u.created_at
    from public.ai_reply_usage u
    where u.store_id = p_store_id
      and u.channel = p_channel
      and u.created_at > now() - make_interval(hours => l.hours)
    order by u.created_at desc
    offset l.max_count - 1
    limit 1
  ) u
  where l.channel = p_channel;
  return result;
end;
$$;
revoke all on function public.ai_reply_resume_at(uuid, text) from public, anon, authenticated;

-- AIを呼ぶ前に1回分を取る。取れたら null、上限なら使えるようになる時刻を返す。
create function public.reserve_ai_reply(p_store_id uuid, p_channel text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  resume timestamptz;
begin
  if p_channel is null or p_channel not in ('web', 'line') then
    raise exception 'invalid_channel';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_store_id::text || ':ai-reply:' || p_channel, 0));

  delete from public.ai_reply_usage
  where store_id = p_store_id
    and created_at < now() - interval '24 hours';

  resume := public.ai_reply_resume_at(p_store_id, p_channel);

  if resume is null then
    insert into public.ai_reply_usage (store_id, channel)
    values (p_store_id, p_channel);
  end if;

  return resume;
end;
$$;
revoke all on function public.reserve_ai_reply(uuid, text) from public, anon, authenticated;
grant execute on function public.reserve_ai_reply(uuid, text) to service_role;

-- 店主の画面用。自分の店で止まっているものだけを返す。
create function public.my_ai_pauses(p_store_id uuid) returns table(channel text, resume_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.channel, public.ai_reply_resume_at(p_store_id, c.channel) from (values ('web'), ('line')) c(channel)
  where public.ai_reply_resume_at(p_store_id, c.channel) is not null
    and exists (select from public.stores s where s.id = p_store_id and s.owner_id = (select auth.uid()));
$$;
revoke all on function public.my_ai_pauses(uuid) from public, anon;
grant execute on function public.my_ai_pauses(uuid) to authenticated;
