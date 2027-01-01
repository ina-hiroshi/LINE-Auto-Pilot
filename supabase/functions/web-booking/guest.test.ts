import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { changeEmail, createGuest, findGuest, issueToken, mailGuest, sign, storeLink } from './guest.ts'

const store = '11111111-1111-4111-8111-111111111111'
const id = '22222222-2222-4222-8222-222222222222'
Deno.env.set('WEB_BOOKING_SECRET', 'test')
const row = { id, email: 'guest@example.com', name: '山田', key_version: 1, mail_state: null }

Deno.test('署名は内容ごとに変わる', async () => {
  assertEquals(await sign('a', 'b'), await sign('a', 'b'))
  assertEquals((await sign('a', 'b')).length, 64)
  assertEquals(await sign('a', 'b') === await sign('ab', ''), false)
})

Deno.test('発行した鍵だけで本人の情報を開ける', async () => {
  const db = createFakeSupabase((q) => q.table === 'web_booking_guests' ? { data: row, error: null } : undefined)
  const token = await issueToken(id, 1)
  const guest = await findGuest(db.client, store, token)
  assertEquals(guest, { id, email: row.email, name: '山田', version: 1, mailState: null, userId: 'MANUAL_WEB_' + id, token })
  const query = db.queries[0]
  assertEquals(db.filterValue(query, 'store_id'), store)
  assertEquals(db.filterValue(query, 'stores.web_enabled'), true)
  // 宛先を直すと版が上がり、前のメールのリンクは使えなくなる。
  assertEquals(await findGuest(db.client, store, await issueToken(id, 2)), null)
  const count = db.queries.length
  for (const bad of ['', id, id + '.', 'x.' + 'a'.repeat(64), null, 1, {}]) {
    assertEquals(await findGuest(db.client, store, bad), null)
  }
  assertEquals(db.queries.length, count)
  assertEquals(await findGuest(db.client, store, id + '.' + 'a'.repeat(64)), null)
})

Deno.test('同意と正しいメールアドレスがなければお客様の情報を保存しない', async () => {
  const db = createFakeSupabase()
  const calls: Record<string, unknown>[] = []
  let result: unknown = id
  db.client.rpc = (name: string, args: Record<string, unknown>) => {
    calls.push({ name, ...args })
    return Promise.resolve({ data: result, error: null })
  }
  await assertRejects(() => createGuest(db.client, store, { email: 'a@example.com' }, 'ip'))
  await assertRejects(() => createGuest(db.client, store, { email: 'a@example.com', consent: 'true' }, 'ip'))
  await assertRejects(() => createGuest(db.client, store, { email: 'bad', consent: true }, 'ip'))
  await assertRejects(() => createGuest(db.client, store, { email: 'a@example.com', consent: true, name: 'あ'.repeat(81) }, 'ip'))
  assertEquals(calls.length, 0)
  const guest = await createGuest(db.client, store, { email: ' A@Example.com ', name: ' 山田 ', consent: true }, 'ip')
  assertEquals(calls[0], { name: 'web_guest_create', p_store: store, p_email: 'a@example.com', p_name: '山田', p_ip: 'ip' })
  assertEquals(guest.token, await issueToken(id, 1))
  assertEquals(guest.name, '山田')
  result = null
  await assertRejects(() => createGuest(db.client, store, { email: 'a@example.com', consent: true }, 'ip'), Error, '時間をおいて')
})

Deno.test('宛先の変更で新しい鍵を発行する', async () => {
  const db = createFakeSupabase()
  let args: Record<string, unknown> = {}
  db.client.rpc = (_: string, values: Record<string, unknown>) => {
    args = values
    return Promise.resolve({ data: 2, error: null })
  }
  const guest = {
    id,
    email: 'a@example.com',
    name: null,
    version: 1,
    mailState: 'bounced',
    userId: 'MANUAL_WEB_' + id,
    token: 'old',
  }
  const changed = await changeEmail(db.client, store, guest, 'B@example.com', 'ip')
  assertEquals(args, { p_guest: id, p_store: store, p_email: 'b@example.com', p_ip: 'ip' })
  assertEquals(changed, { ...guest, email: 'b@example.com', version: 2, mailState: null, token: await issueToken(id, 2) })
})

Deno.test('メールの送信結果をお客様ごとに残す', async () => {
  const db = createFakeSupabase()
  const guest = { id, email: 'a@example.com', name: null, version: 1, mailState: null, userId: '', token: '' }
  const original = globalThis.fetch
  const keys = ['RESEND_API_KEY', 'RESEND_FROM_EMAIL']
  const old = keys.map((key) => Deno.env.get(key))
  try {
    keys.forEach((key) => Deno.env.set(key, 'x@example.com'))
    globalThis.fetch = () => Promise.resolve(Response.json({ id: 'mail-1' }))
    assertEquals(await mailGuest(db.client, guest, '件名', '本文'), true)
    assertEquals(db.queries[0].payload, { mail_id: 'mail-1', mail_state: 'sent' })
    assertEquals(db.filterValue(db.queries[0], 'id'), id)
    globalThis.fetch = () => Promise.resolve(new Response(null, { status: 500 }))
    assertEquals(await mailGuest(db.client, guest, '件名', '本文'), false)
    assertEquals(db.queries[1].payload, { mail_id: null, mail_state: 'failed' })
  } finally {
    globalThis.fetch = original
    keys.forEach((key, i) => old[i] === undefined ? Deno.env.delete(key) : Deno.env.set(key, old[i]!))
  }
})

Deno.test('鍵はサーバーに送られない # の後ろに付ける', () => {
  assertEquals(storeLink(store, 'book', 'k.v'), 'https://itoguchi-app.jp/s/' + store + '/book#t=k.v')
})
