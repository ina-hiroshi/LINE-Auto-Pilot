import type { SupabaseClient } from '@supabase/supabase-js'

/** AIを呼ぶ前に1回分を取る。上限で止まっているときと、確認できないときは true を返す。 */
export async function aiReplyPaused(db: SupabaseClient, storeId: string, channel: 'web' | 'line'): Promise<boolean> {
  try {
    const { data, error } = await db.rpc('reserve_ai_reply', { p_store_id: storeId, p_channel: channel })
    return Boolean(error) || data !== null
  } catch {
    return true
  }
}
