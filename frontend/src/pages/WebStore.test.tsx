import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import WebStore from './WebStore'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke } } }))
const id = '11111111-1111-4111-8111-111111111111'
const store = { id, name: 'nico hair', liff_template_id: 'dark', booking_enable_menu: true, max_booking_days: 1 }
const menus = [{ id: 'cut', name: 'カット', price: 5500, duration_minutes: 60 }]
function open(path: string) {
  render(<MemoryRouter initialEntries={['/s/' + id + path]}><Routes>
    <Route path="/s/:storeId" element={<WebStore />} />
    <Route path="/s/:storeId/book" element={<WebStore />} />
    <Route path="/s/:storeId/chat" element={<WebStore />} />
  </Routes></MemoryRouter>)
}
describe('WebStore', () => {
  it('店舗のメニューとチャットを同じ店舗に紐付ける', async () => {
    invoke.mockResolvedValue({ data: { store, menus, staff: [], chat: true }, error: null })
    open('')
    const link = await screen.findByRole('link', { name: 'カット' })
    expect(link).toHaveAttribute('href', '/s/' + id + '/book?menu=cut')
    fireEvent.click(screen.getByText('チャットで質問'))
    expect(await screen.findByRole('button', { name: '明日の空きを見る' })).toBeInTheDocument()
  })

  it('AIの回答を使えないプランの店では、チャットを案内しない', async () => {
    invoke.mockResolvedValue({ data: { store, menus, staff: [], chat: false }, error: null })
    open('')
    expect(await screen.findByRole('link', { name: '予約する' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /チャット/ })).toBeNull()
  })

  it('営業時間は曜日ごとに出し、休みの日も伝える', async () => {
    const business_hours = { mon: [{ start: '10:00', end: '13:00' }, { start: '15:00', end: '19:00' }], tue: [] }
    invoke.mockResolvedValue({ data: { store: { ...store, business_hours }, menus, staff: [], chat: true }, error: null })
    open('')
    expect(await screen.findByRole('heading', { level: 1, name: 'nico hair' })).toBeInTheDocument()
    expect(screen.getByText('月曜日').nextElementSibling).toHaveTextContent('10:00〜13:00、15:00〜19:00')
    expect(screen.getByText('火曜日').nextElementSibling).toHaveTextContent('休み')
    expect(screen.getByText('60分')).toBeInTheDocument()
    expect(screen.getByText('5,500円')).toBeInTheDocument()
  })

  it('異なる店舗の情報は表示しない', async () => {
    invoke.mockResolvedValue({ data: { store: { ...store, id: '999' }, menus, staff: [] }, error: null })
    open('/book')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
