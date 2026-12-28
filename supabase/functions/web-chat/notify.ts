import type { SupabaseClient } from '@supabase/supabase-js'
import { sendMail } from '../web-booking/guest.ts'

export async function notifyOwner(db: SupabaseClient, ownerId: string): Promise<boolean> {
  try {
    const { data: { user }, error } = await db.auth.admin.getUserById(ownerId)
    if (error || !user?.email) return false
    const text = 'メニューの「Web相談」を開いて、返信してください。\nhttps://itoguchi-app.jp/web-inbox'
    return sendMail(user.email, 'お客様から相談が届きました', text)
  } catch {
    return false
  }
}
