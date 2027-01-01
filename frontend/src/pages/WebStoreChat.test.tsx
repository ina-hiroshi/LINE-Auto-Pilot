import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke: mocks.invoke } } }))
import WebStoreChat from './WebStoreChat'
import { todayHours } from '../lib/todayHours'
import type { PageProps } from './WebStore'

const all = Object.fromEntries(
  ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [day, [{ start: '10:00', end: '19:00' }]]),
)
const props = {
  store: { id: 's', name: '店', max_booking_days: 30, business_hours: all },
  menus: [],
  staff: [],
  base: '/s/s',
} as unknown as PageProps
let replies: unknown[] = []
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
const unanswered = (contact: unknown) => ({ reply: 'この質問には自動で答えられませんでした。', unanswered: true, contact })
beforeEach(() => {
  mocks.invoke.mockReset()
  mocks.invoke.mockImplementation(async () => {
    const data = replies.shift()
    return data instanceof Response ? { data: null, error: { context: data }, response: data } : { data, error: null }
  })
})

describe('営業時間', () => {
  it('曜日ごとの時間、休み、未設定を分ける', () => {
    const hours = { wed: [{ start: '10:00', end: '13:00' }, { start: '15:00', end: '19:00' }], thu: [] }
    expect(todayHours(hours, '2026-12-30')).toBe('本日の営業時間 10:00〜13:00、15:00〜19:00')
    expect(todayHours(hours, '2026-12-31')).toBe('本日はお休みです')
    expect(todayHours(hours, '2027-01-01')).toBe('本日はお休みです')
    expect(todayHours(null, '2026-12-30')).toBe('')
  })
})

describe('お客様のチャット', () => {
  it('連絡先なしで質問でき、答えが出れば案内は出さない', async () => {
    replies = [{ reply: '10時に開店します。', unanswered: false }]
    open()
    type(' 何時から？ ')
    expect(await screen.findByText('10時に開店します。')).toBeInTheDocument()
    expect(screen.getByText('何時から？')).toBeInTheDocument()
    expect(mocks.invoke.mock.calls[0]).toEqual(['web-chat', { body: { message: '何時から？', store_id: 's', action: 'ai' } }])
    expect(screen.getByLabelText('メッセージ')).toHaveValue('')
    expect(screen.queryByLabelText('メールアドレス')).toBeNull()
    expect(screen.queryByRole('link', { name: 'LINEで質問する' })).toBeNull()
  })
  it('LINEを使う店では、LINEで質問するボタンを出す', async () => {
    replies = [unanswered({ line_url: 'https://line.me/R/oaMessage/x/?q', phone: null })]
    open()
    type('駐車場は？')
    expect(await screen.findByRole('link', { name: 'LINEで質問する' })).toHaveAttribute(
      'href',
      'https://line.me/R/oaMessage/x/?q',
    )
    expect(screen.queryByRole('link', { name: /電話/ })).toBeNull()
  })
  it('LINEを使わない店では、電話と営業時間を出す', async () => {
    replies = [unanswered({ line_url: null, phone: '03-0000 0000' })]
    open()
    type('駐車場は？')
    expect(await screen.findByRole('link', { name: '電話で聞く（03-0000 0000）' })).toHaveAttribute('href', 'tel:03-00000000')
    expect(screen.getByText('本日の営業時間 10:00〜19:00')).toBeInTheDocument()
  })
  it('案内できる連絡先がなければ、ボタンを出さない', async () => {
    replies = [unanswered({ line_url: null, phone: null })]
    open()
    type('駐車場は？')
    await screen.findByText('この質問には自動で答えられませんでした。')
    expect(screen.queryByText('本日の営業時間 10:00〜19:00')).toBeNull()
    expect(screen.queryByRole('link', { name: /LINE|電話/ })).toBeNull()
  })
  it('続けて質問して断られたら、待っていることを伝えて自動で送り直す', async () => {
    replies = [new Response(JSON.stringify({ error: 'x', retry_after: 1 }), { status: 429 }), {
      reply: 'はい、使えます。',
      unanswered: false,
    }]
    open()
    type('カードは使えますか')
    expect(await screen.findByText('順番に回答しています。このままお待ちください。')).toBeInTheDocument()
    expect(await screen.findByText('はい、使えます。', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
  })
  it('失敗したら知らせて、書いた質問を残し、次の送信で消す', async () => {
    replies = [new Response(null, { status: 503 }), { reply: 'はい。', unanswered: false }]
    open()
    type('駐車場は？')
    expect(await screen.findByRole('alert')).toHaveTextContent('処理できませんでした')
    expect(screen.getByLabelText('メッセージ')).toHaveValue('駐車場は？')
    fireEvent.click(screen.getByRole('button', { name: '送信' }))
    await screen.findByText('はい。')
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})
