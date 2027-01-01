export const CONNECTION_WAIT_DAYS = 14
export const TRIAL_DAYS_AFTER_CONNECT = 30
export const WAITING_KEY = 'waiting_for_connection'
export const STARTED_KEY = 'trial_started_at'

const SECONDS_PER_DAY = 24 * 60 * 60

type Subscription = {
  metadata?: Record<string, string> | null
  cancel_at?: number | null
  trial_start?: number | null
  status?: string
  cancel_at_period_end?: boolean
}

export function buildWaitingSubscriptionData(nowSec: number) {
  return {
    // 解約期限より先に試用が終わると請求が発生するため、試用は期限の翌日までにする。
    trial_end: nowSec + (CONNECTION_WAIT_DAYS + 1) * SECONDS_PER_DAY,
    metadata: { [WAITING_KEY]: 'true' },
    trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
  } as const
}

/** 決済画面の説明。Stripe は「14日間無料」とだけ表示するので、無料期間の数え方を補う。 */
export function waitingCheckoutText(plan: 'web' | 'pro') {
  const [start, condition] = plan === 'web' ? ['予約ページを公開した', '公開しない'] : ['LINE公式アカウントと連携した', '連携しない']
  return { submit: { message: `${start}日から${TRIAL_DAYS_AFTER_CONNECT}日間無料です。お申し込みから${CONNECTION_WAIT_DAYS}日以内に${condition}場合は、料金をいただかずに解約されます。` } }
}

export function connectionDeadline(trialStartSec: number): number {
  return trialStartSec + CONNECTION_WAIT_DAYS * SECONDS_PER_DAY
}

export function isWaitingForConnection(sub: Subscription): boolean {
  return sub.metadata?.[WAITING_KEY] === 'true' && !hasStartedTrial(sub)
}

/** 連携や公開を待つ期限を、これから入れる契約か。本人が解約を予約した契約には上書きしない。 */
export function needsConnectionDeadline(sub: Subscription): boolean {
  return isWaitingForConnection(sub) && sub.status === 'trialing' && sub.cancel_at == null && !sub.cancel_at_period_end
}

export function buildStartTrialUpdate(nowSec: number) {
  return {
    trial_end: nowSec + TRIAL_DAYS_AFTER_CONNECT * SECONDS_PER_DAY,
    // Stripe では空文字を送ると予定していた解約を取り消せる。
    cancel_at: '',
    proration_behavior: 'none',
    metadata: {
      [WAITING_KEY]: 'false',
      [STARTED_KEY]: new Date(nowSec * 1000).toISOString(),
    },
  } as const
}

export function hasStartedTrial(sub: Subscription): boolean {
  return Boolean(sub.metadata?.[STARTED_KEY])
}
