import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Conversation } from '../features/web-inbox/Conversation'
import { ThreadList } from '../features/web-inbox/ThreadList'
import type { Detail, Thread } from '../features/web-inbox/types'
import { supabase } from '../lib/supabase'

async function call<T>(storeId: string, action: string, fields: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('web-chat', { body: { ...fields, action, store_id: storeId } })
  if (error || !data) throw new Error('web-chat failed')
  return data as T
}

export default function WebInboxPage() {
  const [params, setParams] = useSearchParams()
  const selected = params.get('thread') ?? ''
  const [storeId, setStoreId] = useState('')
  const [threads, setThreads] = useState<Thread[] | null>(null)
  const [detail, setDetail] = useState<{ id: string; data: Detail } | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const draft = drafts[selected] ?? ''
  const setDraft = (value: string) => setDrafts((previous) => ({ ...previous, [selected]: value }))

  useEffect(() => {
    let active = true
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data, error } = await supabase.from('stores').select('id').eq('owner_id', user.id).single()
      if (!active) return
      if (error || !data) setError('店舗の情報を読み込めませんでした。')
      else setStoreId(data.id)
    })()
    return () => {
      active = false
    }
  }, [])

  const refresh = useCallback(async () => {
    if (!storeId) return
    try {
      const [list, data] = await Promise.all([
        call<{ threads: Thread[] }>(storeId, 'inbox'),
        selected ? call<Detail>(storeId, 'thread', { thread_id: selected }) : null,
      ])
      setThreads(list.threads)
      setDetail(data && { id: selected, data })
      setError('')
    } catch {
      setError('相談を読み込めませんでした。')
    }
  }, [storeId, selected])

  // 開いている間は、新着と返信をその場で反映する。
  useEffect(() => {
    if (!storeId) return
    void refresh()
    const channel = supabase.channel('web-inbox-' + storeId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'web_chat_threads', filter: 'store_id=eq.' + storeId },
        () => void refresh(),
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [storeId, refresh])

  async function act(action: 'reply' | 'resend' | 'done') {
    const message = draft.trim()
    if (busy || !selected || (action === 'reply' && !message)) return
    if ([...message].length > 500 && action === 'reply') return setError('返信は500文字以内で入力してください。')
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await call<Partial<Detail>>(storeId, action, {
        thread_id: selected,
        ...(action === 'reply' ? { message } : {}),
      })
      if (action === 'reply') setDraft('')
      await refresh()
      if (action === 'done') setNotice('対応済みにしました。')
      else if (result.email_sent) setNotice('返信をお客様のメールに送りました。')
      else setError('返信は保存しましたが、メールを送れませんでした。「メールを再送する」を押してください。')
    } catch {
      setError('処理できませんでした。もう一度お試しください。')
    } finally {
      setBusy(false)
    }
  }

  const open = detail?.id === selected ? detail.data : null
  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-4 p-4 sm:p-8">
      <h1 className="text-2xl font-bold text-slate-900">Web相談</h1>
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      <p role="status" className="text-sm text-slate-700">{notice}</p>
      {threads === null && !error && <p className="text-slate-600">読み込み中</p>}
      {threads?.length === 0 && <p className="text-slate-600">相談はまだありません。</p>}
      {threads && threads.length > 0 && (
        <div className="grid min-h-0 flex-1 gap-6 md:grid-cols-[minmax(240px,340px)_minmax(0,1fr)]">
          <div className={selected ? 'hidden min-h-0 overflow-y-auto md:block' : 'min-h-0 overflow-y-auto'}>
            <ThreadList
              threads={threads}
              selected={selected}
              onSelect={(id) => {
                setNotice('')
                setParams({ thread: id })
              }}
            />
          </div>
          {selected && (
            <div className="flex min-h-0 flex-col gap-2">
              <button
                type="button"
                onClick={() => setParams({})}
                className="min-h-11 self-start px-2 font-bold text-primary-700 md:hidden"
              >
                一覧に戻る
              </button>
              {open
                ? (
                  <Conversation
                    detail={open}
                    draft={draft}
                    busy={busy}
                    setDraft={setDraft}
                    onReply={() => void act('reply')}
                    onResend={() => void act('resend')}
                    onDone={() => void act('done')}
                  />
                )
                : <p className="text-slate-600">読み込み中</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
