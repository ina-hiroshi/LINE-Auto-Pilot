import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createSupabaseMock, type SupabaseMock } from '../test/supabaseMock'

let mock: SupabaseMock
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))
import WebInboxPage from './WebInboxPage'

const thread = {
  id: 't1',
  preview: '駐車場は？',
  updated_at: '2026-12-29T01:05:00Z',
  needs_reply: true,
  email: 'a@example.com',
  name: '山田',
  mail_state: 'sent',
}
const nameless = {
  ...thread,
  id: 't2',
  name: null,
  email: 'b@example.com',
  needs_reply: false,
  preview: 'ありがとう',
  mail_state: 'bounced',
}
const detail = {
  messages: [
    { role: 'customer', text: '何時から？', created_at: '2026-12-29T01:00:00Z' },
    { role: 'ai', text: '10時です。', created_at: '2026-12-29T01:00:00Z' },
    { role: 'customer', text: '駐車場は？', created_at: '2026-12-29T01:05:00Z' },
  ],
  needs_reply: true,
  email: 'a@example.com',
  name: '山田',
  mail_state: 'sent',
}
let respond: (action: string) => unknown
function open(path = '/web-inbox') {
  mock = createSupabaseMock({
    handler: (op) => op.table === 'stores' ? { data: { id: 'store-1' }, error: null } : undefined,
    invoke: (_, body) => {
      const data = respond((body as { action: string }).action)
      return { data, error: data ? null : new Error('x') }
    },
  })
  render(
    <MemoryRouter initialEntries={[path]}>
      <WebInboxPage />
    </MemoryRouter>,
  )
}
const sent = (action: string) =>
  mock.invocations.map((call) => call.body as Record<string, unknown>).filter((body) => body.action === action)
beforeEach(() => {
  respond = (action) =>
    action === 'inbox' ? { threads: [thread, nameless] } : action === 'done' ? { success: true } : { ...detail, email_sent: true }
})

describe('Web相談', () => {
  it('誰からの相談か、要対応か、メールが届いているかを一覧で見分けられる', async () => {
    open()
    const first = await screen.findByRole('button', { name: /山田/ })
    expect(first).toHaveTextContent('a@example.com')
    expect(first).toHaveTextContent('要対応')
    expect(first).toHaveTextContent('12/29 10:05')
    const second = screen.getByRole('button', { name: /b@example.com/ })
    expect(second).not.toHaveTextContent('要対応')
    expect(second).toHaveTextContent('メール不達')
  })
  it('AIとの経緯を読んでから返信できる', async () => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: /山田/ }))
    const log = await screen.findByRole('log')
    expect(within(log).getByText('10時です。')).toBeInTheDocument()
    expect(within(log).getByText('AI')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('返信'), { target: { value: '2台あります' } })
    fireEvent.click(screen.getByRole('button', { name: '返信する' }))
    expect(await screen.findByText('返信をお客様のメールに送りました。')).toBeInTheDocument()
    expect(sent('reply')[0]).toMatchObject({ thread_id: 't1', message: '2台あります', store_id: 'store-1' })
    expect(screen.getByLabelText('返信')).toHaveValue('')
  })
  it('返信せずに対応済みにできる', async () => {
    open('/web-inbox?thread=t1')
    fireEvent.click(await screen.findByRole('button', { name: '返信せずに対応済みにする' }))
    await waitFor(() => expect(sent('done')).toHaveLength(1))
  })
  it('メールが不達なら知らせて再送できる', async () => {
    respond = (action) =>
      action === 'inbox' ? { threads: [nameless] } : {
        ...detail,
        mail_state: 'failed',
        messages: [...detail.messages, { role: 'staff', text: '2台', created_at: '2026-12-29T01:06:00Z' }],
        email_sent: false,
      }
    open('/web-inbox?thread=t2')
    fireEvent.click(await screen.findByRole('button', { name: 'メールを再送する' }))
    await waitFor(() => expect(sent('resend')).toHaveLength(1))
    expect(await screen.findByText(/メールを送れませんでした/)).toBeInTheDocument()
  })
  it('新着があれば一覧を読み直す', async () => {
    open()
    await screen.findByRole('button', { name: /山田/ })
    const before = sent('inbox').length
    await act(async () => {
      mock.emitRealtime('web_chat_threads', { eventType: 'INSERT' })
    })
    await waitFor(() => expect(sent('inbox').length).toBeGreaterThan(before))
  })
  it('相談がないときと、読み込めないときを区別する', async () => {
    respond = () => ({ threads: [] })
    open()
    expect(await screen.findByText('相談はまだありません。')).toBeInTheDocument()
  })
  it('読み込めなければ知らせる', async () => {
    respond = () => null
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('相談を読み込めませんでした')
  })
})
