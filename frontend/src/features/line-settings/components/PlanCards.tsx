import { Check, Loader2 } from 'lucide-react'
import { AI_LIMIT_NOTE, PLANS } from '../../../components/site/siteData'
import { WEB_PRICE_ID } from '../../../constants/stripe'
import type { SelectablePlan } from './planChangeMessage'

interface PlanCardsProps {
  currentPlan: string
  hasUsedTrial: boolean
  processing: boolean
  onSelect: (plan: SelectablePlan) => void
  onDowngrade: () => void
}

/** Free・Web・Pro を並べ、いまのプランと申し込みのボタンを出す。 */
export function PlanCards({ currentPlan, hasUsedTrial, processing, onSelect, onDowngrade }: PlanCardsProps) {
const paid = currentPlan === 'web' || currentPlan === 'pro'
  const plans = [
    { id: 'free', ...PLANS.free, note: '登録してすぐ使えます' },
    { id: 'web', ...PLANS.web, note: '公開の日から30日間無料' },
    { id: 'pro', ...PLANS.pro, note: '連携の日から30日間無料' },
  ] as const
  return (
    <div className="space-y-4">
      <div className="grid gap-6 md:grid-cols-3">
        {plans.map((plan) => (
          <section
            aria-label={plan.name}
            key={plan.id}
            className={
              plan.id === currentPlan
                ? 'flex flex-col rounded-2xl bg-white p-6 border border-primary-600'
                : 'flex flex-col rounded-2xl bg-white p-6 border border-slate-200'
            }
          >
            <h3 className="text-xl font-bold text-slate-900">{plan.name}</h3>
            <p className="mt-2 text-slate-600">
              <span className="text-3xl font-bold text-slate-900">
                {plan.price}
              </span>{' '}
              /月（税込）
            </p>
            {(plan.id === 'free' || !hasUsedTrial) && (
              <p className="mt-2 text-sm text-primary-800">{plan.note}</p>
            )}
            <ul className="my-6 flex-1 space-y-3">
              {plan.items.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-sm text-slate-700"
                >
                  <Check
                    className="mt-0.5 h-4 w-4 shrink-0 text-primary-600"
                    aria-hidden="true"
                  />
                  {item}
                </li>
              ))}
            </ul>
            {plan.id === currentPlan ? (
              <p className="py-2 text-center text-sm font-bold text-slate-600">
                現在のプラン
              </p>
            ) : (
              <button
                type="button"
                className={
                  plan.id === 'pro'
                    ? 'min-h-11 rounded-lg px-4 text-sm font-bold disabled:opacity-50 bg-primary-700 text-white hover:bg-primary-800'
                    : 'min-h-11 rounded-lg px-4 text-sm font-bold disabled:opacity-50 border border-slate-300 text-slate-700 hover:bg-slate-50'
                }
                disabled={
                  processing ||
                  (plan.id === 'web' && !WEB_PRICE_ID)
                }
                onClick={() =>
                  plan.id === 'free'
                    ? onDowngrade()
                    : onSelect(plan.id)
                }
              >
                {processing ? (
                  <Loader2
                    className="mx-auto h-4 w-4 animate-spin"
                    aria-label="処理中"
                  />
                ) : plan.id === 'web' && !WEB_PRICE_ID ? (
                  '準備中'
                ) : plan.id === 'free' ? (
                  'Freeプランに変更'
                ) : paid ? (
                  `${plan.name}プランに変更`
                ) : (
                  `${plan.name}プランを選択`
                )}
              </button>
            )}
          </section>
        ))}
      </div>
      <p className="text-sm text-slate-600">{AI_LIMIT_NOTE}</p>
      <p className="text-sm text-slate-600">
        複数の店舗向けのExecutiveプラン（{PLANS.executive.price}/月）は準備中です。
      </p>
    </div>
  )
}
