import { useState, useEffect } from 'react'
import { supabase } from '../../../lib/supabase'
import { Loader2, Check, Shield, Gift, AlertTriangle, Clock } from 'lucide-react'
import Toast from '../../../components/Toast'
import Modal from '../../../components/Modal'
import { PRO_PRICE_ID, WEB_PRICE_ID } from '../../../constants/stripe'
import { PlanCards } from './PlanCards'
import { planChangeMessage, type SelectablePlan } from './planChangeMessage'
import { IS_PRE_RELEASE_MODE } from '../../../constants/releaseMode'

export function PlanTab() {
  const [ecEntitled, setEcEntitled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [subscription, setSubscription] = useState<{
    plan: string
    current_period_end: string | null
    subscription_status: string | null
    trial_connection_deadline: string | null
    price_id: string | null
    has_used_trial: boolean
  } | null>(null)
  const [toast, setToast] = useState<{ isVisible: boolean; message: string; type: 'success' | 'error' }>({
    isVisible: false,
    message: '',
    type: 'success'
  })
  const [email, setEmail] = useState('')
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [changingTo, setChangingTo] = useState<SelectablePlan | null>(null)

  useEffect(() => {
    fetchSubscription()
    supabase.rpc('my_ec_link').then(({ data, error }) => {
      if (!error) setEcEntitled(data?.some((link: { entitled: boolean }) => link.entitled) ?? false)
    })
  }, [])

  const fetchSubscription = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      setEmail(user.email ?? '')

      const { data, error } = await supabase
        .from('profiles')
        .select('plan, current_period_end, price_id, has_used_trial, subscription_status, trial_connection_deadline')
        .eq('id', user.id)
        .single()

      if (error) throw error
      setSubscription({
        ...data,
        has_used_trial: data.has_used_trial || false
      })
    } catch (error) {
      console.error('Error fetching subscription:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleUpgrade = async (plan: SelectablePlan) => {
    setProcessing(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return

      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-checkout-session`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          price_id: plan === 'web' ? WEB_PRICE_ID : PRO_PRICE_ID,
          return_url: window.location.href,
        }),
      })

      const { url, error } = await response.json()
      if (error) throw new Error(error)
      if (url) window.location.href = url
    } catch (error) {
      console.error('Error creating checkout session:', error)
      setToast({ isVisible: true, message: '決済セッションの作成に失敗しました。', type: 'error' })
    } finally {
      setProcessing(false)
    }
  }

  const handleChangePlan = async () => {
    if (!changingTo) return
    setProcessing(true)
    const { error } = await supabase.functions.invoke('manage-plan', { body: { action: 'change', plan: changingTo } })
    setProcessing(false)
    setChangingTo(null)
    if (error) {
      setToast({ isVisible: true, message: 'プランを変更できませんでした。契約内容を確かめて、もう一度お試しください。', type: 'error' })
      return
    }
    // DB の反映は Stripe の通知のあとになるので、画面だけ先に替える。
    setSubscription((previous) => previous && { ...previous, plan: changingTo })
    setToast({ isVisible: true, message: `${changingTo === 'web' ? 'Web' : 'Pro'}プランに変更しました。`, type: 'success' })
  }

  const handleManageSubscription = async () => {
    setProcessing(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return

      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-portal-session`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          return_url: window.location.href,
        }),
      })

      const { url, error } = await response.json()
      if (error) throw new Error(error)
      if (url) window.location.href = url
    } catch (error) {
      console.error('Error creating portal session:', error)
      setToast({ isVisible: true, message: 'ポータルセッションの作成に失敗しました。', type: 'error' })
    } finally {
      setProcessing(false)
    }
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('セッションが切れています。再度ログインしてください。')

      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-account`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ confirmation: deleteConfirmation.trim() }),
      })

      const result = await response.json()
      if (!response.ok) throw new Error(result?.error || 'アカウントの削除に失敗しました。')

      // 削除済みのセッションを残さないよう、ローカルを消してからトップへ戻す
      localStorage.clear()
      sessionStorage.clear()
      try {
        await supabase.auth.signOut()
      } catch (signOutError) {
        console.error('Sign out error (ignored):', signOutError)
      }
      window.location.href = '/'
    } catch (error) {
      console.error('Error deleting account:', error)
      setToast({
        isVisible: true,
        message: error instanceof Error ? error.message : 'アカウントの削除に失敗しました。',
        type: 'error'
      })
      setDeleting(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
      </div>
    )
  }

  const plan = subscription?.plan ?? 'free'
  const isPaid = plan !== 'free'
  const planName = plan === 'web' ? 'Web' : 'Pro'
  const hasUsedTrial = subscription?.has_used_trial || false
  const connectionDeadline = subscription?.trial_connection_deadline
  // 連携待ちの契約も Stripe では trialing なので、連携期限の表示を優先する
  const isTrialing = !connectionDeadline && subscription?.subscription_status === 'trialing'
  const periodEnd = subscription?.current_period_end
  const periodEndDate = periodEnd ? new Date(periodEnd).toLocaleDateString('ja-JP') : '—'
  const StatusIcon = connectionDeadline ? Clock : isTrialing ? Gift : Shield

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-medium text-gray-900">料金プラン</h2>
        <p className="text-sm text-gray-500 mt-1">ビジネスの成長に合わせて最適なプランをお選びください。</p>
      </div>

      {ecEntitled && <p className="text-sm text-primary-700">IToguchi EC の契約で、有料の機能を使えます。</p>}

      {/* プレリリース特典 or リリース特典バナー（トライアル未使用 & Proプラン未加入の場合のみ表示） */}
      {!isPaid && !hasUsedTrial && IS_PRE_RELEASE_MODE && (
        /* プレリリースモニター特典 */
        <div className="bg-gradient-to-r from-primary-600 to-primary-700 text-white rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-4">
            <Gift className="w-6 h-6" />
            <span className="font-bold text-lg">🎁 プレリリースモニター限定特典</span>
          </div>
          <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/20 mb-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <div className="text-3xl font-bold text-yellow-300 mb-1">
                  2ヶ月無料
                </div>
                <p className="text-primary-100 text-sm">
                  Proプラン（通常 ¥2,980/月）が無料で使えます
                </p>
              </div>
              <ul className="space-y-2">
                <li className="flex items-start gap-2 text-sm">
                  <Check className="w-4 h-4 text-yellow-300 shrink-0 mt-0.5" />
                  <span>Proプランの全機能を<span className="font-bold text-yellow-300">2ヶ月間無料</span>で利用可能</span>
                </li>
                <li className="flex items-start gap-2 text-sm">
                  <Check className="w-4 h-4 text-yellow-300 shrink-0 mt-0.5" />
                  <span>ご登録いただいた<span className="font-bold text-yellow-300">データはそのまま継続</span>利用可能</span>
                </li>
              </ul>
            </div>
          </div>
          {/* 注意事項 */}
          <div className="bg-primary-900/30 border border-primary-300/30 rounded-xl p-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-yellow-300 shrink-0 mt-0.5" />
              <div className="text-xs text-primary-100">
                <p className="font-bold text-yellow-300 mb-1">プレリリース版についてのご注意</p>
                <ul className="space-y-0.5 list-disc list-inside">
                  <li>現在開発中のため、<span className="font-medium text-yellow-300">仕様が予告なく変更</span>される場合があります</li>
                  <li>一部機能に<span className="font-medium text-yellow-300">不具合</span>が発生する可能性があります</li>
                  <li>プレリリース期間中は<span className="font-medium text-yellow-300">サポート対応ができません</span></li>
                  <li>クレジットカード登録が必須です。<span className="font-medium text-yellow-300">2ヶ月後から自動更新</span>で課金されます</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 正式リリース時のリリース特典（トライアル未使用 & Proプラン未加入の場合のみ表示） */}
      {!isPaid && !hasUsedTrial && !IS_PRE_RELEASE_MODE && (
        <div className="bg-gradient-to-r from-primary-600 to-primary-700 text-white rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-4">
            <Gift className="w-6 h-6" />
            <span className="font-bold text-lg">リリース記念特典</span>
          </div>
          <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/20">
            <div className="text-3xl font-bold text-yellow-300 mb-2">30日間無料</div>
            <p className="text-primary-100 text-sm mb-3">
              Webプラン（月額¥980）は予約ページを公開した日から、Proプラン（月額¥2,980）はLINE公式アカウントとの連携が済んだ日から、30日間お試しいただけます。それまで料金はかかりません。お試しは、どちらか1回です。
            </p>
            <ul className="space-y-2 text-sm">
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-yellow-300 shrink-0 mt-0.5" />
                <span>選んだプランの機能を<span className="font-bold text-yellow-300">30日間無料</span>で利用可能</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-yellow-300 shrink-0 mt-0.5" />
                <span>ご登録データはそのまま<span className="font-bold text-yellow-300">継続利用</span>可能</span>
              </li>
            </ul>
          </div>
        </div>
      )}

      {isPaid && (connectionDeadline || isTrialing || periodEnd) && (
        <div className={`border rounded-lg p-4 flex items-start space-x-3 ${connectionDeadline ? 'bg-amber-50 border-amber-200' : 'bg-blue-50 border-blue-100'}`}>
          <StatusIcon className={`w-5 h-5 mt-0.5 shrink-0 ${connectionDeadline ? 'text-amber-800' : 'text-blue-600'}`} aria-hidden="true" />
          <div>
            <h4 className={`text-sm font-bold ${connectionDeadline ? 'text-amber-900' : 'text-blue-900'}`}>
              {connectionDeadline ? (plan === 'web' ? '予約ページの公開待ち' : 'LINE連携待ち') : isTrialing ? '無料お試し中' : `${planName}プランをご利用中`}
            </h4>
            {connectionDeadline ? (
              <div className="text-sm text-amber-800 mt-1 space-y-1">
                <p>{plan === 'web' ? 'Webプランは、予約ページを公開した日から30日間無料です。公開するまで料金はかかりません。' : 'Proプランは、LINE公式アカウントとの連携が済んだ日から30日間無料です。連携が済むまで料金はかかりません。'}</p>
                <p>{new Date(connectionDeadline).toLocaleDateString('ja-JP')}までに{plan === 'web' ? '公開しない' : '連携が済まない'}場合は、料金をいただかずに解約され、Freeプランに戻ります。</p>
              </div>
            ) : (
              <p className="text-sm text-blue-700 mt-1">
                {isTrialing
                  ? `お試しの終了日: ${periodEndDate}。終了日に、初回の月額料金が請求されます。`
                  : `次回更新日: ${periodEndDate}`}
              </p>
            )}
            <button
              onClick={handleManageSubscription}
              disabled={processing}
              className="mt-3 text-sm font-medium text-blue-700 hover:text-blue-800 underline disabled:opacity-50"
            >
              {processing ? '読み込み中...' : '契約内容の確認・変更'}
            </button>
          </div>
        </div>
      )}

      <PlanCards
        currentPlan={plan}
        hasUsedTrial={hasUsedTrial}
        processing={processing}
        onSelect={(next) => (isPaid ? setChangingTo(next) : void handleUpgrade(next))}
        onDowngrade={handleManageSubscription}
      />

      {/* アカウント削除 */}
      <div className="border-2 border-red-200 bg-red-50 rounded-2xl p-6">
        <div className="flex items-start space-x-3">
          <AlertTriangle className="w-5 h-5 text-red-500 mt-0.5 shrink-0" />
          <div className="flex-1">
            <h3 className="text-lg font-bold text-red-900">アカウントの削除</h3>
            <p className="text-sm text-red-800 mt-2">
              アカウントと店舗のデータをすべて削除します。<strong className="font-bold">この操作は取り消せません。</strong>
            </p>
            <ul className="mt-3 space-y-1 text-sm text-red-800 list-disc list-inside">
              <li>予約・顧客・ポイント・自動応答・AIの学習データ</li>
              <li>LINE公式アカウントおよびGoogleカレンダーとの連携</li>
              <li>ご契約中のプラン（無料お試し期間中のものを含め、その場で解約されます）</li>
            </ul>
            <p className="text-xs text-red-700 mt-3">
              解約にともなう日割りでの返金は行っておりません。法令にもとづき、お支払いいただいた請求・領収の記録のみ保持します。
            </p>
            <button
              onClick={() => {
                setDeleteConfirmation('')
                setShowDeleteModal(true)
              }}
              className="mt-4 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors"
            >
              アカウントを削除する
            </button>
          </div>
        </div>
      </div>

      <Modal
        isOpen={changingTo !== null}
        onClose={() => setChangingTo(null)}
        onConfirm={() => void handleChangePlan()}
        title="プランを変更しますか？"
        message={changingTo ? planChangeMessage(changingTo) : ''}
        confirmText="変更する"
        cancelText="キャンセル"
        isLoading={processing}
      />

      <Modal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleDeleteAccount}
        title="本当にアカウントを削除しますか？"
        variant="danger"
        confirmText="完全に削除する"
        cancelText="キャンセル"
        isLoading={deleting}
        confirmDisabled={!email || deleteConfirmation.trim().toLowerCase() !== email.toLowerCase()}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            削除するとすべてのデータが失われ、元に戻すことはできません。
            ご契約中のプランは無料お試し期間中のものも含めてその場で解約されます。
          </p>
          <div>
            <label htmlFor="delete-confirmation" className="block text-sm font-medium text-gray-700 mb-1">
              確認のため、ご登録のメールアドレス（<span className="font-mono">{email}</span>）を入力してください
            </label>
            <input
              id="delete-confirmation"
              type="email"
              autoComplete="off"
              value={deleteConfirmation}
              onChange={(e) => setDeleteConfirmation(e.target.value)}
              disabled={deleting}
              placeholder={email}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 disabled:opacity-50"
            />
          </div>
        </div>
      </Modal>

      <Toast 
        isVisible={toast.isVisible}
        message={toast.message}
        type={toast.type}
        onClose={() => setToast(prev => ({ ...prev, isVisible: false }))}
      />
    </div>
  )
}
