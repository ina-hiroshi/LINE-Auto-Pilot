import type { SupabaseClientType } from '../../_shared/types.ts'
import { ClientVisibleError, toErrorMessage } from '../../_shared/error-utils.ts'
import type { CorsHeaders } from './types.ts'
import {
  parseBusinessHours,
  toJstDate,
  formatTimeInJst,
  getJstDayOfWeek,
  resolveStaffEffectiveHours,
  loadModifyExcludeContext,
  type ModifyExcludeContext,
  isValidUUID,
  isValidDate,
  getStoreSettings,
  getWorkingStaffForTimeSlot,
  type BusinessHourSlot,
  type StaffInfo,
} from './utils.ts'
import { deleteGoogleEvent, getGoogleCalendarClient } from './google-calendar.ts'
import { isSlotOpen, loadBlocks } from './occupancy.ts'

/** デプロイ確認用。ソース更新時に ISO 文字列を更新する */
export const SLOTS_API_VERSION = '2026-05-21T15:00:00Z'

export type BookingParams = {
  verifiedUserId?: string | null
  isManualRegistration?: boolean
  store_id?: string
  line_user_id?: string
  date?: string
  staff_id?: string
  menu_id?: string
  /** 予約変更時: この予約は重複判定から除外する */
  reservation_id?: string
}

async function purgeOwnHoldsInModifyMode(
  supabaseClient: SupabaseClientType,
  store_id: string,
  line_user_id: string
): Promise<number> {
  const { data: ownHolds } = await supabaseClient
    .from('temporary_holds')
    .select('id, google_event_id')
    .eq('store_id', store_id)
    .eq('line_user_id', line_user_id)

  if (!ownHolds || ownHolds.length === 0) return 0

  const googleClient = await getGoogleCalendarClient(supabaseClient, store_id)
  for (const hold of ownHolds) {
    if (hold.google_event_id && googleClient) {
      try {
        await deleteGoogleEvent(googleClient, hold.google_event_id)
        console.log(`[Booking] Modify mode: deleted own hold Google event ${hold.google_event_id}`)
      } catch (e) {
        console.error('Failed to delete own hold Google event:', e)
      }
    }
  }

  await supabaseClient
    .from('temporary_holds')
    .delete()
    .eq('store_id', store_id)
    .eq('line_user_id', line_user_id)

  console.log(`[Booking] Modify mode: purged ${ownHolds.length} own temporary_holds`)
  return ownHolds.length
}

export async function handleGetAvailableSlots(
  supabaseClient: SupabaseClientType,
  params: BookingParams,
  corsHeaders: CorsHeaders
): Promise<Response> {
  const { store_id, date, menu_id, reservation_id } = params
  let line_user_id = params.verifiedUserId ?? undefined
  let { staff_id } = params

  if (!store_id || !date) throw new ClientVisibleError('store_id and date are required')
  if (!isValidUUID(store_id)) throw new ClientVisibleError('Invalid store_id format')
  if (!isValidDate(date)) throw new ClientVisibleError('Invalid date format (expected YYYY-MM-DD)')
  if (staff_id && !isValidUUID(staff_id)) throw new ClientVisibleError('Invalid staff_id format')
  if (menu_id && !isValidUUID(menu_id)) throw new ClientVisibleError('Invalid menu_id format')
  if (reservation_id && !isValidUUID(reservation_id)) {
    throw new ClientVisibleError('Invalid reservation_id format')
  }

  let modifyExclude: ModifyExcludeContext | undefined
  const isModifyMode = Boolean(reservation_id)
  let purgedOwnHolds = 0

  if (reservation_id) {
    modifyExclude = await loadModifyExcludeContext(supabaseClient, store_id, reservation_id)
    if (!params.isManualRegistration && (!params.verifiedUserId || params.verifiedUserId !== modifyExclude.lineUserId)) {
      throw new ClientVisibleError('この予約を変更する権限がありません', 403)
    }
    if (params.isManualRegistration) line_user_id = modifyExclude.lineUserId
    if (modifyExclude.staffId) {
      staff_id = modifyExclude.staffId
    }
    if (line_user_id) {
      purgedOwnHolds = await purgeOwnHoldsInModifyMode(supabaseClient, store_id, line_user_id)
    }
    console.log(
      `[Booking] Modify mode: exclude reservation ${modifyExclude.reservationId} (staff=${staff_id}, google=${modifyExclude.googleEventId ?? 'none'}, purgedHolds=${purgedOwnHolds})`
    )
  }

  const excludeReservationId = modifyExclude?.reservationId
  const includeDebug = isModifyMode

  // Cleanup expired holds
  const { data: expiredHolds } = await supabaseClient
    .from('temporary_holds')
    .select('id, google_event_id, store_id')
    .lt('expires_at', new Date().toISOString())

  if (expiredHolds && expiredHolds.length > 0) {
    console.log(`[Booking] Found ${expiredHolds.length} expired holds to cleanup`)
    for (const hold of expiredHolds) {
      if (hold.google_event_id) {
        const gc = await getGoogleCalendarClient(supabaseClient, hold.store_id)
        if (gc) {
          try {
            await deleteGoogleEvent(gc, hold.google_event_id)
          } catch (e) {
            console.error('Failed to delete expired Google event:', e)
          }
        }
      }
    }
    await supabaseClient
      .from('temporary_holds')
      .delete()
      .lt('expires_at', new Date().toISOString())
  }

  const storeSettings = await getStoreSettings(supabaseClient, store_id)
  const slotInterval = storeSettings?.slot_interval_minutes ?? 60

  const { data: specialDate } = await supabaseClient
    .from('booking_special_dates')
    .select('is_closed, override_hours')
    .eq('store_id', store_id)
    .eq('date', date)
    .maybeSingle()

  if (specialDate?.is_closed) {
    if (includeDebug) {
      console.log('[Booking] get_available_slots debug:', JSON.stringify({
        received: { reservation_id, staff_id, line_user_id, date },
        closed: true,
      }))
    }
    return new Response(JSON.stringify({
      version: SLOTS_API_VERSION,
      slots: [],
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  let durationMinutes = slotInterval
  if (menu_id) {
    const { data: menu } = await supabaseClient
      .from('booking_menus')
      .select('duration_minutes, capacity_per_slot')
      .eq('id', menu_id)
      .maybeSingle()
    if (menu?.duration_minutes) durationMinutes = menu.duration_minutes
  }

  if (!durationMinutes || durationMinutes <= 0) {
    durationMinutes = slotInterval || 60
  }

  const dayStart = toJstDate(date, '00:00').toISOString()
  const nextDay = new Date(toJstDate(date, '00:00').getTime() + 24 * 60 * 60 * 1000)
  const dayEnd = nextDay.toISOString()

  const { data: staffList } = await supabaseClient
    .from('staff_members')
    .select('id, name')
    .eq('store_id', store_id)
    .eq('is_active', true)

  const staffInfoList: StaffInfo[] = staffList || []

  const blocks = await loadBlocks(supabaseClient, {
    store_id,
    from: new Date(dayStart),
    to: new Date(dayEnd),
    staff: staffInfoList,
    line_user_id,
    excludeReservationId,
  })
  let effectiveHours: BusinessHourSlot[] = []

  if (staff_id) {
    const dayOfWeek = getJstDayOfWeek(date)

    const { data: workPattern } = await supabaseClient
      .from('staff_work_patterns')
      .select('start_time, end_time, slots, is_active')
      .eq('staff_id', staff_id)
      .eq('day_of_week', dayOfWeek)
      .maybeSingle()

    const { data: specialSchedule } = await supabaseClient
      .from('staff_special_schedules')
      .select('is_absent, override_start, override_end')
      .eq('staff_id', staff_id)
      .eq('date', date)
      .maybeSingle()

    effectiveHours = resolveStaffEffectiveHours(workPattern, specialSchedule)

    if (effectiveHours.length === 0) {
      if (includeDebug) {
        console.log('[Booking] get_available_slots debug:', JSON.stringify({
          received: { reservation_id, staff_id, line_user_id, date, menu_duration: durationMinutes },
          modifyExclude,
          noWorkingHours: true,
        }))
      }
      return new Response(JSON.stringify({
        version: SLOTS_API_VERSION,
        slots: [],
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
  } else {
    if (specialDate?.override_hours && Array.isArray(specialDate.override_hours) && specialDate.override_hours.length > 0) {
      effectiveHours = specialDate.override_hours
    } else if (storeSettings?.business_hours) {
      effectiveHours = parseBusinessHours(storeSettings.business_hours, date)
    } else {
      effectiveHours = [{ start: '10:00', end: '20:00' }]
    }
  }

  const slots: { time: string; available: boolean }[] = []
  const staffMode = !!staff_id || (staffInfoList.length > 0 && storeSettings.booking_enable_staff === true)

  for (const hourRange of effectiveHours) {
    const rangeStart = toJstDate(date, hourRange.start)
    const rangeEnd = toJstDate(date, hourRange.end)

    for (let cursor = new Date(rangeStart); cursor < rangeEnd; cursor = new Date(cursor.getTime() + slotInterval * 60000)) {
      const slotEnd = new Date(cursor.getTime() + durationMinutes * 60000)
      if (slotEnd > rangeEnd) {
        continue
      }

      const working = staffMode ? await getWorkingStaffForTimeSlot(supabaseClient, store_id, date, cursor, slotEnd) : []
      const available = isSlotOpen(cursor, slotEnd, blocks, { capacity: storeSettings.capacity_per_slot ?? 10, staffMode, working, staffId: staff_id })
      slots.push({ time: formatTimeInJst(cursor), available })
    }
  }

  return new Response(JSON.stringify({ version: SLOTS_API_VERSION, slots }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
