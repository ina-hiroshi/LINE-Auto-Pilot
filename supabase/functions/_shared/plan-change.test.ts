import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { ClientVisibleError } from './error-utils.ts'
import { needsConnectionDeadline } from './connection-trial.ts'
import { changePlan, hasLiveSubscription, keepConnectionDeadline, startTrialIfReady } from './plan-change.ts'

const now = Date.parse('2026-12-31T00:00:00Z') / 1000
const prices = { web: ['price_web'], pro: ['price_pro', 'price_pro_old'] }
const live = { subscription_id: 'sub_1', subscription_status: 'active' }

// deno-lint-ignore no-explicit-any
function fake(sub: any) {
  const updates: unknown[] = []
  // deno-lint-ignore no-explicit-any
  const api: any = {
    retrieve: (id: string) => Promise.resolve({ id, ...sub }),
    update: (id: string, params: unknown) => {
      updates.push([id, params])
      return Promise.resolve({ id, updated: true })
    },
  }
  return { api, updates }
}
const item = (price: string) => ({ items: { data: [{ id: 'si_1', price: { id: price } }] } })

Deno.test('二重の契約になる状態だけを見分ける', () => {
  for (const status of ['active', 'trialing', 'past_due']) {
    assertEquals(hasLiveSubscription({ subscription_id: 'sub_1', subscription_status: status }), true)
  }
  for (const status of ['canceled', 'free', 'unpaid', null]) {
    assertEquals(hasLiveSubscription({ subscription_id: 'sub_1', subscription_status: status }), false)
  }
  assertEquals([hasLiveSubscription({ subscription_id: null, subscription_status: 'active' }), hasLiveSubscription(null)], [false, false])
})

Deno.test('待っている契約は、公開かLINE連携が済んだときだけ無料期間を始める', async () => {
  const db = (open: boolean, line: boolean) =>
    createFakeSupabase((q) => ({ data: q.table === 'stores' ? [{ id: 's1', web_enabled: open }] : line ? [{ store_id: 's1' }] : [], error: null }))
      .client
  // deno-lint-ignore no-explicit-any
  const waiting = (price: string): any => ({ id: 'sub_1', status: 'trialing', trial_start: now, cancel_at: now + 14 * 86400, metadata: { waiting_for_connection: 'true' }, ...item(price) })
  for (const [price, open, line, starts] of [
    ['price_web', true, false, true], ['price_web', false, true, false],
    ['price_pro', true, false, false], ['price_pro', false, true, true],
  ] as const) {
    const sub = waiting(price)
    const { api, updates } = fake(sub)
    const result = await startTrialIfReady(api, db(open, line), 'u1', sub, prices.web, now)
    assertEquals(updates.length, starts ? 1 : 0)
    if (starts) {
      // deno-lint-ignore no-explicit-any
      const [id, params] = updates[0] as [string, any]
      assertEquals([id, params.trial_end, params.cancel_at], ['sub_1', now + 30 * 86400, ''])
    } else assertEquals(result, { subscription: sub, started: false })
  }
  const { api, updates } = fake({})
  // deno-lint-ignore no-explicit-any
  await startTrialIfReady(api, db(true, true), 'u1', { id: 'sub_1', metadata: {}, ...item('price_web') } as any, prices.web, now)
  assertEquals(updates.length, 0)
})

Deno.test('通知が古いときや、本人が解約を予約したときは、無料期間を始めない', async () => {
  const db = createFakeSupabase(() => ({ data: [{ id: 's1', web_enabled: true }], error: null })).client
  // deno-lint-ignore no-explicit-any
  const sub: any = { id: 'sub_1', status: 'trialing', trial_start: now, cancel_at: null, metadata: { waiting_for_connection: 'true' }, ...item('price_web') }
  for (const [latest, starts] of [
    [{}, true], [{ cancel_at: now + 14 * 86400 }, true],
    [{ cancel_at: now + 15 * 86400 }, false], [{ cancel_at_period_end: true }, false], [{ status: 'canceled' }, false],
    [{ metadata: { waiting_for_connection: 'false', trial_started_at: '2026-12-31T00:00:00Z' } }, false],
  ] as const) {
    const { api, updates } = fake({ ...sub, ...latest })
    const result = await startTrialIfReady(api, db, 'u1', sub, prices.web, now)
    assertEquals([updates.length, result.started], starts ? [1, true] : [0, false])
    // 古い契約を返すと、呼び出し側が本人の解約予約を上書きする。
    if (!starts) assertEquals([result.subscription, needsConnectionDeadline(result.subscription)], [{ ...sub, ...latest }, false])
  }
})

Deno.test('待っている契約の期限が消えたら入れ直し、ほかの契約には触らない', async () => {
  // deno-lint-ignore no-explicit-any
  const sub: any = { id: 'sub_1', status: 'trialing', trial_start: now, cancel_at: null, metadata: { waiting_for_connection: 'true' }, ...item('price_web') }
  for (const [event, latest, sets] of [
    [{}, {}, true], [{}, { cancel_at_period_end: true }, false], [{}, { metadata: { waiting_for_connection: 'false', trial_started_at: 'x' } }, false],
    [{ cancel_at: now + 14 * 86400 }, {}, false], [{ status: 'active' }, {}, false], [{ metadata: {} }, {}, false],
  ] as const) {
    const { api, updates } = fake({ ...sub, ...latest })
    await keepConnectionDeadline(api, { ...sub, ...event })
    assertEquals(updates, sets ? [['sub_1', { cancel_at: now + 14 * 86400 }]] : [])
  }
})

Deno.test('プランの変更は、同じ契約の価格だけを替える', async () => {
  const { api, updates } = fake(item('price_web'))
  await changePlan(api, live, 'pro', prices)
  assertEquals(updates, [['sub_1', { items: [{ id: 'si_1', price: 'price_pro' }], proration_behavior: 'create_prorations' }]])
  const down = fake(item('price_pro_old'))
  await changePlan(down.api, live, 'web', prices)
  assertEquals((down.updates[0] as [string, { items: unknown }])[1].items, [{ id: 'si_1', price: 'price_web' }])
})

Deno.test('同じプラン、契約なし、価格の未設定、解約の予定では変えない', async () => {
  const same = fake(item('price_pro_old'))
  await assertRejects(() => changePlan(same.api, live, 'pro', prices), ClientVisibleError)
  await assertRejects(() => changePlan(same.api, { subscription_id: 'sub_1', subscription_status: 'canceled' }, 'web', prices), ClientVisibleError)
  await assertRejects(() => changePlan(same.api, live, 'web', { ...prices, web: [] }), Error)
  const ending = fake({ ...item('price_web'), cancel_at_period_end: true })
  await assertRejects(() => changePlan(ending.api, live, 'pro', prices), ClientVisibleError)
  assertEquals([same.updates.length, ending.updates.length], [0, 0])
})
