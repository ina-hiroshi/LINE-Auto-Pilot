import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import Layout from './Layout'

vi.mock('../features/messaging/hooks/useManualReplyCount', () => ({ useManualReplyCount: () => 0 }))
vi.mock('../features/web-questions/useWebQuestionCount', () => ({ useWebQuestionCount: () => ({ enabled: true, count: 3 }) }))
vi.mock('../lib/supabase', () => {
  const chain: Record<string, unknown> = {}
  for (const name of ['select', 'eq', 'order', 'limit', 'in']) chain[name] = () => chain
  const row = { data: { id: 's', name: '店', web_enabled: true }, error: null }
  chain.single = chain.maybeSingle = () => Promise.resolve(row)
  const channel: Record<string, unknown> = {}
  channel.on = channel.subscribe = () => channel
  return {
    supabase: {
      from: () => chain,
      channel: () => channel,
      removeChannel: () => {},
      auth: {
        getUser: () => Promise.resolve({ data: { user: { id: 'u' } }, error: null }),
        getSession: () => Promise.resolve({ data: { session: { user: { id: 'u' } } }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  }
})

it('答えられなかった質問の件数を、パソコンとスマホの両方のメニューに出す', async () => {
  render(<MemoryRouter initialEntries={['/customers']}><Layout /></MemoryRouter>)
  expect(await screen.findAllByLabelText('要対応 3件')).toHaveLength(2)
})
