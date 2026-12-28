create table public.web_chat_threads (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  preview text not null,
  updated_at timestamptz not null default clock_timestamp(),
  guest_id uuid not null unique references public.web_booking_guests(id) on delete cascade,
  needs_reply boolean not null default true
);
create index web_chat_threads_recent on public.web_chat_threads (store_id, updated_at desc);

create table public.web_chat_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.web_chat_threads(id) on delete cascade,
  role text not null check (role in ('customer', 'staff', 'ai')),
  text text not null check (text <> '' and (role = 'ai' or char_length(text) <= 500)),
  created_at timestamptz not null default clock_timestamp()
);
create index web_chat_messages_order on public.web_chat_messages (thread_id, id desc);

alter table public.web_chat_threads enable row level security;
alter table public.web_chat_messages enable row level security;
revoke all on public.web_chat_threads, public.web_chat_messages from public, anon, authenticated;
grant select, update on public.web_chat_threads to service_role;
grant select on public.web_chat_messages to service_role;
-- 店主の画面で、要対応の件数と新着をすぐに出すため、自分の店の一覧だけ読めるようにする。
grant select (id, store_id, preview, updated_at, needs_reply) on public.web_chat_threads to authenticated;
create policy "Owners can view web chat threads"
  on public.web_chat_threads
  for select
  using (exists (select from public.stores where stores.id = web_chat_threads.store_id and stores.owner_id = (select auth.uid())));
alter publication supabase_realtime add table public.web_chat_threads;

-- 送信と一覧の更新を同じトランザクションで確定する。
create function public.append_web_chat(
  p_store_id uuid, p_guest_id uuid, p_thread_id uuid, p_owner_id uuid, p_text text, p_history jsonb default '[]'
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target_id uuid;
begin
  if p_owner_id is null and p_guest_id is not null and p_thread_id is null then
    perform 1 from public.web_booking_guests g join public.stores s on s.id = g.store_id
    where g.id = p_guest_id and s.id = p_store_id and s.web_enabled for share;
    if not found then return null; end if;
    insert into public.web_chat_threads (store_id, guest_id, preview)
      values (p_store_id, p_guest_id, p_text)
      on conflict (guest_id) do update set preview = excluded.preview, needs_reply = true, updated_at = clock_timestamp()
      returning id into target_id;
    if exists (select from jsonb_array_elements(p_history) item where item->>'role' is null or item->>'role' not in ('customer','ai')) then
      raise exception 'invalid_history';
    end if;
    insert into public.web_chat_messages (thread_id, role, text)
      select target_id, item->>'role', item->>'text'
      from jsonb_array_elements(p_history) with ordinality as h(item, n)
      order by n;
    insert into public.web_chat_messages (thread_id, role, text)
      values (target_id, 'customer', p_text);
    if (select count(*) from public.web_chat_messages where thread_id = target_id
        and role = 'customer' and created_at >= clock_timestamp() - interval '1 hour') > 30 then
      raise exception 'web_chat_limit';
    end if;
  elsif p_owner_id is not null and p_thread_id is not null and p_guest_id is null then
    perform 1 from public.stores where id = p_store_id and owner_id = p_owner_id and web_enabled for share;
    if not found then return null; end if;
    update public.web_chat_threads set preview = p_text, needs_reply = false, updated_at = clock_timestamp()
      where id = p_thread_id and store_id = p_store_id returning id into target_id;
    if target_id is null then return null; end if;
    insert into public.web_chat_messages (thread_id, role, text)
      values (target_id, 'staff', p_text);
      if (select count(*) from public.web_chat_messages where thread_id = target_id
        and role = 'staff' and created_at >= clock_timestamp() - interval '1 hour') > 30 then
        raise exception 'web_chat_limit';
      end if;
  else
    return null;
  end if;
  return target_id;
end;
$$;
revoke all on function public.append_web_chat(uuid,uuid,uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.append_web_chat(uuid,uuid,uuid,uuid,text,jsonb) to service_role;
