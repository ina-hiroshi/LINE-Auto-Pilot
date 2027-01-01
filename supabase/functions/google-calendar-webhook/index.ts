// Using Deno.serve instead of @std/http/server
import { createClient } from '@supabase/supabase-js'
import { calendarAccessToken, readCalendarChanges } from '../_shared/calendar-watch.ts'
import { applyCalendarEvent } from './sync.ts'

console.log("Google Calendar Webhook Initialized")

Deno.serve(async (req: Request) => {
  try {
    // 1. Verify Request Headers
    const channelId = req.headers.get('x-goog-channel-id')
    const resourceId = req.headers.get('x-goog-resource-id')
    const resourceState = req.headers.get('x-goog-resource-state')
    const channelToken = req.headers.get('x-goog-channel-token')
    const _channelExpiration = req.headers.get('x-goog-channel-expiration') // For future use

    console.log(`Received Webhook: Channel=${channelId}, State=${resourceState}`)

    if (!channelId || !resourceId) {
      return new Response('Missing Headers', { status: 400 })
    }

    // Handle 'sync' state (initial verification)
    if (resourceState === 'sync') {
      console.log('Sync notification received. Channel verified.')
      return new Response('OK', { status: 200 })
    }

    // Only process 'exists' state (actual changes)
    if (resourceState !== 'exists') {
      return new Response('Ignored state', { status: 200 })
    }

    // 2. Initialize Supabase Admin Client
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // 3. Find Settings by Channel ID
    const { data: settings, error: settingsError } = await supabase
      .from('google_calendar_settings')
      .select('*, profiles:user_id(id)')
      .eq('channel_id', channelId)
      .single()

    if (settingsError || !settings) {
      console.error('Settings not found for channel:', channelId)
      // Return 200 to stop Google from retrying if channel is invalid
      return new Response('Channel not found', { status: 200 })
    }

    // x-goog-channel-id は watch 開始時にこちらが発行した値だが、リクエスト
    // ヘッダは呼び出し側が自由に詐称できるため、これだけでは「本当にGoogle
    // からの通知か」の証明にならない。watch開始時にだけ知り得るトークンが
    // 一致するかを見て初めて、なりすましリクエストによる不要な再同期・
    // データ操作を防げる（Google公式が推奨する検証方法）。
    if (!settings.channel_token || channelToken !== settings.channel_token) {
      console.error('Channel token mismatch for channel:', channelId)
      return new Response('Invalid channel token', { status: 403 })
    }

    // 4. Googleカレンダーは持ち主ごとに1つなので、持ち主のすべての店の予約を対象にする
    const { data: stores, error: storeError } = await supabase.from('stores').select('id').eq('owner_id', settings.user_id)
    if (storeError) throw storeError
    if (!stores?.length) return new Response('Store not found', { status: 200 })

    // 5. 前回からの変更を読む。続きが期限切れなら、今より先の予定をすべて読み直す
    const accessToken = await calendarAccessToken(settings.refresh_token)
    const changes = await readCalendarChanges(accessToken, settings.calendar_id, settings.sync_token) ??
      await readCalendarChanges(accessToken, settings.calendar_id, null)
    if (!changes) throw new Error('Calendar changes are unavailable')

    // 6. 途中で失敗したら続きの位置を進めず、Google の再送でやり直す
    const storeIds = stores.map((store) => store.id)
    for (const event of changes.events) await applyCalendarEvent(supabase, storeIds, event)
    if (changes.nextSyncToken) {
      const { error } = await supabase.from('google_calendar_settings')
        .update({ sync_token: changes.nextSyncToken }).eq('id', settings.id).eq('channel_id', channelId)
      if (error) throw error
    }
    return new Response('Sync Completed', { status: 200 })

  } catch (e) {
    console.error('Webhook Error:', e)
    return new Response('Internal Error', { status: 500 })
  }
})
