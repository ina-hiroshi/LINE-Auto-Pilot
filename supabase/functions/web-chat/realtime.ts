/** お客様の画面に、読み直しの合図だけを送る。会話の内容は載せない。 */
export async function ping(threadId: string): Promise<void> {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return

  try {
    await fetch(url + '/realtime/v1/api/broadcast', {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            topic: 'web-chat-' + threadId,
            event: 'update',
            payload: {},
          },
        ],
      }),
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    // 返信は保存済みのため、何もしない
  }
}
