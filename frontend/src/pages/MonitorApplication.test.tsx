import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { recordSiteClick } from '../lib/sitePageViews'
import MonitorApplication from './MonitorApplication'

vi.mock('../lib/sitePageViews', () => ({ recordSiteClick: vi.fn() }))
vi.mock('../lib/useMonitorCapacity', () => ({ useMonitorCapacity: () => null }))
vi.mock('../components/site/SiteShell', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('../components/site/HeroDemo', () => ({ default: () => null }))

function Destination() {
  const { state } = useLocation()
  return <output>{state.scrollTo}/{state.authMode}</output>
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it.each([0, 1])('登録ボタン %i は応募完了を送らず、新規登録に進む', (index) => {
  const gtag = vi.fn()
  vi.stubGlobal('gtag', gtag)
  render(
    <MemoryRouter initialEntries={['/monitor?utm_campaign=monitor_search']}>
      <Routes>
        <Route path="/monitor" element={<MonitorApplication />} />
        <Route path="/" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  )
  fireEvent.click(screen.getAllByRole('button', { name: '無料の新規登録へ進む' })[index])
  expect(screen.getByText('auth/signup')).toBeInTheDocument()
  expect(recordSiteClick).toHaveBeenCalledExactlyOnceWith('signup')
  expect(gtag).not.toHaveBeenCalled()
})

it('応募とは別に公式LINEの相談文と管理画面の体験版を開ける', () => {
  render(<MemoryRouter initialEntries={['/monitor']}><MonitorApplication /></MemoryRouter>)
  const url = new URL(screen.getByRole('link', { name: 'LINEでモニターについて相談する' }).getAttribute('href')!)
  expect(url.origin + url.pathname).toBe('https://line.me/R/oaMessage/%40431cghfd/')
  expect(decodeURIComponent(url.search.slice(1))).toBe('IToguchiのモニターについて相談したいです。')
  expect(screen.getByRole('link', { name: '登録せずに管理画面を体験する' })).toHaveAttribute('href', '/monitor/demo')
  expect(screen.getByRole('link', { name: 'LINEを友だち追加して試す' })).toHaveAttribute('href', 'https://line.me/R/ti/p/@431cghfd')
})

it('空き日時を変更して最初の枠に戻せる', () => {
  render(<MemoryRouter><MonitorApplication /></MemoryRouter>)
  expect(screen.getByRole('button', { name: '1月16日（土）14:00' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: '1月17日（日）14:00' }))
  expect(screen.getAllByText('1月17日（日）14:00')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: '1月14日（木）11:00' }))
  expect(screen.getAllByText('1月14日（木）11:00')).toHaveLength(2)
})
