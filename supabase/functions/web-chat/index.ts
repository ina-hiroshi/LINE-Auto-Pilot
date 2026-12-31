import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getCorsHeaders } from '../_shared/cors.ts'
import { ClientVisibleError } from '../_shared/error-utils.ts'
import { aiReply } from './ai.ts'
import { saveQuestion, storeContact } from './contact.ts'
import { chatMessage } from './message.ts'
import { RetryLater } from './wait.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function createHandler(db: SupabaseClient) {
  return async (req: Request) => {
    const headers = {
      ...getCorsHeaders(req.headers.get('origin')),
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    }
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers })
    }
    if (req.method !== 'POST') return json({ error: 'invalid_request' }, 405)
    const body = await req.json().catch(() => null)
    if (
      typeof body?.store_id !== 'string' || !uuid.test(body.store_id) ||
      body.action !== 'ai'
    ) {
      return json({ error: 'invalid_request' }, 400)
    }
    const message = chatMessage(body.message)
    if (!message) return json({ error: 'invalid_message' }, 400)
    try {
      const { data: store, error } = await db.from('stores').select(
        'id,name,phone_number,web_phone_enabled',
      )
        .eq('id', body.store_id).eq('web_enabled', true).maybeSingle()
      if (error) throw new Error('Store lookup failed')
      if (!store) return json({ error: 'unavailable' }, 404)
      const { paused, ...answer } = await aiReply(db, store.id, message, req)
      if (!answer.unanswered) return json(answer)
      if (!paused) await saveQuestion(db, store.id, message)
      return json({
        ...answer,
        contact: await storeContact(db, store, message),
      })
    } catch (error) {
      if (error instanceof RetryLater) {
        return json({ error: error.message, retry_after: error.seconds }, 429)
      }
      if (error instanceof ClientVisibleError) {
        return json({ error: error.message }, error.statusCode)
      }
      console.error(
        'web-chat failed:',
        error instanceof Error ? error.message : 'unknown',
      )
      return json({ error: 'unavailable' }, 503)
    }
  }
}

if (import.meta.main) {
  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  )
  Deno.serve(createHandler(db))
}
