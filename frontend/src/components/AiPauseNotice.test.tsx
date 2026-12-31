import { expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { createSupabaseMock, type SupabaseMock } from '../test/supabaseMock'

let mock: SupabaseMock
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))
import AiPauseNotice from './AiPauseNotice'

function setup(data: unknown, error: unknown = null) {
  mock = createSupabaseMock({ handler: () => ({ data: null, error: null }), rpc: () => ({ data, error }) })
  return render(<AiPauseNotice storeId='store-1' />)
}

it('止まっているものごとに、再開の目安だけを出す', async () => {
  const at = new Date(2026, 11, 31, 14, 5).toISOString()
  setup([{ channel: 'web', resume_at: at }, { channel: 'line', resume_at: at }])
  expect(await screen.findByText('利用が集中したため、WebチャットのAIの回答を一時的に止めています。12/31 14:05ごろに自動で再開します。')).toBeInTheDocument()
  expect(screen.getByText('利用が集中したため、LINEのAIの返信を一時的に止めています。12/31 14:05ごろに自動で再開します。')).toBeInTheDocument()
  expect(screen.getByRole('status')).toBeInTheDocument()
  expect(mock.rpcCalls).toEqual([{ name: 'my_ai_pauses', args: { p_store_id: 'store-1' } }])
})

it('止まっていないときと、確認できないときは何も出さない', async () => {
  for (const [data, error] of [[[], null], [null, { message: 'x' }]]) {
    const { container, unmount } = setup(data, error)
    await waitFor(() => expect(mock.rpcCalls).toHaveLength(1))
    expect(container).toBeEmptyDOMElement()
    unmount()
  }
})
