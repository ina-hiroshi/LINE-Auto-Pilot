import { assertEquals } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { createHandler } from './handler.ts'

function setup(profile: unknown, open = true) {
  const db = createFakeSupabase((q) => ({ data: q.table === 'profiles' ? profile : [{ id: 's1', web_enabled: open }], error: null }))
  // deno-lint-ignore no-explicit-any
  const client = db.client as any
  client.auth = { getUser: (token: string) => Promise.resolve({ data: { user: token === 'good' ? { id: 'u1' } : null } }) }
  const updates: unknown[] = []
  // deno-lint-ignore no-explicit-any
  const api: any = {
    retrieve: (id: string) =>
      Promise.resolve({ id, status: 'trialing', metadata: { waiting_for_connection: 'true' }, items: { data: [{ id: 'si_1', price: { id: 'price_web' } }] } }),
    update: (...args: unknown[]) => {
      updates.push(args)
      return Promise.resolve({ id: 'sub_1' })
    },
  }
  const handler = createHandler(client, api, { web: ['price_web'], pro: ['price_pro'] })
  const post = async (body: unknown, token = 'good') => {
    const res = await handler(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body), headers: { Authorization: 'Bearer ' + token } }))
    return [res.status, await res.json()]
  }
  return { post, updates, db }
}
const live = { subscription_id: 'sub_1', subscription_status: 'trialing' }

Deno.test('ログインしていない人と、決めた操作以外は断る', async () => {
  const { post, updates } = setup(live)
  assertEquals((await post({ action: 'change', plan: 'pro' }, 'bad'))[0], 401)
  for (const body of [null, {}, { action: 'change', plan: 'executive' }, { action: 'x' }]) assertEquals((await post(body))[0], 400)
  assertEquals(updates.length, 0)
})

Deno.test('変更: 本人の契約だけを、選んだプランに替える', async () => {
  const { post, updates, db } = setup(live)
  assertEquals(await post({ action: 'change', plan: 'pro', subscription_id: 'sub_other' }), [200, { plan: 'pro' }])
  assertEquals((updates[0] as unknown[])[0], 'sub_1')
  assertEquals(db.filterValue(db.find('profiles', 'select')[0], 'id'), 'u1')
  assertEquals((await post({ action: 'change', plan: 'web' }))[0], 409)
  assertEquals((await setup({ subscription_id: null, subscription_status: 'free' }).post({ action: 'change', plan: 'pro' }))[0], 409)
})

Deno.test('公開: 待っている契約だけ無料期間を始める', async () => {
  const open = setup(live)
  assertEquals(await open.post({ action: 'published' }), [200, { started: true }])
  const closed = setup(live, false)
  assertEquals(await closed.post({ action: 'published' }), [200, { started: false }])
  assertEquals(await setup(null).post({ action: 'published' }), [200, { started: false }])
  assertEquals(closed.updates.length, 0)
})
