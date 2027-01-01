import { useCallback, useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { usePlan } from '../hooks/usePlan'
import AiPauseNotice from './AiPauseNotice'
import ShareLink from './ShareLink'
import Switch from './Switch'
import { webDestinations, type WebDestination, type WebDestinationId } from './webDestinations'

type Props = {
  storeId: string
  /** 右のプレビューに出すページ。公開していない間は null */
  onPreview: (page: WebDestination | null) => void
}

const startTrial = () => supabase.functions.invoke('manage-plan', { body: { action: 'published' } })

export default function WebPublishing(props: Props) {
  return <Publishing key={props.storeId} {...props} />
}

function Publishing({ storeId, onPreview }: Props) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [phone, setPhone] = useState<{ number: string; shown: boolean }>({ number: '', shown: false })
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<WebDestinationId>('home')
  const [error, setError] = useState('')
  const { hasWeb } = usePlan()
  const destinations = webDestinations(storeId, hasWeb)

  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch {
      setError('処理できませんでした。もう一度お試しください。')
    } finally {
      setBusy(false)
    }
  }, [])

  const loadSettings = useCallback(async () => {
    const { data, error } = await supabase.from('stores')
      .select('web_enabled,web_phone_enabled,phone_number').eq('id', storeId).single()
    if (error || !data) throw new Error('Store unavailable')
    setEnabled(data.web_enabled === true)
    setPhone({ number: (data.phone_number ?? '').trim(), shown: data.web_phone_enabled === true })
  }, [storeId])

  useEffect(() => {
    void run(loadSettings)
  }, [run, loadSettings])

  // 公開のときの合図が届かず、無料期間が始まっていなければ送り直す。
  useEffect(() => {
    if (!enabled) return
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data } = await supabase.from('profiles').select('plan,trial_connection_deadline').eq('id', user.id).maybeSingle()
      if (data?.plan === 'web' && data.trial_connection_deadline) await startTrial()
    })()
  }, [enabled])

  async function toggle() {
    const { data, error } = await supabase.from('stores')
      .update({ web_enabled: !enabled }).eq('id', storeId).select('web_enabled').single()
    if (error || !data) throw new Error('Store unavailable')
    setEnabled(data.web_enabled)
    window.dispatchEvent(new Event('web-store-updated'))
    // 公開を待っていた Web プランの無料期間を始める。
    if (data.web_enabled) void startTrial()
  }

  async function togglePhone() {
    const { data, error } = await supabase.from('stores').update({ web_phone_enabled: !phone.shown }).eq('id', storeId).select(
      'web_phone_enabled',
    ).single()
    if (error || !data) throw new Error('Store unavailable')
    setPhone({ ...phone, shown: data.web_phone_enabled === true })
  }

  const page = enabled ? destinations.find((d) => d.id === selected) ?? destinations[0] : null
  const pageId = page?.id ?? null
  useEffect(() => {
    onPreview(pageId ? webDestinations(storeId, true).find((d) => d.id === pageId) ?? null : null)
  }, [onPreview, pageId, storeId])

  return (
    <div className='space-y-12'>
      <section aria-labelledby='web-status' className='flex items-center justify-between gap-6'>
        <div>
          <h2 id='web-status' className='text-lg font-bold text-gray-900'>
            {enabled === null ? '読み込み中' : enabled ? '公開しています' : '公開していません'}
          </h2>
          <p className='mt-1 text-sm leading-relaxed text-gray-600'>
            {enabled ? 'リンクを開いた人は、LINEを使わずに予約できます。' : '公開すると、LINEを使わないお客様もWebから予約できます。'}
          </p>
        </div>
        {enabled === null && !busy ? (
          <button
            type='button'
            className='min-h-11 cursor-pointer px-3 text-sm font-bold text-primary-800'
            onClick={() => void run(loadSettings)}
          >
            再読み込み
          </button>
        ) : (
          <Switch
            label='お客様の画面を公開する'
            checked={enabled === true}
            disabled={busy || enabled === null}
            onChange={() => void run(toggle)}
          />
        )}
      </section>
      {error && <p role='alert' className='text-sm text-red-700'>{error}</p>}
      {enabled && <AiPauseNotice storeId={storeId} />}
      {enabled && (
        <section aria-labelledby='web-link'>
          <h2 id='web-link' className='mb-4 text-lg font-bold text-gray-900'>お客様に渡すリンク</h2>
          <ShareLink destinations={destinations} selected={selected} onSelect={setSelected} />
        </section>
      )}
      {enabled && (
        <section aria-labelledby='web-chat'>
          <h2 id='web-chat' className='mb-4 text-lg font-bold text-gray-900'>AIチャット</h2>
          {hasWeb ? (
            <div className='divide-y divide-gray-200 border-y border-gray-200'>
              <div className='flex items-center justify-between gap-6 py-3'>
                <div>
                  <p className='text-sm font-bold text-gray-900'>電話番号を案内する</p>
                  <p className='text-sm text-gray-600'>
                    {phone.number
                      ? `AIが答えられないとき、${phone.number} をお客様に見せます。`
                      : '電話番号が登録されていません。「LINE連携・設定」の基本情報で登録できます。'}
                  </p>
                </div>
                {phone.number && (
                  <Switch
                    label='電話番号を案内する'
                    checked={phone.shown}
                    disabled={busy}
                    onChange={() => void run(togglePhone)}
                  />
                )}
              </div>
              <Link to='/auto-responses?tab=questions' className='flex min-h-16 items-center justify-between gap-6 py-3 transition-colors hover:text-primary-800'>
                <span>
                  <span className='block text-sm font-bold'>AIが答えられなかった質問</span>
                  <span className='block text-sm text-gray-600'>答えを足すと、次からAIが答えます。</span>
                </span>
                <ChevronRight size={20} aria-hidden className='shrink-0 text-gray-500' />
              </Link>
            </div>
          ) : (
            <p className='text-sm text-gray-600'>
              お客様の質問にAIが答えるチャットは、Webプラン以上で使えます。
              <Link to='/line-settings?tab=plan' className='ml-2 inline-flex min-h-11 items-center font-bold text-primary-800'>
                プランを見る
              </Link>
            </p>
          )}
        </section>
      )}
    </div>
  )
}
