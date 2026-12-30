import type { SupabaseClient } from '@supabase/supabase-js'

export type Store = {
  id: string
  name: string
  phone_number: string | null
  web_phone_enabled: boolean
}
export type Contact = { line_url: string | null; phone: string | null }

/** AIが答えられないときの連絡先。LINEがあればLINEだけ、なければ店が公開を選んだ電話番号を返す。 */
export async function storeContact(
  db: SupabaseClient,
  store: Store,
  question: string,
): Promise<Contact> {
  const { data } = await db.from('line_accounts').select('bot_id').eq(
    'store_id',
    store.id,
  ).maybeSingle()
  if (data?.bot_id) {
    return {
      line_url: 'https://line.me/R/oaMessage/' +
        encodeURIComponent(data.bot_id) + '/?' + encodeURIComponent(question),
      phone: null,
    }
  }
  const phone = store.web_phone_enabled && store.phone_number?.trim() ? store.phone_number.trim() : null
  return { line_url: null, phone }
}

/** 答えられなかった質問を店に残す。保存できなくても、お客様への案内は止めない。 */
export async function saveQuestion(
  db: SupabaseClient,
  storeId: string,
  question: string,
): Promise<void> {
  try {
    const { error } = await db.rpc('save_web_question', {
      p_store_id: storeId,
      p_question: question,
    })
    if (error) throw error
  } catch (e) {
    console.error('Question save failed')
  }
}
