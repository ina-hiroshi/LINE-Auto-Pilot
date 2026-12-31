import { assertEquals } from 'jsr:@std/assert@^1.0.0'
import type { SupabaseClient } from '@supabase/supabase-js'
import { aiReplyPaused } from './ai-reply-limit.ts'

Deno.test('枠を取れたときだけAIを呼び、上限と障害では呼ばない', async () => {
  const calls: unknown[] = []
  const run = (result: unknown) =>
    aiReplyPaused({
      rpc: (name: string, args: unknown) => {
        calls.push([name, args])
        return result instanceof Error ? Promise.reject(result) : Promise.resolve(result)
      },
    } as unknown as SupabaseClient, 's1', 'line')
  assertEquals(await run({ data: null, error: null }), false)
  assertEquals(calls, [['reserve_ai_reply', { p_store_id: 's1', p_channel: 'line' }]])
  assertEquals(await run({ data: '2026-12-31T00:00:00Z', error: null }), true)
  assertEquals(await run({ data: null, error: { message: 'x' } }), true)
  assertEquals(await run(new Error('down')), true)
})
