import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase, type FakeQuery } from '../booking/handlers/testSupabase.ts'
import { waitSeconds } from './wait.ts'

const now = Date.parse('2026-12-29T01:00:10.000Z')
async function wait(created_at: string | null, error: unknown = null) {
  const seen: FakeQuery[] = []
  const db = createFakeSupabase((query: FakeQuery) => {
    seen.push(query)
    return { data: created_at ? { created_at } : null, error }
  })
  const seconds = await waitSeconds(db.client, 'store', 'web-ip:x', now)
  assertEquals(seen[0].table, 'ai_rate_limits')
  return seconds
}

Deno.test('前の質問から10秒になるまでの残りを、切り上げて返す', async () => {
  assertEquals(await wait('2026-12-29T01:00:07.500Z'), 8)
  assertEquals(await wait('2026-12-29T01:00:10.000Z'), 10)
})
Deno.test('残りがないときや記録がないときも、1秒は待つ', async () => {
  assertEquals(await wait('2026-12-29T00:59:00.000Z'), 1)
  assertEquals(await wait(null), 1)
})
Deno.test('読み取りに失敗したら例外にする', async () => {
  await assertRejects(() => wait(null, { message: 'x' }))
})
