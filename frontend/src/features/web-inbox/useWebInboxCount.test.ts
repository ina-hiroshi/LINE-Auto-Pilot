import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createSupabaseMock, type SupabaseMock } from '../../test/supabaseMock'

let mock: SupabaseMock
vi.mock('../../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))
import { useWebInboxCount } from './useWebInboxCount'

let enabled = true
let counts: number[] = []
function setup(storeId: string | null) {
  let call = 0
  mock = createSupabaseMock({
    handler: (op) =>
      op.table === 'stores'
        ? { data: { web_enabled: enabled }, error: null }
        : op.table === 'web_chat_threads'
        ? { data: null, error: null, count: counts[Math.min(call++, counts.length - 1)] }
        : undefined,
  })
  return renderHook(() => useWebInboxCount(storeId))
}
beforeEach(() => {
  enabled = true
  counts = [2, 3]
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('Web相談の要対応の件数', () => {
  it('自分の店の要対応だけを数え、新着があれば数え直す', async () => {
    const { result } = setup('store-1')
    await waitFor(() => expect(result.current).toEqual({ enabled: true, count: 2 }))
    const op = mock.findOps('web_chat_threads')[0]
    expect(mock.filterValue(op, 'store_id')).toBe('store-1')
    expect(mock.filterValue(op, 'needs_reply')).toBe(true)
    await act(async () => {
      mock.emitRealtime('web_chat_threads', { eventType: 'UPDATE' })
    })
    await waitFor(() => expect(result.current.count).toBe(3))
  })
  it('公開の切り替えをその場で反映する', async () => {
    enabled = false
    const { result } = setup('store-1')
    await waitFor(() => expect(mock.findOps('stores')).toHaveLength(1))
    expect(result.current).toEqual({ enabled: false, count: 0 })
    enabled = true
    await act(async () => {
      window.dispatchEvent(new Event('web-store-updated'))
    })
    await waitFor(() => expect(result.current).toEqual({ enabled: true, count: 2 }))
  })
  it('店舗が決まるまでは読まない', () => {
    const { result } = setup(null)
    expect(result.current).toEqual({ enabled: false, count: 0 })
    expect(mock.findOps('stores')).toHaveLength(0)
  })
})
