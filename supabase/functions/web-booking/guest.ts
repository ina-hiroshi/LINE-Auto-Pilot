import type { SupabaseClientType } from '../_shared/types.ts'
import { ClientVisibleError } from '../_shared/error-utils.ts'

export type Guest = {
  id: string
  email: string
  name: string | null
  version: number
  mailState: string | null
  userId: string
  token: string
}

const encode = (value: string) => new TextEncoder().encode(value)
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('')

export async function sign(...parts: string[]): Promise<string> {
  const secret = Deno.env.get('WEB_BOOKING_SECRET') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!secret) {
    throw new Error('Missing authentication secret')
  }
  const key = await crypto.subtle.importKey(
    'raw',
    encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encode(JSON.stringify(parts)),
  )
  return hex(signature)
}

export async function issueToken(guestId: string, version: number): Promise<string> {
  return guestId + '.' + await sign('guest', guestId, String(version))
}

export async function findGuest(db: SupabaseClientType, storeId: string, token: unknown): Promise<Guest | null> {
  if (typeof token !== 'string' || !/^[0-9a-f-]{36}\.[0-9a-f]{64}$/.test(token)) return null
  const { data, error } = await db.from('web_booking_guests').select(
    'id,email,name,key_version,mail_state,stores!inner(web_enabled)',
  ).eq('id', token.slice(0, 36)).eq('store_id', storeId).eq('stores.web_enabled', true).maybeSingle()
  if (error) throw new Error('Guest lookup failed')
  if (!data) return null
  const expected = await issueToken(data.id, data.key_version)
  let diff = 0
  for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i)
  if (diff !== 0) return null
  return {
    id: data.id,
    email: data.email,
    name: data.name,
    version: data.key_version,
    mailState: data.mail_state,
    userId: 'MANUAL_WEB_' + data.id,
    token,
  }
}

export function normalizeEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) {
    throw new ClientVisibleError('メールアドレスを確認してください')
  }
  return email
}

export function guestName(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  if (trimmed === '') {
    return null
  }
  if (trimmed.length > 80) {
    throw new ClientVisibleError('お名前を確認してください')
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new ClientVisibleError('お名前を確認してください')
  }
  return trimmed
}

export function storeLink(storeId: string, page: 'book' | 'chat', token: string) {
  return 'https://itoguchi-app.jp/s/' + storeId + '/' + page + '#t=' + token
}

export async function deliver(email: string, subject: string, text: string): Promise<string | null> {
  const key = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('RESEND_FROM_EMAIL')
  if (!key || !from) return null

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [email], subject, text }),
      signal: AbortSignal.timeout(10000),
    })

    if (!response.ok) return null

    const json = await response.json()
    if (typeof json.id === 'string') {
      return json.id
    }
    return ''
  } catch {
    return null
  }
}

export async function sendMail(email: string, subject: string, text: string): Promise<boolean> {
  return await deliver(email, subject, text) !== null
}

export async function mailGuest(db: SupabaseClientType, guest: Guest, subject: string, text: string): Promise<boolean> {
  const id = await deliver(guest.email, subject, text)
  await db.from('web_booking_guests').update({ mail_id: id, mail_state: id === null ? 'failed' : 'sent' }).eq('id', guest.id)
  return id !== null
}

export async function allowMail(db: SupabaseClientType, storeId: string, email: string, ip: string): Promise<void> {
  const { data, error } = await db.rpc('web_guest_allow', { p_store: storeId, p_email: email, p_ip: ip })
  if (error) throw new Error('Mail limit failed')
  if (data !== true) throw new ClientVisibleError('時間をおいてから再度お試しください', 429)
}

export async function createGuest(
  db: SupabaseClientType,
  storeId: string,
  input: Record<string, unknown>,
  ip: string,
): Promise<Guest> {
  if (input.consent !== true) throw new ClientVisibleError('プライバシーポリシーへの同意が必要です')
  const email = normalizeEmail(input.email)
  const name = guestName(input.name)
  const { data, error } = await db.rpc('web_guest_create', { p_store: storeId, p_email: email, p_name: name, p_ip: ip })
  if (error) throw new Error('Guest creation failed')
  if (!data) throw new ClientVisibleError('時間をおいてから再度お試しください', 429)
  return { id: data, email, name, version: 1, mailState: null, userId: 'MANUAL_WEB_' + data, token: await issueToken(data, 1) }
}

export async function changeEmail(
  db: SupabaseClientType,
  storeId: string,
  guest: Guest,
  email: unknown,
  ip: string,
): Promise<Guest> {
  const address = normalizeEmail(email)
  const { data, error } = await db.rpc('web_guest_email', { p_guest: guest.id, p_store: storeId, p_email: address, p_ip: ip })
  if (error) throw new Error('Guest update failed')
  if (!data) throw new ClientVisibleError('時間をおいてから再度お試しください', 429)
  return { ...guest, email: address, version: data, mailState: null, token: await issueToken(guest.id, data) }
}
