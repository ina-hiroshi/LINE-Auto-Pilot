import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import WebStoreBooking from './WebStoreBooking'
import type { PageProps } from './WebStore'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke } } }))
const props = {
  store: { id: 's', name: '店舗', max_booking_days: 0 },
  menus: [],
  staff: [],
  base: '/s/s',
} as unknown as PageProps
const calls = (action: string) => invoke.mock.calls.map((call) => call[1].body).filter((body) => body.action === action)
let respond: (action: string) => unknown
beforeEach(() => {
  localStorage.clear()
  invoke.mockReset()
  invoke.mockImplementation(async (_: string, { body }) => {
    const data = respond(body.action)
    return data instanceof Response ? { data: null, error: { context: data }, response: data } : { data, error: null }
  })
  respond = (action) =>
    action === 'slots'
      ? { slots: [{ time: '10:00', available: true }] }
      : action === 'list'
      ? { reservations: [], email: 'a@example.com', name: '山田', mail_state: 'sent' }
      : { success: true, reservation_id: 'r', email_sent: true, token: 'key', email: 'a@example.com' }
})
const open = () =>
  render(
    <MemoryRouter>
      <WebStoreBooking {...props} />
    </MemoryRouter>,
  )

describe('Web予約', () => {
  it('コードなしで、名前・アドレス・同意だけで予約できる', async () => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: /10:00 可/ }))
    const next = screen.getByRole('button', { name: '予約内容を確認する' })
    fireEvent.change(screen.getByLabelText('お名前'), { target: { value: '山田' } })
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'a@example.com' } })
    expect(next).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(next)
    expect(screen.getByText('a@example.com')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '予約を確定する' }))
    expect(await screen.findByText(/予約を受け付けました/)).toBeInTheDocument()
    expect(calls('create')[0]).toMatchObject({ time: '10:00', real_name: '山田', email: 'a@example.com', consent: true })
    expect(calls('create')[0]).not.toHaveProperty('token')
    expect(localStorage.getItem('web-store:s')).toBe('key')
    expect(screen.queryByText(/確認コード/)).toBeNull()
    await waitFor(() => expect(calls('list')[0]).toMatchObject({ token: 'key' }))
  })
  it('メールのリンクから開くと、連絡先を聞かずに予約の一覧を出す', async () => {
    localStorage.setItem('web-store:s', 'key')
    respond = (action) =>
      action === 'slots' ? { slots: [{ time: '10:00', available: true }] } : {
        reservations: [{ id: 'r', start_time: '2099-01-01T01:00:00Z', menu_id: null, staff_id: null }],
        email: 'a@example.com',
        name: '山田',
        mail_state: 'sent',
      }
    open()
    expect(await screen.findByRole('button', { name: '変更する' })).toBeInTheDocument()
    expect(screen.queryByLabelText('メールアドレス')).toBeNull()
    expect(screen.getByLabelText('お名前')).toHaveValue('山田')
    expect(screen.getByRole('button', { name: 'メールアドレスを直す' })).toBeInTheDocument()
  })
  it('使えなくなったリンクなら知らせて、連絡先の入力に戻す', async () => {
    localStorage.setItem('web-store:s', 'old')
    respond = (action) => action === 'slots' ? { slots: [] } : new Response(null, { status: 401 })
    open()
    expect(await screen.findByText(/このリンクは使えなくなりました/)).toBeInTheDocument()
    expect(await screen.findByLabelText('メールアドレス')).toBeInTheDocument()
    expect(localStorage.getItem('web-store:s')).toBeNull()
  })
})
