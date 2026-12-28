/** Resend（Svix）の署名を確かめる。https://docs.svix.com/receiving/verifying-payloads/how-manual */
export async function verifyWebhook(secret: string, headers: Headers, body: string, now: number): Promise<boolean> {
  const id = headers.get('svix-id')
  const time = headers.get('svix-timestamp')
  const signatures = headers.get('svix-signature')
  if (!id || !time || !signatures) return false
  if (!(Math.abs(now / 1000 - Number(time)) <= 300)) return false
  const bytes = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey(
    'raw',
    bytes(secret.replace('whsec_', '')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const data = new TextEncoder().encode(id + '.' + time + '.' + body)
  for (const sig of signatures.split(' ')) {
    if (sig.startsWith('v1,')) {
      try {
        if (await crypto.subtle.verify('HMAC', key, bytes(sig.slice(3)), data)) return true
      } catch {}
    }
  }
  return false
}
