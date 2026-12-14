import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createSupabaseMock, type QueryResult, type SupabaseMock } from '../../../test/supabaseMock'

let mock: SupabaseMock

vi.mock('../../../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))

import { MonitorApplicationsTab } from './MonitorApplicationsTab'

const application = {
  id: 'application-1',
  user_id: 'owner-1',
  store_name: 'テスト店舗',
  contact_name: '山田 太郎',
  email: 'owner@example.com',
  course: 'omakase',
  status: 'pending',
  created_at: '2026-10-15T00:00:00Z',
}

function setup(profileResult: QueryResult) {
  mock = createSupabaseMock({
    handler: ({ table }) => {
      if (table === 'monitor_applications') return { data: [application], error: null }
      if (table === 'setup_service_orders') return { data: [], error: null }
    },
    invoke: (name) => name === 'get-admin-data' ? profileResult : { data: null, error: null },
  })
  render(<MonitorApplicationsTab />)
}

describe('モニター応募一覧のPro契約状況', () => {
  it('Pro未契約かつ未対応の応募には案内とバッジを表示する', async () => {
    setup({ data: { data: [{ id: application.user_id, plan: 'free' }] }, error: null })

    expect(await screen.findByText('Pro未契約')).toBeInTheDocument()
    expect(screen.getByText(/Proプランのお申し込み待ちです/)).toBeInTheDocument()
    expect(mock.invocations).toEqual([
      { name: 'get-admin-data', body: { type: 'profiles', userIds: [application.user_id] } },
    ])
  })

  it('Pro契約済みの応募には案内を表示しない', async () => {
    setup({ data: { data: [{ id: application.user_id, plan: 'pro' }] }, error: null })

    expect(await screen.findByText('Pro契約あり')).toBeInTheDocument()
    expect(screen.queryByText(/Proプランのお申し込み待ちです/)).not.toBeInTheDocument()
  })

  it('プランの取得に失敗しても応募一覧を表示する', async () => {
    setup({ data: null, error: new Error('プロフィール取得失敗') })

    expect(await screen.findByText('Pro契約 不明')).toBeInTheDocument()
    expect(screen.getByText(application.store_name)).toBeInTheDocument()
    expect(screen.getByText('Proの契約状況を確認できません')).toBeInTheDocument()
    expect(screen.queryByText(/Proプランのお申し込み待ちです/)).not.toBeInTheDocument()
  })
})
