import { describe, expect, it } from 'vitest'
import { shouldResumeAtPlanSelect } from './resumeStep'

const eligible = {
  hasStore: true,
  hasLineAccount: false,
  plan: 'free',
  applicationStatus: 'pending',
  returnedFromCheckout: false,
}

describe('shouldResumeAtPlanSelect', () => {
  it.each(['pending', 'contacted'])('%s の応募はプラン選択から再開する', (applicationStatus) => {
    expect(shouldResumeAtPlanSelect({ ...eligible, applicationStatus })).toBe(true)
  })

  it.each([
    ['Pro契約済み', { plan: 'pro' }],
    ['特典適用済み', { applicationStatus: 'approved' }],
    ['対象外', { applicationStatus: 'rejected' }],
    ['応募なし', { applicationStatus: undefined }],
    ['決済直後', { returnedFromCheckout: true }],
    ['LINE連携済み', { hasLineAccount: true }],
    ['店舗なし', { hasStore: false }],
  ])('%s の場合はプラン選択から再開しない', (_, overrides) => {
    expect(shouldResumeAtPlanSelect({ ...eligible, ...overrides })).toBe(false)
  })
})
