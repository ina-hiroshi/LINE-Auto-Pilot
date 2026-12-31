type Notice = { guest_notified?: boolean | null; guest_email?: string } | null

/** 店が変更・取り消しをしたあと、Web予約のお客様にメールが届いたかを添える。Web予約でなければ空。 */
export function guestNotice(data: unknown): string {
  const notice = data as Notice
  if (notice?.guest_notified === true) return '。お客様にメールでお知らせしました'
  if (notice?.guest_notified !== false) return ''
  return '。お客様へのメールは送れませんでした。' +
    (notice.guest_email ? `${notice.guest_email} に直接お知らせください` : 'お客様に直接お知らせください')
}
