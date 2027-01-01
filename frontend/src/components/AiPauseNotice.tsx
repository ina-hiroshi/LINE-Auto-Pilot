import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Pause = { channel: 'web' | 'line'; resume_at: string }

/** 利用が集中してAIの回答が止まっている間だけ、再開の目安を店に知らせる。回数は出さない。 */
export default function AiPauseNotice({ storeId }: { storeId: string }) {
const [pauses, setPauses] = useState<Pause[]>([])

  useEffect(() => {
    let active = true
    void supabase.rpc('my_ai_pauses', { p_store_id: storeId }).then(({ data, error }) => {
      if (active) {
        if (!error) {
          setPauses((data ?? []) as Pause[])
        }
      } else {
        active = false
      }
    })
    return () => { active = false }
  }, [storeId])

  if (pauses.length === 0) return null

  return (
    <div role="status" className="space-y-1 text-sm text-amber-900">
      {pauses.map((pause) => (
        <p key={pause.channel}>
          {pause.channel === 'web'
            ? `利用が集中したため、WebチャットのAIの回答を一時的に止めています。${(() => {
                const at = new Date(pause.resume_at)
                return `${at.getMonth() + 1}/${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
              })()}ごろに自動で再開します。`
            : `利用が集中したため、LINEのAIの返信を一時的に止めています。${(() => {
                const at = new Date(pause.resume_at)
                return `${at.getMonth() + 1}/${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`
              })()}ごろに自動で再開します。`}
        </p>
      ))}
    </div>
  )
}
