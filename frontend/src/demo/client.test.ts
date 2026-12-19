import { expect, it, vi } from 'vitest'
import { supabase } from './client'
import { DB, STORE_ID } from './data'

it('予約変更と会計は架空の予約だけに反映する', async () => {
  const row = DB.reservations.find(r => r.id === 'visit-0-0')!
  const date = new Date(String(row.start_time)).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' })
  const change = { action: 'update_reservation', date, menu_id: 'cut', reservation_id: row.id, line_user_id: row.line_user_id }
  const booking = (time: string) => supabase.functions.invoke('booking', { body: { ...change, time } })
  expect((await booking('13:00')).data).toHaveProperty('error')
  expect((await booking('11:00')).data).toEqual({ success: true })
  expect(row.start_time).toBe(new Date(date + 'T11:00:00+09:00').toISOString())
  expect(row.registration_type).toBe('line')
  await supabase.functions.invoke('booking', { body: { action: 'complete_payment', reservation_id: row.id, paid_amount: 4400 } })
  expect(row.status).toBe('paid')
  expect(row.paid_amount).toBe(4400)
})

it('返信を反映して要対応バッジを更新し、外部連携を拒否する', async () => {
  const refresh = vi.fn()
  const channel = supabase.channel().on('postgres_changes', { table: 'customer_logs' }, refresh).subscribe()
  await supabase.functions.invoke('send-line-message', { body: { replyToLogId: 'log-0', text: 'お待ちしています。' } })
  expect(refresh).toHaveBeenCalledOnce()
  expect((await supabase.from('customer_logs').select().eq('status', 'manual_reply_needed')).count).toBe(0)
  await supabase.removeChannel(channel)
  expect((await supabase.functions.invoke('create-checkout-session')).error).toBeTruthy()
  expect((await supabase.functions.invoke('send-line-bulk-message')).error).toBeTruthy()
})

it('ポイントの付与は同じ会員の残高を更新する', async () => {
  await supabase.from('points').upsert({ store_id: STORE_ID, line_user_id: 'U0', balance: 370 },
    { onConflict: 'store_id, line_user_id' })
  const points = await supabase.from('points').select().eq('line_user_id', 'U0')
  expect(points.count).toBe(1)
  expect(points.data).toMatchObject([{ balance: 370 }])
})
