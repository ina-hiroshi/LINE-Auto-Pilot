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
