import type { SupabaseClient } from '@supabase/supabase-js'
import { ClientVisibleError } from '../_shared/error-utils.ts'
import { DEFAULT_RATE_CONFIG } from '../_shared/rate-limiter.ts'

/** 少し待てば送れるときの断り。画面は seconds だけ待って、同じ質問を送り直す。 */
export class RetryLater extends ClientVisibleError {
  constructor(readonly seconds: number) {
    super('しばらく待ってからお試しください。', 429)
  }
}

/** 前の質問から数えて、次に送れるまでの秒数 */
export async function waitSeconds(db: SupabaseClient, storeId: string, identity: string, now: number): Promise<number> {
  const { data, error } = await db.from('ai_rate_limits').select('created_at')
    .eq('store_id', storeId)
    .eq('line_user_id', identity)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error('Rate limit lookup failed')
  if (!data) return 1
  const elapsed = (now - Date.parse(data.created_at)) / 1000
  const remaining = Math.ceil(DEFAULT_RATE_CONFIG.userCooldownSeconds - elapsed)
  return remaining < 1 ? 1 : remaining
}
