import { useEffect, useRef } from 'react'
import { type Detail, formatChatTime, type Message } from './types'

const roles = { staff: 'お店', customer: 'お客様', ai: 'AI' }

function MessageItem({ message }: { message: Message }) {
  const mine = message.role === 'staff'
  return (
    <div className={mine ? 'ml-auto max-w-[85%] text-right' : 'max-w-[85%]'}>
      <p className="text-xs text-slate-600">
        <span className="font-bold">{roles[message.role]}</span>{' '}
        <time dateTime={message.created_at}>{formatChatTime(message.created_at)}</time>
      </p>
      <p
        className={`mt-1 inline-block whitespace-pre-wrap break-words rounded-2xl px-4 py-2 text-left ${
          mine
            ? 'bg-primary-600 text-white'
            : message.role === 'ai'
            ? 'bg-slate-100 text-slate-700'
            : 'bg-white text-slate-900 shadow-sm'
        }`}
      >
        {message.text}
      </p>
    </div>
  )
}

export function Conversation({ detail, draft, busy, setDraft, onReply, onResend, onDone }: {
  detail: Detail
  draft: string
  busy: boolean
  setDraft: (value: string) => void
  onReply: () => void
  onResend: () => void
  onDone: () => void
}) {
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [detail.messages.length])
  const undelivered = detail.mail_state === 'failed' || detail.mail_state === 'bounced'
  const replied = detail.messages.some((message) => message.role === 'staff')
  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">{detail.name ?? 'お名前なし'}</h2>
        <p className="break-all text-sm text-slate-600">返信先 {detail.email}</p>
      </div>
      {undelivered && (
        <p role="alert" className="text-sm font-bold text-red-700">
          お客様にメールを届けられませんでした。
          {detail.mail_state === 'bounced' ? '宛先が存在しない可能性があります。' : ''}
        </p>
      )}
      {undelivered && replied && (
        <button
          type="button"
          disabled={busy}
          onClick={onResend}
          className="min-h-11 self-start rounded-lg px-3 font-bold text-primary-700 hover:bg-primary-50 disabled:opacity-50"
        >
          メールを再送する
        </button>
      )}
      <div role="log" aria-label="会話" className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        {detail.messages.map((message, index) => <MessageItem key={index} message={message} />)}
        <div ref={end} />
      </div>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          onReply()
        }}
      >
        <label className="block text-sm font-bold text-slate-900">
          返信
          <textarea
            className="mt-1 block w-full rounded-lg border border-slate-300 p-3 font-normal"
            rows={3}
            maxLength={500}
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <p className="text-xs text-slate-600">お客様のチャット画面と、メールの両方に届きます。</p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            disabled={busy || !draft.trim()}
            className="min-h-11 rounded-lg bg-primary-600 px-5 font-bold text-white hover:bg-primary-700 disabled:opacity-50"
          >
            {busy ? '処理中' : '返信する'}
          </button>
          {detail.needs_reply && (
            <button
              type="button"
              disabled={busy}
              onClick={onDone}
              className="min-h-11 rounded-lg px-3 text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              返信せずに対応済みにする
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
