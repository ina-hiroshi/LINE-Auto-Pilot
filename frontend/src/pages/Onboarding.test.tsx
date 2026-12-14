import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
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

async function renderPage(path: string, newApplication?: { error: { message: string } | null }) {
  window.history.replaceState({}, '', path)
  mock = createSupabaseMock({
    handler: ({ table, method }) => {
      if (table === 'profiles') return { data: { plan: 'free' }, error: null }
      if (table === 'stores' && (method === 'insert' || !newApplication)) {
        return { data: { id: 'store-1', name: 'テスト店舗' }, error: null }
      }
      if (table === 'monitor_applications') {
        if (newApplication?.error) return { data: null, error: newApplication.error }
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('モニター応募の広告計測', () => {
  it.each([
    { name: '応募の保存に成功', error: null, tagThrows: false },
    { name: '応募の保存に失敗', error: { message: 'insert failed' }, tagThrows: false },
    { name: 'モニター枠が満枠', error: { message: 'MONITOR_CAPACITY_FULL' }, tagThrows: false },
    { name: 'タグの呼び出しに失敗', error: null, tagThrows: true },
  ])('$name', async ({ error, tagThrows }) => {
    const gtag = vi.fn(() => {
      if (tagThrows) throw new Error('tag failed')
    })
    vi.stubGlobal('gtag', gtag)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderPage('/onboarding', { error })

    const form = (await screen.findByRole('button', { name: '次へ進む' })).closest('form')!
    fireEvent.submit(form)
    fireEvent.click(await screen.findByRole('button', { name: 'モニターに応募する' }))
    expect(gtag).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'この内容で応募する' }))

    expect(await screen.findByRole('heading', { name: 'プランを選択' })).toBeInTheDocument()
    if (error) {
      expect(gtag).not.toHaveBeenCalled()
    } else {
      expect(gtag).toHaveBeenCalledExactlyOnceWith('event', 'conversion', {
        send_to: 'AW-18633831202/9TAlCL-M-csdEKLmprVF',
      })
      expect(mock.invocations).toContainEqual({
        name: 'notify-monitor-application',
        body: { application_id: 'application-1' },
      })
    }
  })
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
