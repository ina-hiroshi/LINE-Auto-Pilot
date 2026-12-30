import type { SupabaseClientType } from '../../_shared/types.ts'
import { ClientVisibleError } from '../../_shared/error-utils.ts'
import { extractStaffFromGoogleEvent, getWorkingStaffForTimeSlot, isOverlapping, type StaffInfo } from './utils.ts'
import { type CalendarEvent, readCalendarEvents } from './google-calendar.ts'

/** 時間を埋めているもの1件。external は、予約表にない Google カレンダーの予定（ホットペッパーなど） */
export type Block = { start: Date; end: Date; staffId: string | null; external: boolean }

export type ReservationRow = {
  id: string
  status: string
  line_user_id: string
  start_time: string
  end_time: string
  staff_id: string | null
  google_event_id: string | null
}
export type HoldRow = { line_user_id: string; start_time: string; end_time: string; staff_id: string | null }

/** 予約と仮押さえのうち、時間を埋めているもの */
export function internalBlocks(
  reservations: ReservationRow[],
  holds: HoldRow[],
  lineUserId: string | undefined,
  excludeReservationId?: string,
): Block[] {
  const internalBlocks = [
    ...reservations
      .filter((r) =>
        r.status !== 'cancelled' && r.id !== excludeReservationId && !(r.status === 'temporary' && r.line_user_id === lineUserId)
      )
      .map((r) => ({ start: new Date(r.start_time), end: new Date(r.end_time), staffId: r.staff_id, external: false })),
    ...holds
      .filter((h) => h.line_user_id !== lineUserId)
      .map((h) => ({ start: new Date(h.start_time), end: new Date(h.end_time), staffId: h.staff_id, external: false })),
  ]
  return internalBlocks
}

/** IToguchi が作った予定の説明から、予約IDを読む */
export function reservationIdOf(event: CalendarEvent): string | null {
  return event.description?.match(/(?:予約ID|Reservation ID): ([0-9a-f-]{36})/)?.[1] ?? null
}

/** Google カレンダーの予定のうち、予約表で数えていないもの */
export function externalBlocks(
  events: CalendarEvent[],
  linked: ReservationRow[],
  staff: StaffInfo[],
  excludeReservationId?: string,
): Block[] {
  const blocks: Block[] = []
  for (const event of events) {
    if (event.status === 'cancelled' || event.transparency === 'transparent') continue
    if (!event.start?.dateTime || !event.end?.dateTime) continue
    if (event.summary?.startsWith('【仮予約】')) continue

    const id = reservationIdOf(event)
    const row = linked.find((r) => r.id === id || (event.id && r.google_event_id === event.id))

    if (row) {
      if (row.id === excludeReservationId) continue
      if (row.status === 'cancelled') continue
      if (
        Date.parse(row.start_time) === Date.parse(event.start.dateTime) &&
        Date.parse(row.end_time) === Date.parse(event.end.dateTime)
      ) continue
      blocks.push({
        start: new Date(event.start.dateTime),
        end: new Date(event.end.dateTime),
        staffId: row.staff_id,
        external: true,
      })
    } else {
      const staffId = extractStaffFromGoogleEvent(event, staff)?.id ?? null
      blocks.push({
        start: new Date(event.start.dateTime),
        end: new Date(event.end.dateTime),
        staffId,
        external: true,
      })
    }
  }
  return blocks
}

export type SlotRule = {
  capacity: number
  /** スタッフごとに受け付ける店か。false なら店全体の同時受付数で数える */
  staffMode: boolean
  working: StaffInfo[]
  staffId?: string | null
}

/** この時間に、あと1件受け付けられるか。LINE・Web・店の手動登録のすべてがこの判定を使う。 */
export function isSlotOpen(start: Date, end: Date, blocks: Block[], rule: SlotRule): boolean {
  const hits = blocks.filter((block) => isOverlapping(start, end, block.start, block.end))
  if (!rule.staffMode) {
    const hasSameStaff = !!rule.staffId && hits.some((hit) => hit.staffId === rule.staffId)
    if (hasSameStaff) {
      return false
    }
    return hits.length < rule.capacity
  }
  const free = rule.working.filter((staff) => !hits.some((hit) => hit.staffId === staff.id))
  const unassigned = hits.filter((hit) => hit.staffId === null).length
  if (!rule.staffId) {
    return free.length > unassigned
  }
  if (hits.some((hit) => hit.staffId === rule.staffId)) {
    return false
  }
  if (hits.some((hit) => hit.external && hit.staffId === null)) {
    return false
  }
  const freeWithoutTarget = free.filter((staff) => staff.id !== rule.staffId)
  return freeWithoutTarget.length >= unassigned
}

export type BlockQuery = {
  store_id: string
  from: Date
  to: Date
  staff: StaffInfo[]
  line_user_id?: string
  excludeReservationId?: string
}

const reservationColumns = 'id,status,line_user_id,start_time,end_time,staff_id,google_event_id'

/** 予約表、仮押さえ、Google カレンダーを読み、時間を埋めているものを集める。読めないときは空きとみなさず例外にする。 */
export async function loadBlocks(db: SupabaseClientType, query: BlockQuery): Promise<Block[]> {
  const { store_id, from, to } = query
  const [reservations, holds, events] = await Promise.all([
    db.from('reservations').select(reservationColumns).eq('store_id', store_id).neq('status', 'cancelled')
      .lt('start_time', to.toISOString()).gt('end_time', from.toISOString()),
    db.from('temporary_holds').select('line_user_id,start_time,end_time,staff_id').eq('store_id', store_id)
      .gt('expires_at', new Date().toISOString()).lt('start_time', to.toISOString()).gt('end_time', from.toISOString()),
    readCalendarEvents(db, store_id, from, to),
  ])
  if (reservations.error || holds.error) throw new Error('Occupancy lookup failed')
  const linked = events.length ? await linkedReservations(db, store_id, events) : []
  return [
    ...internalBlocks(reservations.data ?? [], holds.data ?? [], query.line_user_id, query.excludeReservationId),
    ...externalBlocks(events, linked, query.staff, query.excludeReservationId),
  ]
}

/** 予定に対応する予約。取り消し済みや、別の時間に動いたものも含める */
async function linkedReservations(db: SupabaseClientType, store_id: string, events: CalendarEvent[]): Promise<ReservationRow[]> {
  const eventIds = events.map((e) => e.id).filter((id): id is string => !!id)
  const ids = events.map(reservationIdOf).filter((id): id is string => id !== null)
  const byEvent = await db.from('reservations').select(reservationColumns).eq('store_id', store_id).in(
    'google_event_id',
    eventIds,
  )
  const byId = await db.from('reservations').select(reservationColumns).eq('store_id', store_id).in('id', ids)
  if (byEvent.error || byId.error) {
    throw new Error('Linked reservation lookup failed')
  }
  return [...(byEvent.data ?? []), ...(byId.data ?? [])]
}

export type SlotCheck = {
  store_id: string
  date: string
  start: Date
  end: Date
  staff_id: string | null
  line_user_id: string
  excludeReservationId?: string
  settings: { capacity_per_slot?: number | null; booking_enable_staff?: boolean | null }
}

/** 予約の直前の確認。空いていなければ例外にし、DB側の最終確認に渡す内容を返す。 */
export async function requireOpenSlot(db: SupabaseClientType, check: SlotCheck) {
  const { store_id, start, end, staff_id, settings } = check
  const { data, error } = await db.from('staff_members').select('id,name').eq('store_id', store_id).eq('is_active', true)
  if (error) throw new Error('Staff lookup failed')
  const staff: StaffInfo[] = data ?? []
  if (staff_id && !staff.some((s) => s.id === staff_id)) {
    throw new ClientVisibleError('選んだ担当者は予約できません')
  }
  const staffMode = staff.length > 0 && settings.booking_enable_staff === true
  const working = staffMode ? await getWorkingStaffForTimeSlot(db, store_id, check.date, start, end) : []
  if (staffMode && !staff_id && working.length === 0) throw new ClientVisibleError('この時間帯に対応可能なスタッフがいません')
  const blocks = await loadBlocks(db, { ...check, from: start, to: end, staff })
  if (!isSlotOpen(start, end, blocks, { capacity: settings.capacity_per_slot ?? 10, staffMode, working, staffId: staff_id })) {
    throw new ClientVisibleError('この時間帯の予約枠が埋まっています')
  }
  return {
    staff_mode: staffMode,
    working: working.map((one) => one.id),
    external: blocks.filter((block) => block.external && isOverlapping(start, end, block.start, block.end)).map((block) =>
      block.staffId
    ),
  }
}
