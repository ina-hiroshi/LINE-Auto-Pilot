import type { SupabaseClient } from '@supabase/supabase-js'
import { ClientVisibleError } from '../_shared/error-utils.ts'
import { createGuest, findGuest, type Guest, mailGuest, sign, storeLink } from '../web-booking/guest.ts'
import { chatMessage } from './message.ts'
import { notifyOwner } from './notify.ts'

export type Store = { id: string; name: string; owner_id: string }
type HistoryItem = { role: 'customer' | 'ai'; text: string }

export async function verifiedHistory(storeId: string, value: unknown): Promise<HistoryItem[]> {
  if (!Array.isArray(value)) return []
  const items: HistoryItem[] = []
  // 1時間30件の上限に、今回の質問を含めて収める。
  for (const entry of value.slice(-29)) {
    const { q, a, sig } = (entry ?? {}) as Record<string, unknown>
    if (typeof q !== 'string' || typeof a !== 'string' || typeof sig !== 'string') continue
    // AIの回答を書き換えたものは店に渡さない。
    if (sig !== await sign('ai', storeId, q, a)) continue
    items.push({ role: 'customer', text: q }, { role: 'ai', text: a })
  }
  return items
}

export async function conversation(db: SupabaseClient, storeId: string, guest: Guest) {
  const thread = await db.from('web_chat_threads').select('id').eq('store_id', storeId).eq('guest_id', guest.id).maybeSingle()
  if (thread.error) throw new Error('Thread lookup failed')
  if (!thread.data) return { messages: [], thread_id: null, email: guest.email, mail_state: guest.mailState }
  const messages = await db.from('web_chat_messages').select('role,text,created_at').eq('thread_id', thread.data.id).order('id', {
    ascending: false,
  }).limit(200)
  if (messages.error) throw new Error('Message lookup failed')
  return { messages: messages.data.reverse(), thread_id: thread.data.id, email: guest.email, mail_state: guest.mailState }
}

function receipt(store: Store, token: string) {
  return [
    store.name,
    'お店に質問を送りました。返信はこのメールアドレスにお届けします。',
    '',
    '質問の内容と返信は、こちらからも確認できます。',
    storeLink(store.id, 'chat', token),
    '',
    '心当たりがない場合は、このメールを破棄してください。',
  ].join('\n')
}

export async function sendQuestion(
  db: SupabaseClient,
  store: Store,
  body: Record<string, unknown>,
  message: string,
  ip: string,
) {
  const created = body.token === undefined
  const guest = created ? await createGuest(db, store.id, body, ip) : await findGuest(db, store.id, body.token)
  if (!guest) throw new ClientVisibleError('もう一度質問を送ってください', 401)
  const { data, error } = await db.rpc('append_web_chat', {
    p_store_id: store.id,
    p_guest_id: guest.id,
    p_thread_id: null,
    p_owner_id: null,
    p_text: message,
    p_history: await verifiedHistory(store.id, body.history),
  })
  if (error || !data) {
    if (created) await db.from('web_booking_guests').delete().eq('id', guest.id)
    if (error?.message === 'web_chat_limit') throw new ClientVisibleError('時間をおいてから再度お試しください', 429)
    if (error) throw new Error('Question save failed')
    throw new ClientVisibleError('この店舗には送信できません', 404)
  }
  const email_sent = created ? await mailGuest(db, guest, 'お店に質問を送りました', receipt(store, guest.token)) : undefined
  await notifyOwner(db, store.owner_id)
  const result = await conversation(db, store.id, guest)
  return created ? { ...result, mail_state: email_sent ? 'sent' : 'failed', token: guest.token, email_sent } : result
}
