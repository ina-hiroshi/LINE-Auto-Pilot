import type { SupabaseClientType } from '../../_shared/types.ts'
import { ClientVisibleError } from '../../_shared/error-utils.ts'

export async function getGoogleCalendarClient(supabaseClient: SupabaseClientType, store_id: string) {
  const { data: store } = await supabaseClient.from('stores').select('owner_id').eq('id', store_id).single()
  if (!store) return null

  const { data: settings } = await supabaseClient.from('google_calendar_settings').select('*').eq('user_id', store.owner_id)
    .single()
  if (!settings || !settings.refresh_token) return null

  const clientId = Deno.env.get('GOOGLE_CLIENT_ID')
  const clientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET')

  if (!clientId || !clientSecret) {
    console.error('Missing Google Client ID/Secret')
    return null
  }

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: settings.refresh_token,
      grant_type: 'refresh_token',
    }),
  })

  const tokens = await tokenResponse.json()
  if (tokens.error) {
    console.error('Google Token Refresh Error:', tokens)
    return null
  }

  return {
    accessToken: tokens.access_token,
    calendarId: settings.calendar_id || 'primary',
  }
}

export async function listGoogleEvents(client: { accessToken: string; calendarId: string }, timeMin: string, timeMax: string) {
  try {
    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${
        encodeURIComponent(client.calendarId)
      }/events?timeMin=${timeMin}&timeMax=${timeMax}&singleEvents=true&orderBy=startTime`,
      { headers: { Authorization: `Bearer ${client.accessToken}` } },
    )
    const data = await response.json()
    console.log(
      '[Booking] Google Calendar events fetched:',
      JSON.stringify(
        data.items?.map((e: { summary?: string; description?: string }) => ({
          summary: e.summary,
          description: e.description,
        })) || [],
      ),
    )
    return data.items || []
  } catch (e) {
    console.error('Google List Events Error:', e)
    return []
  }
}

export type CalendarEvent = {
  id?: string
  /** 'transparent' は、カレンダーで「予定なし」にした予定 */
  status?: string
  transparency?: string
  summary?: string
  description?: string
  start?: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
}

/** 空き枠の判定に使う予定。連携していない店は空の配列。連携しているのに読めないときは、空きとみなさず 503 にする。 */
export async function readCalendarEvents(
  db: SupabaseClientType,
  store_id: string,
  from: Date,
  to: Date,
): Promise<CalendarEvent[]> {
  const unavailable = () => new ClientVisibleError('ただいま空き状況を確認できません。時間をおいてお試しください。', 503)
  const { data: store, error: storeError } = await db.from('stores').select('owner_id').eq('id', store_id).maybeSingle()
  if (storeError || !store) throw unavailable()

  const { data: settings, error: settingsError } = await db.from('google_calendar_settings').select('refresh_token').eq(
    'user_id',
    store.owner_id,
  ).maybeSingle()
  if (settingsError) throw unavailable()
  if (!settings?.refresh_token) return []

  const client = await getGoogleCalendarClient(db, store_id).catch(() => null)
  if (!client?.accessToken) throw unavailable()

  const items: CalendarEvent[] = []
  let pageToken = ''
  do {
    const query = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '2500',
    })
    if (pageToken) query.set('pageToken', pageToken)

    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(client.calendarId)}/events?${query}`,
      {
        headers: { Authorization: `Bearer ${client.accessToken}` },
      },
    ).catch(() => null)

    if (!response?.ok) throw unavailable()

    const body = await response.json().catch(() => null)
    if (body === null) throw unavailable()

    items.push(...(body.items ?? []))
    pageToken = body.nextPageToken ?? ''
  } while (pageToken)

  return items
}

export async function createGoogleEvent(client: { accessToken: string; calendarId: string }, eventData: Record<string, unknown>) {
  try {
    const response = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(client.calendarId)}/events`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${client.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(eventData),
      },
    )
    const data = await response.json()
    return data.id
  } catch (e) {
    console.error('Google Create Event Error:', e)
    return null
  }
}

export async function deleteGoogleEvent(client: { accessToken: string; calendarId: string }, eventId: string) {
  // 従来の _ を含む基本IDに加え、繰り返し予定の各回の日付・UTC日時を許可する。
  if (!/^[a-v0-9_]{5,1024}(?:_[0-9]{8}(?:T[0-9]{6}Z)?)?$/.test(eventId)) throw new Error('Invalid Google event ID')
  try {
    await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(client.calendarId)}/events/${
        encodeURIComponent(eventId)
      }`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${client.accessToken}` },
      },
    )
  } catch (e) {
    console.error('Google Delete Event Error:', e)
  }
}
