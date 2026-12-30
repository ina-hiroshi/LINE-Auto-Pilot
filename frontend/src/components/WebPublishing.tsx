import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

function publicLinks(origin: string, storeId: string) {
  const encodedStoreId = encodeURIComponent(storeId)
  const base = `${origin}/s/${encodedStoreId}`

  const links = [
    { label: '店舗ページ', url: base, html: `<a href="${base}">店舗ページ</a>` },
    { label: '予約ページ', url: `${base}/book`, html: `<a href="${base}/book">予約ページ</a>` },
    { label: 'チャット', url: `${base}/chat`, html: `<a href="${base}/chat">チャット</a>` },
  ]

  return links
}

export default function WebPublishing({ storeId }: { storeId: string }) {
  return <Publishing key={storeId} storeId={storeId} />
}

function Publishing({ storeId }: { storeId: string }) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [phone, setPhone] = useState<{ number: string; shown: boolean }>({ number: '', shown: false })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const links = publicLinks(window.location.origin, storeId)

  const run = useCallback(async (task: () => Promise<void>) => {
    setBusy(true)
    setError('')
    setNotice('')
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

  async function toggle() {
    const { data, error } = await supabase.from('stores')
      .update({ web_enabled: !enabled }).eq('id', storeId).select('web_enabled').single()
    if (error || !data) throw new Error('Store unavailable')
    setEnabled(data.web_enabled)
    window.dispatchEvent(new Event('web-store-updated'))
  }

  async function togglePhone() {
    const { data, error } = await supabase.from('stores').update({ web_phone_enabled: !phone.shown }).eq('id', storeId).select(
      'web_phone_enabled',
    ).single()
    if (error || !data) throw new Error('Store unavailable')
    setPhone({ ...phone, shown: data.web_phone_enabled === true })
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setNotice('コピーしました。')
      setError('')
    } catch {
      setError('コピーできませんでした。ブラウザの設定をご確認ください。')
    }
  }

  const button = 'min-h-11 px-3 text-sm font-medium text-cyan-800 hover:bg-cyan-50 disabled:opacity-50'
  return (
    <section className='space-y-5 py-6 text-slate-900'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h2 className='text-lg font-semibold'>Web予約・チャットページ</h2>
        {enabled === null
          ? (
            <button type='button' className={button} disabled={busy} onClick={() => void run(loadSettings)}>
              {busy ? '読み込み中' : '再読み込み'}
            </button>
          )
          : (
            <button type='button' className={button} aria-pressed={enabled} disabled={busy} onClick={() => void run(toggle)}>
              {enabled ? '公開中・非公開にする' : '非公開・公開する'}
            </button>
          )}
      </div>
      {error && <p role='alert' className='text-sm text-red-700'>{error}</p>}
      <p role='status' className='text-sm text-slate-700'>{busy ? '処理中です。' : notice}</p>
      {enabled && (
        <>
          <ul className='divide-y divide-slate-200'>
            {links.map((link) => (
              <li key={link.url} className='flex flex-wrap items-center gap-2 py-2'>
                <a
                  href={link.url}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='min-w-0 flex-1 basis-48 break-all py-3 text-cyan-800 underline'
                >
                  {link.label}
                  <span className='block text-xs text-slate-600'>{link.url}</span>
                </a>
                <button type='button' className={button} onClick={() => void copy(link.url)}>URLをコピー</button>
                <button type='button' className={button} onClick={() => void copy(link.html)}>リンクタグをコピー</button>
              </li>
            ))}
          </ul>
          {phone.number
            ? (
              <label className='flex min-h-11 items-center gap-3 text-sm'>
                <input
                  type='checkbox'
                  className='h-5 w-5'
                  checked={phone.shown}
                  disabled={busy}
                  onChange={() => void run(togglePhone)}
                />
                <span>{`AIが答えられないとき、${phone.number} をお客様に案内する`}</span>
              </label>
            )
            : (
              <p className='text-sm text-slate-700'>
                店舗の電話番号が登録されていません。登録すると、AIが答えられないときにお客様へ案内できます。
              </p>
            )}
          <Link to='/web-questions' className='inline-flex min-h-11 items-center px-3 text-sm font-bold text-cyan-800 underline'>
            答えられなかった質問を見る
          </Link>
        </>
      )}
    </section>
  )
}
