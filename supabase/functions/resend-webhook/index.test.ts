import { assertEquals } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { createHandler } from './index.ts'
import { verifyWebhook } from './verify.ts'

// Svix の文書にある検証用の値
const secret = 'whsec_plJ3nmyCDGBKInavdOK15jsl'
const payload = '{"event_type":"ping","data":{"success":true}}'
const sample = (over: Record<string, string> = {}) =>
  new Headers({
    'svix-id': 'msg_loFOjxBNrRLzqYUf',
    'svix-timestamp': '1731705121',
    'svix-signature': 'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=',
    ...over,
  })

Deno.test('Svix の署名を確かめる', async () => {
  const now = 1731705121000
  assertEquals(await verifyWebhook(secret, sample(), payload, now), true)
  assertEquals(
    await verifyWebhook(
      secret,
      sample({ 'svix-signature': 'v1,AAAA v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0=' }),
      payload,
      now,
    ),
    true,
  )
  assertEquals(await verifyWebhook(secret, sample(), payload + ' ', now), false)
  assertEquals(await verifyWebhook(secret, sample({ 'svix-id': 'x' }), payload, now), false)
  assertEquals(await verifyWebhook(secret, sample(), payload, now + 301000), false)
  assertEquals(await verifyWebhook(secret, sample(), payload, now - 301000), false)
  assertEquals(await verifyWebhook(secret, new Headers(), payload, now), false)
})

async function signed(body: string) {
  const id = 'msg', time = String(Math.floor(Date.now() / 1000))
  const key = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(atob(secret.slice(6)), (c) => c.charCodeAt(0)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(id + '.' + time + '.' + body))
  return new Request('https://example.com', {
    method: 'POST',
    body,
    headers: {
      'svix-id': id,
      'svix-timestamp': time,
      'svix-signature': 'v1,' + btoa(String.fromCharCode(...new Uint8Array(mac))),
    },
  })
}

Deno.test('宛先不明のメールを記録し、相談を要対応に戻す', async () => {
  const old = Deno.env.get('RESEND_WEBHOOK_SECRET')
  try {
    Deno.env.set('RESEND_WEBHOOK_SECRET', secret)
    const db = createFakeSupabase((q) =>
      q.table === 'web_booking_guests'
        ? { data: { id: 'guest' }, error: null }
        : q.table === 'web_chat_threads'
        ? { data: { id: 'thread' }, error: null }
        : undefined
    )
    const handler = createHandler(db.client)
    assertEquals((await handler(new Request('https://example.com', { method: 'POST', body: '{}' }))).status, 401)
    assertEquals((await handler(await signed(JSON.stringify({ type: 'email.delivered', data: { email_id: 'm' } })))).status, 200)
    assertEquals(db.queries.length, 0)
    assertEquals((await handler(await signed(JSON.stringify({ type: 'email.bounced', data: { email_id: 'm' } })))).status, 200)
    assertEquals(db.queries[0].payload, { mail_state: 'bounced' })
    assertEquals(db.filterValue(db.queries[0], 'mail_id'), 'm')
    assertEquals(db.queries[1].payload, { needs_reply: true })
    assertEquals(db.filterValue(db.queries[1], 'guest_id'), 'guest')
  } finally {
    if (old === undefined) Deno.env.delete('RESEND_WEBHOOK_SECRET')
    else Deno.env.set('RESEND_WEBHOOK_SECRET', old)
  }
})
