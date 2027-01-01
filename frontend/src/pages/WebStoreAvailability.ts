import { useEffect, useState } from 'react'
import { getJstDateStringWithOffset } from '../lib/jstDate'
import { request } from './WebStoreAuth'

export type Slot = { time: string; available: boolean }
type Input = { storeId: string; menuId: string; staffId: string; week: number; maxDays: number; reservationId: string; token: string; revision: number }

export function useSlots({ storeId, menuId, staffId, week, maxDays, reservationId, token, revision }: Input) {
  const key = JSON.stringify([storeId, menuId, staffId, week, maxDays, reservationId, token, revision])
  const [result, setResult] = useState<{ key: string; slots: Record<string, Slot[]>; error: string }>()
  const dates = Array.from({ length: Math.min(7, maxDays + 1 - week * 7) }, (_, index) => getJstDateStringWithOffset(week * 7 + index))
  useEffect(() => {
    let cancelled = false
    let error = ''
    const entries: [string, Slot[]][] = []
    const promises = []
    for (let i = 0; i < 7; i++) {
      const dayOffset = week * 7 + i
      if (dayOffset > maxDays) break
      const date = getJstDateStringWithOffset(dayOffset)
      promises.push(request<{ slots: Slot[] }>(storeId, 'slots', {
        date, menu_id: menuId || null, staff_id: staffId || null,
        ...(reservationId ? { reservation_id: reservationId, token } : {}),
      }).then(res => {
        if (!cancelled) entries.push([date, res.slots])
      }).catch(cause => {
        if (!cancelled) error = cause.message || '空き時間を読み込めませんでした。'
      }))
    }
    void Promise.all(promises).then(() => {
      if (!cancelled) {
        setResult({ key, slots: Object.fromEntries(entries), error })
      }
    })
    return () => { cancelled = true }
  }, [storeId, menuId, staffId, week, maxDays, reservationId, token, key])
  return result?.key === key ? { dates, slots: result.slots, error: result.error, loading: false }
    : { dates, slots: {} as Record<string, Slot[]>, error: '', loading: true }
}


