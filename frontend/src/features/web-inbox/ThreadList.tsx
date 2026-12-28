import { formatChatTime, type Thread } from './types'

/** 相談の一覧。要対応を先に並べた順（サーバーの順）のまま出す。 */
export function ThreadList(
  { threads, selected, onSelect }: { threads: Thread[]; selected: string; onSelect: (id: string) => void },
) {
  return (
    <ul className="divide-y divide-slate-200">
      {threads.map((thread) => (
        <li key={thread.id}>
          <button
            type="button"
            aria-pressed={selected === thread.id}
            onClick={() => onSelect(thread.id)}
            className={`block w-full min-h-11 cursor-pointer px-3 py-3 text-left transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-primary-600 ${
              selected === thread.id ? 'bg-primary-50' : ''
            }`}
          >
            <span className="block flex items-center gap-2">
              <span className="font-bold text-slate-900 truncate">
                {thread.name ?? 'お名前なし'}
              </span>
              {thread.needs_reply && (
                <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                  要対応
                </span>
              )}
              <span className="ml-auto shrink-0 text-xs text-slate-600">
                {formatChatTime(thread.updated_at)}
              </span>
            </span>
            <span className="block text-sm text-slate-600 break-all">
              {thread.email}
              {(thread.mail_state === 'bounced' || thread.mail_state === 'failed') && (
                <span className="ml-2 font-bold text-red-700">メール不達</span>
              )}
            </span>
            <span className="block text-sm text-slate-800 truncate">
              {thread.preview}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
