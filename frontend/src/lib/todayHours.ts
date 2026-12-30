import type { PublicStoreInfo } from './publicStoreInfo'

const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/** 今日（日本時間）の営業時間 */
export function todayHours(hours: PublicStoreInfo['business_hours'], today: string): string {
  if (!hours) return ''
  const slots = hours[days[new Date(today + 'T00:00:00Z').getUTCDay()]]
  if (!slots?.length) return '本日はお休みです'
  return '本日の営業時間 ' + slots.map((slot) => slot.start + '〜' + slot.end).join('、')
}
