import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createSupabaseMock, type SupabaseMock } from '../test/supabaseMock'

let mock: SupabaseMock

vi.mock('../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))

vi.mock('../hooks/useUserFeatures', () => ({
  useUserFeatures: () => ({ isAdmin: false }),
}))

import Onboarding from './Onboarding'

async function renderPage(path: string) {
  window.history.replaceState({}, '', path)
  mock = createSupabaseMock({
    handler: ({ table }) => {
      if (table === 'profiles') return { data: { plan: 'free' }, error: null }
      if (table === 'stores') return { data: { id: 'store-1', name: 'テスト店舗' }, error: null }
      if (table === 'monitor_applications') {
        return { data: { id: 'application-1', status: 'pending', has_line_account: false }, error: null }
      }
    },
  })

  await act(async () => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Onboarding onComplete={vi.fn()} />
      </MemoryRouter>,
    )
  })
}

afterEach(() => {
  window.history.replaceState({}, '', '/')
})

describe('モニター応募後のオンボーディング再開', () => {
  it('Pro未契約かつLINE未連携ならプラン選択に戻る', async () => {
    await renderPage('/onboarding')

    expect(await screen.findByRole('heading', { name: 'プランを選択' })).toBeInTheDocument()
    expect(screen.getByText('モニターのご応募を受け付けました。続けてProプランにお申し込みください。')).toBeInTheDocument()
  })

  it('Stripe決済の直後はプロフィールがFreeでもLINE接続に進む', async () => {
    await renderPage('/onboarding?session_id=x')

    expect(window.location.search).toBe('')
    expect(mock.findOps('monitor_applications', 'select')).toHaveLength(1)
    expect(await screen.findByRole('heading', { name: 'LINE公式アカウントと接続' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'プランを選択' })).not.toBeInTheDocument()
  })
})
