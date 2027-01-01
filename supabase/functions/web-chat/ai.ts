import type { SupabaseClient } from '@supabase/supabase-js'
import { requirePaidAiPlan } from '../_shared/ai-generation-policy.ts'
import { aiReplyPaused } from '../_shared/ai-reply-limit.ts'
import { hasWebFeatures } from '../_shared/plan-utils.ts'
import { generateAIResponse } from '../_shared/ai-reply.ts'
import { getClientIp } from '../_shared/client-ip.ts'
import { checkAiRateLimit, simpleHash } from '../_shared/rate-limiter.ts'
import { ClientVisibleError } from '../_shared/error-utils.ts'
import { screenReply } from './screen.ts'
import { RetryLater, waitSeconds } from './wait.ts'

export type Answer = { reply: string; unanswered: boolean; paused?: true }
const fallback: Answer = { reply: 'この質問には自動で答えられませんでした。', unanswered: true }
const booking: Answer = { reply: '空き時間の確認や予約の手続きは、予約ページからお願いします。', unanswered: false }
const bookingTerms = /予約|空き|空いて|空席|日程|日時|確定|受付完了|承りました|取り置き|押さえ|確保|book|reserv|confirm/i

export async function aiReply(db: SupabaseClient, storeId: string, message: string, req: Request): Promise<Answer> {
  if (bookingTerms.test(message)) return booking
  try {
    const ip = getClientIp(req)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip))
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
    const identity = 'web-ip:' + hash
    const limit = await checkAiRateLimit(db, storeId, identity, message, undefined, true)
    if (!limit.allowed) {
      if (limit.reason === 'store_hourly_limit') {
        throw new ClientVisibleError('しばらく待ってからお試しください。', 429)
      } else {
        throw new RetryLater(await waitSeconds(db, storeId, identity, Date.now()))
      }
    }
    const { data: reserved, error: limitError } = await db.rpc('reserve_ec_site_chat', {
      p_store_id: storeId,
      p_session_user: 'web:chat:' + hash,
      p_ip_user: identity,
      p_message_hash: simpleHash(message),
    })
    if (limitError || reserved !== true) throw new ClientVisibleError('しばらく待ってからお試しください。', 429)
    const { data: settings, error } = await db.from('ai_settings')
      .select('is_enabled,tone,persona_prompt').eq('store_id', storeId).maybeSingle()
    const key = Deno.env.get('GEMINI_API_KEY')
    if (error || !settings?.is_enabled || !key) return fallback
    await requirePaidAiPlan(db, storeId, hasWebFeatures)
    if (await aiReplyPaused(db, storeId, 'web')) return { ...fallback, paused: true }
    const reply = await generateAIResponse(
      key,
      message,
      {
        ...settings,
        persona_prompt: (settings.persona_prompt ?? '') + '\nWebチャットです。予約や空き状況を断定しないでください。',
      },
      storeId,
      db,
      true,
    )
    const screened = screenReply(reply)
    if (screened === 'booking') return booking
    if (screened === 'unanswered') return fallback
    return { reply, unanswered: false }
  } catch (error) {
    if (error instanceof ClientVisibleError && error.statusCode === 429) throw error
    return fallback
  }
}
