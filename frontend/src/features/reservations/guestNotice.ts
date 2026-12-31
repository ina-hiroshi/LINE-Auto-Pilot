/** 店が変更・取り消しをしたあと、Web予約のお客様にメールが届いたかを添える。Web予約でなければ空。 */
export function guestNotice(data: unknown): string {
  const sent = (data as { guest_notified?: boolean | null } | null)?.guest_notified
  if (sent === true) return '。お客様にメールでお知らせしました'
  if (sent === false) return '。お客様へのメールは送れませんでした。電話などでお知らせください'
  return ''
}
