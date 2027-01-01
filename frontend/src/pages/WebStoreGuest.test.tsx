import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { emptyContact } from '../lib/webContact'
import { ContactFields, MailAddress } from './WebStoreGuest'
import { readToken } from './WebStoreAuth'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke } } }))
beforeEach(() => {
  invoke.mockReset()
  localStorage.clear()
})

function Fields({ optionalName }: { optionalName: boolean }) {
  const [value, setValue] = useState(emptyContact)
  return (
    <MemoryRouter>
      <ContactFields value={value} onChange={setValue} optionalName={optionalName} />
      <output>{JSON.stringify(value)}</output>
    </MemoryRouter>
  )
}
const shown = () => JSON.parse(document.querySelector('output')!.textContent!)

describe('連絡先の入力', () => {
  it('打ち間違いを知らせ、押すだけで直せる', () => {
    render(<Fields optionalName />)
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'taro@gmial.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'taro@gmail.com に直す' }))
    expect(shown().email).toBe('taro@gmail.com')
    expect(screen.queryByRole('button', { name: /に直す/ })).toBeNull()
  })
  it('名前と、ポリシーへの同意を受け取る', () => {
    render(<Fields optionalName />)
    fireEvent.change(screen.getByLabelText('お名前（任意）'), { target: { value: '山田' } })
    fireEvent.click(screen.getByRole('checkbox'))
    expect(shown()).toEqual({ email: '', name: '山田', consent: true })
    const link = screen.getByRole('link', { name: 'プライバシーポリシー' })
    expect(link).toHaveAttribute('href', '/privacy')
    expect(link).toHaveAttribute('target', '_blank')
  })
  it('予約では名前を必須にする', () => {
    render(<Fields optionalName={false} />)
    expect(screen.getByLabelText('お名前')).toBeRequired()
  })
})

describe('返信先', () => {
  it('不達を知らせ、その場で直せる', async () => {
    invoke.mockResolvedValue({ data: { token: 'new', email: 'b@example.com', email_sent: true }, error: null })
    const onFixed = vi.fn()
    render(<MailAddress storeId="s" token="old" email="a@example.com" mailState="bounced" onFixed={onFixed} />)
    expect(screen.getByRole('alert')).toHaveTextContent('メールを届けられませんでした')
    expect(screen.getByText('a@example.com')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'メールアドレスを直す' }))
    fireEvent.change(screen.getByLabelText('メールアドレス'), { target: { value: 'b@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'このアドレスに変更する' }))
    await waitFor(() => expect(onFixed).toHaveBeenCalledWith('new', 'b@example.com', true))
    expect(invoke.mock.calls[0]).toEqual(['web-booking', {
      body: { token: 'old', email: 'b@example.com', store_id: 's', action: 'fix_email' },
    }])
  })
  it('届いているときは注意を出さない', () => {
    render(<MailAddress storeId="s" token="t" email="a@example.com" mailState="sent" onFixed={vi.fn()} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('メールのリンクの鍵', () => {
  const key = '33333333-3333-4333-8333-333333333333.' + 'a'.repeat(64)
  it('リンクの鍵を優先して残し、次からはブラウザに残した鍵を使う', () => {
    expect(readToken('s', '')).toBe('')
    expect(readToken('s', '#t=' + key)).toBe(key)
    expect(readToken('s', '')).toBe(key)
    expect(readToken('other', '')).toBe('')
    expect(readToken('s', '#t=<script>')).toBe(key)
  })
})
