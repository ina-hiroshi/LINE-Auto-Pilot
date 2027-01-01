/** AIの回答をお客様に見せてよいかを分ける。語があるだけでは止めず、守れない約束だけを止める。 */
export function screenReply(reply: string): 'ok' | 'booking' | 'unanswered' {
  const trimmed = reply.trim()
  if (
    trimmed === '' || /担当者(が確認|(より|から)ご連絡)|ご連絡いたします/.test(trimmed) ||
    /LINE[^。\n]{0,12}(から|で|にて)[^。\n]{0,6}(お願い|お問い合わせ|問い合わせ|ご連絡|ご相談|お送り)/i.test(trimmed)
  ) {
    return 'unanswered'
  }
  if (
    /承りました|受け付けました|お?取り置き(し|いた)|(確保|お取り)(しました|いたしました|します|いたします)/.test(trimmed) ||
    /予約[^。\n]{0,8}(確定|完了)(しました|いたしました|です)/.test(trimmed) ||
    /空いて(います|おります)|空きが?(あります|ございます)|満席です/.test(trimmed) || /メニューの予約から/.test(trimmed) ||
    /\b(is|are|been) (booked|reserved|confirmed)\b/i.test(trimmed)
  ) {
    return 'booking'
  }
  return 'ok'
}
