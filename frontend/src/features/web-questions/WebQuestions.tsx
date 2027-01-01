import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

type Question = { id: string; question: string; times: number }

/** AIが答えられなかった質問に、店が答えを書き足す欄。答えはAIの資料に入る。 */
type Props = { storeId: string; /** 答えがAIの資料に入ったとき */ onSaved: () => void }
export default function WebQuestions({ storeId, onSaved }: Props) {
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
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
        setError('AIの資料が上限の8,000文字に達しています。「AI学習データ」の資料を減らしてから保存してください。')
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
    onSaved()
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

  const empty = questions?.length === 0

  return (
    <section aria-labelledby='web-questions'>
      <h3 id='web-questions' className='text-lg font-bold text-gray-900'>Webチャットで答えられなかった質問</h3>
      <p className='mt-1 max-w-3xl text-sm leading-relaxed text-gray-600'>
        答えを書いて保存すると、次からAIがその内容で答えます。質問した方への返信にはなりません。質問の文もAIの資料に入るので、おかしな内容がないか確かめてから保存してください。
      </p>
      {error && <p role='alert' className='mt-3 text-sm font-bold text-red-700'>{error}</p>}
      <p role='status' className='mt-3 text-sm text-gray-700 empty:mt-0'>{notice}</p>
      {empty && <p className='mt-6 text-sm text-gray-600'>いまはありません。AIが答えられない質問が届くと、ここに出ます。</p>}
      {questions && questions.length > 0 && (
        <ul className='max-w-3xl divide-y divide-gray-200 border-b border-gray-200'>
          {questions.map((item) => (
            <li key={item.id} className='space-y-3 py-5'>
              <div className='flex items-start justify-between gap-4'>
                <p className='font-bold text-gray-900 break-words min-w-0'>{item.question}</p>
                <span className='shrink-0 text-sm text-gray-600'>{`${item.times}回`}</span>
              </div>
              <textarea
                aria-label={`「${item.question}」への答え`}
                rows={3}
                maxLength={1000}
                className='w-full rounded-lg border border-gray-300 p-3 text-base'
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
                  className='min-h-11 px-4 font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-50'
                >
                  一覧から外す
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
