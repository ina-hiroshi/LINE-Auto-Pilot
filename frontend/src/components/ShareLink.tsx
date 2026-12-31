import { useState } from 'react'
import { Check, Code, Copy, ExternalLink } from 'lucide-react'
import { shortUrl, type WebDestination, type WebDestinationId } from './webDestinations'

type ShareLinkProps = { destinations: WebDestination[]; selected: WebDestinationId; onSelect: (id: WebDestinationId) => void }

/** 行き先を1つ選び、そのURLを渡す。選んだページは右のプレビューにも出る。 */
export default function ShareLink({ destinations, selected, onSelect }: ShareLinkProps) {
  const [copied, setCopied] = useState<'url' | 'html' | null>(null)
  const [failed, setFailed] = useState(false)
  const current = destinations.find((d) => d.id === selected) ?? destinations[0]
  const url = window.location.origin + current.path

  async function copy(kind: 'url' | 'html') {
    try {
      await navigator.clipboard.writeText(kind === 'url' ? url : `<a href="${url}">${current.label}</a>`)
      setCopied(kind)
      setFailed(false)
    } catch {
      setCopied(null)
      setFailed(true)
    }
  }

  return (
    <div className='space-y-4'>
      <div role='radiogroup' aria-label='お客様に渡すページ' className='flex rounded-lg bg-gray-200/70 p-1'>
        {destinations.map((d) => (
          <label key={d.id} className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-sm font-bold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary-600 ${d.id === current.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>
            <input type='radio' name='web-destination' className='sr-only' checked={d.id === current.id} onChange={() => { setCopied(null); onSelect(d.id) }} />
            {d.label}
          </label>
        ))}
      </div>
      <p className='text-sm leading-relaxed text-gray-600'>{current.hint}</p>
      <div className='flex flex-col gap-2 sm:flex-row sm:items-center'>
        <p title={url} className='min-w-0 flex-1 truncate font-mono text-base text-gray-900'>{shortUrl(window.location.origin, current.path)}</p>
        <button type='button' onClick={() => void copy('url')} className='inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary-700 px-5 text-sm font-bold text-white transition-colors hover:bg-primary-800'>
          {copied === 'url' ? <><Check size={16} aria-hidden />コピーしました</> : <><Copy size={16} aria-hidden />URLをコピー</>}
        </button>
      </div>
      <div className='flex flex-wrap gap-x-6'>
        <a href={url} target='_blank' rel='noopener noreferrer' className='inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-primary-800 transition-colors hover:text-primary-950'>
          <ExternalLink size={16} aria-hidden />ページを開く
        </a>
        <button type='button' onClick={() => void copy('html')} className='inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-primary-800 transition-colors hover:text-primary-950'>
          <Code size={16} aria-hidden />
          {copied === 'html' ? 'HTMLをコピーしました' : 'ホームページ用のHTMLをコピー'}
        </button>
      </div>
      {failed && <p role='alert' className='text-sm text-red-700'>コピーできませんでした。ブラウザの設定をご確認ください。</p>}
    </div>
  )
}
