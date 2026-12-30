import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

/** Webページを公開しているかと、AIが答えられなかった質問の件数。サイドバーの項目とバッジに使う。 */
export function useWebQuestionCount(storeId: string | null): { enabled: boolean; count: number } {
  const [state, setState] = useState({ enabled: false, count: 0 })
  useEffect(() => {
    if (!storeId) return
    let cancelled = false

    const refresh = async () => {
      const { data: store } = await supabase
        .from('stores')
        .select('web_enabled')
        .eq('id', storeId)
        .maybeSingle()
      if (cancelled) return
      if (!store?.web_enabled) {
        setState({ enabled: false, count: 0 })
        return
      }

      const { count, error } = await supabase
        .from('web_questions')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', storeId)
      if (cancelled) return
      if (error) {
        console.error('Error counting web questions:', error)
      }
      setState({ enabled: true, count: count ?? 0 })
    }

    void refresh()

    const handleUpdate = () => void refresh()
    window.addEventListener('web-store-updated', handleUpdate)

    const channel = supabase.channel('web-question-count-' + storeId)
    channel
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'web_questions',
          filter: 'store_id=eq.' + storeId,
        },
        () => void refresh(),
      )
      .subscribe()

    return () => {
      cancelled = true
      window.removeEventListener('web-store-updated', handleUpdate)
      supabase.removeChannel(channel)
    }
  }, [storeId])
  return storeId ? state : { enabled: false, count: 0 }
}
