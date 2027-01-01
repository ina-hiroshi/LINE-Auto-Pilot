import { expect, it } from 'vitest'
import { guestNotice } from './guestNotice'

it('Web予約のときだけ、メールの結果を添える', () => {
  expect(guestNotice({ success: true, guest_notified: true })).toContain('お知らせしました')
  expect(guestNotice({ guest_notified: false, guest_email: 'a@example.com' })).toContain('a@example.com に直接')
  expect(guestNotice({ guest_notified: false })).toContain('お客様に直接')
  for (const data of [{ guest_notified: null }, {}, null, undefined]) expect(guestNotice(data)).toBe('')
})
