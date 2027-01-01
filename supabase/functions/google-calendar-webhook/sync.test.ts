import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { applyCalendarEvent } from './sync.ts'

const row = { id: 'r1', store_id: 's1', line_user_id: 'U1', start_time: '2099-01-05T01:00:00+00:00', end_time: '2099-01-05T02:00:00+00:00' }
const moved = { id: 'e1', status: 'confirmed', start: { dateTime: '2099-01-05T13:00:00+09:00' }, end: { dateTime: '2099-01-05T14:30:00+09:00' } }
const setup = (found: unknown = row, fail = '') =>
  createFakeSupabase((q) => {
    if (q.table !== 'reservations') return { data: null, error: null }
    if (q.method === fail) return { data: null, error: new Error(fail) }
    return { data: q.method === 'select' ? found : { id: 'r1' }, error: null }
  })
const filters = (q: { filters: { op: string; column: string; value: unknown }[] }) => q.filters.map((f) => [f.op, f.column, f.value])

Deno.test('動かした予定: 受付中の予約の時刻を替える', async () => {
  const db = setup()
  await applyCalendarEvent(db.client, ['s1', 's2'], moved)
  assertEquals(filters(db.find('reservations')[0]), [['eq', 'google_event_id', 'e1'], ['in', 'store_id', ['s1', 's2']], ['eq', 'status', 'confirmed']])
  const [update] = db.find('reservations', 'update')
  assertEquals(update.payload, { start_time: '2099-01-05T04:00:00.000Z', end_time: '2099-01-05T05:30:00.000Z', reservation_datetime: '2099-01-05T04:00:00.000Z' })
  assertEquals(filters(update), [['eq', 'id', 'r1'], ['eq', 'status', 'confirmed'], ['eq', 'start_time', row.start_time]])
})

Deno.test('消した予定: 予約を消さずに取り消しにする', async () => {
  const db = setup()
  await applyCalendarEvent(db.client, ['s1'], { id: 'e1', status: 'cancelled' })
  const [update] = db.find('reservations', 'update')
  assertEquals([update.payload, filters(update)], [{ status: 'cancelled' }, [['eq', 'id', 'r1'], ['eq', 'status', 'confirmed']]])
  assertEquals(db.find('reservations', 'delete').length, 0)
})

Deno.test('時刻が同じ予定、終日の予定、結び付いた予約のない予定では、何も変えない', async () => {
  const same = { ...moved, start: { dateTime: '2099-01-05T10:00:00+09:00' }, end: { dateTime: '2099-01-05T11:00:00+09:00' } }
  const allDay = { ...moved, start: { date: '2099-01-06' }, end: { date: '2099-01-07' } }
  for (const [found, event] of [[row, same], [row, allDay], [null, moved], [null, { id: 'e1', status: 'cancelled' }], [row, { status: 'cancelled' }], [{ ...row, start_time: '2020-01-05T01:00:00Z' }, { id: 'e1', status: 'cancelled' }]] as const) {
    const db = setup(found)
    await applyCalendarEvent(db.client, ['s1'], event)
    assertEquals(db.queries.filter((q) => q.method !== 'select').length, 0)
  }
})

Deno.test('読み書きに失敗したら、Googleに再送させるために知らせる', async () => {
  for (const fail of ['select', 'update']) await assertRejects(() => applyCalendarEvent(setup(row, fail).client, ['s1'], moved))
})

Deno.test('二重に届いた通知では、お客様に重ねて知らせない', async () => {
  for (const event of [moved, { id: 'e1', status: 'cancelled' }]) {
    const db = createFakeSupabase((q) => ({ data: q.method === 'select' ? { ...row, line_user_id: 'MANUAL_WEB_g1' } : null, error: null }))
    await applyCalendarEvent(db.client, ['s1'], event)
    assertEquals(db.find('web_booking_guests').length, 0)
  }
})
