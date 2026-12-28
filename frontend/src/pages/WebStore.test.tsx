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
    invoke.mockResolvedValue({ data: { store, menus, staff: [] }, error: null })
    open('')
    const link = await screen.findByRole('link', { name: 'カット' })
    expect(link).toHaveAttribute('href', '/s/' + id + '/book?menu=cut')
    fireEvent.click(screen.getByText('チャットで相談'))
    expect(await screen.findByRole('button', { name: '明日の空きを見る' })).toBeInTheDocument()
  })

  it('異なる店舗の情報は表示しない', async () => {
    invoke.mockResolvedValue({ data: { store: { ...store, id: '999' }, menus, staff: [] }, error: null })
    open('/book')
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
