export function isPaidPlan(plan: string | null | undefined): boolean {
  return plan === 'pro' || plan === 'executive'
}

/** WebチャットのAI回答とGoogleカレンダー連携を使えるプランか */
export function hasWebFeatures(plan: string | null | undefined): boolean {
  return plan === 'web' || isPaidPlan(plan)
}

/** 契約の価格IDからプランを決める。Webの価格ID以外は、これまでの契約も含めて Pro とする。 */
export function planForPrice(priceId: string, webPriceIds: string[]): 'web' | 'pro' {
  return webPriceIds.includes(priceId) ? 'web' : 'pro'
}
