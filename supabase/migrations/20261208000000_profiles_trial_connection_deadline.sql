alter table public.profiles
  add column if not exists trial_connection_deadline timestamptz null;

comment on column public.profiles.trial_connection_deadline is
  '連携待ちの試用が請求なしで解約される日時。stripe-webhook のみが書く';
