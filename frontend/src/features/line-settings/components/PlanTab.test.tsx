import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createSupabaseMock, type SupabaseMock } from '../../../test/supabaseMock'

let mock: SupabaseMock
vi.mock('../../../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))
vi.mock('../../../constants/stripe', () => ({ PRO_PRICE_ID: 'price_pro', WEB_PRICE_ID: 'price_web' }))
import { PlanTab } from './PlanTab'

const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ json: () => Promise.resolve({ error: '止める' }) })
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllGlobals())

function setup(profile: Record<string, unknown>, invoke = () => ({ data: { plan: 'pro' }, error: null as unknown })) {
  mock = createSupabaseMock({
    user: { id: 'u1' },
    handler: () => ({
      data: { plan: 'free', current_period_end: null, price_id: null, has_used_trial: false, subscription_status: 'free', trial_connection_deadline: null, ...profile },
      error: null,
    }),
    rpc: () => ({ data: [], error: null }),
    invoke,
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(mock.supabase.auth as any).getSession = vi.fn(async () => ({ data: { session: { access_token: 't' } } }))
  render(<PlanTab />)
}

it('無料の人が Web を選ぶと、Web の価格で申し込みに進む', async () => {
  setup({})
  fireEvent.click(await screen.findByRole('button', { name: 'Webプランを選択' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  expect(fetchMock.mock.calls[0][0]).toContain('create-checkout-session')
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).price_id).toBe('price_web')
})

it('契約中の変更は、料金の説明を確かめてから送る', async () => {
  setup({ plan: 'web', subscription_status: 'active' })
  fireEvent.click(await screen.findByRole('button', { name: 'Proプランに変更' }))
  expect(await screen.findByText(/差額は日割りで次回の請求に加わります/)).toBeInTheDocument()
  expect(mock.invocations).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: '変更する' }))
  await waitFor(() => expect(mock.invocations).toEqual([{ name: 'manage-plan', body: { action: 'change', plan: 'pro' } }]))
  expect(await screen.findByText('Proプランに変更しました。')).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
})

it('変更に失敗したら、いまのプランのまま知らせる', async () => {
  setup({ plan: 'web', subscription_status: 'active' }, () => ({ data: null as never, error: { message: 'x' } }))
  fireEvent.click(await screen.findByRole('button', { name: 'Proプランに変更' }))
  fireEvent.click(await screen.findByRole('button', { name: '変更する' }))
  expect(await screen.findByText('プランを変更できませんでした。契約内容を確かめて、もう一度お試しください。')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Proプランに変更' })).toBeInTheDocument()
})

it('Web の公開待ちは、公開するまで料金がかからないことを伝える', async () => {
  setup({ plan: 'web', subscription_status: 'trialing', trial_connection_deadline: '2027-01-14T00:00:00Z' })
  expect(await screen.findByText('予約ページの公開待ち')).toBeInTheDocument()
  expect(screen.getByText('Webプランは、予約ページを公開した日から30日間無料です。公開するまで料金はかかりません。')).toBeInTheDocument()
  expect(screen.getByText(/までに公開しない場合は、料金をいただかずに解約され、Freeプランに戻ります。/)).toBeInTheDocument()
})
