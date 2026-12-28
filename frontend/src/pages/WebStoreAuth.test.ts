import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { request, RetryLater, sendWithWait } from './WebStoreAuth'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ supabase: { functions: { invoke } } }))
const limited = (body: unknown) => {
  const response = new Response(JSON.stringify(body), { status: 429 })
  invoke.mockResolvedValue({ data: null, error: { context: response }, response })
}

describe('続けて質問したとき', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('待てば送れる断りには、待つ秒数が付く', async () => {
    limited({ error: 'x', retry_after: 7 })
    const error = await request('s', 'ai', { message: 'q' }).catch((cause: RetryLater) => cause) as RetryLater
    expect(error).toBeInstanceOf(RetryLater)
    expect(error.seconds).toBe(7)
  })
  it('1時間の上限などの断りは、送り直しの対象にしない', async () => {
    limited({ error: 'x' })
    const error = await request('s', 'ai', { message: 'q' }).catch((cause: RetryLater) => cause) as RetryLater
    expect(error).not.toBeInstanceOf(RetryLater)
    expect(error.message).toContain('回数の上限')
  })
  it('示された秒数だけ待って、送り直す', async () => {
    const send = vi.fn().mockRejectedValueOnce(new RetryLater(7)).mockResolvedValue('答え')
    const onWait = vi.fn()
    const result = sendWithWait(send, onWait)
    await vi.advanceTimersByTimeAsync(6900)
    expect(send).toHaveBeenCalledTimes(1)
    expect(onWait).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(await result).toBe('答え')
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('送り直しは3回までにし、最後の断りを伝える', async () => {
    const send = vi.fn().mockImplementation(async () => {
      throw new RetryLater(1)
    })
    const result = sendWithWait(send, () => {}).catch((cause) => cause)
    await vi.advanceTimersByTimeAsync(10000)
    expect(await result).toBeInstanceOf(RetryLater)
    expect(send).toHaveBeenCalledTimes(4)
  })
  it('ほかの失敗は送り直さない', async () => {
    const send = vi.fn().mockRejectedValue(new Error('失敗'))
    await expect(sendWithWait(send, () => {})).rejects.toThrow('失敗')
    expect(send).toHaveBeenCalledTimes(1)
  })
})
