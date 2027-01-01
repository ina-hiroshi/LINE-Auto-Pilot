import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Operation = 'list' | 'create' | 'update' | 'cancel' | 'slots' | 'fix_email' | 'ai'
export type MailState = 'sent' | 'failed' | 'bounced' | null

/** 少し待てば送れるときの断り */
export class RetryLater extends Error {
  readonly seconds: number
  constructor(seconds: number) {
    super('回数の上限に達しました。時間をおいてから、もう一度お試しください。')
    this.seconds = seconds
  }
}

/** 続けて質問したときは、断らずに待ってから送り直す。待つ前に onWait を呼ぶ。 */
export async function sendWithWait<T>(send: () => Promise<T>, onWait: () => void): Promise<T> {
  for (let retry = 0;; retry++) {
    try {
      return await send()
    } catch (error) {
      if (error instanceof RetryLater) {
        if (retry < 3) {
          onWait()
          await new Promise((resolve) => setTimeout(resolve, error.seconds * 1000))
        } else {
          throw error
        }
      } else {
        throw error
      }
    }
  }
}

const storageKey = (storeId: string) => 'web-store:' + storeId

export async function request<T>(storeId: string, action: Operation, fields: Record<string, unknown> = {}): Promise<T> {
  const service = action === 'ai' ? 'web-chat' : 'web-booking'
  const { data, error, response } = await supabase.functions.invoke<T>(service, {
    body: { ...fields, store_id: storeId, action },
  })
  if (error || !data) {
    const status = response?.status ??
      (error && 'context' in error && error.context instanceof Response ? error.context.status : undefined)
    if (status === 401 && fields.token) {
      localStorage.removeItem(storageKey(storeId))
      throw new Error('このリンクは使えなくなりました。最後に届いたメールのリンクから開き直してください。')
    }
    if (status === 429) {
      const body = await response?.clone().json().catch(() => null)
      if (typeof body?.retry_after === 'number') {
        throw new RetryLater(body.retry_after)
      }
      throw new Error('回数の上限に達しました。時間をおいてから、もう一度お試しください。')
    }
    if (status === 409) throw new Error('この時間は予約できません。別の時間をお選びください。')
    throw new Error('処理できませんでした。入力内容を確認して、もう一度お試しください。')
  }
  return data
}

/** メールのリンク（#t=鍵）か、このブラウザに残した鍵を読む */
declare global {
  interface Window {
    /** index.html の最初のスクリプトが URL から外した、リンクの鍵 */
    __guestLink?: string
  }
}
export function readToken(storeId: string, hash: string): string {
  const linked = hash.startsWith('#t=') ? hash.slice(3) : ''
  if (/^[0-9a-f-]{36}\.[0-9a-f]{64}$/.test(linked)) {
    localStorage.setItem(storageKey(storeId), linked)
    return linked
  }
  return localStorage.getItem(storageKey(storeId)) ?? ''
}

export function useGuest(storeId: string) {
  const [token, setToken] = useState(() => readToken(storeId, window.__guestLink ?? window.location.hash))
  useEffect(() => {
    // 退出したあとに開き直しても戻らないよう、リンクの鍵は一度だけ使う。
    delete window.__guestLink
    // 画面の共有や履歴から鍵が漏れないよう、読んだあとは URL から消す。
    if (window.location.hash.startsWith('#t=')) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
  }, [])
  const signIn = useCallback((value: string) => {
    localStorage.setItem(storageKey(storeId), value)
    setToken(value)
  }, [storeId])
  const signOut = useCallback(() => {
    localStorage.removeItem(storageKey(storeId))
    setToken('')
  }, [storeId])
  /** 鍵が無効になっていたら、画面側の鍵も外す */
  const syncToken = useCallback(() => {
    const lost = !localStorage.getItem(storageKey(storeId))
    if (lost) setToken('')
    return lost
  }, [storeId])
  return { token, signIn, signOut, syncToken }
}
