import { type FormEvent, useState } from 'react'
import { suggestEmail } from '../lib/emailTypo'
import { type Contact, isEmail } from '../lib/webContact'
import { type MailState, request } from './WebStoreAuth'

function EmailField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const suggestion = suggestEmail(value)
  return (
    <>
      <label>
        メールアドレス<input
          required
          type="email"
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          value={value}
          onChange={(event) => onChange(event.target.value.trim())}
        />
      </label>
      {suggestion && (
        <p role="status" className="suggestion">
          入力は合っていますか？<button type="button" onClick={() => onChange(suggestion)}>{suggestion + ' に直す'}</button>
        </p>
      )}
    </>
  )
}

export function ContactFields({ value, onChange, optionalName }: {
  value: Contact
  onChange: (value: Contact) => void
  optionalName: boolean
}) {
  return (
    <div className="contact">
      <label>
        {optionalName ? 'お名前（任意）' : 'お名前'}
        <input
          value={value.name}
          required={!optionalName}
          maxLength={80}
          autoComplete="name"
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
      </label>
      <EmailField
        value={value.email}
        onChange={(email) => onChange({ ...value, email })}
      />
      {isEmail(value.email) && (
        <p className="destination">
          返信先<strong>{value.email}</strong>
        </p>
      )}
      <label className="consent">
        <input
          type="checkbox"
          required
          checked={value.consent}
          onChange={(event) => onChange({ ...value, consent: event.target.checked })}
        />
        <span>
          <a href="/privacy" target="_blank" rel="noopener noreferrer">
            プライバシーポリシー
          </a>
          に同意する
        </span>
      </label>
    </div>
  )
}

/** 返信先の表示と、打ち間違いの訂正 */
export function MailAddress({ storeId, token, email, mailState, onFixed }: {
  storeId: string
  token: string
  email: string
  mailState: MailState
  onFixed: (token: string, email: string, sent: boolean) => void
}) {
  const [editing, setEditing] = useState(false)
  const [next, setNext] = useState(email)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !isEmail(next)) return
    setBusy(true)
    setError('')
    try {
      const result = await request<{ token: string; email: string; email_sent: boolean }>(storeId, 'fix_email', {
        token,
        email: next,
      })
      setEditing(false)
      onFixed(result.token, result.email, result.email_sent)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'メールアドレスを変更できませんでした。')
    } finally {
      setBusy(false)
    }
  }
  const undelivered = mailState === 'bounced' || mailState === 'failed'
  return (
    <div className="mail-address">
      {undelivered && <p role="alert">このアドレスにメールを届けられませんでした。アドレスを確かめて直してください。</p>}
      <p className="destination">
        返信先<strong>{email}</strong>
      </p>
      {!editing && (
        <button
          type="button"
          onClick={() => {
            setNext(email)
            setEditing(true)
          }}
        >
          メールアドレスを直す
        </button>
      )}
      {editing && (
        <form onSubmit={submit}>
          <EmailField value={next} onChange={setNext} />
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button className="primary" disabled={busy || !isEmail(next)}>{busy ? '変更中' : 'このアドレスに変更する'}</button>
            <button type="button" disabled={busy} onClick={() => setEditing(false)}>やめる</button>
          </div>
        </form>
      )}
    </div>
  )
}
