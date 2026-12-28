import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatJstDateLabel, getJstDateStringWithOffset } from '../lib/jstDate'
import type { PageProps } from './WebStore'
import { type MailState, request, sendWithWait, useGuest } from './WebStoreAuth'
import { type Contact, emptyContact, isEmail } from '../lib/webContact'
import { ContactFields, MailAddress } from './WebStoreGuest'

type StaffMessage = { role: 'staff' | 'customer' | 'ai'; text: string; created_at: string }
type AiTurn = { q: string; a: string; sig: string; unanswered: boolean }
type Conversation = { messages: StaffMessage[]; thread_id: string | null; email: string; mail_state: MailState }
type Slot = { time: string; available: boolean }

const messageOf = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback

function Bubble({ role, text, time }: { role: 'staff' | 'customer' | 'ai'; text: string; time?: string }) {
  const sender = role === 'customer' ? 'あなた' : role === 'staff' ? 'お店の担当者' : 'AI'
  return (
    <div className={'message ' + role}>
      <strong>{sender}</strong>
      {time && (
        <time dateTime={time}>
          {new Date(time).toLocaleString('ja-JP', {
            timeZone: 'Asia/Tokyo',
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </time>
      )}
      <p>{text}</p>
    </div>
  )
}

/** お店に送る前の確認。送る内容、連絡先、同意をここでそろえる。 */
function AskForm({ history, question, setQuestion, contact, setContact, known, email, busy, onSubmit, onCancel }: {
  history: AiTurn[]
  question: string
  setQuestion: (value: string) => void
  contact: Contact
  setContact: (value: Contact) => void
  known: boolean
  email: string
  busy: boolean
  onSubmit: () => void
  onCancel: () => void
}) {
  const ready = question.trim() !== '' && (known || (isEmail(contact.email) && contact.consent))
  function submit(event: FormEvent) {
    event.preventDefault()
    if (ready && !busy) onSubmit()
  }
  return (
    <form className='ask' onSubmit={submit}>
      <h2>お店の担当者に質問する</h2>
      <label>
        質問
        <textarea
          required
          maxLength={500}
          rows={4}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
      </label>
      {history.length > 0 && (
        <details>
          <summary>AIとの会話（{history.length}件）も一緒に送ります</summary>
          {history.map((turn, index) => (
            <div className='turn' key={index}>
              <Bubble role='customer' text={turn.q} />
              <Bubble role='ai' text={turn.a} />
            </div>
          ))}
        </details>
      )}
      {!known && <ContactFields value={contact} onChange={setContact} optionalName />}
      {known && email && (
        <p className='destination'>
          返信先<strong>{email}</strong>
        </p>
      )}
      <div className='actions'>
        <button className='primary' disabled={!ready || busy}>
          {busy ? '送信中' : 'お店に送る'}
        </button>
        <button type='button' disabled={busy} onClick={onCancel}>
          やめる
        </button>
      </div>
    </form>
  )
}

export default function WebStoreChat(props: PageProps) {
  const [session, setSession] = useState(0)
  return <Chat key={session} {...props} onErase={() => setSession((value) => value + 1)} />
}

function Chat({ store, menus, base, onErase }: PageProps & { onErase: () => void }) {
  const { token, signIn, signOut, syncToken } = useGuest(store.id)
  const [view, setView] = useState<'ai' | 'ask' | 'staff'>('ai')
  const [turns, setTurns] = useState<AiTurn[]>([])
  const [declined, setDeclined] = useState(false)
  const [talk, setTalk] = useState<Conversation | null>(null)
  const [text, setText] = useState('')
  const [question, setQuestion] = useState('')
  const [contact, setContact] = useState<Contact>(emptyContact)
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)
  const threadId = talk?.thread_id

  const refresh = useCallback(async () => {
    if (!token) return
    try {
      const result = await request<Conversation>(store.id, 'history', { token })
      setTalk(result)
      return result
    } catch (cause) {
      setError(messageOf(cause, '会話を読み込めませんでした。'))
      if (syncToken()) {
        setTalk(null)
        setView('ai')
      }
    }
  }, [token, store.id, syncToken])

  // メールのリンクや開き直しでは、お店との会話の続きから始める。
  useEffect(() => {
    let active = true
    void refresh().then((result) => {
      if (active && result?.messages.length) setView('staff')
    })
    return () => {
      active = false
    }
  }, [refresh])

  // 返信の合図を受けたときと、画面に戻ったときに読み直す。
  useEffect(() => {
    if (!threadId) return
    const channel = supabase.channel('web-chat-' + threadId)
      .on('broadcast', { event: 'update' }, () => void refresh()).subscribe()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [threadId, refresh])

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [turns, talk, view, busy])

  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (cause) {
      setError(messageOf(cause, '送信できませんでした。'))
      if (token && syncToken()) {
        setTalk(null)
        setView('ai')
      }
    } finally {
      setBusy(false)
      setWaiting(false)
    }
  }

  const askAi = () =>
    run(async () => {
      const q = text.trim()
      const result = await sendWithWait(
        () => request<{ reply: string; sig: string; unanswered: boolean }>(store.id, 'ai', { message: q }),
        () => setWaiting(true),
      )
      setTurns((previous) => [...previous, { q, a: result.reply, sig: result.sig, unanswered: result.unanswered }])
      setDeclined(false)
      setText('')
    })

  function openAsk() {
    setQuestion(last?.unanswered ? last.q : text)
    setError('')
    setView('ask')
  }

  /** 送る質問と同じ、最後の「答えられなかった」やりとりは履歴に重ねない */
  const history = last?.unanswered && last.q === question.trim() ? turns.slice(0, -1) : turns

  const sendQuestion = (message: string) =>
    run(async () => {
      const result = await request<Conversation & { token?: string; email_sent?: boolean }>(store.id, 'send', {
        message,
        ...(view === 'ask' ? { history: history.map(({ q, a, sig }) => ({ q, a, sig })) } : {}),
        ...(token ? { token } : { email: contact.email.trim(), name: contact.name.trim(), consent: contact.consent }),
      })
      if (result.token) signIn(result.token)
      setTalk(result)
      setText('')
      if (view === 'ask') setTurns([])
      setNotice(
        result.email_sent
          ? '受付完了。確認のメールを送りました。届かないときは、返信先を直してください。'
          : 'お店に送りました。返信をお待ちください。',
      )
      setView('staff')
    })

  return (
    <>
      <h1>お店に質問する</h1>
      <div className='conversation'>
        {view !== 'ask' && (
          <div className='switches'>
            {view === 'ai' && !(last?.unanswered && !declined) && (
              <button onClick={openAsk} disabled={busy}>
                お店の担当者に質問する
              </button>
            )}
            {!!talk?.messages.length && view === 'ai' && <button onClick={() => setView('staff')}>お店との会話を見る</button>}
            {view === 'staff' && (
              <button onClick={() => setView('ai')} disabled={busy}>
                AIに質問する
              </button>
            )}
          </div>
        )}
        {notice && <p role='status'>{notice}</p>}
        {view === 'staff' && talk && (
          <MailAddress
            storeId={store.id}
            token={token}
            email={talk.email}
            mailState={talk.mail_state}
            onFixed={(value, email, sent) => {
              signIn(value)
              setTalk({ ...talk, email, mail_state: sent ? 'sent' : 'failed' })
              setNotice(sent ? '返信先を変更し、確認のメールを送りました。' : '')
            }}
          />
        )}
        {view === 'ask' && (
          <AskForm
            history={history}
            question={question}
            setQuestion={setQuestion}
            contact={contact}
            setContact={setContact}
            known={!!token}
            email={talk?.email ?? ''}
            busy={busy}
            onSubmit={() => void sendQuestion(question.trim())}
            onCancel={() => setView('ai')}
          />
        )}
        {view !== 'ask' && (
          <div className='messages' role='log' aria-label='会話履歴' ref={log}>
            {view === 'ai' && (
              <>
                {turns.length === 0 && <Bubble role='ai' text='こんにちは。ご質問をどうぞ。' />}
                {turns.map((turn, index) => (
                  <div className='turn' key={index}>
                    <Bubble role='customer' text={turn.q} />
                    <Bubble role='ai' text={turn.a} />
                  </div>
                ))}
              </>
            )}
            {view === 'staff' &&
              talk?.messages.map((message, index) => (
                <Bubble key={index} role={message.role} text={message.text} time={message.created_at} />
              ))}
            {busy && <p role='status'>{waiting ? '順番に回答しています。このままお待ちください。' : '処理中'}</p>}
          </div>
        )}
        {view === 'ai' && last?.unanswered && !declined && (
          <div className='offer'>
            <p>お店の担当者に質問しますか？</p>
            <button className='primary' onClick={openAsk} disabled={busy}>
              担当者に質問する
            </button>
            <button onClick={() => setDeclined(true)} disabled={busy}>
              やめる
            </button>
          </div>
        )}
        {view !== 'ask' && (
          <form
            className='composer'
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) {
                if (view === 'ai') {
                  void askAi()
                } else {
                  void sendQuestion(text.trim())
                }
              }
            }}
          >
            <input
              aria-label='メッセージ'
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={view === 'ai' ? 'AIに質問する' : 'お店に送る'}
              disabled={busy}
            />
            <button className='primary' disabled={busy || !text.trim()}>
              送信
            </button>
          </form>
        )}
        {error && <p role='alert'>{error}</p>}
        {view === 'staff' && (
          <button
            className='quiet'
            disabled={busy}
            onClick={() => {
              signOut()
              onErase()
            }}
          >
            この端末から会話を消す
          </button>
        )}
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
