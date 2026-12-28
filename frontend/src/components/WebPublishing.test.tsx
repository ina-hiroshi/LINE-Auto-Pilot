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
      <WebPublishing storeId="store-1" />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: '非公開・公開する' }))
  expect(await screen.findByRole('button', { name: '公開中・非公開にする' })).toBeInTheDocument()
  await waitFor(() => expect(updated).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('link', { name: 'Web相談を開く' })).toHaveAttribute('href', '/web-inbox')
  expect(mock.invocations).toHaveLength(0)
})
