export type MailState = 'sent' | 'failed' | 'bounced' | null
export type Thread = {
  id: string
  preview: string
  updated_at: string
  needs_reply: boolean
  email: string
  name: string | null
  mail_state: MailState
}
export type Message = { role: 'staff' | 'customer' | 'ai'; text: string; created_at: string }
export type Detail = {
  messages: Message[]
  needs_reply: boolean
  email: string
  name: string | null
  mail_state: MailState
  email_sent?: boolean
}

export function formatChatTime(value: string): string {
  return new Date(value).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
