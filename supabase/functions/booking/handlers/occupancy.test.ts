import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { type Block, externalBlocks, internalBlocks, isSlotOpen, loadBlocks, type ReservationRow } from './occupancy.ts'
import { createFakeSupabase, type FakeQuery } from './testSupabase.ts'

const at = (hm: string) => new Date(`2099-01-05T${hm}:00+09:00`)
const A = { id: 'a', name: '佐藤' }
const B = { id: 'b', name: '鈴木' }
const ID = '44444444-4444-4444-8444-444444444444'
const row = (over: Partial<ReservationRow> = {}): ReservationRow => ({
  id: ID,
  status: 'confirmed',
  line_user_id: 'U1',
  start_time: at('10:00').toISOString(),
  end_time: at('11:00').toISOString(),
  staff_id: null,
  google_event_id: 'ev1',
  ...over,
})
const event = (over = {}) => ({
  id: 'ev1',
  summary: '予定',
  start: { dateTime: at('10:00').toISOString() },
  end: { dateTime: at('11:00').toISOString() },
  ...over,
})
const block = (staffId: string | null, external = false, from = '10:00', to = '11:00'): Block => ({
  start: at(from),
  end: at(to),
  staffId,
  external,
})
const store = (capacity: number) => ({ capacity, staffMode: false, working: [] })
const staffed = (staffId: string | null, working = [A, B]) => ({ capacity: 1, staffMode: true, working, staffId })
const open = (blocks: Block[], rule: Parameters<typeof isSlotOpen>[3]) => isSlotOpen(at('10:00'), at('11:00'), blocks, rule)

Deno.test('店全体で数える店: 外部の予定も同時受付数に数える', () => {
  assertEquals(open([], store(1)), true)
  assertEquals(open([block(null, true)], store(1)), false)
  assertEquals(open([block(null, true)], store(2)), true)
  assertEquals(open([block(null, true), block(null)], store(2)), false)
  assertEquals(open([block('a')], store(1)), false)
})
Deno.test('店全体で数える店: 担当を付けても定員を超えず、同じ担当も重ねない', () => {
  const named = (capacity: number) => ({ ...store(capacity), staffId: 'a' })
  assertEquals(open([block(null)], named(1)), false)
  assertEquals(open([block('a')], named(2)), false)
  assertEquals(open([block('b')], named(2)), true)
  assertEquals(open([block(null)], { ...store(2), staffId: null }), true)
})
Deno.test('重ならない時間のものは数えない（終わりと始まりが同じ時刻は重ならない）', () => {
  assertEquals(open([block(null, true, '09:00', '10:00'), block(null, true, '11:00', '12:00')], store(1)), true)
  assertEquals(open([block(null, true, '10:30', '10:45')], store(1)), false)
})
Deno.test('スタッフ指名: 本人が埋まっていれば断り、別の人の予約では断らない', () => {
  assertEquals(open([block('a')], staffed('a')), false)
  assertEquals(open([block('b', true)], staffed('a')), true)
})
Deno.test('スタッフ指名: 誰のものか分からない外部の予定があれば断る', () => {
  assertEquals(open([block(null, true)], staffed('a')), false)
})
Deno.test('スタッフ指名: 指名なしの予約を受け持つ人が残らなければ断る', () => {
  assertEquals(open([block(null)], staffed('a')), true)
  assertEquals(open([block(null), block('b')], staffed('a')), false)
  assertEquals(open([block(null)], staffed('a', [A])), false)
})
Deno.test('スタッフ指名: 勤務表にない人も、本人が空いていれば受ける', () => {
  assertEquals(open([], staffed('a', [])), true)
})
Deno.test('指名なし: 空いている人数から、担当の決まっていない予約と予定を引く', () => {
  assertEquals(open([block('a')], staffed(null)), true)
  assertEquals(open([block('a'), block(null)], staffed(null)), false)
  assertEquals(open([block('a'), block(null, true)], staffed(null)), false)
  assertEquals(open([block('a'), block('a', true)], staffed(null)), true)
  assertEquals(open([], staffed(null, [])), false)
})

Deno.test('予約と仮押さえ: 自分の仮押さえと変更する予約は数えない', () => {
  const hold = { line_user_id: 'U1', start_time: at('10:00').toISOString(), end_time: at('11:00').toISOString(), staff_id: 'a' }
  assertEquals(internalBlocks([row()], [hold], 'U1'), [block(null)])
  assertEquals(internalBlocks([row()], [hold], 'U2', ID), [block('a')])
  assertEquals(internalBlocks([row({ status: 'temporary' })], [], 'U1'), [])
  assertEquals(internalBlocks([row({ status: 'temporary' })], [], 'U2'), [block(null)])
  assertEquals(internalBlocks([row({ status: 'cancelled' })], [], 'U2'), [])
})

Deno.test('外部の予定: ホットペッパーなどの予定を数え、担当者の名前があれば結び付ける', () => {
  assertEquals(externalBlocks([event({ id: 'x', summary: 'ホットペッパー 田中様' })], [], [A, B]), [block(null, true)])
  assertEquals(externalBlocks([event({ id: 'x', summary: 'ホットペッパー 田中様 担当:鈴木' })], [], [A, B]), [block('b', true)])
})
Deno.test('外部の予定: 予約表と同じ時間のものは二重に数えない', () => {
  assertEquals(externalBlocks([event()], [row()], [A]), [])
  assertEquals(externalBlocks([event({ id: 'new', description: '予約ID: ' + ID })], [row({ google_event_id: null })], [A]), [])
})
Deno.test('外部の予定: 時刻の書き方が違っても、同じ時間なら二重に数えない', () => {
  const jst = event({ start: { dateTime: '2099-01-05T10:00:00+09:00' }, end: { dateTime: '2099-01-05T11:00:00+09:00' } })
  const utc = row({ start_time: '2099-01-05T01:00:00+00:00', end_time: '2099-01-05T02:00:00+00:00' })
  assertEquals(externalBlocks([jst], [utc], []), [])
})
Deno.test('外部の予定: 説明の予約IDが見つからなくても、予定IDが同じ予約に結び付ける', () => {
  const other = '55555555-5555-4555-8555-555555555555'
  assertEquals(externalBlocks([event({ description: '予約ID: ' + other })], [row()], []), [])
})
Deno.test('外部の予定: 店がカレンダーで動かした予約は、動かした先の時間も埋める。担当は予約の記録を使う', () => {
  const moved = event({
    summary: '予約: 鈴木 様',
    start: { dateTime: at('15:00').toISOString() },
    end: { dateTime: at('16:00').toISOString() },
  })
  assertEquals(externalBlocks([moved], [row({ staff_id: 'a' })], [A, B]), [block('a', true, '15:00', '16:00')])
})
Deno.test('外部の予定: 取り消した予約、変更する予約、仮予約、取り消し済みの予定、終日の予定は数えない', () => {
  assertEquals(externalBlocks([event()], [row({ status: 'cancelled' })], []), [])
  assertEquals(externalBlocks([event({ start: { dateTime: at('09:00').toISOString() } })], [row()], [], ID), [])
  assertEquals(externalBlocks([event({ id: 'h', summary: '【仮予約】山田' })], [], []), [])
  assertEquals(externalBlocks([event({ id: 'c', status: 'cancelled' })], [], []), [])
  assertEquals(externalBlocks([event({ id: 'd', start: { date: '2099-01-05' }, end: { date: '2099-01-06' } })], [], []), [])
})
Deno.test('外部の予定: Google カレンダーで「予定なし」にした予定は数えない', () => {
  assertEquals(externalBlocks([event({ id: 'memo', transparency: 'transparent' })], [], []), [])
  assertEquals(externalBlocks([event({ id: 'busy', transparency: 'opaque' })], [], []), [block(null, true)])
})
Deno.test('外部の予定: 予約表にない予約IDが書かれていても、埋まりとして数える', () => {
  assertEquals(externalBlocks([event({ id: 'x', description: '予約ID: ' + ID })], [], []), [block(null, true)])
})

async function world(
  test: (db: ReturnType<typeof createFakeSupabase>) => Promise<void>,
  google: (url: string) => Response,
  linked = true,
) {
  const env = { GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's' }
  const old = Object.keys(env).map((key) => [key, Deno.env.get(key)] as const)
  const original = globalThis.fetch
  Object.entries(env).forEach(([key, value]) => Deno.env.set(key, value))
  globalThis.fetch = (url: unknown) => Promise.resolve(google(String(url)))
  try {
    await test(createFakeSupabase((q: FakeQuery) => {
      if (q.table === 'stores') return { data: { owner_id: 'o' }, error: null }
      if (q.table === 'google_calendar_settings') {
        return { data: linked ? { refresh_token: 'r', calendar_id: 'c' } : null, error: null }
      }
      return { data: [], error: null }
    }))
  } finally {
    globalThis.fetch = original
    old.forEach(([key, value]) => value === undefined ? Deno.env.delete(key) : Deno.env.set(key, value))
  }
}
const query = { store_id: 's', from: at('00:00'), to: at('23:59'), staff: [] }

Deno.test('カレンダーを最後のページまで読む', () =>
  world(async (db) => {
    assertEquals((await loadBlocks(db.client, query)).length, 2)
    const lookups = db.find('reservations').filter((q) => q.filters.some((f) => f.op === 'in'))
    assertEquals(lookups.length >= 1, true)
    assertEquals(lookups.every((q) => db.filterValue(q, 'store_id') === 's'), true)
  }, (url) => {
    if (url.includes('oauth2')) return Response.json({ access_token: 't' })
    return url.includes('pageToken=p2')
      ? Response.json({ items: [event({ id: 'y' })] })
      : Response.json({ items: [event({ id: 'x' })], nextPageToken: 'p2' })
  }))
Deno.test('連携しているカレンダーを読めないときは、空きとみなさず断る', async () => {
  await world(async (db) => {
    const error = await assertRejects(() => loadBlocks(db.client, query)) as { statusCode?: number }
    assertEquals(error.statusCode, 503)
  }, () => Response.json({ error: 'invalid_grant' }, { status: 400 }))
  await world(async (db) => {
    await assertRejects(() => loadBlocks(db.client, query))
  }, (url) => url.includes('oauth2') ? Response.json({ access_token: 't' }) : Response.json({ error: {} }, { status: 500 }))
})
Deno.test('カレンダーを連携していない店は、Google に通信しない', () =>
  world(async (db) => assertEquals(await loadBlocks(db.client, query), []), () => {
    throw new Error('通信した')
  }, false))
