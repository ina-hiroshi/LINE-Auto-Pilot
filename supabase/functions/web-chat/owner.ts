import type { SupabaseClient } from '@supabase/supabase-js'
import { ClientVisibleError } from '../_shared/error-utils.ts'
import { type Guest, issueToken, mailGuest, storeLink } from '../web-booking/guest.ts'
import type { Store } from './customer.ts'
import { ping } from './realtime.ts'

export async function inbox(db: SupabaseClient, storeId: string) {
  const { data, error } = await db.from('web_chat_threads').select(
    'id,preview,updated_at,needs_reply,guest:web_booking_guests!inner(email,name,mail_state)',
  ).eq('store_id', storeId).order('needs_reply', { ascending: false }).order('updated_at', { ascending: false }).limit(100)
  if (error) throw new Error('Inbox lookup failed')
  return {
    threads: data.map((row) => ({
      id: row.id,
      preview: row.preview,
      updated_at: row.updated_at,
      needs_reply: row.needs_reply,
      email: (row.guest as unknown as { email: string; name: string | null; mail_state: string | null }).email,
      name: (row.guest as unknown as { email: string; name: string | null; mail_state: string | null }).name,
      mail_state: (row.guest as unknown as { email: string; name: string | null; mail_state: string | null }).mail_state,
    })),
  }
}

async function findThread(db: SupabaseClient, storeId: string, threadId: string) {
  const { data, error } = await db.from('web_chat_threads')
    .select('id,needs_reply,guest:web_booking_guests!inner(id,email,name,key_version,mail_state)')
    .eq('id', threadId).eq('store_id', storeId).maybeSingle()
  if (error) throw new Error('Thread lookup failed')
  if (!data) throw new ClientVisibleError('相談が見つかりません', 404)
  const row = data.guest as unknown as {
    id: string
    email: string
    name: string | null
    key_version: number
    mail_state: string | null
  }
  const guest: Guest = {
    id: row.id,
    email: row.email,
    name: row.name,
    version: row.key_version,
    mailState: row.mail_state,
    userId: 'MANUAL_WEB_' + row.id,
    token: await issueToken(row.id, row.key_version),
  }
  return { needsReply: data.needs_reply as boolean, guest }
}

export async function thread(db: SupabaseClient, storeId: string, threadId: string) {
  const { needsReply, guest } = await findThread(db, storeId, threadId)
  const { data, error } = await db.from('web_chat_messages').select('role,text,created_at').eq('thread_id', threadId).order(
    'id',
    { ascending: false },
  ).limit(200)
  if (error) throw new Error('Message lookup failed')
  return { messages: data.reverse(), needs_reply: needsReply, email: guest.email, name: guest.name, mail_state: guest.mailState }
}

async function mailReply(db: SupabaseClient, store: Store, threadId: string, guest: Guest, text: string) {
  const body = [
    store.name,
    'お店からの返信です。',
    '',
    text,
    '',
    '続けて質問するときは、こちらを開いてください。',
    storeLink(store.id, 'chat', guest.token),
  ].join('\n')
  const sent = await mailGuest(db, guest, store.name + 'から返信が届きました', body)
  if (!sent) {
    const { error } = await db.from('web_chat_threads').update({ needs_reply: true }).eq('id', threadId).eq('store_id', store.id)
    if (error) throw new Error('Thread update failed')
  }
  return sent
}

export async function reply(db: SupabaseClient, store: Store, threadId: string, text: string) {
  const { guest } = await findThread(db, store.id, threadId)
  const { data, error } = await db.rpc('append_web_chat', {
    p_store_id: store.id,
    p_guest_id: null,
    p_thread_id: threadId,
    p_owner_id: store.owner_id,
    p_text: text,
  })
  if (error) {
    if (error?.message === 'web_chat_limit') throw new ClientVisibleError('時間をおいてから再度お試しください', 429)
    throw new Error('Reply save failed')
  }
  if (!data) throw new ClientVisibleError('相談が見つかりません', 404)
  const email_sent = await mailReply(db, store, threadId, guest, text)
  await ping(threadId)
  return { ...await thread(db, store.id, threadId), email_sent }
}

export async function resend(db: SupabaseClient, store: Store, threadId: string) {
  const { guest, needsReply } = await findThread(db, store.id, threadId)
  if (!needsReply) throw new ClientVisibleError('この返信は送信済みです', 409)
  const lastMessage = await db.from('web_chat_messages').select('text').eq('thread_id', threadId).eq('role', 'staff').order(
    'id',
    { ascending: false },
  ).limit(1).maybeSingle()
  if (lastMessage.error) throw new Error('Message lookup failed')
  if (!lastMessage.data) throw new ClientVisibleError('再送する返信がありません', 404)
  const email_sent = await mailReply(db, store, threadId, guest, lastMessage.data.text)
  if (email_sent) await done(db, store.id, threadId)
  return { ...await thread(db, store.id, threadId), email_sent }
}

export async function done(db: SupabaseClient, storeId: string, threadId: string) {
  const { error } = await db.from('web_chat_threads').update({ needs_reply: false }).eq('id', threadId).eq('store_id', storeId)
  if (error) throw new Error('Thread update failed')
  return { success: true }
}
