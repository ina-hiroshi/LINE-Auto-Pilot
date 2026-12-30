import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { formatJstDateLabel, getJstDateStringWithOffset } from '../lib/jstDate'
import { todayHours } from '../lib/todayHours'
import type { PageProps } from './WebStore'
import { request, sendWithWait } from './WebStoreAuth'

type Contact = { line_url: string | null; phone: string | null }
type Answer = { reply: string; unanswered: boolean; contact?: Contact }
type Turn = Answer & { q: string }
type Slot = { time: string; available: boolean }

const messageOf = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback

function Bubble({ role, text }: { role: 'customer' | 'ai'; text: string }) {
  return (
    <div className={'message ' + role}>
      <strong>{role === 'customer' ? 'あなた' : 'AI'}</strong>
      <p>{text}</p>
    </div>
  )
}

/** AIが答えられないときの案内。LINEか電話の、どちらか1つだけを出す。 */
function ContactOffer({ contact, hours }: { contact?: Contact; hours: string }) {
  if (contact?.line_url) {
    return (
      <div className='offer'>
        <a className='primary' href={contact.line_url} target='_blank' rel='noopener noreferrer'>LINEで質問する</a>
      </div>
    )
  }
  if (contact?.phone) {
    return (
      <div className='offer'>
        <a className='primary' href={'tel:' + contact.phone.replace(/\s/g, '')}>電話で聞く（{contact.phone}）</a>
        {hours && <p>{hours}</p>}
      </div>
    )
  }
  return null
}

export default function WebStoreChat({ store, menus, base }: PageProps) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const hours = todayHours(store.business_hours, getJstDateStringWithOffset(0))

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [turns, busy])

  async function ask(event: FormEvent) {
    event.preventDefault()
    const q = text.trim()
    if (!q || busy) return
    setBusy(true)
    setError('')
    try {
      const answer = await sendWithWait(() => request<Answer>(store.id, 'ai', { message: q }), () => setWaiting(true))
      setTurns((previous) => [...previous, { ...answer, q }])
      setText('')
    } catch (cause) {
      setError(messageOf(cause, '送信できませんでした。'))
    } finally {
      setBusy(false)
      setWaiting(false)
    }
  }

  return (
    <>
      <h1>お店に質問する</h1>
      <div className='conversation'>
        <div className='messages' role='log' aria-label='会話履歴' ref={log}>
          <Bubble role='ai' text='こんにちは。ご質問をどうぞ。' />
          {turns.map((turn, index) => (
            <div className='turn' key={index}>
              <Bubble role='customer' text={turn.q} />
              <Bubble role='ai' text={turn.reply} />
              {turn.unanswered && <ContactOffer contact={turn.contact} hours={hours} />}
            </div>
          ))}
          {busy && <p role='status'>{waiting ? '順番に回答しています。このままお待ちください。' : '処理中'}</p>}
        </div>
        <form className='composer' onSubmit={(event) => void ask(event)}>
          <input
            aria-label='メッセージ'
            aria-describedby='chat-note'
            maxLength={500}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='質問を入力'
            disabled={busy}
          />
          <button className='primary' disabled={busy || !text.trim()}>
            送信
          </button>
        </form>
        <p id='chat-note' className='note'>
          AIが答えます。答えられなかった質問は、回答を増やすためにお店に届きます。お名前や連絡先は入力しないでください。
        </p>
        {error && <p role='alert'>{error}</p>}
      </div>
      <Availability store={store} menus={menus} staff={[]} base={base} />
    </>
  )
}

/** 日付を選んで空き時間を見る。予約ページへ進む。 */
export function Availability({ store, menus, base }: PageProps) {
  const [day, setDay] = useState('')
  const [menuId, setMenu] = useState(menus[0]?.id ?? '')
  const [slots, setSlots] = useState<Slot[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function check(date = day) {
    if (!date || busy) return
    setDay(date)
    setError('')
    setSlots([])
    setBusy(true)
    try {
      const result = await request<{ slots: Slot[] }>(store.id, 'slots', { date, menu_id: menuId || null })
      const available = result.slots.filter((slot) => slot.available)
      setSlots(available)
      if (!available.length) setError('この日に予約できる時間はありません。')
    } catch (cause) {
      setError(messageOf(cause, '空き時間を確認できませんでした。'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <h2>空き時間を確認する</h2>
      <button onClick={() => void check(getJstDateStringWithOffset(1))} disabled={busy || store.max_booking_days === 0}>
        明日の空きを見る
      </button>
      {menus.length > 0 && (
        <label>
          メニュー<select
            value={menuId}
            disabled={busy}
            onChange={(event) => {
              setMenu(event.target.value)
              setSlots([])
            }}
          >
            {menus.map((menu) => <option key={menu.id} value={menu.id}>{menu.name}</option>)}
          </select>
        </label>
      )}
      <label>
        ご来店日<input
          type='date'
          value={day}
          min={getJstDateStringWithOffset(0)}
          max={getJstDateStringWithOffset(store.max_booking_days ?? 60)}
          disabled={busy}
          onChange={(event) => {
            setDay(event.target.value)
            setSlots([])
          }}
        />
      </label>
      <button onClick={() => void check()} disabled={!day || busy}>空き時間を見る</button>
      {slots.length > 0 && (
        <>
          <h3>{formatJstDateLabel(day)}</h3>
          <div className='times'>
            {slots.map((slot) => (
              <Link key={slot.time} to={base + '/book?' + new URLSearchParams({ menu: menuId, day, time: slot.time })}>
                {slot.time}
              </Link>
            ))}
          </div>
        </>
      )}
      {error && <p role='alert'>{error}</p>}
    </section>
  )
}
