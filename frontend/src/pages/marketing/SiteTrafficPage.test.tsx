import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { SiteClicks, SiteTraffic } from '../../features/marketing/hooks/useSiteTraffic'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../../lib/supabase', () => ({ supabase: { rpc } }))

import SiteTrafficPage from './SiteTrafficPage'

beforeAll(() => {
  // recharts の ResponsiveContainer が jsdom で要求する
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

const noClicks: SiteClicks = { targets: [], by_page: [] }

/** 閲覧の集計とボタンの集計を、RPC 名で返し分ける */
function mockStats(views: { data: unknown; error: unknown }, clicks: { data: unknown; error: unknown } = { data: noClicks, error: null }) {
  rpc.mockImplementation((name: string) => Promise.resolve(name === 'site_click_stats' ? clicks : views))
}

beforeEach(() => {
  rpc.mockReset()
})

const empty: SiteTraffic = {
  days: 7,
  from: '2026-09-27',
  to: '2026-10-03',
  totals: { views: 0, visitors: 0, sessions: 0 },
  previous: { views: 0, visitors: 0, sessions: 0 },
  daily: [{ date: '2026-10-03', views: 0, visitors: 0 }],
  pages: [],
  landings: [],
  sources: [],
  campaigns: [],
  devices: [],
}

describe('SiteTrafficPage', () => {
  it('集計結果を表示する', async () => {
    mockStats({
      data: {
        ...empty,
        totals: { views: 120, visitors: 40, sessions: 50 },
        previous: { views: 100, visitors: 30, sessions: 45 },
        daily: [
          { date: '2026-10-02', views: 70, visitors: 25 },
          { date: '2026-10-03', views: 50, visitors: 20 },
        ],
        pages: [{ path: '/monitor', views: 80, visitors: 30 }, { path: '/', views: 40, visitors: 15 }],
        landings: [{ path: '/monitor', sessions: 35 }],
        sources: [{ source: 'meta', sessions: 30 }, { source: 'direct', sessions: 20 }],
        campaigns: [{ campaign: 'monitor_oct', source: 'instagram', medium: 'paid', sessions: 12 }],
        devices: [{ device: 'mobile', views: 90 }, { device: 'desktop', views: 30 }],
      } satisfies SiteTraffic,
      error: null,
    })
    render(<SiteTrafficPage />)

    expect(await screen.findByText('120')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('site_page_view_stats', { p_days: 30 })
    expect(screen.getByText('前の期間 100（+20%）')).toBeInTheDocument()
    expect(screen.getAllByText('モニター募集').length).toBe(2)
    expect(screen.getByText('Instagram / Facebook')).toBeInTheDocument()
    expect(screen.getByText('monitor_oct')).toBeInTheDocument()
    expect(screen.getByText('スマホからの閲覧 75%')).toBeInTheDocument()
  })

  it('押されたボタンの回数を出す', async () => {
    mockStats(
      { data: empty, error: null },
      {
        data: {
          targets: [{ target: 'line_demo', clicks: 5, visitors: 3 }],
          by_page: [{ target: 'line_demo', path: '/feature/ai', clicks: 5 }],
        } satisfies SiteClicks,
        error: null,
      },
    )
    render(<SiteTrafficPage />)

    expect(await screen.findByText('3人')).toBeInTheDocument()
    expect(rpc).toHaveBeenCalledWith('site_click_stats', { p_days: 30 })
    expect(screen.getAllByText('LINEで試す・相談する（デモ用LINE）').length).toBe(2)
    expect(screen.getByText('機能：AI（/feature/ai）')).toBeInTheDocument()
  })

  it('ボタンの集計が読めなくても閲覧の集計は出す', async () => {
    mockStats({ data: { ...empty, totals: { views: 12, visitors: 9, sessions: 10 } }, error: null }, { data: null, error: { code: 'PGRST202', message: 'not found' } })
    render(<SiteTrafficPage />)

    expect(await screen.findByText('12')).toBeInTheDocument()
  })

  it('データが無くても描画できる', async () => {
    mockStats({ data: empty, error: null })
    render(<SiteTrafficPage />)

    expect((await screen.findAllByText('この期間のデータはありません')).length).toBe(6)
    expect(screen.getByText('スマホからの閲覧 —')).toBeInTheDocument()
  })

  it('集計から除いた閲覧数を注記に出す', async () => {
    mockStats({ data: { ...empty, excluded: { owner_views: 4, bot_views: 6 } }, error: null })
    render(<SiteTrafficPage />)

    expect(await screen.findByText(/この期間に除いた閲覧：運営者のブラウザ 4件、bot 6件。/)).toBeInTheDocument()
  })

  it('権限がなければその旨を出す', async () => {
    mockStats({ data: null, error: { code: '42501', message: 'forbidden' } })
    render(<SiteTrafficPage />)

    expect(await screen.findByText('この画面を見る権限がありません')).toBeInTheDocument()
  })
})

it('Google検索広告への切り替えで、計測開始前の訪問と計測後の0件を区別する', async () => {
  const counts = {
    visitors: 7, tracked_visitors: 4, demo: 1, consult: 0, signup_click: 2,
    registrations: 1, applications: 0, pro: 0,
  }
  mockStats({ data: empty, error: null })
  const original = rpc.getMockImplementation()
  rpc.mockImplementation((name: string) => name === 'monitor_funnel_stats'
    ? Promise.resolve({
      data: {
        from: '2026-10-01T00:00:00+09:00',
        segments: {
          all: counts,
          monitor_search: {
            visitors: 3, tracked_visitors: 0, demo: 0, consult: 0, signup_click: 0,
            registrations: 0, applications: 0, pro: 0,
          },
        },
      },
      error: null,
    })
    : original?.(name))

  render(<SiteTrafficPage />)
  const demo = (await screen.findByText('管理画面の体験版を開いた')).closest('tr')!
  const consult = screen.getByText('LINE相談ボタンを押した').closest('tr')!
  expect(within(demo).getByText('25.0%')).toBeInTheDocument()
  expect(within(consult).getByText('0')).toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('流入元'), { target: { value: 'monitor_search' } })
  const visits = screen.getByText('募集ページを見た').closest('tr')!
  expect(within(visits).getByText('3')).toBeInTheDocument()
  expect(within(consult).getAllByText('—')).toHaveLength(2)
})
