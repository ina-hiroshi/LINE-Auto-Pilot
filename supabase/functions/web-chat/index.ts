import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getClientIp } from '../_shared/client-ip.ts'
import { getCorsHeaders } from '../_shared/cors.ts'
import { ClientVisibleError } from '../_shared/error-utils.ts'
import { findGuest, sign } from '../web-booking/guest.ts'
import { aiReply } from './ai.ts'
import { conversation, sendQuestion, type Store } from './customer.ts'
import { chatMessage } from './message.ts'
import { RetryLater } from './wait.ts'
import { done, inbox, reply, resend, thread } from './owner.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const messageActions = ['ai', 'send', 'reply']
const ownerActions = ['inbox', 'thread', 'reply', 'resend', 'done']

async function customerRequest(
  db: SupabaseClient,
  store: Store,
  action: string,
  body: Record<string, unknown>,
  message: string,
  req: Request,
) {
  if (action === 'ai') {
    const answer = await aiReply(db, store.id, message, req)
    return { ...answer, sig: await sign('ai', store.id, message, answer.reply) }
  }
  if (action === 'send') {
    return await sendQuestion(db, store, body, message, getClientIp(req))
  }
  const guest = await findGuest(db, store.id, body.token)
  if (!guest) {
    throw new ClientVisibleError('もう一度質問を送ってください', 401)
  }
  return await conversation(db, store.id, guest)
}

async function ownerRequest(
  db: SupabaseClient,
  store: Store,
  action: string,
  body: Record<string, unknown>,
  message: string,
  req: Request,
) {
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  const { data, error } = token ? await db.auth.getUser(token) : { data: null, error: null }
  if (error || !data?.user || data.user.id !== store.owner_id) throw new ClientVisibleError('この店舗の管理者ではありません', 403)
  if (action === 'inbox') return await inbox(db, store.id)
  const threadId = body.thread_id
  if (typeof threadId !== 'string' || !uuid.test(threadId)) throw new ClientVisibleError('相談を選び直してください')
  if (action === 'thread') return await thread(db, store.id, threadId)
  if (action === 'reply') return await reply(db, store, threadId, message)
  if (action === 'resend') return await resend(db, store, threadId)
  return await done(db, store.id, threadId)
}

export function createHandler(db: SupabaseClient) {
  return async (req: Request) => {
    const headers = {
      ...getCorsHeaders(req.headers.get('origin')),
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    }
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (req.method !== 'POST') return json({ error: 'invalid_request' }, 405)
    const body = await req.json().catch(() => null)
    const action = body?.action
    if (
      typeof body?.store_id !== 'string' || !uuid.test(body.store_id) ||
      ![...ownerActions, 'ai', 'send', 'history'].includes(action)
    ) {
      return json({ error: 'invalid_request' }, 400)
    }
    const message = chatMessage(body.message)
    if (messageActions.includes(action) && !message) return json({ error: 'invalid_message' }, 400)
    try {
      const { data, error } = await db.from('stores').select('id,name,owner_id,web_enabled').eq('id', body.store_id).maybeSingle()
      if (error) throw new Error('Store lookup failed')
      if (!data?.web_enabled) return json({ error: 'unavailable' }, 404)
      const handle = ownerActions.includes(action) ? ownerRequest : customerRequest
      return json(await handle(db, data, action, body, message ?? '', req))
    } catch (error) {
      if (error instanceof RetryLater) return json({ error: error.message, retry_after: error.seconds }, 429)
      if (error instanceof ClientVisibleError) return json({ error: error.message }, error.statusCode)
      console.error('web-chat failed:', error instanceof Error ? error.message : 'unknown')
      return json({ error: 'unavailable' }, 503)
    }
  }
}

if (import.meta.main) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  Deno.serve(createHandler(db))
}
