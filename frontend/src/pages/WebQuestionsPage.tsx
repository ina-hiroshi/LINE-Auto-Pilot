import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Question = { id: string; question: string; times: number }

/** AIが答えられなかった質問に、店が答えを書き足す画面。答えはAIの資料に入る。 */
export default function WebQuestionsPage() {
  const [storeId, setStoreId] = useState('')
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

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
    const { data, error } = await supabase.from('web_questions').select('id,question,times').eq('store_id', storeId).order(
      'updated_at',
      { ascending: false },
    )
    if (error || !data) {
      setError('質問を読み込めませんでした。')
      return
    }
    setQuestions(data)
    window.dispatchEvent(new Event('web-store-updated'))
  }, [storeId])

  useEffect(() => {
    if (!storeId) return
    void (async () => {
      await refresh()
    })()
    const channel = supabase.channel('web-questions-' + storeId).on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'web_questions', filter: 'store_id=eq.' + storeId },
      () => void refresh(),
    ).subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [storeId, refresh])

  async function save(id: string) {
    const answer = (answers[id] ?? '').trim()
    if (!answer || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    const { data, error } = await supabase.rpc('answer_web_question', { p_id: id, p_answer: answer })
    setBusy(false)
    if (error) {
      if (error.message.includes('knowledge_full')) {
        setError('AIの資料が上限の8,000文字に達しています。「自動応答」で資料を減らしてから保存してください。')
      } else {
        setError('保存できませんでした。もう一度お試しください。')
      }
      return
    }
    if (data !== true) {
      setError('この質問は一覧にありません。')
      await refresh()
      return
    }
    setNotice('保存しました。次からAIがこの内容で答えます。')
    await refresh()
  }

  async function remove(id: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    const { error } = await supabase.from('web_questions').delete().eq('id', id)
    setBusy(false)
    if (error) {
      setError('一覧から外せませんでした。もう一度お試しください。')
      return
    }
    await refresh()
  }

  return (
    <div className='mx-auto max-w-3xl space-y-6 p-4 sm:p-8'>
      <div className='space-y-2'>
        <h1 className='text-2xl font-bold text-slate-900'>答えられなかった質問</h1>
        <p className='text-sm text-slate-700'>
          答えを書いて保存すると、次からAIがその内容で答えます。質問した方への返信にはなりません。
        </p>
      </div>
      {error && <p role='alert' className='text-sm font-bold text-red-700'>{error}</p>}
      <p role='status' className='text-sm text-slate-700'>{notice}</p>
      {questions === null && !error && <p className='text-slate-600'>読み込み中</p>}
      {questions?.length === 0 && <p className='text-slate-600'>答えられなかった質問はありません。</p>}
      {questions && questions.length > 0 && (
        <ul className='divide-y divide-slate-200'>
          {questions.map((item) => (
            <li key={item.id} className='space-y-3 py-5'>
              <div className='flex items-start justify-between gap-4'>
                <p className='font-bold text-slate-900 break-words min-w-0'>{item.question}</p>
                <span className='shrink-0 text-sm text-slate-600'>{`${item.times}回`}</span>
              </div>
              <textarea
                aria-label={`「${item.question}」への答え`}
                rows={3}
                maxLength={1000}
                className='w-full rounded-lg border border-slate-300 p-3 text-base'
                placeholder='例：店の前に2台分あります。'
                value={answers[item.id] ?? ''}
                onChange={(event) => setAnswers((previous) => ({ ...previous, [item.id]: event.target.value }))}
              />
              <div className='flex flex-wrap gap-2'>
                <button
                  type='button'
                  onClick={() => void save(item.id)}
                  disabled={busy || !answers[item.id]?.trim()}
                  className='min-h-11 rounded-lg bg-primary-700 px-4 font-bold text-white disabled:opacity-50'
                >
                  答えを保存する
                </button>
                <button
                  type='button'
                  onClick={() => void remove(item.id)}
                  disabled={busy}
                  className='min-h-11 px-4 font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50'
                >
                  一覧から外す
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
