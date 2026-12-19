import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { UnderlineTabs } from '../components/UnderlineTabs'
import { MONITOR_CHAT_URL } from '../components/site/siteData'
import { DashboardGraphsTab } from '../features/dashboard/components/DashboardGraphsTab'
import { buildStatusDistribution, buildTrendCounts, buildTrendWindow } from '../lib/dashboardGraphs'

// 体験版はブラウザのメモリだけで動かす。店舗の取得、予約の保存、LINE送信は行わない。
const fixedVisits = [
  { name: '青木さん', menu: 'カット', hour: 10 },
  { name: '林さん', menu: 'カラー', hour: 12 },
]
const replies = [
  'はい、入口の横に駐車場がございます。',
  '近くのコインパーキングをご利用ください。',
]
type Tab = 'bookings' | 'messages' | 'graphs'
const action = 'min-h-11 rounded-lg bg-primary-800 px-4 py-2 text-sm font-bold text-white hover:bg-primary-950'
const secondary = 'min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50'

function Summary({ hour, replied, open }: { hour: number; replied: boolean; open: () => void }) {
  // 体験中の時刻を固定し、深夜でも同じ集計例を表示する。
  const now = new Date(2026, 11, 19, 9, 45)
  const trendWindow = buildTrendWindow('today', now)
  const stamp = (h: number) => new Date(2026, 11, 19, h).toISOString()
  const messages = buildTrendCounts(trendWindow, now, [7, 8, 9].map(stamp), true)
  return (
    <DashboardGraphsTab
      stats={{
        manualReplyNeeded: replied ? 0 : 1,
        todayReservations: 3,
        todayAutoResponses: 1,
        todayAiResponses: 1,
        totalFriends: 3,
        totalLogs: 3,
      }}
      rangeLabel="（今日）"
      showWeekday={false}
      trendWindow={trendWindow}
      messageTrend={messages}
      userTrend={messages}
      reservationTrend={buildTrendCounts(trendWindow, now, [10, 12, hour].map(stamp), false)}
      weekdayData={[]}
      statusData={buildStatusDistribution(['auto_replied', 'ai_replied', replied ? 'manual_replied' : 'manual_reply_needed'])}
      menuData={[{ name: 'カット', count: 2 }, { name: 'カラー', count: 1 }]}
      staffData={[{ name: '店長', count: 3 }]}
      isPro
      onOpenMessages={open}
    />
  )
}

export default function MonitorDemo() {
  const [tab, setTab] = useState<Tab>('bookings')
  const [hour, setHour] = useState(15)
  const [reply, setReply] = useState('')
  const [notice, setNotice] = useState('')
  const visits = [...fixedVisits, { name: '森さん', menu: 'カット', hour, editable: true }]
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  function changeTab(next: Tab) {
    setTab(next)
    setNotice('')
  }

  return (
    <main className="min-h-screen bg-gray-50 pb-10 text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-2">
          <Link className="flex min-h-11 items-center gap-1 text-sm font-bold text-primary-800" to="/monitor">
            <ArrowLeft size={16} aria-hidden />モニター募集に戻る
          </Link>
          <button className="flex min-h-11 items-center gap-1 text-sm" onClick={() => {
            setHour(15)
            setReply('')
            setTab('bookings')
            setNotice('最初の状態に戻しました。')
          }}><RotateCcw size={15} aria-hidden />最初に戻す</button>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-4 pt-6">
        <p className="text-sm font-bold text-primary-800">IToguchi 管理画面の体験版</p>
        <h1 className="mt-1 text-2xl font-bold">サンプルサロン</h1>
        <p className="mt-2 mb-5 text-sm leading-relaxed text-gray-600">
          架空のお店で予約の変更や返信を試せます。体験版の操作では、実際の予約は変わりません。返信もお客様には届きません。
        </p>
        <UnderlineTabs<Tab> activeId={tab} onChange={changeTab} stretchOnMobile embedded
          items={[{ id: 'bookings', label: '予約' }, { id: 'messages', label: reply ? 'メッセージ' : 'メッセージ (1)' }, { id: 'graphs', label: '集計' }]} />
        <p role="status" className="my-4 text-sm font-bold text-primary-800">{notice}</p>
        {tab === 'bookings' && (
          <section>
            <h2 className="text-lg font-bold">今日の予約 3件</h2>
            <p className="mt-1 text-sm text-gray-600">森さんの予約を別の時間に変更してみましょう。</p>
            <ul className="mt-4 divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
              {visits.map((visit) => (
                <li key={visit.name} className="p-4 sm:p-5">
                  <div className="flex items-center gap-4">
                    <span className="font-bold tabular-nums">{visit.hour}:00</span>
                    <span>{visit.name}</span>
                    <span className="ml-auto text-sm text-gray-600">{visit.menu}</span>
                  </div>
                  {'editable' in visit && (
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {[15, 16, 17].filter(h => h !== hour).map(h => (
                        <button key={h} className={secondary} onClick={() => {
                          setHour(h)
                          setNotice(`森さんの予約を${h}:00に変更しました。`)
                        }}>{h}:00に変更</button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <button className={action + ' mt-5'} onClick={() => changeTab('messages')}>
              {reply ? '返信を確認する' : 'お客様の質問に答える'}
            </button>
          </section>
        )}
        {tab === 'messages' && (
          <section className="max-w-xl rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
            <h2 className="font-bold">森さん {reply ? '対応済み' : '要対応'}</h2>
            <p className="my-4 w-fit rounded-xl bg-gray-100 px-4 py-3">車で行きたいのですが、駐車場はありますか？</p>
            {reply ? (
              <>
                <p className="mb-5 ml-auto w-fit rounded-xl bg-primary-100 px-4 py-3">{reply}</p>
                <button className={action} onClick={() => changeTab('graphs')}>集計を確認する</button>
              </>
            ) : (
              <div className="grid gap-2">
                <p className="text-sm text-gray-600">返信を選ぶと、集計の「要対応」が1件減ります。</p>
                {replies.map(text => (
                  <button key={text} className={secondary + ' text-left'} onClick={() => {
                    setReply(text)
                    setNotice('体験版で返信しました。')
                  }}>{text}</button>
                ))}
              </div>
            )}
          </section>
        )}
        {tab === 'graphs' && <Summary hour={hour} replied={!!reply} open={() => changeTab('messages')} />}
        <footer className="mt-8 flex flex-wrap gap-3 border-t border-gray-200 pt-6">
          <a href={MONITOR_CHAT_URL} target="_blank" rel="noopener noreferrer" className={action}>LINEでモニターについて相談する</a>
          <Link className={secondary} to="/monitor">応募方法を見る</Link>
        </footer>
      </div>
    </main>
  )
}
