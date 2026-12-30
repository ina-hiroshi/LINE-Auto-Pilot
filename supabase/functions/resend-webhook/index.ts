import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { verifyWebhook } from './verify.ts'

async function markBounced(db: SupabaseClient, mailId: string) {
  const { error } = await db.from('web_booking_guests').update({ mail_state: 'bounced' }).eq('mail_id', mailId)
  if (error) throw new Error('Mail state update failed')
}

export function createHandler(db: SupabaseClient) {
  return async (req: Request) => {
    const secret = Deno.env.get('RESEND_WEBHOOK_SECRET')
    if (!secret) return new Response(null, { status: 503 })
    const body = await req.text()
    if (req.method !== 'POST' || !await verifyWebhook(secret, req.headers, body, Date.now())) {
      return new Response(null, { status: 401 })
    }
    try {
      const event = JSON.parse(body)
      if (['email.bounced', 'email.failed'].includes(event.type) && typeof event.data?.email_id === 'string') {
        await markBounced(db, event.data.email_id)
      }
      return new Response(null, { status: 200 })
    } catch {
      return new Response(null, { status: 500 })
    }
  }
}

if (import.meta.main) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  Deno.serve(createHandler(db))
}
