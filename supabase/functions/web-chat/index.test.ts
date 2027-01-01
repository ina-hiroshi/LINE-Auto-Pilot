import { assertEquals } from 'jsr:@std/assert@^1.0.0'
import { createFakeSupabase, type FakeQuery } from '../booking/handlers/testSupabase.ts'
import { saveQuestion, type Store, storeContact } from './contact.ts'
import { createHandler } from './index.ts'

const store = '11111111-1111-4111-8111-111111111111'
const row: Store = {
  id: store,
  name: '店舗',
  phone_number: '03-0000-0000',
  web_phone_enabled: true,
}

function setup() {
  const state = {
    store: row as Store | null,
    bot: '@abc1234' as string | null,
    botError: false,
    asked: '',
    saveError: false,
    ai: false,
    plan: 'pro',
    resumeAt: null as string | null,
  }
  const rpc: Record<string, unknown>[] = []
  const db = createFakeSupabase((q: FakeQuery) => {
    if (q.table === 'stores') return { data: state.store, error: null }
    if (q.table === 'line_accounts') {
      return state.botError ? { data: null, error: { message: 'x' } } : { data: state.bot && { bot_id: state.bot }, error: null }
    }
    if (q.table === 'ai_settings') {
      return {
        data: state.ai ? { is_enabled: true, tone: 'polite' } : null,
        error: null,
      }
    }
    if (q.table === 'ai_rate_limits') {
      return {
        data: q.cardinality === 'many' ? (state.asked ? [{ id: 1 }] : []) : { created_at: state.asked },
        error: null,
      }
    }
  })
  db.client.rpc = (name: string, args: Record<string, unknown>) => {
    rpc.push({ name, ...args })
    if (name === 'save_web_question' && state.saveError) {
      return Promise.resolve({ data: null, error: { message: 'x' } })
    }
    return Promise.resolve({
      data: name === 'effective_plan' ? state.plan : name === 'reserve_ai_reply' ? state.resumeAt : true,
      error: null,
    })
  }
  const handler = createHandler(db.client)
  const post = async (body: Record<string, unknown>) => {
    const res = await handler(
      new Request('https://example.test', {
        method: 'POST',
        body: JSON.stringify({ store_id: store, action: 'ai', ...body }),
        headers: { 'cf-connecting-ip': '192.0.2.1' },
      }),
    )
    return { status: res.status, body: await res.json() }
  }
  const saved = () => rpc.filter((call) => call.name === 'save_web_question')
  return { state, rpc, db, post, saved }
}

Deno.test('連絡先: LINEを使う店は、質問を入れたLINEのトークだけを案内する', async () => {
  const { db } = setup()
  assertEquals(await storeContact(db.client, row, '駐車場は？ & #'), {
    line_url: 'https://line.me/R/oaMessage/%40abc1234/?' +
      encodeURIComponent('駐車場は？ & #'),
    phone: null,
  })
  assertEquals(
    db.filterValue(db.find('line_accounts', 'select')[0], 'store_id'),
    store,
  )
})

Deno.test('連絡先: LINEがない店は、公開を選んだ電話番号だけを案内する', async () => {
  const { db, state } = setup()
  state.bot = null
  assertEquals(await storeContact(db.client, row, 'x'), {
    line_url: null,
    phone: '03-0000-0000',
  })
  assertEquals(
    await storeContact(db.client, { ...row, web_phone_enabled: false }, 'x'),
    { line_url: null, phone: null },
  )
  assertEquals(
    await storeContact(db.client, { ...row, phone_number: ' ' }, 'x'),
    { line_url: null, phone: null },
  )
  state.botError = true
  assertEquals(await storeContact(db.client, row, 'x'), {
    line_url: null,
    phone: '03-0000-0000',
  })
})

Deno.test('保存: 質問だけを残し、失敗しても止めない', async () => {
  const { db, state, saved } = setup()
  await saveQuestion(db.client, store, '駐車場は？')
  assertEquals(saved(), [{
    name: 'save_web_question',
    p_store_id: store,
    p_question: '駐車場は？',
  }])
  state.saveError = true
  await saveQuestion(db.client, store, '駐車場は？')
})

Deno.test('応答: 答えられない質問は店に残し、連絡先を返す', async () => {
  const { post, state, saved } = setup()
  const result = await post({ message: ' 駐車場はありますか ' })
  assertEquals(result.status, 200)
  assertEquals(result.body, {
    reply: 'この質問には自動で答えられませんでした。',
    unanswered: true,
    contact: {
      line_url: 'https://line.me/R/oaMessage/%40abc1234/?' +
        encodeURIComponent('駐車場はありますか'),
      phone: null,
    },
  })
  assertEquals(saved().length, 1)
  state.saveError = true
  assertEquals((await post({ message: '駐車場' })).status, 200)
})

Deno.test('応答: 答えられた質問は店に残さず、連絡先も返さない', async () => {
  const { post, saved } = setup()
  const booking = await post({ message: '予約を確定してください' })
  assertEquals([booking.body.unanswered, 'contact' in booking.body], [
    false,
    false,
  ])
  assertEquals(saved().length, 0)
})

Deno.test('応答: 使えない要求と非公開の店を断る', async () => {
  const { post, state, db } = setup()
  assertEquals((await post({ message: 'a'.repeat(501) })).status, 400)
  for (const action of ['send', 'history', 'inbox', 'reply']) {
    assertEquals((await post({ action, message: 'x' })).status, 400)
  }
  state.store = null
  assertEquals((await post({ message: 'x' })).status, 404)
  assertEquals(
    db.filterValue(db.find('stores', 'select')[0], 'web_enabled'),
    true,
  )
})

Deno.test('制限: AIを使わない店でも、続けた質問は待たせて保存しない', async () => {
  const { post, state, saved } = setup()
  for (const ai of [true, false]) {
    state.ai = ai
    state.asked = new Date().toISOString()
    const limited = await post({ message: '年払いはありますか' })
    assertEquals([limited.status, limited.body.retry_after], [429, 10])
  }
  assertEquals(saved().length, 0)
})

Deno.test('上限: 止まっている間は連絡先を案内し、質問は店に残さない', async () => {
  const { post, state, saved, rpc } = setup()
  Deno.env.set('GEMINI_API_KEY', 'test')
  try {
    state.ai = true
    state.plan = 'web'
    state.resumeAt = '2026-12-31T10:00:00Z'
    const result = await post({ message: '駐車場は？' })
    assertEquals([result.status, result.body.unanswered, 'paused' in result.body], [200, true, false])
    assertEquals(result.body.contact.line_url.startsWith('https://line.me/'), true)
    assertEquals(saved().length, 0)
    assertEquals(rpc.filter((call) => call.name === 'reserve_ai_reply').map((call) => call.p_channel), ['web'])
    assertEquals(rpc.some((call) => call.name === 'reserve_ai_generation'), false)
    state.plan = 'free'
    rpc.length = 0
    assertEquals((await post({ message: '年払いは？' })).body.unanswered, true)
    assertEquals(rpc.some((call) => call.name === 'reserve_ai_reply'), false)
  } finally {
    Deno.env.delete('GEMINI_API_KEY')
  }
})
