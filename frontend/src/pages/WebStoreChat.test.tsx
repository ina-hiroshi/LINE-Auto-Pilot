import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import WebStoreChat from './WebStoreChat'
import type { PageProps } from './WebStore'

const mocks = vi.hoisted(() => {
  const handlers: Record<string, () => void> = {}
  const channel = (topic: string) => {
    const self = {
      on: (_: string, __: unknown, cb: () => void) => {
        handlers[topic] = cb
        return self
      },
      subscribe: () => self,
    }
    return self
  }
  return { invoke: vi.fn(), handlers, channel, removeChannel: vi.fn() }
})
vi.mock(
  '../lib/supabase',
  () => ({ supabase: { functions: { invoke: mocks.invoke }, channel: mocks.channel, removeChannel: mocks.removeChannel } }),
)

const props = {
  store: { id: 's', name: '店舗', max_booking_days: 60 },
  menus: [],
  staff: [],
  base: '/s/s',
} as unknown as PageProps
const talk = (texts: [string, string][], over = {}) => ({
  messages: texts.map(([role, text]) => ({ role, text, created_at: '2026-12-29T01:00:00Z' })),
  thread_id: 'th',
  email: 'a@example.com',
  mail_state: 'sent',
  ...over,
})
let reply: (action: string, body: Record<string, unknown>) => unknown
const calls = (action: string) => mocks.invoke.mock.calls.map((call) => call[1].body).filter((body) => body.action === action)
const open = () =>
  render(
    <MemoryRouter>
      <WebStoreChat {...props} />
    </MemoryRouter>,
  )
const type = (value: string) => {
  fireEvent.change(screen.getByLabelText('メッセージ'), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: '送信' }))
}

beforeEach(() => {
  localStorage.clear()
  mocks.invoke.mockReset()
  mocks.invoke.mockImplementation(async (_: string, { body }) => {
    const data = reply(body.action, body)
    return data instanceof Response ? { data: null, error: { context: data }, response: data } : { data, error: null }
  })
  reply = (action) =>
    action === 'ai'
      ? { reply: 'この質問には自動で答えられませんでした。', sig: 'sig2', unanswered: true }
      : talk([['customer', '駐車場は？']], { token: 'key', email_sent: true })
})

describe('お客様のチャット', () => {
  it('最初から、連絡先なしでAIに質問できる', async () => {
    reply = () => ({ reply: '10時に開店します。', sig: 'x', unanswered: false })
    open()
    type('何時から？')
    expect(await screen.findByText('10時に開店します。')).toBeInTheDocument()
    expect(screen.queryByLabelText('メールアドレス')).toBeNull()
    expect(screen.queryByText('お店の担当者に質問しますか？')).toBeNull()
  })

  it('答えられないときだけ担当者への質問を尋ね、同意とアドレスだけで打ち直しなしに送る', async () => {
    const replies = [{ reply: '10時です。', sig: 'sig1', unanswered: false }, {
      reply: 'この質問には自動で答えられませんでした。',
      sig: 'sig2',
      unanswered: true,
    }]
    const original = reply
    reply = (action, body) => action === 'ai' ? replies.shift() : original(action, body)
    open()
    type('何時から？')
    await screen.findByText('10時です。')
    type('駐車場は？')
    expect(await screen.findByText('お店の担当者に質問しますか？')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '担当者に質問する' }))
    expect(screen.getByLabelText('質問')).toHaveValue('駐車場は？')
    const submit = screen.getByRole('button', { name: 'お店に送る' })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'a@example.com' } })
    expect(submit).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(submit)
    expect(await screen.findByText(/受付完了/)).toBeInTheDocument()
    expect(calls('send')[0]).toMatchObject({
      message: '駐車場は？',
      email: 'a@example.com',
      consent: true,
      history: [{ q: '何時から？', a: '10時です。', sig: 'sig1' }],
    })
    expect(localStorage.getItem('web-store:s')).toBe('key')
    expect(screen.getByText('a@example.com')).toBeInTheDocument()
  })

  it('続けて質問して断られたら、待っていることを伝えて自動で送り直す', async () => {
    let count = 0
    reply = () =>
      ++count === 1
        ? new Response(JSON.stringify({ error: 'x', retry_after: 1 }), { status: 429 })
        : { reply: 'はい、使えます。', sig: 'x', unanswered: false }
    open()
    type('カードは使えますか')
    expect(await screen.findByText('順番に回答しています。このままお待ちください。')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(await screen.findByText('はい、使えます。', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(calls('ai')).toHaveLength(2)
    expect(screen.queryByText('順番に回答しています。このままお待ちください。')).toBeNull()
  })

  it('やめるを選ぶと、お店には何も送らない', async () => {
    open()
    type('駐車場は？')
    fireEvent.click(await screen.findByRole('button', { name: 'やめる' }))
    expect(screen.queryByText('お店の担当者に質問しますか？')).toBeNull()
    expect(calls('send')).toHaveLength(0)
  })

  it('送信に失敗したら、質問を残して受付完了と表示しない', async () => {
    reply = (action) =>
      action === 'ai'
        ? { reply: 'この質問には自動で答えられませんでした。', sig: 's', unanswered: true }
        : new Response(null, { status: 503 })
    open()
    type('駐車場は？')
    fireEvent.click(await screen.findByRole('button', { name: '担当者に質問する' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'a@example.com' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'お店に送る' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('処理できませんでした')
    expect(screen.getByLabelText('質問')).toHaveValue('駐車場は？')
    expect(screen.queryByText(/受付完了/)).toBeNull()
  })

  it('開き直すと会話の続きから始まり、返信が自動で出る', async () => {
    localStorage.setItem('web-store:s', 'key')
    let current = talk([['customer', '駐車場は？']])
    reply = () => current
    open()
    expect(await screen.findByText('駐車場は？')).toBeInTheDocument()
    await waitFor(() => expect(mocks.handlers['web-chat-th']).toBeDefined())
    current = talk([['customer', '駐車場は？'], ['staff', '2台あります。']])
    await act(async () => mocks.handlers['web-chat-th']())
    expect(await screen.findByText('2台あります。')).toBeInTheDocument()
    type('ありがとう')
    await waitFor(() => expect(calls('send')[0]).toMatchObject({ message: 'ありがとう', token: 'key' }))
  })

  it('予約だけした方が質問するときも、送る前に返信先を見せる', async () => {
    localStorage.setItem('web-store:s', 'key')
    reply = (action) =>
      action === 'ai'
        ? { reply: 'この質問には自動で答えられませんでした。', sig: 's', unanswered: true }
        : talk([], { thread_id: null })
    open()
    type('駐車場は？')
    fireEvent.click(await screen.findByRole('button', { name: '担当者に質問する' }))
    expect(screen.queryByLabelText('メールアドレス')).toBeNull()
    expect(screen.getByText('a@example.com')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'お店に送る' })).toBeEnabled()
  })

  it('会話を消すと、入力した内容も連絡先も画面に残さない', async () => {
    localStorage.setItem('web-store:s', 'key')
    reply = () => talk([['customer', '駐車場は？']])
    open()
    await screen.findByText('駐車場は？')
    fireEvent.change(screen.getByLabelText('メッセージ'), { target: { value: '書きかけ' } })
    fireEvent.click(screen.getByRole('button', { name: 'この端末から会話を消す' }))
    expect(localStorage.getItem('web-store:s')).toBeNull()
    expect(screen.queryByText('駐車場は？')).toBeNull()
    expect(screen.queryByText('a@example.com')).toBeNull()
    expect(screen.getByLabelText('メッセージ')).toHaveValue('')
  })

  it('鍵が無効になったら知らせて、書きかけの質問は残す', async () => {
    localStorage.setItem('web-store:s', 'key')
    let expired = false
    reply = () => expired ? new Response(null, { status: 401 }) : talk([['customer', '駐車場は？']])
    open()
    await screen.findByText('駐車場は？')
    expired = true
    type('続きの質問')
    expect(await screen.findByRole('alert')).toHaveTextContent('このリンクは使えなくなりました')
    expect(screen.getByLabelText('メッセージ')).toHaveValue('続きの質問')
    expect(screen.queryByText('a@example.com')).toBeNull()
  })
})
