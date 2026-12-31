import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { getBookingTheme, DEFAULT_THEME_COLOR } from '../lib/bookingTheme'
import { normalizeLogoLayout } from '../lib/bookingLogoLayout'
import type { PublicStoreInfo } from '../lib/publicStoreInfo'
import type { StoreMenu, StoreStaff } from '../types/storeResources'
import { supabase } from '../lib/supabase'
import WebStoreBooking from './WebStoreBooking'
import WebStoreChat from './WebStoreChat'
import './WebStore.css'

export type StoreData = { store: PublicStoreInfo; menus: StoreMenu[]; staff: StoreStaff[]; /** WebチャットのAI回答を使えるプランの店だけ、チャットを案内する */ chat?: boolean }
export type PageProps = StoreData & { base: string }
export default function WebStore() {
  const { storeId = '' } = useParams()
  return <StorePage key={storeId} storeId={storeId} />
}

function StorePage({ storeId }: { storeId: string }) {
  const { pathname } = useLocation()
  const [info, setInfo] = useState<StoreData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    supabase.functions.invoke<StoreData>('web-booking', { body: { action: 'info', store_id: storeId } })
      .then(({ data, error }) => {
        if (!active) return
        if (error || data?.store.id !== storeId) setFailed(true)
        else setInfo(data)
      })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [storeId])
  if (failed) return <p role="alert">この店舗のページはご利用いただけません。</p>
  if (!info) return <p role="status">読み込み中</p>
  const { store } = info
  const base = '/s/' + storeId
  const page = pathname.split('/').filter(Boolean).at(2) ?? 'home'
  const color = store.liff_theme_color ?? ''
  const theme = getBookingTheme(store.liff_template_id ?? 'simple', /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_THEME_COLOR)
  const props = { ...info, base }
  return (
    <div className="web-store" style={theme.vars} data-theme={store.liff_template_id}>
      <header>
        <Link to={base} className="brand" data-layout={normalizeLogoLayout(store.liff_logo_layout)}>
          {store.liff_logo_url && <img alt="" src={store.liff_logo_url} onError={event => { event.currentTarget.hidden = true }} />}
          <span>{store.name}</span>
        </Link>
        <nav>
          <Link to={base} aria-current={page === 'home' ? 'page' : undefined}>お店</Link>
          <Link to={base + '/book'} aria-current={page === 'book' ? 'page' : undefined}>予約</Link>
          {info.chat && <Link to={base + '/chat'} aria-current={page === 'chat' ? 'page' : undefined}>チャット</Link>}
        </nav>
      </header>
      <main>{page === 'book' ? <WebStoreBooking {...props} /> : page === 'chat' ? <WebStoreChat {...props} /> : <Home {...props} />}</main>
    </div>
  )
}

const DAYS = [['sun', '日'], ['mon', '月'], ['tue', '火'], ['wed', '水'], ['thu', '木'], ['fri', '金'], ['sat', '土']] as const

function Home({ store, menus, base, chat }: PageProps) {
  const hours = store.business_hours
  const today = new Date().getDay()
  return (
    <div className="home">
      <h1>{store.name}</h1>
      <div className="home-actions">
        <Link to={base + '/book'} className="primary">
          予約する
        </Link>
        {chat && <Link to={base + '/chat'}>チャットで質問</Link>}
      </div>
      {store.booking_enable_menu && menus.length > 0 && (
        <section>
          <h2>メニュー</h2>
          <ul className="menu-list">
            {menus.map((menu) => (
              <li key={menu.id}>
                <Link to={base + '/book?menu=' + menu.id} className="menu-link">
                  {menu.name}
                </Link>
                {menu.duration_minutes != null && (
                  <span className="menu-time">{`${menu.duration_minutes}分`}</span>
                )}
                {menu.price != null && (
                  <span className="menu-price">{`${menu.price.toLocaleString()}円`}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {hours && (
        <section>
          <h2>営業時間</h2>
          <dl className="hours">
            {DAYS.map(([key, label], index) => (
              <div key={key} className={index === today ? 'today' : undefined}>
                <dt>{label + '曜日'}</dt>
                <dd>
                  {hours[key]?.length
                    ? hours[key].map((h) => h.start + '〜' + h.end).join('、')
                    : '休み'}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}
