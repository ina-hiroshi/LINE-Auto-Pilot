// Googleカレンダーの変更の通知は7日で切れる。pg_cron が毎日呼び、未登録の店と、期限の近い店を登録し直す。
import { createClient } from '@supabase/supabase-js'
import { calendarAccessToken, needsWatch, startCalendarWatch } from '../_shared/calendar-watch.ts'

Deno.serve(async (req: Request) => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const secret = Deno.env.get('SOCIAL_CRON_SECRET')
  if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'Unauthorized' }, 401)

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
  const { data: settings, error } = await db.from('google_calendar_settings')
    .select('user_id,calendar_id,refresh_token,channel_id,resource_id,expiration,sync_token').not('refresh_token', 'is', null)
  if (error) {
    console.error('Calendar settings fetch failed:', error.message)
    return json({ error: 'Internal Error' }, 500)
  }

  let renewed = 0, failed = 0
  for (const setting of settings ?? []) {
    if (!needsWatch(setting.expiration, Date.now())) continue
    try {
      await startCalendarWatch(db, setting, await calendarAccessToken(setting.refresh_token))
      renewed++
    } catch (e) {
      failed++
      console.error('Calendar watch renewal failed:', e instanceof Error ? e.message : 'unknown')
    }
  }
  return json({ renewed, failed })
})
