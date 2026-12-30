import { assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase } from '../booking/handlers/testSupabase.ts'
import { generateAIResponse } from '../_shared/ai-reply.ts'
Deno.test('共通AI応答: プレビューのタグ除去とエラー応答を維持し公開側は失敗を検出できる', async () => {
  const original = globalThis.fetch
  const fake = createFakeSupabase(() => ({ data: [], error: null }))
  try {
    globalThis.fetch = () => Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '回答 [MANUAL_REPLY_NEEDED]' }] } }] })))
    assertEquals(await generateAIResponse('test', 'hello', {}, 'store', fake.client), '回答')
    globalThis.fetch = () => Promise.resolve(new Response('{}', { status: 503 }))
    assertEquals(await generateAIResponse('test', 'hello', {}, 'store', fake.client), '申し訳ありません。現在AI応答を利用できません。')
    await assertRejects(() => generateAIResponse('test', 'hello', {}, 'store', fake.client, true))
  } finally { globalThis.fetch = original }
})

Deno.test('共通AI応答: Lunaのタグを除去し、503のときだけGeminiに切り替える', async () => {
  const originalFetch = globalThis.fetch
  const originalKey = Deno.env.get('OPENAI_API_KEY')
  const fake = createFakeSupabase(() => ({ data: [], error: null }))
  const calls: string[] = []
  try {
    Deno.env.set('OPENAI_API_KEY', 'test-luna-key')
    globalThis.fetch = (input) => {
      const url = new URL(input instanceof Request ? input.url : input)
      calls.push(url.hostname)
      if (url.hostname === 'api.openai.com') {
        if (calls.length > 1) return Promise.resolve(new Response(null, { status: 503 }))
        return Promise.resolve(Response.json({
          status: 'completed',
          output: [{
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: 'Lunaの回答 [MANUAL_REPLY_NEEDED]' }],
          }],
        }))
      }
      return Promise.resolve(Response.json({
        candidates: [{ content: { parts: [{ text: 'Geminiの回答' }] } }],
      }))
    }
    assertEquals(await generateAIResponse('test', 'hello', {}, 'store', fake.client), 'Lunaの回答')
    assertEquals(calls, ['api.openai.com'])
    assertEquals(await generateAIResponse('test', 'hello', {}, 'store', fake.client), 'Geminiの回答')
    assertEquals(calls, ['api.openai.com', 'api.openai.com', 'generativelanguage.googleapis.com'])
  } finally {
    globalThis.fetch = originalFetch
    if (originalKey === undefined) Deno.env.delete('OPENAI_API_KEY')
    else Deno.env.set('OPENAI_API_KEY', originalKey)
  }
})
