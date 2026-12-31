import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { isTrialReady } from './trial-ready.ts'

const setup = (stores: unknown[], accounts: unknown[] = [], fail = '') =>
  createFakeSupabase((q) =>
    q.table === fail ? { data: null, error: new Error(fail) } : { data: q.table === 'stores' ? stores : accounts, error: null }
  )

Deno.test('Web: 予約ページを公開した店があれば始める', async () => {
  assertEquals(await isTrialReady(setup([{ id: 's1', web_enabled: false }]).client, 'u1', 'web'), false)
  const db = setup([{ id: 's1', web_enabled: false }, { id: 's2', web_enabled: true }])
  assertEquals(await isTrialReady(db.client, 'u1', 'web'), true)
  assertEquals(db.filterValue(db.find('stores', 'select')[0], 'owner_id'), 'u1')
  assertEquals(db.find('line_accounts', 'select').length, 0)
})

Deno.test('Pro: LINEにつないだ店があれば始める。公開だけでは始めない', async () => {
  const open = [{ id: 's1', web_enabled: true }]
  assertEquals(await isTrialReady(setup(open).client, 'u1', 'pro'), false)
  const db = setup(open, [{ store_id: 's1' }])
  assertEquals(await isTrialReady(db.client, 'u1', 'pro'), true)
  const query = db.find('line_accounts', 'select')[0]
  assertEquals(db.filterValue(query, 'store_id'), ['s1'])
  assertEquals(query.filters.filter((f) => f.column === 'line_user_id').map((f) => [f.op, f.value]), [['not', 'is'], ['neq', '']])
  assertEquals(await isTrialReady(setup([]).client, 'u1', 'pro'), false)
})

Deno.test('照会に失敗したら、始めずに知らせる', async () => {
  for (const fail of ['stores', 'line_accounts']) {
    await assertRejects(() => isTrialReady(setup([{ id: 's1', web_enabled: false }], [], fail).client, 'u1', 'pro'))
  }
})
