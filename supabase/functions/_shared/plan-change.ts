import type { SupabaseClient } from '@supabase/supabase-js'
import type { Stripe } from './stripe-client.ts'
import { buildStartTrialUpdate, connectionDeadline, isWaitingForConnection, needsConnectionDeadline } from './connection-trial.ts'
import { ClientVisibleError } from './error-utils.ts'
import { planForPrice } from './plan-utils.ts'
import { isTrialReady } from './trial-ready.ts'

type Subscription = Stripe.Subscription
type Subscriptions = Pick<Stripe['subscriptions'], 'retrieve' | 'update'>
export type PlanPrices = { web: string[]; pro: string[] }

/** 契約が続いていて、新しく申し込むと二重の契約になる状態か */
export function hasLiveSubscription(profile: { subscription_id?: string | null; subscription_status?: string | null } | null): boolean {
  return Boolean(profile?.subscription_id) && ['active', 'trialing', 'past_due'].includes(profile?.subscription_status ?? '')
}

/** 本人が解約を予約した契約か。待つ期限として入れた解約の日時は含めない。 */
function isEndingByCustomer(subscription: Subscription): boolean {
  if (subscription.cancel_at_period_end) return true
  if (subscription.cancel_at == null) return false
  return subscription.trial_start == null || subscription.cancel_at !== connectionDeadline(subscription.trial_start)
}

/** 無料期間の開始を待っている契約で、条件がそろっていれば数え始める。そろっていなければ何もせず、確かめたいちばん新しい契約を返す。 */
export async function startTrialIfReady(
  subscriptions: Subscriptions,
  db: SupabaseClient,
  ownerId: string,
  subscription: Subscription,
  webPriceIds: string[],
  nowSec: number,
): Promise<{ subscription: Subscription; started: boolean }> {
  if (!isWaitingForConnection(subscription)) return { subscription, started: false }
  const plan = planForPrice(subscription.items.data[0].price.id, webPriceIds)
  if (!(await isTrialReady(db, ownerId, plan))) return { subscription, started: false }
  // Stripe の通知は遅れて届くことがあるので、いまの契約で確かめ直す。
  const latest = await subscriptions.retrieve(subscription.id)
  if (!isWaitingForConnection(latest) || latest.status !== 'trialing' || isEndingByCustomer(latest)) {
    return { subscription: latest, started: false }
  }
  const updated = await subscriptions.update(subscription.id, buildStartTrialUpdate(nowSec), {
    idempotencyKey: `start-trial-${subscription.id}`,
  })
  return { subscription: updated, started: true }
}

/** 連携や公開を待つ契約に、料金なしで解約する期限を入れる。本人が解約の予約を取り消すと期限も消えるので、そのときも入れ直す。 */
export async function keepConnectionDeadline(subscriptions: Subscriptions, subscription: Subscription): Promise<Subscription> {
  if (!needsConnectionDeadline(subscription)) return subscription
  const latest = await subscriptions.retrieve(subscription.id)
  if (!needsConnectionDeadline(latest) || latest.trial_start == null) return latest
  return await subscriptions.update(latest.id, { cancel_at: connectionDeadline(latest.trial_start) })
}

/** いまの契約の価格を替える。無料期間は引き継ぎ、支払い中の差額は日割りで次回の請求に入れる。 */
export async function changePlan(
  subscriptions: Subscriptions,
  profile: { subscription_id?: string | null; subscription_status?: string | null } | null,
  plan: 'web' | 'pro',
  prices: PlanPrices,
): Promise<Subscription> {
  if (!hasLiveSubscription(profile)) throw new ClientVisibleError('変更できる契約がありません', 409)
  const price = prices[plan][0]
  if (!price) throw new Error('Plan price is not set')
  const subscription = await subscriptions.retrieve(profile!.subscription_id!)
  const item = subscription.items.data[0]
  if (planForPrice(item.price.id, prices.web) === plan) throw new ClientVisibleError('すでにこのプランをご利用中です', 409)
  if (subscription.cancel_at_period_end) {
    throw new ClientVisibleError('解約の予定が入っています。先に「契約内容の確認・変更」で解約を取り消してください', 409)
  }
  return await subscriptions.update(subscription.id, {
    items: [{ id: item.id, price }],
    proration_behavior: 'create_prorations',
  })
}
