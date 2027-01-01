import { motion } from 'framer-motion'
import { AI_LIMIT_NOTE, PLANS } from '../../../components/site/siteData'
import { WEB_PRICE_ID } from '../../../constants/stripe'
import { CreditCard, Loader2, ArrowRight, ArrowLeft, Check, Gift } from 'lucide-react'

type PlanType = 'free' | 'web' | 'pro' | 'executive'

interface PlanSelectStepProps {
  selectedPlan: PlanType
  onSelectedPlanChange: (plan: PlanType) => void
  hasUsedTrial: boolean
  isPreReleaseMode: boolean
  /** モニター確認画面で「応募する」を選んだか。案内バナーの表示だけに使う。 */
  monitorConsent: boolean
  /** 管理者のみ。Stripe決済を経由せずに次のステップへ進めるかどうか。 */
  isAdmin: boolean
  onSkipPayment: () => void
  loading: boolean
  progressMsg: string
  onPlanSelect: () => void
  onBack: () => void
}

export default function PlanSelectStep({
  selectedPlan,
  onSelectedPlanChange,
  hasUsedTrial,
  isPreReleaseMode,
  monitorConsent,
  isAdmin,
  onSkipPayment,
  loading,
  progressMsg,
  onPlanSelect,
  onBack,
}: PlanSelectStepProps) {
  return (
    <motion.div
      key="plan_select"
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="space-y-6"
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-100 p-6 md:p-8">
        <div className="text-center mb-8">
          <div className="bg-primary-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
            <CreditCard className="text-primary-600" size={32} />
          </div>
          <h1 className="text-2xl font-bold text-slate-800 mb-2">プランを選択</h1>
          <p className="text-slate-500">あなたのビジネスに合ったプランをお選びください。</p>
        </div>

        {monitorConsent && (
          <div className="flex items-start gap-3 bg-primary-50 border border-primary-100 rounded-xl px-4 py-3 mb-6">
            <Gift className="w-5 h-5 text-primary-600 shrink-0" />
            <div className="space-y-2 text-sm text-primary-700">
              <p className="font-bold">モニターのご応募を受け付けました。続けてProプランにお申し込みください。</p>
              <p>お申し込みが済むと、初期設定代行が無料になります。Freeプランで始める場合は「戻る」を押し、「スキップして通常登録に進む」を選んでください。</p>
            </div>
          </div>
        )}

        {/* トライアル未使用の場合のみ表示 */}
        {!hasUsedTrial && (
          <div className="bg-gradient-to-r from-primary-600 to-primary-700 text-white rounded-2xl p-6 mb-8">
            <div className="flex items-center gap-3 mb-4">
              <Gift className="w-6 h-6" />
              <span className="font-bold text-lg">リリース記念特典</span>
            </div>
            <div className="bg-white/10 backdrop-blur-md rounded-xl p-6 border border-white/20">
              <div className="text-center mb-4">
                <div className="text-4xl md:text-5xl font-bold text-yellow-300 mb-2">30日間無料</div>
                <p className="text-primary-100">
                  Webプラン（月額{PLANS.web.price}）は予約ページを公開した日から、Proプラン（月額{PLANS.pro.price}）はLINE公式アカウントとの連携が済んだ日から、30日間お試しいただけます。それまで料金はかかりません。お試しは、どちらか1回です。
                </p>
              </div>
              <ul className="space-y-3">
                <li className="flex items-start gap-2">
                  <Check className="w-5 h-5 text-yellow-300 shrink-0 mt-0.5" />
                  <span>選んだプランの機能を<span className="font-bold text-yellow-300">30日間無料</span>で利用可能</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="w-5 h-5 text-yellow-300 shrink-0 mt-0.5" />
                  <span>ご登録いただいた<span className="font-bold text-yellow-300">データはそのまま継続</span>利用可能</span>
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* プランカード */}
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-8 max-w-6xl mx-auto">
          {/* Free Plan。モニター特典に応募済みの場合は選択させない
              （特典の対象はProプランのみのため）。 */}
          <div
            onClick={() => !monitorConsent && onSelectedPlanChange('free')}
            className={`relative p-8 rounded-3xl transition-all flex flex-col ${
              monitorConsent
                ? 'border border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                : selectedPlan === 'free'
                ? 'border-2 border-primary-500 bg-white shadow-xl cursor-pointer'
                : 'border border-slate-200 bg-white shadow-sm hover:shadow-md cursor-pointer'
            }`}
          >
            {!monitorConsent && selectedPlan === 'free' && (
              <div className="absolute -top-3 -left-3 bg-primary-600 text-white p-2 rounded-full">
                <Check size={20} />
              </div>
            )}
            <div className="mb-4">
              <span className="px-3 py-1 bg-slate-100 text-slate-600 rounded-full text-xs font-bold uppercase tracking-wider">Starter</span>
            </div>
            <h3 className="text-2xl font-bold text-slate-900 mb-2">Free</h3>
            {monitorConsent && (
              <p className="text-xs text-slate-500 mb-2">モニター特典はProプラン限定です</p>
            )}
            <div className="flex items-baseline mb-8">
              <span className="text-4xl font-bold text-slate-900">¥0</span>
              <span className="text-slate-500 ml-2">/月</span>
            </div>
            <ul className="space-y-4 mb-8 flex-1">
              {PLANS.free.items.map((item, i) => (
                <li key={i} className="flex items-center text-slate-600">
                  <Check className="w-5 h-5 text-primary-500 mr-3 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          {/* Web Plan。LINEを使わない店向け。モニター特典の対象はProだけなので、応募した人には選ばせない。 */}
          <button
            type="button"
            aria-pressed={selectedPlan === 'web'}
            disabled={monitorConsent || !WEB_PRICE_ID}
            onClick={() => onSelectedPlanChange('web')}
            className={`relative p-8 rounded-3xl transition-all flex flex-col text-left disabled:cursor-not-allowed disabled:opacity-60 ${
              selectedPlan === 'web'
                ? 'border-2 border-primary-500 bg-white shadow-xl'
                : 'border border-slate-200 bg-white shadow-sm hover:shadow-md'
            }`}
          >
            {selectedPlan === 'web' && (
              <span className="absolute -top-3 -left-3 bg-primary-600 text-white p-2 rounded-full">
                <Check size={20} aria-hidden="true" />
              </span>
            )}
            <span className="block text-2xl font-bold text-slate-900 mb-2">Web</span>
            <span className="block text-sm text-primary-800 mb-3">
              {!WEB_PRICE_ID ? '準備中です' : hasUsedTrial ? 'LINEを使わないお店に' : '公開の日から30日間無料'}
            </span>
            <span className="flex items-baseline mb-8">
              <span className="text-4xl font-bold text-slate-900">{PLANS.web.price}</span>
              <span className="text-slate-500 ml-2">/月</span>
            </span>
            <span className="block space-y-4">
              {PLANS.web.items.map((item) => (
                <span key={item} className="flex items-center text-slate-700">
                  <Check className="w-5 h-5 text-primary-600 mr-3 shrink-0" aria-hidden="true" />
                  {item}
                </span>
              ))}
            </span>
          </button>

          {/* Pro Plan */}
          <div
            onClick={() => onSelectedPlanChange('pro')}
            className={`relative p-8 rounded-3xl cursor-pointer transition-all flex flex-col transform md:-translate-y-4 ${
              selectedPlan === 'pro'
                ? 'border-2 border-primary-500 bg-white shadow-2xl'
                : 'border-2 border-primary-500 bg-white shadow-xl'
            }`}
          >
            <div className="absolute top-0 right-0 bg-primary-500 text-white text-xs font-bold px-4 py-1.5 rounded-bl-xl rounded-tr-2xl">
              おすすめ
            </div>
            {selectedPlan === 'pro' && (
              <div className="absolute -top-3 -left-3 bg-primary-600 text-white p-2 rounded-full">
                <Check size={20} />
              </div>
            )}
            <div className="mb-4">
              <span className="px-3 py-1 bg-primary-50 text-primary-600 rounded-full text-xs font-bold uppercase tracking-wider">Standard</span>
            </div>
            <h3 className="text-2xl font-bold text-slate-900 mb-2">Pro</h3>
            {!hasUsedTrial && (
              <div className="mb-3">
                <span className="inline-block bg-yellow-100 text-yellow-800 text-xs font-bold px-2 py-1 rounded">
                  {isPreReleaseMode ? '2ヶ月無料' : '連携の日から30日間無料'}
                </span>
              </div>
            )}
            <div className="flex items-baseline mb-8">
              <span className="text-4xl font-bold text-slate-900">{PLANS.pro.price}</span>
              <span className="text-slate-500 ml-2">/月</span>
            </div>
            <ul className="space-y-4 mb-8 flex-1">
              {PLANS.pro.items.map((item, i) => (
                <li key={i} className="flex items-center text-slate-700 font-medium">
                  <Check className="w-5 h-5 text-primary-600 mr-3 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          {/* Executive Plan */}
          <div
            className="relative p-8 rounded-3xl flex flex-col border border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed"
          >
            <div className="mb-4">
              <span className="px-3 py-1 bg-slate-100 text-slate-600 rounded-full text-xs font-bold uppercase tracking-wider">Coming Soon</span>
            </div>
            <h3 className="text-2xl font-bold text-slate-900 mb-2">Executive</h3>
            <div className="flex items-baseline mb-8">
              <span className="text-3xl font-bold text-slate-900">¥19,800〜</span>
              <span className="text-slate-500 ml-2">/月</span>
            </div>
            <ul className="space-y-4 mb-8 flex-1">
              {[
                '複数店舗管理',
                'ホワイトラベル',
                '個別相談・コンサル',
                '独自開発の依頼権'
              ].map((item, i) => (
                <li key={i} className="flex items-center text-slate-600">
                  <Check className="w-5 h-5 text-primary-500 mr-3 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-6 text-sm text-slate-600">{AI_LIMIT_NOTE}</p>
      </div>

      {/* 検証用。毎回Stripeの決済を通さずに登録フローを最後まで確認するための導線。
          管理者にしか表示せず、Proプランは付与しない（決済していないため）。 */}
      {isAdmin && selectedPlan === 'pro' && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
          <p className="text-sm font-bold text-amber-900 mb-1">開発用: 決済をスキップ</p>
          <p className="text-xs text-amber-800 mb-3">
            管理者にのみ表示されます。Stripeの決済ページを経由せずに次のステップへ進みます。
            <span className="font-bold">Proプランは付与されません。</span>
            モニター特典に応募済みであれば、初期設定代行の作成・
            各種メールの送信は通常どおり実行されます。
          </p>
          <button
            onClick={onSkipPayment}
            disabled={loading}
            className="px-4 py-2 text-xs font-bold bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50"
          >
            決済せずに次へ進む
          </button>
        </div>
      )}

      <div className="flex justify-between">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-slate-600 hover:text-slate-800 font-medium"
        >
          <ArrowLeft size={20} />
          戻る
        </button>
        <button
          onClick={onPlanSelect}
          disabled={loading}
          className="flex items-center gap-2 bg-primary-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-primary-700 transition shadow-lg shadow-primary-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              {progressMsg || '処理中...'}
            </>
          ) : (
            <>
              次へ進む
              <ArrowRight size={20} />
            </>
          )}
        </button>
      </div>
    </motion.div>
  )
}
