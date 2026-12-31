import { assertEquals } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { handleWebBooking } from './index.ts'
import { issueToken } from './guest.ts'

const store = '11111111-1111-4111-8111-111111111111'
const reservation = '22222222-2222-4222-8222-222222222222'
Deno.env.set('WEB_BOOKING_SECRET', 'test')
const guestId = '33333333-3333-4333-8333-333333333333'
const guestRow = { id: guestId, email: 'guest@example.com', name: '山田', key_version: 1, mail_state: 'sent' }
const token = await issueToken(guestId, 1)
const post = (body: Record<string, unknown>) =>
  new Request('https://example.com', {
    method: 'POST',
    body: JSON.stringify({ store_id: store, ...body }),
  })

Deno.test('非公開の店舗は予約と公開情報を返さない', async () => {
  const db = createFakeSupabase()
  for (const action of ['info', 'fix_email', 'slots', 'list']) {
    assertEquals((await handleWebBooking(post({ action }), db.client)).status, 404)
  }
  assertEquals(db.queries.length, 4)
  assertEquals(db.filterValue(db.queries[0], 'web_enabled'), true)
})

Deno.test('ゲストの認証なしでは店舗管理者やLINE利用者を名乗っても予約を操作できない', async () => {
  const db = createFakeSupabase((q) => q.table === 'stores' ? { data: { id: store }, error: null } : undefined)
  for (const action of ['fix_email', 'list', 'update', 'cancel', 'slots']) {
    const req = post({ action, is_manual: true, line_user_id: 'U123', reservation_id: reservation })
    assertEquals((await handleWebBooking(req, db.client)).status, 401)
  }
  assertEquals(db.find('reservations').length, 0)
  assertEquals(db.find('web_booking_guests').length, 0)
})

Deno.test('セッションと予約一覧の両方に店舗と本人の条件を設定する', async () => {
  const db = createFakeSupabase((q) => {
    if (q.table === 'stores') return { data: { id: store }, error: null }
    if (q.table === 'web_booking_guests') return { data: guestRow, error: null }
    if (q.table === 'reservations') return { data: [], error: null }
  })
  const response = await handleWebBooking(post({ action: 'list', token, line_user_id: 'U123' }), db.client)
  assertEquals(response.status, 200)
  assertEquals(await response.json(), { reservations: [], email: 'guest@example.com', name: '山田', mail_state: 'sent' })
  const guest = db.find('web_booking_guests')[0]
  assertEquals(db.filterValue(guest, 'store_id'), store)
  assertEquals(db.filterValue(guest, 'stores.web_enabled'), true)
  const list = db.find('reservations')[0]
  assertEquals(db.filterValue(list, 'store_id'), store)
  assertEquals(db.filterValue(list, 'line_user_id'), 'MANUAL_WEB_' + guestId)
  assertEquals(db.filterValue(list, 'registration_type'), 'web')
  assertEquals(db.filterValue(list, 'status'), 'confirmed')
})

Deno.test('他人の予約を変更・取消・空き枠除外に使えない', async () => {
  const db = createFakeSupabase((q) => {
    if (q.table === 'stores') return { data: { id: store }, error: null }
    if (q.table === 'web_booking_guests') return { data: guestRow, error: null }
  })
  for (const action of ['update', 'cancel', 'slots']) {
    const req = post({ action, token, reservation_id: reservation })
    assertEquals((await handleWebBooking(req, db.client)).status, 404)
  }
  assertEquals(db.find('reservations', 'update').length, 0)
  assertEquals(db.find('reservations').every((q) => db.filterValue(q, 'line_user_id') === 'MANUAL_WEB_' + guestId), true)
})

Deno.test('別の鍵や店舗でセッションを流用できない', async () => {
  const db = createFakeSupabase((q) => {
    if (q.table === 'stores') return { data: { id: store }, error: null }
    if (q.table === 'web_booking_guests' && q.filters.some((f) => f.column === 'store_id' && f.value === store)) {
      return { data: guestRow, error: null }
    }
  })
  for (const action of ['list', 'cancel']) {
    for (const override of [{ token: await issueToken(guestId, 2) }, { store_id: reservation }]) {
      const request = post({ action, token, reservation_id: reservation, ...override })
      assertEquals((await handleWebBooking(request, db.client)).status, 401)
    }
  }
  assertEquals(db.find('reservations').length, 0)
})

Deno.test('無効なメニューとスタッフを指定すると空き枠を検索できない', async () => {
  const db = createFakeSupabase((q) => {
    if (q.table === 'stores') return { data: { id: store, booking_enable_menu: false, booking_enable_staff: false }, error: null }
    if (q.table === 'booking_menus' || q.table === 'staff_members') return { data: [{ id: reservation }], error: null }
  })
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  for (const field of ['menu_id', 'staff_id']) {
    const request = post({ action: 'slots', date, [field]: reservation })
    assertEquals((await handleWebBooking(request, db.client)).status, 400)
  }
  assertEquals(db.find('reservations').length, 0)
})

async function booking(
  test: (ctx: {
    db: ReturnType<typeof createFakeSupabase>
    rpc: Record<string, unknown>[]
    mails: { to: string[]; text: string }[]
    state: { reserved: { data: unknown; error: unknown }; allowed: boolean }
    body: Record<string, unknown>
  }) => Promise<void>,
) {
  const state = { reserved: { data: reservation, error: null } as { data: unknown; error: unknown }, allowed: true }
  const db = createFakeSupabase((q) => {
    if (q.table === 'stores') return { data: { id: store, name: '店舗', capacity_per_slot: 1 }, error: null }
    if (q.table === 'web_booking_guests') return { data: guestRow, error: null }
  })
  const rpc: Record<string, unknown>[] = []
  db.client.rpc = (name: string, args: Record<string, unknown>) => {
    rpc.push({ name, ...args })
    if (name === 'create_reservation_atomic') return Promise.resolve(state.reserved)
    if (name === 'web_guest_allow') return Promise.resolve({ data: state.allowed, error: null })
    return Promise.resolve({ data: name === 'web_guest_email' ? 2 : guestId, error: null })
  }
  const mails: { to: string[]; text: string }[] = []
  const originalFetch = globalThis.fetch
  const keys = ['RESEND_API_KEY', 'RESEND_FROM_EMAIL']
  const old = keys.map((key) => Deno.env.get(key))
  try {
    keys.forEach((key) => Deno.env.set(key, 'sender@example.com'))
    globalThis.fetch = (_url: unknown, init?: { body?: unknown }) => {
      mails.push(JSON.parse(String(init?.body)))
      return Promise.resolve(Response.json({ id: 'mail' }))
    }
    const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    await test({
      db,
      rpc,
      mails,
      state,
      body: { action: 'create', date, time: '10:00', real_name: 'テスト', is_manual: true, line_user_id: 'U123' },
    })
  } finally {
    globalThis.fetch = originalFetch
    keys.forEach((key, i) => old[i] === undefined ? Deno.env.delete(key) : Deno.env.set(key, old[i]!))
  }
}

Deno.test('初めてのWeb予約は、同意とメールアドレスだけで確定する', () =>
  booking(async ({ db, rpc, mails, body }) => {
    assertEquals((await handleWebBooking(post({ ...body, email: 'guest@example.com' }), db.client)).status, 400)
    assertEquals((await handleWebBooking(post({ ...body, consent: true }), db.client)).status, 400)
    assertEquals(rpc.length, 0)
    const result = await handleWebBooking(post({ ...body, consent: true, email: 'guest@example.com' }), db.client)
    assertEquals(await result.json(), {
      success: true,
      reservation_id: reservation,
      email_sent: true,
      token,
      email: 'guest@example.com',
    })
    assertEquals(rpc.map((call) => call.name), ['web_guest_create', 'create_reservation_atomic'])
    assertEquals(rpc[0].p_name, 'テスト')
    assertEquals(rpc[1].p_line_account_id, null)
    assertEquals(rpc[1].p_line_user_id, 'MANUAL_WEB_' + guestId)
    assertEquals(rpc[1].p_registration_type, 'web')
    assertEquals(mails.length, 1)
    assertEquals(mails[0].to, ['guest@example.com'])
    assertEquals(mails[0].text.includes('https://itoguchi-app.jp/s/' + store + '/book#t=' + token), true)
    assertEquals(db.find('line_messaging_link_tokens').length, 0)
  }))

Deno.test('予約できなければ、作ったお客様の情報を消してメールを送らない', () =>
  booking(async ({ db, mails, state, body }) => {
    state.reserved = { data: null, error: { message: 'この時間帯の予約枠が埋まっています' } }
    assertEquals((await handleWebBooking(post({ ...body, consent: true, email: 'guest@example.com' }), db.client)).status, 409)
    assertEquals(db.find('web_booking_guests', 'delete').length, 1)
    assertEquals((await handleWebBooking(post({ ...body, token }), db.client)).status, 409)
    assertEquals(db.find('web_booking_guests', 'delete').length, 1)
    assertEquals(mails.length, 0)
  }))

Deno.test('2回目からは鍵で予約し、メールの回数の上限を守る', () =>
  booking(async ({ db, rpc, state, body }) => {
    assertEquals((await handleWebBooking(post({ ...body, token }), db.client)).status, 200)
    assertEquals(rpc.map((call) => call.name), ['web_guest_allow', 'create_reservation_atomic'])
    state.allowed = false
    assertEquals((await handleWebBooking(post({ ...body, token }), db.client)).status, 429)
    assertEquals(rpc.filter((call) => call.name === 'create_reservation_atomic').length, 1)
    assertEquals(
      (await handleWebBooking(post({ ...body, token: 'bad', consent: true, email: 'a@example.com' }), db.client)).status,
      401,
    )
  }))

Deno.test('宛先を直すと新しい鍵を返し、新しい宛先に知らせる', () =>
  booking(async ({ db, mails }) => {
    const result = await handleWebBooking(post({ action: 'fix_email', token, email: 'New@example.com' }), db.client)
    const next = await issueToken(guestId, 2)
    assertEquals(await result.json(), { token: next, email: 'new@example.com', email_sent: true })
    assertEquals(mails[0].to, ['new@example.com'])
    assertEquals(mails[0].text.includes('/book#t=' + next) && !mails[0].text.includes('/chat'), true)
  }))

Deno.test('お客様が自分で取り消したときは、メールを送らない', () =>
  booking(async ({ db, mails }) => {
    const from = db.client.from
    const row = { id: reservation, store_id: store, line_user_id: 'MANUAL_WEB_' + guestId, google_event_id: null, status: 'confirmed', start_time: new Date(Date.now() + 86400000).toISOString() }
    db.client.from = (table: string) => table === 'reservations' ? createFakeSupabase(() => ({ data: row, error: null })).client.from(table) : from(table)
    const result = await handleWebBooking(post({ action: 'cancel', token, reservation_id: reservation }), db.client)
    assertEquals(await result.json(), { success: true, reservation_id: reservation })
    assertEquals(mails.length, 0)
  }))
