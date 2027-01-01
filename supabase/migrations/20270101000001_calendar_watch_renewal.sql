-- Googleカレンダーで動かした・消した予定を予約に反映するには、通知の登録が要る。登録は7日で切れるので、毎日確かめる。
select cron.schedule(
  'renew-calendar-watch-daily',
  '30 19 * * *', -- 04:30 JST
  $$
  select net.http_post(
    url := 'https://puzmemsawziykgzmbvyh.supabase.co/functions/v1/renew-calendar-watch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'social_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
