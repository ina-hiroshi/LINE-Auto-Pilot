import { Link, useNavigate } from 'react-router-dom'
import BookingExample from '../components/site/monitor/BookingExample'
import { ArrowRight, LayoutDashboard, MessageCircle } from 'lucide-react'
import SiteShell from '../components/site/SiteShell'
import { LINE_DEMO_URL, MONITOR_CHAT_URL, PLANS, SETUP_SERVICE_PRICE } from '../components/site/siteData'
import { recordSiteClick } from '../lib/sitePageViews'
import { useMonitorCapacity } from '../lib/useMonitorCapacity'
import { btnOutline, btnPrimary, textLink } from '../components/site/ui'

/**
 * モニター特典の説明ページ。広告の着地点。
 *
 * 以前はここに独立した申込フォームがあったが、申込者が登録前で user_id を
 * 持たないため、設定代行（setup_service_orders.user_id が必須）へ引き渡せず、
 * 管理者がメールアドレスで手動照合する必要があった。
 * 申込はプラン選択前のモニター確認画面へ移し、
 * このページは訴求と導線に専念する。
 */

export default function MonitorApplication() {
  const navigate = useNavigate()
  // API呼び出しが失敗した場合はバッジ自体を出さない（訴求のためにダミー値は出さない）。
  const capacity = useMonitorCapacity()

  // 登録フォームはトップページの #auth セクション。
  // 他の機能ページと同じ遷移方法に合わせる。
  const goToSignup = () => {
    recordSiteClick('signup')
    // モニター申込導線への遷移。真の申込完了（登録後のインタビュー協力同意)
    // より手前だが、広告経由の見込み度を測る指標としてLeadを発火する。
    ;(window as unknown as { fbq?: (...args: unknown[]) => void }).fbq?.('track', 'Lead')
    // /monitor 経由の初訪問者はデフォルトのログインタブでは新規登録フォームに
    // 辿り着けないため、新規登録タブを既定表示にするフラグを渡す。
    navigate('/', { state: { scrollTo: 'auth', authMode: 'signup' } })
  }

  // LINE友だち追加は外部サイト(line.me)への遷移。新規タブで開くため
  // goToSignup と違いページ遷移とfbq発火が競合する心配はない。
  const trackDemoClick = () => {
    recordSiteClick('line_demo')
    ;(window as unknown as { fbq?: (...args: unknown[]) => void }).fbq?.('track', 'Lead')
  }

  const lineButton = (
    <a href={LINE_DEMO_URL} target="_blank" rel="noopener noreferrer" onClick={trackDemoClick} className={btnOutline}>
      <span className="size-2 rounded-full bg-[#06C755]" aria-hidden="true" />
      LINEを友だち追加して試す
    </a>
  )

  const signup = (
    <button type="button" onClick={goToSignup} className={btnPrimary}>
      無料の新規登録へ進む <ArrowRight className="size-4" aria-hidden="true" />
    </button>
  )
  const notice = (
    <a href="#apply" className={`mb-2 inline-block text-sm ${textLink}`}>
      {capacity?.isFull ? 'モニターの受付は終了しました' : 'モニター募集の詳細'}
      {capacity && !capacity.isFull && ` 先着${capacity.capacity}店舗・残り${capacity.remaining}店舗`}
    </a>
  )
  const section = 'border-b border-rule px-5 py-9 space-y-4'
  const heading = 'text-xl font-black'

  return (
    <SiteShell>
      <div className="mx-auto max-w-[1060px] bg-paper leading-[1.75] max-[820px]:max-w-[500px]">
        <BookingExample notice={notice} />
        <div className="mx-auto max-w-[620px]">
          <section className={section}>
            <h2 className={heading}>予約が入ったら</h2>
            <p>お店の管理画面に予約が並びます。体験版には架空のお店の予約が入っています。</p>
            <div className="grid gap-3">
              <Link to="/monitor/demo" className={btnOutline}>
                <LayoutDashboard className="size-5" aria-hidden="true" />
                登録せずに管理画面を体験する
              </Link>
              {lineButton}
            </div>
          </section>
          <section className={section}>
            <h2 className={heading}>料金</h2>
            <dl className="divide-y divide-dashed divide-rule text-[15px]">
              <div className="flex justify-between gap-3 py-3">
                <dt>無料プラン<br /><span className="text-ink-soft">LINEでの予約受付と管理（件数の上限なし）</span></dt>
                <dd className="shrink-0 font-bold">{PLANS.free.price}</dd>
              </div>
              <div className="flex justify-between gap-3 py-3">
                <dt>Proプラン<br /><span className="text-ink-soft">Googleカレンダーとの連携やAIによる自動返信も使えます。</span></dt>
                <dd className="shrink-0 text-right font-bold">月額{PLANS.pro.price}<br />（税込）</dd>
              </div>
            </dl>
            <p>初めてProプランに申し込む方は、お店のLINE公式アカウントをIToguchiに連携した日から30日間、無料で使えます。モニターに応募する必要はありません。</p>
            <p className="text-[15px] text-ink-soft">連携前に料金はかかりません。無料期間が終わると月額{PLANS.pro.price}の請求が自動で始まります。</p>
            <div className="grid">{signup}</div>
          </section>
          <section id="apply" className={`${section} scroll-mt-16`}>
            {capacity?.isFull ? <h2 className={heading}>モニターの受付は終了しました</h2> : <>
              <h2 className={heading}>モニター特典</h2>
              {capacity && <p className="font-bold text-primary-800">先着{capacity.capacity}店舗・残り{capacity.remaining}店舗</p>}
              <p>お店のLINE公式アカウントとIToguchiをつなぐ作業を無料で代行します。通常の代行料金は{SETUP_SERVICE_PRICE}です。</p>
              <p>モニターの方はProプランにお申し込みのうえ、設定でわかりにくかった点などをフォームでお知らせください。</p>
              <h3 className="font-bold">応募の手順</h3>
              <ol className="list-decimal space-y-3 pl-6">
                <li>IToguchiに無料で登録し、お店の情報を入力します。</li>
                <li>「モニターに応募する」を押し、LINE公式アカウントの有無を選んでください。「この内容で応募する」を押すと応募が完了します。</li>
                <li>続けてProプランに申し込みます。後日、IToguchiから接続設定についてご連絡します。</li>
              </ol>
              <p className="text-[15px] text-ink-soft">LINE公式アカウントはお店で開設してください。まだお持ちでない方には開設の手順をご案内します。予約枠やLINEのメニューの設定は代行の対象外です。</p>
            </>}
            <div className="grid gap-3">
              {signup}
              <a href={MONITOR_CHAT_URL} target="_blank" rel="noopener noreferrer"
                onClick={() => recordSiteClick('monitor_consult')} className={textLink + ' flex min-h-11 items-center justify-center gap-2'}>
                <MessageCircle className="size-5" aria-hidden="true" />
                LINEでモニターについて相談する
              </a>
            </div>
          </section>
        </div>
      </div>
    </SiteShell>
  )
}
