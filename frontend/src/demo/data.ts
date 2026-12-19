import type { SegmentParams } from '../features/messaging/types'
import { TOURS } from '../features/tutorial/tours'

export const STORE_ID = '00000000-0000-4000-8000-000000000001'
export const USER = { id: '00000000-0000-4000-8000-0000000000aa', email: 'demo@example.com', user_metadata: {} }

const jst = (d: string, t: string) => new Date(`${d}T${t}:00+09:00`).toISOString()
const day = (offset: number) => {
  const d = new Date(Date.now() + 9 * 3600e3 + offset * 86400e3)
  return d.toISOString().slice(0, 10)
}

const HOURS = { start: '10:00', end: '19:00' }

export const DB: Record<string, Record<string, unknown>[]> = {
  profiles: [{ id: USER.id, plan: 'pro', tutorial_progress: Object.fromEntries(Object.values(TOURS).map(t => [t.id, t.version])), full_name: '店長', is_admin: false }],
  user_features: [],
  stores: [
    {
      id: STORE_ID,
      owner_id: USER.id,
      name: 'サロン IToguchi',
      liff_template_id: 'simple',
      liff_theme_color: '#00c3dc',
      liff_logo_url: '',
      booking_system_type: 'generic',
      slot_interval_minutes: 60,
      capacity_per_slot: 1,
      max_booking_days: 60,
      business_hours: { mon: [HOURS], tue: [HOURS], wed: [HOURS], thu: [HOURS], fri: [HOURS], sat: [HOURS], sun: [HOURS] },
      booking_enable_party_size: false,
      booking_enable_staff: true,
      booking_enable_menu: true,
      rich_menu_actions: {},
      line_channel_id: '2000000000',
      line_bot_basic_id: '@demo',
    },
  ],
  staff_members: [],
  booking_menus: [],
  booking_special_dates: [],
  staff_work_patterns: [],
  staff_special_schedules: [],
  rich_menus: [],
  google_calendar_settings: [],
  customers: [
    { id: 'c0', store_id: STORE_ID, line_user_id: 'U0', display_name: 'たろう', real_name: '山田 太郎', furigana: 'ヤマダ タロウ', profile_picture_url: null },
    { id: 'c1', store_id: STORE_ID, line_user_id: 'U1', display_name: 'さくら', real_name: '佐藤 さくら', furigana: 'サトウ サクラ', profile_picture_url: null },
    { id: 'c2', store_id: STORE_ID, line_user_id: 'U2', display_name: 'けん', real_name: '高橋 健', furigana: 'タカハシ ケン', profile_picture_url: null },
    { id: 'c3', store_id: STORE_ID, line_user_id: 'U3', display_name: 'ゆい', real_name: '鈴木 結衣', furigana: 'スズキ ユイ', profile_picture_url: null },
  ],
  points: [],
  reservations: [],
}

type Row = Record<string, unknown>
const base = { store_id: STORE_ID, is_active: true, created_at: new Date().toISOString() }
const menus = [
  { ...base, id: 'cut', name: 'カット', price: 4400, duration_minutes: 60 },
  { ...base, id: 'color', name: 'カラー', price: 7700, duration_minutes: 120 },
]
const staff = { ...base, id: 'stylist', name: '店長' }
DB.line_accounts = [{ ...base, id: 'line-demo', basic_id: '@demo' }]
DB.booking_menus = menus
DB.staff_members = [staff]
DB.points = DB.customers.map((c, i) => ({ ...base, line_user_id: c.line_user_id, balance: 350 * (i + 1) }))
DB.auto_responses = [
  { ...base, id: 'hours', keyword: '営業時間', sub_keywords: ['何時まで'], response_text: '営業時間は10時から19時までです。' },
  { ...base, id: 'parking', keyword: '駐車場', sub_keywords: ['駐車スペース'], response_text: 'お店の前に2台分あります。' },
]
DB.customer_logs = [
  ['子どもと一緒に行っても大丈夫ですか？', null, 'manual_reply_needed'],
  ['駐車場はありますか？', 'お店の前に2台分あります。', 'auto_replied'],
  ['カラーは何時間かかりますか？', '2時間ほどです。', 'ai_replied'],
  ['営業時間を教えてください', '営業時間は10時から19時までです。', 'auto_replied'],
].map(([message_content, reply_content, status], i) => ({
  ...base, id: 'log-' + i, line_user_id: DB.customers[i].line_user_id,
  display_name: DB.customers[i].display_name, message_content, reply_content, status,
  created_at: new Date(Date.now() - i * 900000).toISOString(),
}))

function reservation(body: Row) {
  const start = jst(String(body.date), String(body.time))
  const menu = DB.booking_menus.find(m => m.id === body.menu_id)
  return {
    ...base, line_user_id: body.line_user_id, start_time: start,
    end_time: new Date(Date.parse(start) + Number(menu?.duration_minutes ?? 60) * 60000).toISOString(),
    menu_id: body.menu_id, staff_id: body.staff_id, memo: body.memo ?? '',
    menu, staff: DB.staff_members.find(s => s.id === body.staff_id),
    quoted_amount: body.quoted_amount ?? menu?.price ?? 0,
    registration_type: body.is_manual ? 'manual' : 'line', status: 'confirmed',
  }
}

for (let d = -6; d <= 3; d++) {
  for (let i = 0; i < (d === 0 ? 3 : 1 + Math.abs(d) % 3); i++) {
    const row = reservation({
      date: day(d), time: ['10:00', '13:00', '16:00'][i], staff_id: staff.id,
      line_user_id: DB.customers[(d + 8 + i) % 4].line_user_id, menu_id: menus[i % 2].id,
    })
    DB.reservations.push({
      ...row, id: `visit-${d}-${i}`,
      ...(d < 0 ? { status: 'paid', paid_amount: row.quoted_amount, paid_at: row.end_time } : {}),
    })
  }
}

function booking(body: Row) {
  const existing = DB.reservations.find(r => r.id === body.reservation_id)
  if (body.action === 'complete_payment' && existing) {
    Object.assign(existing, {
      status: 'paid', paid_amount: body.paid_amount, paid_at: new Date().toISOString(),
      menu_id: body.menu_id, staff_id: body.staff_id,
      menu: DB.booking_menus.find(m => m.id === body.menu_id),
      staff: DB.staff_members.find(s => s.id === body.staff_id),
    })
    return { success: true }
  }
  if (body.action === 'cancel_reservation' && existing) {
    existing.status = 'cancelled'
    return { success: true }
  }
  const free = (candidate: ReturnType<typeof reservation>) => !DB.reservations.some(r =>
    r !== existing && r.status !== 'cancelled' && String(r.start_time) < candidate.end_time && String(r.end_time) > candidate.start_time)
  if (body.action === 'get_available_slots') {
    const slots = Array.from({ length: 9 }, (_, i) => {
      const time = (10 + i) + ':00'
      const row = reservation({ ...body, time })
      return { time, available: free(row) && row.end_time <= jst(String(body.date), '19:00') }
    })
    return { version: 2, slots }
  }
  if (body.action === 'create_reservation' || (body.action === 'update_reservation' && existing)) {
    const row = reservation(body)
    if (!free(row)) return { error: 'この時間は予約済みです。' }
    if (existing) Object.assign(existing, row, { registration_type: existing.registration_type, created_at: existing.created_at })
    else {
      if (!DB.customers.some(c => c.line_user_id === body.line_user_id)) {
        DB.customers.push({ ...base, id: crypto.randomUUID(), line_user_id: body.line_user_id,
          real_name: body.real_name, display_name: body.display_name, furigana: body.furigana })
      }
      DB.reservations.push({ ...row, id: crypto.randomUUID() })
    }
    return { success: true }
  }
  return null
}

function audience(body: Row) {
  const params = (body.segmentParams ?? {}) as SegmentParams
  const customers = DB.customers.map(customer => {
    const visits = DB.reservations.filter(r => r.line_user_id === customer.line_user_id && r.status === 'paid')
    const latest = Math.max(...visits.map(r => Date.parse(String(r.start_time))))
    const days = (Date.now() - latest) / 86400000
    const total = visits.reduce((sum, r) => sum + Number(r.paid_amount), 0)
    return { customer, visits, days, total }
  })
  if (body.segmentType === 'high_spender') {
    return customers.filter(c => c.total > 0).sort((a, b) => b.total - a.total).slice(0, params.top_n ?? 10)
  }
  return customers.filter(({ customer, visits, days }) => {
    switch (body.segmentType) {
      case 'all': return true
      case 'manual': return params.customer_ids?.includes(String(customer.id))
      case 'menu': return visits.some(r => r.menu_id === params.menu_id)
      case 'staff': return visits.some(r => r.staff_id === params.staff_id)
      case 'visited': return visits.length > 0
      case 'prospective': return visits.length === 0
      case 'recent': return days <= (params.recent_days ?? 30)
      case 'dormant': return visits.length && days > (params.dormant_days ?? 90)
      case 'repeat': return visits.length >= (params.min_visit_count ?? 2) && visits.length <= (params.max_visit_count ?? Infinity)
      default: return false
    }
  })
}

export function invokeDemo(name: string, body: Row) {
  switch (name) {
    case 'booking': return booking(body)
    case 'get-line-quota': return { type: 'limited', limit: 200, totalUsage: 12 }
    case 'get-segment-preview': {
      const selection = audience(body)
      return { count: selection.length, sampleNames: selection.map(c => c.customer.display_name), friendCountKnown: true }
    }
    case 'send-line-message': {
      const log = DB.customer_logs.find(r => r.id === body.replyToLogId)
      const reply = { reply_content: body.text, status: 'manual_replied' }
      if (log) Object.assign(log, reply)
      else DB.customer_logs.push({ ...base, ...reply, id: crypto.randomUUID(), created_at: new Date().toISOString(),
        line_user_id: body.userId, message_content: '', display_name: body.displayName })
      return { success: true, lineUserId: body.userId }
    }
    default: return null
  }
}
