import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { recordSiteClick } from '../lib/sitePageViews'
import { MONITOR_CHAT_URL } from '../components/site/siteData'

// 固有のオリジンで実行し、通常版のセッション、保存領域、外部 API から切り離す。
const documentHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${window.location.origin}/monitor-store.js; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0"><div id="root">管理画面を読み込んでいます…</div>
<script src="/monitor-store.js"></script></body></html>`

export default function MonitorDemo() {
  const [version, reset] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  const navigate = useNavigate()
  useEffect(() => recordSiteClick('monitor_demo'), [])
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (event.source === frame.current?.contentWindow && event.data === 'demo:exit') navigate('/monitor')
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [navigate])
  return (
    <main className="flex h-dvh flex-col bg-primary-950 text-white">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 px-3 text-sm sm:px-5">
        <Link to="/monitor" className="flex min-h-11 items-center gap-1"><ArrowLeft size={16} />募集に戻る</Link>
        <p className="order-last w-full pb-2 text-center text-xs sm:order-none sm:w-auto sm:pb-0">
          体験版です。変更はこの画面だけに反映されます。実際の送信や決済はできません。個人情報は入力しないでください。
        </p>
        <button className="flex min-h-11 items-center gap-1" onClick={() => reset(v => v + 1)}>
          <RotateCcw size={15} />最初に戻す
        </button>
        <a onClick={() => recordSiteClick('monitor_consult')} href={MONITOR_CHAT_URL} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center font-bold">LINEで相談</a>
      </header>
      <iframe key={version} ref={frame} title="IToguchi 管理画面の体験版" className="min-h-0 w-full flex-1 bg-white"
        sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={documentHtml} />
    </main>
  )
}
