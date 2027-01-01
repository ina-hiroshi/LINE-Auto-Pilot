import type { SupabaseClient } from '@supabase/supabase-js'

/** 無料期間を数え始めてよいか。Pro はLINE連携、Web は予約ページの公開が済んだ店が1つでもあれば true。 */
export async function isTrialReady(db: SupabaseClient, ownerId: string, plan: 'web' | 'pro'): Promise<boolean> {
  const { data: stores, error } = await db.from('stores').select('id,web_enabled').eq('owner_id', ownerId)
  if (error) throw error
  if (!stores?.length) return false
  if (plan === 'web') return stores.some((store) => store.web_enabled === true)
  const storeIds = stores.map(store => store.id)
  const { data: accounts, error: accountsError } = await db.from('line_accounts').select('store_id').in('store_id', storeIds).not('line_user_id', 'is', null).neq('line_user_id', '').limit(1)
  if (accountsError) throw accountsError
  return accounts.length > 0
}
