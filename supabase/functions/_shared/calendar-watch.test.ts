import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { needsWatch, readCalendarChanges, startCalendarWatch } from './calendar-watch.ts'

type Call = { url: URL; method: string; body: string }
async function google(reply: (call: Call) => [number, unknown], run: (calls: Call[]) => Promise<void>) {
  const original = globalThis.fetch, calls: Call[] = []
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    const call = { url: new URL(url), method: init?.method ?? 'GET', body: String(init?.body ?? '') }
    calls.push(call)
    const [status, body] = reply(call)
    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  }) as typeof fetch
  try {
    await run(calls)
  } finally {
    globalThis.fetch = original
  }
}

Deno.test('変更の読み取り: 続きのページもすべて読み、最後の同期トークンを返す', async () => {
  await google((c) => [200, c.url.searchParams.get('pageToken') ? { items: [{ id: 'b' }], nextSyncToken: 'next' } : { items: [{ id: 'a' }], nextPageToken: 'p2' }], async (calls) => {
    assertEquals(await readCalendarChanges('t', 'a@b', 'old'), { events: [{ id: 'a' }, { id: 'b' }], nextSyncToken: 'next' })
    assertEquals(calls.map((c) => [c.url.pathname, c.url.searchParams.get('syncToken'), c.url.searchParams.has('timeMin'), c.url.searchParams.get('singleEvents')]), [
      ['/calendar/v3/calendars/a%40b/events', 'old', false, 'true'],
      ['/calendar/v3/calendars/a%40b/events', 'old', false, 'true'],
    ])
  })
  await google(() => [200, { nextSyncToken: 'n' }], async (calls) => {
    assertEquals(await readCalendarChanges('t', 'primary', null), { events: [], nextSyncToken: 'n' })
    assertEquals([calls[0].url.searchParams.has('syncToken'), calls[0].url.searchParams.has('timeMin')], [false, true])
  })
})

Deno.test('変更の読み取り: 期限切れは null、ほかの失敗は例外にする', async () => {
  await google(() => [410, {}], async () => assertEquals(await readCalendarChanges('t', 'c', 'old'), null))
  await google(() => [500, {}], async () => void await assertRejects(() => readCalendarChanges('t', 'c', 'old')))
})

Deno.test('通知の登録: 今を基準にし、登録を保存してから古い通知を止める', async () => {
  const db = createFakeSupabase()
  const reply = (c: Call): [number, unknown] => c.url.pathname.endsWith('/watch') ? [200, { id: 'ch2', resourceId: 'r2', expiration: '9' }] : [200, { nextSyncToken: 'base' }]
  await google(reply, async (calls) => {
    await startCalendarWatch(db.client, { user_id: 'u1', calendar_id: 'primary', channel_id: 'ch1', resource_id: 'r1' }, 't')
    assertEquals(calls.map((c) => c.url.pathname.split('/').pop()), ['events', 'watch', 'stop'])
    const [update] = db.find('google_calendar_settings', 'update')
    const saved = update.payload as Record<string, unknown>
    assertEquals([saved.channel_id, saved.resource_id, saved.expiration, saved.sync_token, saved.channel_token], ['ch2', 'r2', '9', 'base', JSON.parse(calls[1].body).token])
    assertEquals(db.filterValue(update, 'user_id'), 'u1')
    assertEquals(JSON.parse(calls[2].body), { id: 'ch1', resourceId: 'r1' })
  })
  await google(reply, async (calls) => {
    await startCalendarWatch(db.client, { user_id: 'u1', calendar_id: 'primary', sync_token: 'kept' }, 't')
    assertEquals(calls.length, 1)
    assertEquals((db.find('google_calendar_settings', 'update')[1].payload as { sync_token: string }).sync_token, 'kept')
  })
})

Deno.test('登録し直すのは、未登録か残り2日を切ったとき', () => {
  const now = 1_000_000_000_000, day = 86400000
  assertEquals([null, now + day, String(now + day), now + 3 * day, now - 1].map((e) => needsWatch(e, now)), [true, true, true, false, true])
})
