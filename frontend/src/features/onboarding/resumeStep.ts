interface ResumeStepOptions {
  hasStore: boolean
  hasLineAccount: boolean
  plan?: string | null
  applicationStatus?: string | null
  returnedFromCheckout: boolean
}

export function shouldResumeAtPlanSelect({
  hasStore,
  hasLineAccount,
  plan,
  applicationStatus,
  returnedFromCheckout,
}: ResumeStepOptions): boolean {
  return hasStore &&
    !hasLineAccount &&
    plan !== 'pro' &&
    (applicationStatus === 'pending' || applicationStatus === 'contacted') &&
    !returnedFromCheckout
}
