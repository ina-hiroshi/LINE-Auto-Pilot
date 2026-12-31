import { expect, it } from 'vitest'
import { guestNotice } from './guestNotice'

it('Web予約のときだけ、メールの結果を添える', () => {
  expect(guestNotice({ success: true, guest_notified: true })).toContain('お知らせしました')
  expect(guestNotice({ success: true, guest_notified: false })).toContain('電話などで')
  for (const data of [{ guest_notified: null }, {}, null, undefined]) expect(guestNotice(data)).toBe('')
})
