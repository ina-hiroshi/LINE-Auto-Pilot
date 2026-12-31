import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { handleCancelReservation, handleUpdateReservation } from '../booking/handlers/reservation.ts'
import { linkedWebReservation, noticeText, notifyWebGuest } from './notice.ts'

const STORE = '11111111-1111-4111-8111-111111111111'
const GUEST = '22222222-2222-4222-8222-222222222222'
const ID = '44444444-4444-4444-8444-444444444444'
const WEB = 'MANUAL_WEB_' + GUEST
const shop = { id: STORE, name: '検証サロン', web_enabled: true, web_phone_enabled: true, phone_number: '03-0000-0000', capacity_per_slot: 1, max_booking_days: 60 }
const tomorrow = () => new Date(Date.now() + 86400000)

Deno.test('知らせる文: 店・日時・変更か取り消しかを書き、公開中の店だけリンクと電話を出す', () => {
  const start = '2027-01-05T01:00:00Z'
  const changed = noticeText('updated', start, shop, 'https://example.test/x')
  assertEquals(changed.subject, '【検証サロン】予約の日時や内容が変わりました')
  for (const part of ['お店が予約を変更しました。', '1月5日(火) 10:00', 'https://example.test/x', '03-0000-0000']) assertStringIncludes(changed.text, part)
  const cancelled = noticeText('cancelled', start, { ...shop, web_phone_enabled: false }, 'https://example.test/x')
  assertEquals(cancelled.subject, '【検証サロン】予約が取り消されました')
  assertStringIncludes(cancelled.text, 'お店が次の予約を取り消しました。')
  assertEquals(cancelled.text.includes('03-0000-0000'), false)
  const closed = noticeText('updated', start, { ...shop, web_enabled: false }, 'https://example.test/x')
  assertEquals(closed.text.includes('https://'), false)
})

async function world(row: Record<string, unknown>, run: (ctx: { db: ReturnType<typeof createFakeSupabase>; mails: { to: string[]; subject: string; text: string }[]; mail: { ok: boolean; allowed: boolean } }) => Promise<void>) {
  const db = createFakeSupabase((q) => {
    if (q.table === 'stores') return { data: shop, error: null }
    if (q.table === 'web_booking_guests') return { data: { id: GUEST, email: 'guest@example.com', name: '山田', key_version: 1 }, error: null }
    if (q.table === 'reservations' && q.method === 'select' && q.cardinality === 'many') return { data: [], error: null }
    if (q.table === 'reservations' && q.method === 'select') return { data: { id: ID, store_id: STORE, google_event_id: null, quoted_amount: 4000, status: 'confirmed', start_time: tomorrow().toISOString(), ...row }, error: null }
  })
  const mails: { to: string[]; subject: string; text: string }[] = []
  const mail = { ok: true, allowed: true }
  db.client.rpc = (name: string) =>
    Promise.resolve({ data: name === 'create_reservation_atomic' ? 'new-id' : name === 'web_guest_allow' ? mail.allowed : [], error: null })
  const original = globalThis.fetch
  const keys = ['RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'WEB_BOOKING_SECRET']
  const old = keys.map((key) => Deno.env.get(key))
  try {
    keys.forEach((key) => Deno.env.set(key, 'x@example.com'))
    globalThis.fetch = (_url: unknown, init?: { body?: unknown }) => {
      mails.push(JSON.parse(String(init?.body)))
      return Promise.resolve(mail.ok ? Response.json({ id: 'm' }) : new Response(null, { status: 500 }))
    }
    await run({ db, mails, mail })
  } finally {
    globalThis.fetch = original
    keys.forEach((key, i) => old[i] === undefined ? Deno.env.delete(key) : Deno.env.set(key, old[i]!))
  }
}
const cancel = async (db: ReturnType<typeof createFakeSupabase>) =>
  await (await handleCancelReservation(db.client, { reservation_id: ID, store_id: STORE, isManualRegistration: true }, {})).json()

Deno.test('店が取り消すと、Web予約のお客様にだけ1通送る', async () => {
  await world({ line_user_id: WEB }, async ({ db, mails }) => {
    assertEquals((await cancel(db)).guest_notified, true)
    assertEquals(mails.length, 1)
    assertEquals(mails[0].to, ['guest@example.com'])
  })
  for (const row of [{ line_user_id: 'U123' }, { line_user_id: WEB, status: 'cancelled' }, { line_user_id: WEB, start_time: '2020-01-01T00:00:00Z' }]) {
    await world(row, async ({ db, mails }) => {
      assertEquals((await cancel(db)).guest_notified, null)
      assertEquals(mails.length, 0)
    })
  }
})

Deno.test('メールを送れなくても、取り消しは成功にして店に伝える', async () => {
  await world({ line_user_id: WEB }, async ({ db, mail }) => {
    mail.ok = false
    const body = await cancel(db)
    assertEquals([body.success, body.guest_notified, body.guest_email], [true, false, 'guest@example.com'])
  })
  await world({ line_user_id: WEB }, async ({ db, mails, mail }) => {
    mail.allowed = false
    const body = await cancel(db)
    assertEquals([body.success, body.guest_notified, body.guest_email, mails.length], [true, false, 'guest@example.com', 0])
  })
})

Deno.test('店が変更したWeb予約は、お客様のリンクから見えるままにして知らせる', async () => {
  await world({ line_user_id: WEB }, async ({ db, mails }) => {
    const date = tomorrow().toISOString().slice(0, 10)
    const response = await handleUpdateReservation(db.client, { reservation_id: ID, store_id: STORE, line_user_id: 'U-other', date, time: '10:00', isManualRegistration: true }, {})
    assertEquals((await response.json()).guest_notified, true)
    const kept = db.queries.find((q) => q.method === 'update' && (q.payload as { registration_type?: string }).registration_type === 'web')
    assertEquals(kept?.filters.some((f) => f.column === 'id' && f.value === 'new-id'), true)
    assertEquals(mails.length, 1)
    assertEquals(mails[0].subject.includes('変わりました'), true)
  })
})

Deno.test('Googleカレンダーの予定は、受付中のWeb予約だけを対象にする', async () => {
  for (const [row, found] of [[{ line_user_id: WEB }, true], [{ line_user_id: 'U1' }, false], [{ line_user_id: WEB, status: 'cancelled' }, false]] as const) {
    await world(row, async ({ db }) => assertEquals(await linkedWebReservation(db.client, STORE, 'e1') !== null, found))
  }
  await world({}, async ({ db }) => assertEquals(await notifyWebGuest(db.client, { store_id: STORE, line_user_id: null, kind: 'cancelled', start: tomorrow() }), null))
})
