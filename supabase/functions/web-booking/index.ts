import { createClient } from '@supabase/supabase-js'
import { getCorsHeaders } from '../_shared/cors.ts'
import { ClientVisibleError } from '../_shared/error-utils.ts'
import { getClientIp } from '../_shared/client-ip.ts'
import type { SupabaseClientType } from '../_shared/types.ts'
import { handleGetBookingResources } from '../booking/handlers/resources.ts'
import { handleGetAvailableSlots } from '../booking/handlers/slots.ts'
import { handleCancelReservation, handleCreateReservation, handleUpdateReservation } from '../booking/handlers/reservation.ts'
import { isValidDate, isValidUUID, isWithinMaxBookingDays } from '../booking/handlers/utils.ts'
import { allowMail, changeEmail, createGuest, findGuest, mailGuest, storeLink } from './guest.ts'
import { hasWebFeatures } from '../_shared/plan-utils.ts'
import { publicInfo } from './info.ts'
import { publicSlots } from './slots.ts'

const reservationColumns = 'id,start_time,end_time,menu_id,staff_id,status'
const badRequest = () => new ClientVisibleError('入力内容を確認してください')
const unavailable = () => new ClientVisibleError('この日時は予約できません。空き状況を確認してください', 409)

function optionalId(input: unknown, fallback?: string | null) {
  if (input === undefined) return fallback ?? undefined
  if (input === null || input === '') return undefined
  if (typeof input !== 'string' || !isValidUUID(input)) throw badRequest()
  return input
}

function includesResource(rows: unknown[], id: string) {
  return rows.some((row) => !!row && typeof row === 'object' && 'id' in row && row.id === id)
}

async function processRequest(db: SupabaseClientType, input: Record<string, unknown>, ip: string) {
  const { action, store_id, token } = input
  if (typeof store_id !== 'string' || !isValidUUID(store_id)) throw badRequest()
  const storeId = store_id.toLowerCase()
  const { data: store, error } = await db.from('stores')
    .select(
      'id,owner_id,name,liff_template_id,liff_theme_color,liff_logo_url,liff_logo_layout,booking_system_type,slot_interval_minutes,capacity_per_slot,max_booking_days,business_hours,booking_enable_party_size,booking_enable_staff,booking_enable_menu',
    )
    .eq('id', storeId).eq('web_enabled', true).maybeSingle()
  if (error) throw new Error('Store lookup failed')
  if (!store) throw new ClientVisibleError('この店舗は公開されていません', 404)

  const reservation_id = optionalId(input.reservation_id)
  const needsGuest = action !== 'info' && (action !== 'slots' || !!reservation_id) && (action !== 'create' || token !== undefined)
  const guest = needsGuest ? await findGuest(db, storeId, token) : null
  if (needsGuest && !guest) {
    throw new ClientVisibleError('予約の確認メールのリンクから開き直してください', 401)
  }
  if (action === 'fix_email') {
    const changed = await changeEmail(db, storeId, guest!, input.email, ip)
    const email_sent = await mailGuest(
      db,
      changed,
      'メールアドレスを変更しました',
      [
        store.name,
        '今後の連絡は、このメールアドレスにお届けします。',
        '',
        '予約の確認',
        storeLink(storeId, 'book', changed.token),
        '',
        '心当たりがない場合は、このメールを破棄してください。',
      ].join('\n'),
    )
    return { token: changed.token, email: changed.email, email_sent }
  }
  const reservations = () =>
    db.from('reservations').select(reservationColumns)
      .eq('store_id', storeId).eq('line_user_id', guest!.userId).eq('registration_type', 'web')
      .eq('status', 'confirmed').gt('start_time', new Date().toISOString())
  if (action === 'list') {
    const { data, error } = await reservations().order('start_time')
    if (error) throw new Error('Reservation lookup failed')
    return { reservations: data, email: guest!.email, name: guest!.name, mail_state: guest!.mailState }
  }
  const modifying = action === 'update' || action === 'cancel' || (action === 'slots' && !!reservation_id)
  if (modifying && !reservation_id) throw badRequest()
  let previous
  if (modifying) {
    const { data, error } = await reservations().eq('id', reservation_id!).maybeSingle()
    if (error) throw new Error('Reservation lookup failed')
    if (!data) throw new ClientVisibleError('予約が見つかりません', 404)
    previous = data
  }
  const identity = { store_id: storeId, line_user_id: guest?.userId, isManualRegistration: false, isWebGuest: true }
  if (action === 'cancel') {
    await handleCancelReservation(db, { ...identity, reservation_id }, {})
    const when = new Date(previous!.start_time).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
    const email_sent = await mailGuest(
      db,
      guest!,
      '予約を取り消しました',
      [store.name, when, '予約を取り消しました。'].join('\n'),
    )
    return { success: true, reservation_id, email_sent }
  }
  if (action !== 'info' && action !== 'slots' && action !== 'create' && action !== 'update') throw badRequest()
  const resources = await (await handleGetBookingResources(db, { store_id: storeId }, {})).json()
  const info = publicInfo(store, resources)
  if (action === 'info') {
    // プランを確かめられないときは、チャットだけを案内しない。予約は続けられる。
    const { data: plan } = await db.rpc('effective_plan', { p_user_id: store.owner_id })
    return { ...info, chat: hasWebFeatures(plan) }
  }
  const date = input.date
  if (typeof date !== 'string' || !isValidDate(date) || !isWithinMaxBookingDays(date, store.max_booking_days ?? 60)) {
    throw badRequest()
  }
  const menu_id = optionalId(input.menu_id, previous?.menu_id)
  const staff_id = optionalId(input.staff_id, previous?.staff_id)
  if (menu_id && !includesResource(info.menus, menu_id)) throw badRequest()
  if (staff_id && !includesResource(info.staff, staff_id)) throw badRequest()
  if (info.menus.length && !menu_id) throw badRequest()
  if (previous?.staff_id && staff_id !== previous.staff_id) throw badRequest()
  const booking = { store_id: storeId, date, staff_id, menu_id }
  const { slots } = await (await handleGetAvailableSlots(db, {
    ...booking,
    verifiedUserId: guest?.userId,
    reservation_id: modifying ? reservation_id : undefined,
  }, {})).json()
  const available = publicSlots(slots, date, Date.now())
  if (action === 'slots') return { slots: available }
  const time = input.time
  if (typeof time !== 'string' || !available.some((slot) => slot.time === time && slot.available)) throw unavailable()
  const real_name = typeof input.real_name === 'string' ? input.real_name.trim() : undefined
  if ((action === 'create' && !real_name) || (real_name && (real_name.length > 80 || /[\x00-\x1f\x7f]/.test(real_name)))) {
    throw badRequest()
  }
  if (guest) {
    await allowMail(db, storeId, guest.email, ip)
  }
  const customer = guest ?? await createGuest(db, storeId, { ...input, name: real_name }, ip)
  const params = { ...identity, ...booking, line_user_id: customer.userId, time, real_name, display_name: real_name }
  let result: Response
  try {
    result = action === 'update'
      ? await handleUpdateReservation(db, { ...params, reservation_id }, {})
      : await handleCreateReservation(db, params, {})
  } catch (error) {
    if (!guest) {
      await db.from('web_booking_guests').delete().eq('id', customer.id)
    }
    throw error
  }
  const { reservation_id: id } = await result.json()
  const subject = action === 'update' ? '予約を変更しました' : '予約を受け付けました'
  const email_sent = await mailGuest(
    db,
    customer,
    subject,
    [
      store.name,
      date + ' ' + time,
      subject + '。',
      '',
      '予約の変更・取り消しはこちら',
      storeLink(storeId, 'book', customer.token),
      '',
      '心当たりがない場合は、このメールを破棄してください。',
    ].join('\n'),
  )
  return { success: true, reservation_id: id, email_sent, ...(guest ? {} : { token: customer.token, email: customer.email }) }
}

export async function handleWebBooking(req: Request, db: SupabaseClientType) {
  const headers = {
    ...getCorsHeaders(req.headers.get('Origin')),
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
  }
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return new Response(null, { headers, status: 405 })
  try {
    const input = await req.json().catch(() => null)
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest()
    return Response.json(await processRequest(db, input, getClientIp(req)), { headers })
  } catch (error) {
    if (error instanceof ClientVisibleError) {
      const conflict = error.message.includes('予約枠が埋まっています') || error.message.startsWith('Web booking')
      const message = conflict ? unavailable().message : error.statusCode === 400 ? badRequest().message : error.message
      return Response.json({ error: message }, { headers, status: conflict ? 409 : error.statusCode })
    }
    return Response.json({ error: '処理に失敗しました。時間をおいてからお試しください' }, { headers, status: 500 })
  }
}

if (import.meta.main) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  Deno.serve((req) => handleWebBooking(req, db))
}
