import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

/** Webページを公開しているかと、「要対応」の相談の件数。サイドバーの項目とバッジに使う。 */
export function useWebInboxCount(storeId: string | null): { enabled: boolean; count: number } {
  const [state, setState] = useState({ enabled: false, count: 0 })
  useEffect(() => {
    if (!storeId) return
    let cancelled = false
    const refresh = async () => {
      const { data } = await supabase.from('stores').select('web_enabled').eq('id', storeId).maybeSingle()
      if (cancelled) return
      if (data?.web_enabled !== true) {
        setState({ enabled: false, count: 0 })
        return
      }
      const { count, error } = await supabase.from('web_chat_threads').select('id', { count: 'exact', head: true }).eq(
        'store_id',
        storeId,
      ).eq('needs_reply', true)
      if (cancelled) return
      if (error) console.error('Error counting web inquiries:', error)
      setState({ enabled: true, count: count ?? 0 })
    }
    void refresh()
    window.addEventListener('web-store-updated', refresh)
    const channel = supabase.channel('web-inbox-count-' + storeId).on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'web_chat_threads',
      filter: 'store_id=eq.' + storeId,
    }, () => void refresh()).subscribe()
    return () => {
      cancelled = true
      window.removeEventListener('web-store-updated', refresh)
      supabase.removeChannel(channel)
    }
  }, [storeId])
  return storeId ? state : { enabled: false, count: 0 }
}
