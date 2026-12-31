import type { SupabaseClientType } from '../_shared/types.ts'
import { issueToken, mailGuest, storeLink } from './guest.ts'

const PREFIX = 'MANUAL_WEB_'
export type NoticeKind = 'updated' | 'cancelled'
export const isWebGuestId = (id: unknown): id is string => typeof id === 'string' && id.startsWith(PREFIX)

/** 店がWeb予約を変更・取り消したことを、お客様にメールで知らせる。対象外なら null、送れなければ false。予約の処理は止めない。 */
export async function notifyWebGuest(
  db: SupabaseClientType,
  notice: { store_id: string; line_user_id: unknown; kind: NoticeKind; start: string | Date },
): Promise<boolean | null> {
  if (!isWebGuestId(notice.line_user_id) || new Date(notice.start).getTime() <= Date.now()) return null
  try {
    const { data: guest } = await db.from('web_booking_guests').select('id,email,name,key_version')
      .eq('id', notice.line_user_id.slice(PREFIX.length)).eq('store_id', notice.store_id).maybeSingle()
    const { data: store } = await db.from('stores').select('name,web_enabled,web_phone_enabled,phone_number')
      .eq('id', notice.store_id).maybeSingle()
    if (!guest || !store) return false
    const token = await issueToken(guest.id, guest.key_version)
    const { subject, text } = noticeText(notice.kind, notice.start, store, storeLink(notice.store_id, 'book', token))
    return await mailGuest(db, {
      id: guest.id, email: guest.email, name: guest.name, version: guest.key_version, mailState: null, userId: notice.line_user_id, token,
    }, subject, text)
  } catch (error) {
    console.error('Web guest notice failed:', error instanceof Error ? error.message : 'unknown')
    return false
  }
}

type NoticeStore = { name: string; web_enabled: boolean; web_phone_enabled: boolean; phone_number: string | null }

export function noticeText(kind: NoticeKind, start: string | Date, store: NoticeStore, link: string): { subject: string; text: string } {
  const when = new Date(start).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' })
  const subject = '【' + store.name + '】' + (kind === 'updated' ? '予約の日時や内容が変わりました' : '予約が取り消されました')
  const lines: string[] = [store.name, '']
  if (kind === 'updated') {
    lines.push('お店が予約を変更しました。', '変更後の日時：' + when)
  } else {
    lines.push('お店が次の予約を取り消しました。', when)
  }
  if (store.web_enabled) {
    lines.push('', kind === 'updated' ? '予約の確認・変更・取り消し' : '別の日時の予約はこちら', link)
  }
  if (store.web_phone_enabled && store.phone_number) {
    lines.push('', '心当たりがないときや、ご都合が悪いときは、お店にお電話ください：' + store.phone_number)
  }
  return { subject, text: lines.join('\n') }
}

type LinkedReservation = { line_user_id: string; start_time: string }

/** Googleカレンダーの予定に結び付いた、受付中のWeb予約。ほかの予約なら null */
export async function linkedWebReservation(db: SupabaseClientType, storeId: string, eventId: string): Promise<LinkedReservation | null> {
  const { data } = await db.from('reservations').select('line_user_id,start_time,status')
    .eq('store_id', storeId).eq('google_event_id', eventId).maybeSingle()
  return data && data.status === 'confirmed' && isWebGuestId(data.line_user_id) ? data : null
}
