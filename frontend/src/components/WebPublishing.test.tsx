import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createSupabaseMock, type SupabaseMock } from '../test/supabaseMock'

let mock: SupabaseMock
let plan = 'web'
const onPreview = vi.fn()
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))
import WebPublishing from './WebPublishing'

it('公開を切り替えて、メニューに知らせる', async () => {
  let enabled = false
  mock = createSupabaseMock({
    user: { id: 'u1' },
    rpc: (name) => ({ data: name === 'my_effective_plan' ? plan : [], error: null }),
    handler: (op) => {
      if (op.method === 'update') enabled = (op.payload as { web_enabled: boolean }).web_enabled
      return { data: { web_enabled: enabled }, error: null }
    },
  })
  const updated = vi.fn()
  window.addEventListener('web-store-updated', updated)
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' onPreview={onPreview} />
    </MemoryRouter>,
  )
  const box = await screen.findByRole('switch', { name: 'お客様の画面を公開する' })
  expect(box).not.toBeChecked()
  expect(screen.queryByRole('radiogroup')).toBeNull()
  expect(onPreview).toHaveBeenLastCalledWith(null)
  fireEvent.click(box)
  await waitFor(() => expect(box).toBeChecked())
  expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'home', path: '/s/store-1' }))
  fireEvent.click(screen.getByRole('radio', { name: '予約' }))
  expect(onPreview).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'book' }))
  await waitFor(() => expect(updated).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('link', { name: /AIが答えられなかった質問/ })).toHaveAttribute('href', '/auto-responses?tab=questions')
  await waitFor(() => expect(mock.invocations).toEqual([{ name: 'manage-plan', body: { action: 'published' } }]))
  fireEvent.click(box)
  await waitFor(() => expect(box).not.toBeChecked())
  expect(mock.invocations).toHaveLength(1)
})

it('電話番号は、店が選んだときだけお客様に案内する', async () => {
  let row: Record<string, unknown> = { web_enabled: true, web_phone_enabled: false, phone_number: '03-0000-0000' }
  mock = createSupabaseMock({
    user: { id: 'u1' },
    rpc: (name) => ({ data: name === 'my_effective_plan' ? plan : [], error: null }),
    handler: (op) => {
      if (op.method === 'update') row = { ...row, ...(op.payload as object) }
      return { data: { ...row }, error: null }
    },
  })
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' onPreview={onPreview} />
    </MemoryRouter>,
  )
  const box = await screen.findByRole('switch', { name: '電話番号を案内する' })
  expect(screen.getByText(/03-0000-0000/)).toBeInTheDocument()
  expect(box).not.toBeChecked()
  fireEvent.click(box)
  await waitFor(() => expect(box).toBeChecked())
  const op = mock.findOps('stores', 'update')[0]
  expect(op.payload).toEqual({ web_phone_enabled: true })
  expect(mock.filterValue(op, 'id')).toBe('store-1')
})
it('電話番号がなければ、登録する場所を伝える', async () => {
  mock = createSupabaseMock({
    user: { id: 'u1' },
    rpc: (name) => ({ data: name === 'my_effective_plan' ? plan : [], error: null }),
    handler: () => ({ data: { web_enabled: true, web_phone_enabled: false, phone_number: null }, error: null }),
  })
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' onPreview={onPreview} />
    </MemoryRouter>,
  )
  expect(await screen.findByText(/電話番号が登録されていません/)).toBeInTheDocument()
  expect(screen.queryByRole('switch', { name: '電話番号を案内する' })).toBeNull()
})

it('Freeプランでは予約ページだけを案内し、チャットはプランを案内する', async () => {
  plan = 'free'
  mock = createSupabaseMock({
    user: { id: 'u1' },
    rpc: (name) => ({ data: name === 'my_effective_plan' ? plan : [], error: null }),
    handler: () => ({ data: { web_enabled: true, web_phone_enabled: false, phone_number: '03-0000-0000' }, error: null }),
  })
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' onPreview={onPreview} />
    </MemoryRouter>,
  )
  expect(await screen.findByRole('radio', { name: '予約' })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: 'チャット' })).toBeNull()
  expect(screen.queryByRole('switch', { name: '電話番号を案内する' })).toBeNull()
  expect(screen.getByRole('link', { name: 'プランを見る' })).toHaveAttribute('href', '/line-settings?tab=plan')
  plan = 'web'
})

it('公開済みなのに無料期間が始まっていなければ、合図を送り直す', async () => {
  mock = createSupabaseMock({
    user: { id: 'u1' },
    rpc: (name) => ({ data: name === 'my_effective_plan' ? 'web' : [], error: null }),
    handler: (op) => ({
      data: op.table === 'profiles' ? { plan: 'web', trial_connection_deadline: '2027-01-14T00:00:00Z' } : { web_enabled: true },
      error: null,
    }),
  })
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' onPreview={onPreview} />
    </MemoryRouter>,
  )
  await waitFor(() => expect(mock.invocations).toEqual([{ name: 'manage-plan', body: { action: 'published' } }]))
})
