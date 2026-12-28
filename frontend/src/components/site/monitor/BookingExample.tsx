import { useState, type ReactNode } from 'react'
import { Calendar, Clock } from 'lucide-react'
import { DESIGN_THEMES } from '../../../constants/designThemes'
import { DEFAULT_THEME_COLOR, getBookingTheme } from '../../../lib/bookingTheme'
import ThemePicker from './ThemePicker'
import SlotButton from './SlotButton'
import './monitor.css'

const themes = DESIGN_THEMES.map(({ id, name }) => ({
  id, name, accent: String(getBookingTheme(id, DEFAULT_THEME_COLOR).vars['--bk-accent' as keyof React.CSSProperties]),
}))
const days = ['水', '木', '金', '土', '日']
const availability = [
  [true, true, false, true, false],
  [true, true, true, true, true],
  [false, true, true, false, true],
  [true, true, true, true, false],
  [true, false, true, false, true],
]
const dateLabel = (day: number, hour: number) => `1月${13 + day}日（${days[day]}）${hour}:00`
const store = 'こもれび陶芸教室'
const menu = '手びねり体験'

export default function BookingExample({ notice }: { notice: ReactNode }) {
  const [theme, setTheme] = useState('natural')
  const [logo, setLogo] = useState(true)
  const [slot, setSlot] = useState({ day: 1, hour: 11 })
  const stamp = dateLabel(slot.day, slot.hour)
  const t = getBookingTheme(theme, DEFAULT_THEME_COLOR)
  const s = t.slotTable

  return <>
    <section className="monitor-hero">
      <div className="monitor-pitch">
        {notice}
        <h1>お店のロゴと色を使って<br />予約ページを作れます</h1>
        <p className="my-4 max-w-[26em] text-ink-soft">お客様はお店のLINEから予約ページを開き、空いている日時を選んで予約できます。</p>
        <fieldset id="pick" className="scroll-mt-20">
          <legend className="font-bold">テーマを選んでみてください</legend>
          <ThemePicker themes={themes} selected={theme} onSelect={setTheme} />
          <label className="flex min-h-11 cursor-pointer items-center gap-2 font-bold">
            <input className="size-5 accent-primary-800" type="checkbox" checked={logo} onChange={e => setLogo(e.target.checked)} />
            お店のアイコンを表示する
          </label>
        </fieldset>
        <p className="text-[15px] text-ink-soft">無料プランのテーマは「シンプル」です。Proプランなら6種類から選べるほか、お店のロゴを載せたり、ボタンの色を変えたりできます。</p>
      </div>
      <div className="min-w-0">
        <div className={`ui-real monitor-frame ${t.container}`} style={t.vars}>
          <div className={t.card}>
            <div className={`monitor-store ${t.header}`}>
              {logo ? <div className="flex items-center gap-4 text-left">
                <svg role="img" aria-label={store + 'のロゴ'} className="size-14 shrink-0" viewBox="0 0 80 80">
                  <rect width="80" height="80" rx="21" fill="#17473e" />
                  <path d="M40 64V35M40 51Q13 50 15 24Q40 25 40 51M40 42Q40 14 65 15Q66 41 40 42" fill="none" stroke="#f7e8bd" strokeWidth="3" strokeLinecap="round" />
                </svg>
                <div><strong>{store}</strong><p className={`text-xs ${t.summaryLabel}`}>予約フォーム</p></div>
              </div> : <strong>予約フォーム</strong>}
            </div>
            <div className="px-3 py-3 sm:px-4">
              <h2 className={t.title}><Calendar size={20} color={t.iconColor} />日時を選択</h2>
              <dl className={`mt-3 ${t.summaryBox}`}>
                <div className="flex justify-between"><dt className={t.summaryLabel}>担当</dt><dd className={t.summaryValue}>田中</dd></div>
                <div className="flex justify-between"><dt className={t.summaryLabel}>メニュー</dt><dd className={t.summaryValue}>{menu}</dd></div>
                <div className="flex justify-between"><dt className={t.summaryLabel}>詳細</dt><dd className={`flex items-center gap-2 ${t.summaryValue}`}><Clock size={14} />60分 ¥5,500</dd></div>
              </dl>
              <div className={`mb-2 flex justify-between text-xs ${s.legendText}`}><span>日時を選択</span><span>◯ 可 × 不可</span></div>
              <table className="w-full table-fixed text-center text-xs" aria-label="空き日時の例">
                <thead><tr><th className="w-11">時間</th>{days.map((day, i) =>
                  <th key={day} className="p-0.5">
                    <div className={`!min-w-0 !py-1 ${s.headerCell} ${slot.day === i ? s.headerCellSelected : ''} ${i === 4 ? s.sundayText : i === 3 ? s.saturdayText : s.weekdayText}`}>
                      <span className="block text-[10px]">1/{13 + i}</span>{day}
                    </div>
                  </th>)}</tr></thead>
                <tbody>{availability.map((row, r) => {
                  const hour = 10 + r
                  return <tr key={hour}>
                    <th scope="row" className={s.headerText}>{hour}:00</th>
                    {row.map((available, day) => <td key={day} className="p-0.5">
                      <SlotButton label={dateLabel(day, hour)} styles={s} available={available}
                        selected={slot.hour === hour && slot.day === day} onSelect={() => setSlot({ day, hour })} />
                    </td>)}
                  </tr>
                })}</tbody>
              </table>
              <p className={t.selectedDateBox} aria-live="polite"><span className={t.selectedDateLabel}>選択中：</span><span className={t.selectedDateValue}>{stamp}</span></p>
              <a href="#receipt" className={`mt-3 block text-center ${t.buttonPrimary}`}>予約後のLINEを見る</a>
            </div>
          </div>
        </div>
        <p className="mt-4 text-center text-[13px] text-ink-soft">陶芸教室の予約ページの例です。日時を選んでも予約は入りません。</p>
      </div>
    </section>
    <section id="receipt" className="flex scroll-mt-20 flex-wrap items-center justify-evenly gap-6 border-y border-rule px-4 py-10">
      <div className="max-w-sm">
        <h2 className="mb-3 text-xl font-black">予約後に届くLINEのメッセージ</h2>
        <p>お客様はトーク画面で予約の日時やメニューを確認できます。</p>
        <a href="#pick" className="mt-3 inline-block font-bold text-primary-800 underline">予約ページに戻る</a>
      </div>
      <div className="ui-real w-[270px] overflow-hidden rounded-[28px] border-[7px] border-ink bg-white text-[13px]">
        <p className="px-4 py-2 font-bold">{store}</p>
        <div className="bg-[#8fa9c2] px-3 py-4">
          <div className="rounded-xl bg-white p-3">
            <strong className="text-[15px]">予約を受け付けました</strong>
            <dl className="mt-2">
              <div className="flex justify-between"><dt>日時</dt><dd>{stamp}</dd></div>
              <div className="flex justify-between"><dt>メニュー</dt><dd>{menu}</dd></div>
              <div className="flex justify-between"><dt>担当</dt><dd>田中</dd></div>
            </dl>
            <p className="mt-3 rounded-md bg-primary-500 p-2 text-center font-bold">予約の確認・変更</p>
          </div>
        </div>
        <div className="grid grid-cols-2 divide-x divide-rule text-center font-bold"><span className="py-3">予約する</span><span className="py-3">会員証</span></div>
      </div>
    </section>
  </>
}
