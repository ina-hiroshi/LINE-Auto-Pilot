import { issueLinkMessage } from './link.ts'
import type { SupabaseClientType } from '../../_shared/types.ts'
import { ClientVisibleError, toErrorMessage } from '../../_shared/error-utils.ts'
import type { CorsHeaders } from './types.ts'
import {
  isValidUUID,
  isValidDate,
  isValidTime,
  isPastDate,
  isWithinMaxBookingDays,
  isOverlapping,
  isExcludedGoogleEventForModify,
  loadModifyExcludeContext,
  type ModifyExcludeContext,
  getStoreSettings,
  getWorkingStaffForTimeSlot,
  extractStaffFromGoogleEvent,
  analyzeGoogleEventsForStaff,
  type StaffInfo,
} from './utils.ts'
import {
  getGoogleCalendarClient,
  listGoogleEvents,
  createGoogleEvent,
  deleteGoogleEvent,
} from './google-calendar.ts'

type GoogleClientType = { accessToken: string; calendarId: string } | null

async function fetchFirstLineAccountId(
  supabaseClient: SupabaseClientType,
  store_id: string,
): Promise<string | null> {
  const { data, error } = await supabaseClient
    .from('line_accounts')
    .select('id')
    .eq('store_id', store_id)
    .order('id', { ascending: false })
    .limit(1)
  if (error) throw new ClientVisibleError(toErrorMessage(error))
  return data?.[0]?.id ?? null
}

function getJstDateString(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Tokyo' })
}

export async function resolveQuotedAmount(
  supabaseClient: SupabaseClientType,
  menu_id: string | null,
  quoted_amount: number | null | undefined,
  isManualRegistration: boolean,
): Promise<number | null> {
  if (menu_id) {
    const { data: menu } = await supabaseClient
      .from('booking_menus')
      .select('price')
      .eq('id', menu_id)
      .maybeSingle()
    if (isManualRegistration && typeof quoted_amount === 'number' && Number.isFinite(quoted_amount) && quoted_amount >= 0) {
      return Math.round(quoted_amount)
    }
    if (menu?.price != null && menu.price >= 0) {
      return menu.price
    }
    return null
  }
  if (isManualRegistration) {
    if (typeof quoted_amount !== 'number' || quoted_amount < 0 || !Number.isFinite(quoted_amount)) {
      throw new ClientVisibleError('メニュー未選択の場合は見込み金額（税込）の入力が必要です')
    }
    return Math.round(quoted_amount)
  }
  return null
}

type CreateReservationWithCapacityCheckParams = {
  supabaseClient: SupabaseClientType
  store_id: string
  line_user_id: string
  date: string
  time: string
  staff_id: string | null
  menu_id: string | null
  memo: string
  display_name?: string
  profile_picture_url?: string
  real_name?: string
  furigana?: string
  isManualRegistration: boolean
  isWebGuest?: boolean
  quoted_amount?: number | null
  excludeReservationId?: string
  preloadedGoogleClient?: GoogleClientType
}

async function createReservationWithCapacityCheck(params: CreateReservationWithCapacityCheckParams): Promise<string> {
  const {
    supabaseClient,
    store_id,
    line_user_id,
    date,
    time,
    staff_id,
    menu_id,
    memo,
    display_name,
    profile_picture_url,
    real_name,
    furigana,
    isManualRegistration,
    quoted_amount: requestQuotedAmount,
    excludeReservationId,
    preloadedGoogleClient,
  } = params

  const quoted_amount = await resolveQuotedAmount(
    supabaseClient,
    menu_id,
    requestQuotedAmount,
    isManualRegistration,
  )

  const lineAccountId = params.isWebGuest ? null : await fetchFirstLineAccountId(supabaseClient, store_id)
  if (!lineAccountId && !isManualRegistration && !params.isWebGuest) {
    throw new ClientVisibleError('この店舗に LINE アカウントが登録されていません')
  }

  const { error: custError } = await supabaseClient
    .from('customers')
    .upsert({
      store_id,
      line_user_id,
      display_name,
      profile_picture_url,
      real_name,
      furigana,
    }, { onConflict: 'store_id, line_user_id' })

  if (custError) throw new ClientVisibleError(toErrorMessage(custError))

  const startDateTime = new Date(`${date}T${time}:00+09:00`)
  const storeSettings = await getStoreSettings(supabaseClient, store_id)
  let durationMinutes = storeSettings?.slot_interval_minutes ?? 60

  if (menu_id) {
    const { data: menu } = await supabaseClient
      .from('booking_menus')
      .select('duration_minutes')
      .eq('id', menu_id)
      .maybeSingle()
    if (menu?.duration_minutes) durationMinutes = menu.duration_minutes
  }
  if (!durationMinutes || durationMinutes <= 0) durationMinutes = storeSettings?.slot_interval_minutes ?? 60

  const endDateTime = new Date(startDateTime.getTime() + durationMinutes * 60 * 1000)

  const googleClient = preloadedGoogleClient !== undefined
    ? preloadedGoogleClient
    : await getGoogleCalendarClient(supabaseClient, store_id)

  let modifyExclude: ModifyExcludeContext | undefined
  if (excludeReservationId) {
    modifyExclude = await loadModifyExcludeContext(supabaseClient, store_id, excludeReservationId)
  }

  if (staff_id) {
    const capacityLimit = 1

    let overlapQuery = supabaseClient
      .from('reservations')
      .select('id')
      .eq('store_id', store_id)
      .eq('staff_id', staff_id)
      .neq('status', 'cancelled')
      .neq('status', 'temporary')
      .lt('start_time', endDateTime.toISOString())
      .gt('end_time', startDateTime.toISOString())

    if (excludeReservationId) {
      overlapQuery = overlapQuery.neq('id', excludeReservationId)
    }

    const { data: overlapReservations, error: overlapError } = await overlapQuery
    if (overlapError) throw new ClientVisibleError(toErrorMessage(overlapError))

    const { data: conflictingHolds } = await supabaseClient
      .from('temporary_holds')
      .select('id, line_user_id')
      .eq('store_id', store_id)
      .eq('staff_id', staff_id)
      .gt('expires_at', new Date().toISOString())
      .lt('start_time', endDateTime.toISOString())
      .gt('end_time', startDateTime.toISOString())

    const otherUsersHold = (conflictingHolds || []).filter((h: { line_user_id?: string }) => h.line_user_id !== line_user_id)

    let googleConflictCount = 0
    if (googleClient) {
      const { data: staffInfo } = await supabaseClient
        .from('staff_members')
        .select('id, name')
        .eq('id', staff_id)
        .maybeSingle()

      if (staffInfo) {
        const googleEvents = await listGoogleEvents(googleClient, startDateTime.toISOString(), endDateTime.toISOString())
        const staffGoogleEvents = googleEvents.filter((e: { id?: string; start?: { dateTime?: string }; end?: { dateTime?: string }; summary?: string; description?: string }) => {
          if (!e.start?.dateTime || !e.end?.dateTime) return false
          if (isExcludedGoogleEventForModify(e, line_user_id, modifyExclude)) return false
          const eventStart = new Date(e.start.dateTime)
          const eventEnd = new Date(e.end.dateTime)
          if (!isOverlapping(startDateTime, endDateTime, eventStart, eventEnd)) return false

          const foundStaff = extractStaffFromGoogleEvent(e, [staffInfo])
          return foundStaff !== null
        })
        googleConflictCount = staffGoogleEvents.length
      }
    }

    if ((overlapReservations?.length ?? 0) + otherUsersHold.length + googleConflictCount >= capacityLimit) {
      throw new ClientVisibleError('この時間帯の予約枠が埋まっています')
    }
  } else {
    const { data: activeStaffMembers } = await supabaseClient
      .from('staff_members')
      .select('id')
      .eq('store_id', store_id)
      .eq('is_active', true)
      .limit(1)

    const hasNoStaffRegistered = !activeStaffMembers || activeStaffMembers.length === 0
    const useStoreCapacityUnassigned =
      hasNoStaffRegistered || storeSettings.booking_enable_staff !== true

    if (useStoreCapacityUnassigned) {
      // スタッフ未登録、またはスタッフ指名OFF: create_reservation_atomic と同じ店舗枠 (capacity_per_slot)
      const capacityLimit = storeSettings?.capacity_per_slot ?? 10

      let overlapQuery = supabaseClient
        .from('reservations')
        .select('id')
        .eq('store_id', store_id)
        .is('staff_id', null)
        .neq('status', 'cancelled')
        .neq('status', 'temporary')
        .lt('start_time', endDateTime.toISOString())
        .gt('end_time', startDateTime.toISOString())

      if (excludeReservationId) {
        overlapQuery = overlapQuery.neq('id', excludeReservationId)
      }

      const { data: overlapReservations, error: overlapError } = await overlapQuery
      if (overlapError) throw new ClientVisibleError(toErrorMessage(overlapError))

      const { data: conflictingHolds } = await supabaseClient
        .from('temporary_holds')
        .select('id, line_user_id')
        .eq('store_id', store_id)
        .is('staff_id', null)
        .gt('expires_at', new Date().toISOString())
        .lt('start_time', endDateTime.toISOString())
        .gt('end_time', startDateTime.toISOString())

      const otherUsersHold = (conflictingHolds || []).filter((h: { line_user_id?: string }) => h.line_user_id !== line_user_id)

      if ((overlapReservations?.length ?? 0) + otherUsersHold.length >= capacityLimit) {
        throw new ClientVisibleError('この時間帯の予約枠が埋まっています')
      }
    } else {
      const workingStaff = await getWorkingStaffForTimeSlot(
        supabaseClient,
        store_id,
        date,
        startDateTime,
        endDateTime
      )

      if (workingStaff.length === 0) {
        throw new ClientVisibleError('この時間帯に対応可能なスタッフがいません')
      }

      let overlapQuery = supabaseClient
        .from('reservations')
        .select('staff_id')
        .eq('store_id', store_id)
        .neq('status', 'cancelled')
        .neq('status', 'temporary')
        .lt('start_time', endDateTime.toISOString())
        .gt('end_time', startDateTime.toISOString())

      if (excludeReservationId) {
        overlapQuery = overlapQuery.neq('id', excludeReservationId)
      }

      const { data: overlapReservations, error: overlapError } = await overlapQuery
      if (overlapError) throw new ClientVisibleError(toErrorMessage(overlapError))

      const internalBookedStaffIds = (overlapReservations || [])
        .map((r: { staff_id?: string }) => r.staff_id)
        .filter(Boolean) as string[]

      const { data: conflictingHolds } = await supabaseClient
        .from('temporary_holds')
        .select('staff_id, line_user_id')
        .eq('store_id', store_id)
        .gt('expires_at', new Date().toISOString())
        .lt('start_time', endDateTime.toISOString())
        .gt('end_time', startDateTime.toISOString())

      const holdBookedStaffIds = (conflictingHolds || [])
        .filter((h: { line_user_id?: string }) => h.line_user_id !== line_user_id)
        .map((h: { staff_id?: string }) => h.staff_id)
        .filter(Boolean) as string[]

      const { data: staffList } = await supabaseClient
        .from('staff_members')
        .select('id, name')
        .eq('store_id', store_id)
        .eq('is_active', true)

      let googleBookedStaffIds: string[] = []
      let unknownEventCount = 0

      if (googleClient && staffList) {
        const googleEvents = (await listGoogleEvents(googleClient, startDateTime.toISOString(), endDateTime.toISOString()))
          .filter((e: { id?: string; start?: { dateTime?: string }; end?: { dateTime?: string }; summary?: string; description?: string }) => {
            return !isExcludedGoogleEventForModify(e, line_user_id, modifyExclude)
          })

        const { identifiedStaffIds, unknownEventCount: unknown } = analyzeGoogleEventsForStaff(
          googleEvents,
          staffList as StaffInfo[],
          startDateTime,
          endDateTime
        )
        googleBookedStaffIds = identifiedStaffIds
        unknownEventCount = unknown
      }

      const bookedStaffSet = new Set([...internalBookedStaffIds, ...holdBookedStaffIds, ...googleBookedStaffIds])
      const availableStaffCount = workingStaff.length - bookedStaffSet.size - unknownEventCount

      if (availableStaffCount <= 0) {
        throw new ClientVisibleError('この時間帯の予約枠が埋まっています')
      }
    }
  }

  const { data: userHolds } = await supabaseClient
    .from('temporary_holds')
    .select('google_event_id')
    .eq('store_id', store_id)
    .eq('line_user_id', line_user_id)

  if (googleClient && userHolds && userHolds.length > 0) {
    for (const hold of userHolds) {
      if (hold.google_event_id) {
        try {
          await deleteGoogleEvent(googleClient, hold.google_event_id)
          console.log(`[Booking] Deleted temporary Google event: ${hold.google_event_id}`)
        } catch (e) {
          console.error(`[Booking] Failed to delete temporary Google event ${hold.google_event_id}:`, e)
        }
      }
    }
  }

  await supabaseClient
    .from('temporary_holds')
    .delete()
    .eq('store_id', store_id)
    .eq('line_user_id', line_user_id)

  const { data: reservationId, error: rpcError } = await supabaseClient.rpc('create_reservation_atomic', {
    p_store_id: store_id,
    p_line_account_id: lineAccountId,
    p_line_user_id: line_user_id,
    p_start_time: startDateTime.toISOString(),
    p_end_time: endDateTime.toISOString(),
    p_staff_id: staff_id || null,
    p_menu_id: menu_id || null,
    p_memo: memo || '',
    p_registration_type: params.isWebGuest ? 'web' : isManualRegistration ? 'manual' : 'line',
    p_quoted_amount: quoted_amount,
    p_exclude_reservation_id: excludeReservationId || null,
  })

  if (rpcError) {
    throw new ClientVisibleError(rpcError.message || '予約の作成に失敗しました')
  }

  if (!reservationId) {
    throw new ClientVisibleError('予約の作成に失敗しました')
  }

  return reservationId
}

async function createGoogleCalendarEventForReservation(
  supabaseClient: SupabaseClientType,
  reservationId: string,
  store_id: string,
  startDateTime: Date,
  endDateTime: Date,
  staff_id: string | null,
  menu_id: string | null,
  real_name: string | undefined,
  display_name: string | undefined,
  line_user_id: string,
  memo: string,
  preloadedGoogleClient?: GoogleClientType
): Promise<void> {
  const googleClient = preloadedGoogleClient !== undefined
    ? preloadedGoogleClient
    : await getGoogleCalendarClient(supabaseClient, store_id)
  if (!googleClient) return

  try {
    let staffName = '指定なし'
    if (staff_id) {
      const { data: staff } = await supabaseClient
        .from('staff_members')
        .select('name')
        .eq('id', staff_id)
        .maybeSingle()
      if (staff) staffName = staff.name
    }

    let menuName = '指定なし'
    let menuPrice = ''
    if (menu_id) {
      const { data: menu } = await supabaseClient
        .from('booking_menus')
        .select('name, price')
        .eq('id', menu_id)
        .maybeSingle()
      if (menu) {
        menuName = menu.name
        if (menu.price) menuPrice = `(¥${menu.price.toLocaleString()})`
      }
    }

    const summary = `予約: ${real_name || display_name || 'LINE User'} 様`
    const description = `
■予約詳細
------------------
予約ID: ${reservationId}
Reservation ID: ${reservationId}
【お名前】 ${real_name || display_name || 'ゲスト'} 様
【担当】 ${staffName}
【メニュー】 ${menuName} ${menuPrice}
【メモ】
${memo || 'なし'}
------------------
${line_user_id.startsWith('MANUAL_WEB_') ? 'Web予約' : 'LINE ID: ' + line_user_id}
`.trim()

    const eventId = await createGoogleEvent(googleClient, {
      summary,
      description,
      start: { dateTime: startDateTime.toISOString() },
      end: { dateTime: endDateTime.toISOString() }
    })

    if (eventId) {
      await supabaseClient
        .from('reservations')
        .update({ google_event_id: eventId })
        .eq('id', reservationId)
    }
  } catch (gError) {
    console.error('Failed to create Google Calendar event:', gError)
  }
}

export type CreateReservationParams = {
  store_id?: string
  line_user_id?: string
  date?: string
  time?: string
  staff_id?: string
  menu_id?: string
  memo?: string
  quoted_amount?: number
  display_name?: string
  profile_picture_url?: string
  real_name?: string
  furigana?: string
  isManualRegistration: boolean
  isWebGuest?: boolean
}

export async function handleCreateReservation(
  supabaseClient: SupabaseClientType,
  params: CreateReservationParams,
  corsHeaders: CorsHeaders
): Promise<Response> {
  const {
    store_id,
    line_user_id,
    date,
    time,
    staff_id,
    menu_id,
    memo,
    quoted_amount,
    display_name,
    profile_picture_url,
    real_name,
    furigana,
    isManualRegistration,
  } = params

  if (!store_id || !date || !time) throw new ClientVisibleError('store_id, date, and time are required')
  if (!isValidUUID(store_id)) throw new ClientVisibleError('Invalid store_id format')
  if (!isValidDate(date)) throw new ClientVisibleError('Invalid date format (expected YYYY-MM-DD)')
  if (!isValidTime(time)) throw new ClientVisibleError('Invalid time format (expected HH:MM)')
  if (staff_id && !isValidUUID(staff_id)) throw new ClientVisibleError('Invalid staff_id format')
  if (menu_id && !isValidUUID(menu_id)) throw new ClientVisibleError('Invalid menu_id format')

  const storeSettings = await getStoreSettings(supabaseClient, store_id)
  if (isPastDate(date, time)) throw new ClientVisibleError('過去の日付は予約できません')
  const maxDays = storeSettings?.max_booking_days ?? 60
  if (!isWithinMaxBookingDays(date, maxDays)) {
    throw new ClientVisibleError(`予約可能日は${maxDays}日後までです`)
  }

  const startDateTime = new Date(`${date}T${time}:00+09:00`)
  let durationMinutes = storeSettings?.slot_interval_minutes ?? 60
  if (menu_id) {
    const { data: menu } = await supabaseClient
      .from('booking_menus')
      .select('duration_minutes')
      .eq('id', menu_id)
      .maybeSingle()
    if (menu?.duration_minutes) durationMinutes = menu.duration_minutes
  }
  if (!durationMinutes || durationMinutes <= 0) durationMinutes = storeSettings?.slot_interval_minutes ?? 60
  const endDateTime = new Date(startDateTime.getTime() + durationMinutes * 60 * 1000)

  const googleClient = await getGoogleCalendarClient(supabaseClient, store_id)

  const reservationId = await createReservationWithCapacityCheck({
    supabaseClient,
    store_id,
    line_user_id: line_user_id!,
    date,
    time,
    staff_id: staff_id || null,
    menu_id: menu_id || null,
    memo: memo || '',
    display_name,
    profile_picture_url,
    real_name,
    furigana,
    isManualRegistration,
    isWebGuest: params.isWebGuest,
    quoted_amount,
    preloadedGoogleClient: googleClient,
  })

  await supabaseClient
    .from('reservations')
    .delete()
    .eq('store_id', store_id)
    .eq('line_user_id', line_user_id)
    .eq('status', 'temporary')

  await createGoogleCalendarEventForReservation(
    supabaseClient,
    reservationId,
    store_id,
    startDateTime,
    endDateTime,
    staff_id || null,
    menu_id || null,
    real_name,
    display_name,
    line_user_id!,
    memo || '',
    googleClient,
  )

  const link_message = params.isWebGuest ? null : await issueLinkMessage(supabaseClient, {
    store_id,
    line_user_id,
    reservation_id: reservationId,
    kind: 'created',
    isManualRegistration,
  })

  return new Response(JSON.stringify({ success: true, reservation_id: reservationId, link_message }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

export type CompletePaymentParams = {
  reservation_id?: string
  store_id?: string
  paid_amount?: number
  staff_id?: string | null
  menu_id?: string | null
  isManualRegistration: boolean
}

export async function handleCompletePayment(
  supabaseClient: SupabaseClientType,
  params: CompletePaymentParams,
  corsHeaders: CorsHeaders
): Promise<Response> {
  const { reservation_id, store_id, paid_amount, staff_id, menu_id, isManualRegistration } = params

  if (!isManualRegistration) {
    throw new ClientVisibleError('この操作は店舗管理者のみ実行できます', 403)
  }
  if (!reservation_id || !store_id) {
    throw new ClientVisibleError('reservation_id and store_id are required')
  }
  if (!isValidUUID(reservation_id) || !isValidUUID(store_id)) {
    throw new ClientVisibleError('Invalid id format')
  }
  if (typeof paid_amount !== 'number' || !Number.isFinite(paid_amount) || paid_amount < 0) {
    throw new ClientVisibleError('決済金額（税込）を正しく入力してください')
  }
  if (staff_id && !isValidUUID(staff_id)) throw new ClientVisibleError('Invalid staff_id format')
  if (menu_id && !isValidUUID(menu_id)) throw new ClientVisibleError('Invalid menu_id format')

  const { data: reservation, error: fetchError } = await supabaseClient
    .from('reservations')
    .select('id, status, start_time, store_id')
    .eq('id', reservation_id)
    .eq('store_id', store_id)
    .single()

  if (fetchError || !reservation) {
    throw new ClientVisibleError('予約が見つかりません')
  }
  if (reservation.status !== 'confirmed') {
    throw new ClientVisibleError('未決済の予約のみ決済できます')
  }

  const reservationDateJst = getJstDateString(new Date(reservation.start_time))
  const todayJst = getJstDateString(new Date())
  if (reservationDateJst > todayJst) {
    throw new ClientVisibleError('予約日以降に決済できます')
  }

  const updatePayload: Record<string, unknown> = {
    status: 'paid',
    paid_amount: Math.round(paid_amount),
    paid_at: new Date().toISOString(),
  }
  if (staff_id) updatePayload.staff_id = staff_id
  if (menu_id) updatePayload.menu_id = menu_id

  const { error: updateError } = await supabaseClient
    .from('reservations')
    .update(updatePayload)
    .eq('id', reservation_id)
    .eq('store_id', store_id)
    .eq('status', 'confirmed')

  if (updateError) throw new ClientVisibleError(toErrorMessage(updateError))

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

export type CancelReservationParams = {
  reservation_id?: string
  store_id?: string
  line_user_id?: string
  isManualRegistration: boolean
  isWebGuest?: boolean
}

export async function handleCancelReservation(
  supabaseClient: SupabaseClientType,
  params: CancelReservationParams,
  corsHeaders: CorsHeaders
): Promise<Response> {
  const { reservation_id, store_id, line_user_id, isManualRegistration } = params

  if (!reservation_id) throw new ClientVisibleError('Reservation ID is required')
  if (!isValidUUID(reservation_id)) throw new ClientVisibleError('Invalid reservation_id format')
  if (store_id && !isValidUUID(store_id)) throw new ClientVisibleError('Invalid store_id format')
  console.log(`[Booking] Cancelling reservation: ${reservation_id}`)

  const { data: reservation, error: fetchError } = await supabaseClient
    .from('reservations')
    .select('google_event_id, store_id, line_user_id')
    .eq('id', reservation_id)
    .single()

  if (fetchError) throw new ClientVisibleError(toErrorMessage(fetchError))

  // isManualRegistration が保証するのは「リクエストの store_id の持ち主である」ことだけで、
  // その予約が本当にその店舗のものかは別途確かめる必要がある。
  // 突き合わせないと、自店舗の store_id を送りつつ他店舗の予約IDを指定するだけで
  // 他店舗の予約を取り消せてしまう。
  if (isManualRegistration) {
    if (!store_id || reservation.store_id !== store_id) {
      throw new ClientVisibleError('この予約は操作できません', 403)
    }
  } else if (reservation.line_user_id !== line_user_id) {
    throw new ClientVisibleError('自分の予約のみキャンセルできます', 403)
  }

  const cancellation = supabaseClient
    .from('reservations')
    .update({ status: 'cancelled' })
    .eq('id', reservation_id)
    .eq('store_id', reservation.store_id)
  if (params.isWebGuest) {
    cancellation.eq('line_user_id', line_user_id).eq('registration_type', 'web')
      .eq('status', 'confirmed').gt('start_time', new Date().toISOString())
  }
  const { data: cancelled, error } = params.isWebGuest ? await cancellation.select('id').maybeSingle() : await cancellation
  if (params.isWebGuest && !cancelled) throw new ClientVisibleError('予約を取り消せませんでした', 409)
  if (error) throw new ClientVisibleError(toErrorMessage(error))

  if (reservation?.google_event_id) {
    const googleClient = await getGoogleCalendarClient(supabaseClient, reservation.store_id)
    if (googleClient) {
      try {
        await deleteGoogleEvent(googleClient, reservation.google_event_id)
      } catch (gError) {
        console.error('Failed to delete Google Calendar event:', gError)
      }
    }
  }

  const link_message = params.isWebGuest ? null : await issueLinkMessage(supabaseClient, {
    store_id: reservation.store_id,
    line_user_id: reservation.line_user_id,
    reservation_id,
    kind: 'cancelled',
    isManualRegistration,
  })

  return new Response(JSON.stringify({ success: true, link_message }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

export type UpdateReservationParams = {
  reservation_id?: string
  store_id?: string
  line_user_id?: string
  date?: string
  time?: string
  staff_id?: string
  menu_id?: string
  memo?: string
  display_name?: string
  profile_picture_url?: string
  real_name?: string
  furigana?: string
  isManualRegistration: boolean
  isWebGuest?: boolean
}

export async function handleUpdateReservation(
  supabaseClient: SupabaseClientType,
  params: UpdateReservationParams,
  corsHeaders: CorsHeaders
): Promise<Response> {
  const {
    reservation_id,
    store_id,
    line_user_id,
    date,
    time,
    staff_id,
    menu_id,
    memo,
    display_name,
    profile_picture_url,
    real_name,
    furigana,
    isManualRegistration,
  } = params

  if (!reservation_id) throw new ClientVisibleError('reservation_id is required')
  if (!store_id || !date || !time) throw new ClientVisibleError('store_id, date, and time are required')
  if (!isValidUUID(reservation_id)) throw new ClientVisibleError('Invalid reservation_id format')
  if (!isValidUUID(store_id)) throw new ClientVisibleError('Invalid store_id format')
  if (!isValidDate(date)) throw new ClientVisibleError('Invalid date format (expected YYYY-MM-DD)')
  if (!isValidTime(time)) throw new ClientVisibleError('Invalid time format (expected HH:MM)')
  if (staff_id && !isValidUUID(staff_id)) throw new ClientVisibleError('Invalid staff_id format')
  if (menu_id && !isValidUUID(menu_id)) throw new ClientVisibleError('Invalid menu_id format')

  const { data: oldReservation, error: fetchError } = await supabaseClient
    .from('reservations')
    .select('google_event_id, store_id, line_user_id, quoted_amount')
    .eq('id', reservation_id)
    .single()

  if (fetchError) throw new ClientVisibleError(toErrorMessage(fetchError))

  // キャンセルと同様、店舗管理者操作でも予約側の store_id と突き合わせる。
  // ここを見ないと、他店舗の予約を「自店舗へ移動」する形で消せてしまう。
  if (isManualRegistration) {
    if (oldReservation.store_id !== store_id) {
      throw new ClientVisibleError('この予約は操作できません', 403)
    }
  } else if (oldReservation.line_user_id !== line_user_id) {
    throw new ClientVisibleError('自分の予約のみ変更できます', 403)
  }

  const storeSettings = await getStoreSettings(supabaseClient, store_id)
  if (isPastDate(date, time)) throw new ClientVisibleError('過去の日付は予約できません')
  const maxDays = storeSettings?.max_booking_days ?? 60
  if (!isWithinMaxBookingDays(date, maxDays)) {
    throw new ClientVisibleError(`予約可能日は${maxDays}日後までです`)
  }

  const startDateTime = new Date(`${date}T${time}:00+09:00`)
  let durationMinutes = storeSettings?.slot_interval_minutes ?? 60
  if (menu_id) {
    const { data: menu } = await supabaseClient
      .from('booking_menus')
      .select('duration_minutes')
      .eq('id', menu_id)
      .maybeSingle()
    if (menu?.duration_minutes) durationMinutes = menu.duration_minutes
  }
  if (!durationMinutes || durationMinutes <= 0) durationMinutes = storeSettings?.slot_interval_minutes ?? 60
  const endDateTime = new Date(startDateTime.getTime() + durationMinutes * 60 * 1000)

  const googleClient = await getGoogleCalendarClient(supabaseClient, store_id)

  // 新予約を先に作成（旧予約は excludeReservationId で容量チェックから除外）
  // 失敗した場合でも旧予約は残るため、予約消失を防ぐ
  // メニュー未選択の予約は、元の見込み金額を引き継ぐ。引き継がないと、店舗側の
  // 予約変更が「見込み金額の入力が必要です」で必ず失敗する（変更画面に金額欄がない）。
  // メニューを選んだ場合は、そのメニューの価格を使う。
  const carriedQuotedAmount =
    !menu_id && typeof oldReservation.quoted_amount === 'number'
      ? oldReservation.quoted_amount
      : undefined
  const resolvedQuoted = await resolveQuotedAmount(
    supabaseClient,
    menu_id || null,
    carriedQuotedAmount,
    isManualRegistration && carriedQuotedAmount !== undefined,
  )

  const newReservationId = await createReservationWithCapacityCheck({
    supabaseClient,
    store_id,
    line_user_id: line_user_id!,
    date,
    time,
    staff_id: staff_id || null,
    menu_id: menu_id || null,
    memo: memo || '',
    display_name,
    profile_picture_url,
    real_name,
    furigana,
    isManualRegistration,
    isWebGuest: params.isWebGuest,
    quoted_amount: resolvedQuoted,
    excludeReservationId: reservation_id,
    preloadedGoogleClient: googleClient,
  })

  // Web予約では新旧の切り替えを予約作成のトランザクション内で行う。
  if (!params.isWebGuest) {
    const { error: cancelError } = await supabaseClient
      .from('reservations')
      .update({ status: 'cancelled' })
      .eq('id', reservation_id)
      .eq('store_id', store_id)

    if (cancelError) {
      console.error('Failed to cancel old reservation after new one created:', cancelError)
    }
  }

  if (oldReservation?.google_event_id && googleClient) {
    try {
      await deleteGoogleEvent(googleClient, oldReservation.google_event_id)
    } catch (gError) {
      console.error('Failed to delete old Google Calendar event:', gError)
    }
  }

  await supabaseClient
    .from('reservations')
    .delete()
    .eq('store_id', store_id)
    .eq('line_user_id', line_user_id)
    .eq('status', 'temporary')

  await createGoogleCalendarEventForReservation(
    supabaseClient,
    newReservationId,
    store_id,
    startDateTime,
    endDateTime,
    staff_id || null,
    menu_id || null,
    real_name,
    display_name,
    line_user_id!,
    memo || '',
    googleClient,
  )

  const link_message = params.isWebGuest ? null : await issueLinkMessage(supabaseClient, {
    store_id,
    line_user_id,
    reservation_id: newReservationId,
    kind: 'updated',
    isManualRegistration,
  })

  return new Response(JSON.stringify({ success: true, reservation_id: newReservationId, link_message }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
