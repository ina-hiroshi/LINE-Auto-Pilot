import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createSupabaseMock, type SupabaseMock } from '../test/supabaseMock'

let mock: SupabaseMock
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))
import WebPublishing from './WebPublishing'

it('公開を切り替えて、メニューに知らせる', async () => {
  let enabled = false
  mock = createSupabaseMock({
    handler: (op) => {
      if (op.method === 'update') enabled = (op.payload as { web_enabled: boolean }).web_enabled
      return { data: { web_enabled: enabled }, error: null }
    },
  })
  const updated = vi.fn()
  window.addEventListener('web-store-updated', updated)
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: '非公開・公開する' }))
  expect(await screen.findByRole('button', { name: '公開中・非公開にする' })).toBeInTheDocument()
  await waitFor(() => expect(updated).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('link', { name: '答えられなかった質問を見る' })).toHaveAttribute('href', '/web-questions')
  expect(mock.invocations).toHaveLength(0)
})

it('電話番号は、店が選んだときだけお客様に案内する', async () => {
  let row: Record<string, unknown> = { web_enabled: true, web_phone_enabled: false, phone_number: '03-0000-0000' }
  mock = createSupabaseMock({
    handler: (op) => {
      if (op.method === 'update') row = { ...row, ...(op.payload as object) }
      return { data: { ...row }, error: null }
    },
  })
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' />
    </MemoryRouter>,
  )
  const box = await screen.findByRole('checkbox', { name: 'AIが答えられないとき、03-0000-0000 をお客様に案内する' })
  expect(box).not.toBeChecked()
  fireEvent.click(box)
  await waitFor(() => expect(box).toBeChecked())
  const op = mock.findOps('stores', 'update')[0]
  expect(op.payload).toEqual({ web_phone_enabled: true })
  expect(mock.filterValue(op, 'id')).toBe('store-1')
})
it('電話番号がなければ、登録する場所を伝える', async () => {
  mock = createSupabaseMock({
    handler: () => ({ data: { web_enabled: true, web_phone_enabled: false, phone_number: null }, error: null }),
  })
  render(
    <MemoryRouter>
      <WebPublishing storeId='store-1' />
    </MemoryRouter>,
  )
  expect(await screen.findByText(/店舗の電話番号が登録されていません/)).toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).toBeNull()
})
