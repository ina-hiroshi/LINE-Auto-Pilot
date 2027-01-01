import type { GoogleCalendarEvent, SupabaseClientType } from '../_shared/types.ts'
import { notifyWebGuest } from '../web-booking/notice.ts'

/** Googleカレンダーで予定を動かした・消したことを、その予定に結び付いた受付中の予約に反映する。ほかの予定は何もしない。 */
export async function applyCalendarEvent(db: SupabaseClientType, storeIds: string[], event: GoogleCalendarEvent): Promise<void> {
  if (!event.id) return
  const { data: row, error } = await db.from('reservations').select('id,store_id,line_user_id,start_time,end_time')
    .eq('google_event_id', event.id).in('store_id', storeIds).eq('status', 'confirmed').maybeSingle()
  if (error) throw error
  if (!row) return
  const guest = { store_id: row.store_id, line_user_id: row.line_user_id }

  // 同じ通知が重なっても1回だけ知らせるよう、実際に書き換えた行があるときだけ送る。
  if (event.status === 'cancelled') {
    // 来店後に古い予定を整理しても、予約の記録は残す。
    if (Date.parse(row.start_time) <= Date.now()) return
    const { data: cancelled, error: cancelError } = await db.from('reservations').update({ status: 'cancelled' })
      .eq('id', row.id).eq('status', 'confirmed').select('id').maybeSingle()
    if (cancelError) throw cancelError
    if (cancelled) await notifyWebGuest(db, { ...guest, kind: 'cancelled', start: row.start_time })
    return
  }

  if (!event.start?.dateTime || !event.end?.dateTime) return
  const start = new Date(event.start.dateTime)
  const end = new Date(event.end.dateTime)
  const startMoved = start.getTime() !== Date.parse(row.start_time)
  if (!startMoved && end.getTime() === Date.parse(row.end_time)) return
  const { data: moved, error: moveError } = await db.from('reservations')
    .update({ start_time: start.toISOString(), end_time: end.toISOString(), reservation_datetime: start.toISOString() })
    .eq('id', row.id).eq('status', 'confirmed').eq('start_time', row.start_time).select('id').maybeSingle()
  if (moveError) throw moveError
  if (moved && startMoved) await notifyWebGuest(db, { ...guest, kind: 'updated', start })
}
