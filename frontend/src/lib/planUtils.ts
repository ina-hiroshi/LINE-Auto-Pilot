export type PlanType = 'free' | 'web' | 'pro' | 'executive'

/** WebチャットのAI回答とGoogleカレンダー連携を使えるプランか */
export function hasWebFeatures(plan: string | null | undefined): boolean {
  return plan === 'web' || isPaidPlan(plan)
}

export function isPaidPlan(plan: string | null | undefined): boolean {
  return plan === 'pro' || plan === 'executive'
}
