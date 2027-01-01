import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase, type FakeQuery } from './testSupabase.ts'
import { handleCreateReservation } from './reservation.ts'
import { handleHoldSlot } from './hold.ts'
import { handleGetAvailableSlots } from './slots.ts'

const STORE = '11111111-1111-4111-8111-111111111111'
const RESERVATION = '44444444-4444-4444-8444-444444444444'
const date = new Date(Date.now() + 3 * 86400000 + 9 * 3600000).toISOString().slice(0, 10)
const hotpepper = {
  id: 'hp1',
  summary: 'ホットペッパー 田中様',
  start: { dateTime: `${date}T11:00:00+09:00` },
  end: { dateTime: `${date}T12:00:00+09:00` },
}

type Google = { events?: unknown[]; fail?: boolean }

async function world(
  google: Google,
  test: (db: ReturnType<typeof createFakeSupabase>, rpc: Record<string, unknown>[], posts: string[]) => Promise<void>,
) {
  const env = { GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's' }
  const old = Object.keys(env).map((key) => [key, Deno.env.get(key)] as const)
  const original = globalThis.fetch
  Object.entries(env).forEach(([key, value]) => Deno.env.set(key, value))
  const posts: string[] = []
  globalThis.fetch = (url: unknown, init?: { method?: string; body?: unknown }) => {
    if (String(url).includes('oauth2')) return Promise.resolve(Response.json({ access_token: 't' }))
    if (init?.method === 'POST') {
      posts.push(String(init.body))
      return Promise.resolve(Response.json({ id: 'created' }))
    }
    if (google.fail) return Promise.resolve(Response.json({}, { status: 500 }))
    return Promise.resolve(Response.json({ items: google.events ?? [] }))
  }
  const db = createFakeSupabase((q: FakeQuery) => {
    if (q.table === 'stores') {
      return {
        data: {
          owner_id: 'o',
          slot_interval_minutes: 60,
          capacity_per_slot: 1,
          max_booking_days: 60,
          business_hours: null,
          booking_enable_staff: false,
        },
        error: null,
      }
    }
    if (q.table === 'google_calendar_settings') return { data: { refresh_token: 'r', calendar_id: 'c' }, error: null }
    if (q.table === 'line_accounts') return { data: [{ id: 'la' }], error: null }
    if (q.table === 'temporary_holds' && q.method === 'insert') return { data: { id: 'h', expires_at: 'x' }, error: null }
    if (q.cardinality !== 'many') return { data: null, error: null }
    return { data: [], error: null }
  })
  const rpc: Record<string, unknown>[] = []
  db.client.rpc = (_name: string, args: Record<string, unknown>) => {
    rpc.push(args)
    return Promise.resolve({ data: RESERVATION, error: null })
  }
  try {
    await test(db, rpc, posts)
  } finally {
    globalThis.fetch = original
    old.forEach(([key, value]) => value === undefined ? Deno.env.delete(key) : Deno.env.set(key, value))
  }
}
const web = {
  store_id: STORE,
  line_user_id: 'MANUAL_WEB_g',
  date,
  real_name: '山田',
  isManualRegistration: false,
  isWebGuest: true,
}
const line = { store_id: STORE, line_user_id: 'U1', date, real_name: '山田', isManualRegistration: false }

for (const [name, who] of [['Web', web], ['LINE', line]] as const) {
  Deno.test(`${name}予約: ホットペッパーの予定と重なる時間は受けない`, () =>
    world({ events: [hotpepper] }, async (db, rpc) => {
      await assertRejects(
        () => handleCreateReservation(db.client, { ...who, time: '11:00' }, {}),
        Error,
        '予約枠が埋まっています',
      )
      assertEquals(rpc.length, 0)
    }))
  Deno.test(`${name}予約: 空いている時間は受け、Google カレンダーに予定を作る`, () =>
    world({ events: [hotpepper] }, async (db, rpc, posts) => {
      await handleCreateReservation(db.client, { ...who, time: '13:00' }, {})
      assertEquals([rpc[0].p_staff_mode, rpc[0].p_working, rpc[0].p_external], [false, [], []])
      assertEquals(posts.length, 1)
      assertEquals(
        db.find('reservations', 'update').some((q) => (q.payload as Record<string, unknown>).google_event_id === 'created'),
        true,
      )
    }))
  Deno.test(`${name}予約: カレンダーを読めないときは受けない`, () =>
    world({ fail: true }, async (db, rpc) => {
      const error = await assertRejects(() => handleCreateReservation(db.client, { ...who, time: '13:00' }, {})) as {
        statusCode?: number
      }
      assertEquals([error.statusCode, rpc.length], [503, 0])
    }))
}
Deno.test('担当の指定: 店にいない担当者を指定した予約と仮押さえは受けない', () =>
  world({}, async (db, rpc) => {
    const staff_id = '99999999-9999-4999-8999-999999999999'
    await assertRejects(
      () => handleCreateReservation(db.client, { ...line, time: '13:00', staff_id }, {}),
      Error,
      '選んだ担当者は予約できません',
    )
    await assertRejects(
      () => handleHoldSlot(db.client, { store_id: STORE, verifiedUserId: 'U1', date, time: '13:00', staff_id }, {}),
      Error,
      '選んだ担当者は予約できません',
    )
    assertEquals([rpc.length, db.find('temporary_holds', 'insert').length], [0, 0])
  }))
Deno.test('LINEの仮押さえ: ホットペッパーの予定と重なる時間は取れない', () =>
  world({ events: [hotpepper] }, async (db) => {
    const hold = (time: string) => handleHoldSlot(db.client, { store_id: STORE, verifiedUserId: 'U1', date, time }, {})
    await assertRejects(() => hold('11:00'), Error, '予約枠が埋まっています')
    assertEquals((await hold('13:00')).status, 200)
  }))
Deno.test('空き枠の表示: ホットペッパーの予定がある時間だけを埋まりにする', () =>
  world({ events: [hotpepper] }, async (db) => {
    const { slots } = await (await handleGetAvailableSlots(db.client, { store_id: STORE, date }, {})).json()
    assertEquals(slots.filter((slot: { available: boolean }) => !slot.available).map((slot: { time: string }) => slot.time), [
      '11:00',
    ])
  }))
Deno.test('空き枠の表示: カレンダーを読めないときは、空きと表示しない', () =>
  world({ fail: true }, async (db) => {
    await assertRejects(() => handleGetAvailableSlots(db.client, { store_id: STORE, date }, {}))
  }))
