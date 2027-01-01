import type { GoogleCalendarEvent, SupabaseClientType } from './types.ts'

const DAY_MS = 24 * 60 * 60 * 1000
/** 通知の登録は既定で7日で切れる。毎日の更新が1回失敗しても切れないよう、残り2日を切ったら登録し直す。 */
const RENEW_BEFORE_MS = 2 * DAY_MS

const eventsUrl = (calendarId: string) => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`

export type CalendarChanges = { events: GoogleCalendarEvent[]; nextSyncToken: string | null }

/** 前回（syncToken）からの変更をすべて読む。syncToken が null なら今より先の予定をすべて読む。期限切れの syncToken なら null。 */
export async function readCalendarChanges(accessToken: string, calendarId: string, syncToken: string | null): Promise<CalendarChanges | null> {
  const events: GoogleCalendarEvent[] = []
  let pageToken = ''
  const timeMin = new Date().toISOString()
  while (true) {
    const query = new URLSearchParams({ singleEvents: 'true' })
    if (syncToken) {
      query.set('syncToken', syncToken)
    } else {
      query.set('timeMin', timeMin)
    }
    if (pageToken) {
      query.set('pageToken', pageToken)
    }
    const response = await fetch(`${eventsUrl(calendarId)}?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } })
    if (response.status === 410) {
      return null
    }
    if (!response.ok) {
      throw new Error('Google events failed: ' + response.status)
    }
    const data = (await response.json()) as { items?: GoogleCalendarEvent[]; nextPageToken?: string; nextSyncToken?: string }
    events.push(...(data.items ?? []))
    if (!data.nextPageToken) {
      return { events, nextSyncToken: data.nextSyncToken ?? null }
    }
    pageToken = data.nextPageToken
  }
}

export async function calendarAccessToken(refreshToken: string): Promise<string> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('GOOGLE_CLIENT_ID') ?? '',
      client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '',
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  const data = await response.json()
  if (!data.access_token) throw new Error('Google token refresh failed: ' + (data.error ?? response.status))
  return data.access_token
}

export const needsWatch = (expiration: number | string | null, now: number) => !expiration || Number(expiration) - now < RENEW_BEFORE_MS

type WatchSetting = { user_id: string; calendar_id: string; channel_id?: string | null; resource_id?: string | null; sync_token?: string | null }

/** Googleカレンダーの変更の通知を登録する。sync_token があれば続きから、なければ今の状態を基準にして、それ以降の変更を受け取る。 */
export async function startCalendarWatch(db: SupabaseClientType, setting: WatchSetting, accessToken: string) {
  // 基準を先に取る。後に取ると、登録と基準の間の変更を見落とす。
  const syncToken = setting.sync_token || (await readCalendarChanges(accessToken, setting.calendar_id, null))?.nextSyncToken
  if (!syncToken) throw new Error('Google sync token is missing')
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
  // 通知が本当に Google からのものかを、このトークンで確かめる。
  const channelToken = crypto.randomUUID()
  const response = await fetch(eventsUrl(setting.calendar_id) + '/watch', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      id: crypto.randomUUID(),
      type: 'web_hook',
      address: `${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/google-calendar-webhook`,
      token: channelToken,
    }),
  })
  const watch = await response.json()
  if (!response.ok || !watch.id) throw new Error('Google watch failed: ' + (watch.error?.message ?? response.status))
  const { error } = await db.from('google_calendar_settings').update({
    calendar_id: setting.calendar_id,
    channel_id: watch.id,
    channel_token: channelToken,
    resource_id: watch.resourceId,
    expiration: watch.expiration,
    sync_token: syncToken,
  }).eq('user_id', setting.user_id)
  if (error) throw error
  if (setting.channel_id && setting.resource_id) {
    await fetch('https://www.googleapis.com/calendar/v3/channels/stop', {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: setting.channel_id, resourceId: setting.resource_id }),
    }).then((r) => r.body?.cancel()).catch(() => console.error('Failed to stop the old watch'))
  }
  return watch
}
