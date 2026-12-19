import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import MonitorDemo from './MonitorDemo'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('体験版だけで予約変更と返信を試し、集計を確認して初期状態に戻れる', () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  vi.stubGlobal('scrollTo', vi.fn())
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 340, 224))
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  render(<MemoryRouter initialEntries={['/monitor/demo']}><MonitorDemo /></MemoryRouter>)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('16:00に変更')
  expect(screen.getByText('16:00')).toBeInTheDocument()
  click('集計')
  click('対応する')
  click('はい、入口の横に駐車場がございます。')
  expect(screen.getByText('森さん 対応済み')).toBeInTheDocument()
  click('集計を確認する')
  expect(screen.queryByRole('button', { name: '対応する' })).not.toBeInTheDocument()
  click('予約')
  expect(screen.getByText('16:00')).toBeInTheDocument()
  click('最初に戻す')
  expect(screen.getByText('15:00')).toBeInTheDocument()
  click('メッセージ (1)')
  expect(screen.getByText(/森さん.*要対応/)).toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})
