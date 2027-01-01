alter table public.stores add column web_phone_enabled boolean not null default false;

-- AIが答えられなかった質問。お客様の名前や連絡先は持たない。
create table public.web_questions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  question text not null check (question <> '' and char_length(question) <= 500),
  times integer not null default 1,
  updated_at timestamptz not null default clock_timestamp(),
  unique (store_id, question)
);
alter table public.web_questions enable row level security;
revoke all on public.web_questions from public, anon, authenticated;
grant select, delete on public.web_questions to authenticated;
create policy "Owners can view web questions" on public.web_questions for select to authenticated
  using (exists (select from public.stores where stores.id = web_questions.store_id and stores.owner_id = (select auth.uid())));
create policy "Owners can delete web questions" on public.web_questions for delete to authenticated
  using (exists (select from public.stores where stores.id = web_questions.store_id and stores.owner_id = (select auth.uid())));
alter publication supabase_realtime add table public.web_questions;

-- 同じ質問は1件にまとめ、回数を数える。
create function public.save_web_question(p_store_id uuid, p_question text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  declare
    cleaned text := p_question;
  begin
    cleaned := regexp_replace(cleaned, E'[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\U000E0000-\U000E0FFF]', '', 'g');
    cleaned := regexp_replace(cleaned, E'[\\s\u0001-\u001F\u007F-\u009F\u2028\u2029\u3000]+', ' ', 'g');
    cleaned := btrim(regexp_replace(cleaned, '(質問|回答)[ ：:︰﹕∶꞉ː˸]*[：:︰﹕∶꞉ː˸][ ：:︰﹕∶꞉ː˸]*', '\1 ', 'g'));
    IF cleaned = '' THEN
      return;
    END IF;
    INSERT INTO public.web_questions (store_id, question) VALUES (p_store_id, cleaned) ON CONFLICT (store_id, question) DO UPDATE SET times = web_questions.times + 1, updated_at = clock_timestamp();
  end;
end;
$$;
revoke all on function public.save_web_question(uuid, text) from public, anon, authenticated;
grant execute on function public.save_web_question(uuid, text) to service_role;

-- 店の答えをAIの資料に足し、質問を一覧から外す。呼び出した店主の権限（RLS）で動く。
create function public.answer_web_question(p_id uuid, p_answer text) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  target public.web_questions;
  entry text;
  used bigint;
begin
  IF p_answer IS NULL OR btrim(p_answer) = '' THEN
    raise exception 'empty_answer';
  END IF;

  delete from public.web_questions where id = p_id returning * into target;
  IF NOT found THEN
    return false;
  END IF;

  -- 質問はお客様の文なので「」で囲み、文の中の「」は替える。囲みの外に出て回答のふりをさせない。
  entry := '質問：「' || translate(target.question, '「」', '『』') || E'」\n回答：' || btrim(p_answer);

  select coalesce(sum(char_length(extracted_text) + 2), 0) into used from public.knowledge_base where store_id = target.store_id and is_active;

  IF used + char_length(entry) > 8000 THEN
    raise exception 'knowledge_full';
  END IF;

  insert into public.knowledge_base (store_id, file_name, file_path, file_type, file_size, extracted_text, is_active)
  values (target.store_id, '[質問] ' || left(target.question, 40), 'web-question', 'text/plain', char_length(entry), entry, true);

  return true;
end;
$$;
revoke all on function public.answer_web_question(uuid, text) from public, anon;
grant execute on function public.answer_web_question(uuid, text) to authenticated;
