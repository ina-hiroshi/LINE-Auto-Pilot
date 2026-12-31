import type { SupabaseClient } from '@supabase/supabase-js'
import { getCorsHeaders } from '../_shared/cors.ts'
import { ClientVisibleError, clientVisibleErrorResponse, safeErrorResponse } from '../_shared/error-utils.ts'
import { changePlan, hasLiveSubscription, type PlanPrices, startTrialIfReady } from '../_shared/plan-change.ts'
import type { Stripe } from '../_shared/stripe-client.ts'

type Subscriptions = Pick<Stripe['subscriptions'], 'retrieve' | 'update'>

/** 契約中のプランの変更（change）と、予約ページを公開したあとの無料期間の開始（published）を受け付ける。 */
export function createHandler(db: SupabaseClient, subscriptions: Subscriptions, prices: PlanPrices) {
  return async (req: Request) => {
    const cors = getCorsHeaders(req.headers.get('Origin'))
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
    try {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
      const { data: { user } } = token ? await db.auth.getUser(token) : { data: { user: null } }
      if (!user) return json({ error: 'ログインが必要です' }, 401)
      const body = await req.json().catch(() => null)
      const { data: profile, error } = await db.from('profiles')
        .select('subscription_id,subscription_status').eq('id', user.id).single()
      if (error) throw error
      if (body?.action === 'published') {
        if (!hasLiveSubscription(profile)) return json({ started: false })
        const current = await subscriptions.retrieve(profile.subscription_id)
        const next = await startTrialIfReady(subscriptions, db, user.id, current, prices.web, Math.floor(Date.now() / 1000))
        return json({ started: next !== current })
      }
      if (body?.action === 'change' && (body.plan === 'web' || body.plan === 'pro')) {
        await changePlan(subscriptions, profile, body.plan, prices)
        return json({ plan: body.plan })
      }
      return json({ error: 'リクエストが正しくありません' }, 400)
    } catch (error) {
      if (error instanceof ClientVisibleError) return clientVisibleErrorResponse(error, cors)
      return safeErrorResponse(error, cors, 500, 'プランを変更できませんでした。もう一度お試しください。')
    }
  }
}
