import { useCallback, useEffect, useState } from 'react'
import { Loader2, Link2, Building2, CreditCard, Lock, BookOpen } from 'lucide-react'
import Toast from '../components/Toast'
import { UnderlineTabs } from '../components/UnderlineTabs'
import { supabase } from '../lib/supabase'
import { toErrorMessage, toErrorMessageAsync } from '../lib/errorUtils'
import { useDirtyBaseline, useUnsavedChanges } from '../hooks/useUnsavedChanges'
import { ConnectionTab } from '../features/line-settings/components/ConnectionTab'
import { GuideTab } from '../features/line-settings/components/GuideTab'
import { BasicInfoTab } from '../features/line-settings/components/BasicInfoTab'
import { PasswordTab } from '../features/line-settings/components/PasswordTab'
import { EcLinkTab } from '../features/line-settings/components/EcLinkTab'
import { PlanTab } from '../features/line-settings/components/PlanTab'
import TutorialButton from '../features/tutorial/TutorialButton'
import { usePageTutorial } from '../features/tutorial/usePageTutorial'
import type {
	LineSettingsState,
	ProfileData,
} from '../features/line-settings/types'

// ---- 初期値定義 ----
const DEFAULT_PROFILE_DATA: ProfileData = {
	full_name: '',
	full_name_kana: '',
	user_phone_number: '',
	store_name: '',
	postal_code: '',
	address: '',
	store_phone_number: '',
	industry: '',
}

const DEFAULT_LINE_SETTINGS: LineSettingsState = {
	channel_id: '',
	channel_secret: '',
	channel_token: '',
	bot_id: '',
	line_user_id: '',
}

type LineAccountRow = {
	channel_id?: string | null
	channel_secret?: string | null
	channel_access_token?: string | null
	bot_id?: string | null
	line_user_id?: string | null
}

const DEFAULT_PASSWORD_DATA = {
	newPassword: '',
	confirmPassword: '',
}

export type LineSettingsTab = 'connection' | 'guide' | 'basic_info' | 'password' | 'plan' | 'ec_link'

const WEBHOOK_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/line-webhook`

/** PasswordTab の案内文（「6文字以上」）と揃える */
const MIN_PASSWORD_LENGTH = 6

/**
 * 未保存判定の対象。保存時に前後の空白や改行を落とすので、空白だけの違いは変更に数えない。
 * bot_id / line_user_id は保存後にサーバー側の値で書き換わるため、比較から外す。
 */
const pickLineCredentials = (settings: LineSettingsState) => ({
	channel_id: settings.channel_id.trim(),
	channel_secret: settings.channel_secret.trim(),
	channel_token: settings.channel_token.replace(/\s+/g, ''),
})


export default function LineSettings() {
// const location = useLocation()

	const [activeTab, setActiveTab] = useState<LineSettingsTab>(
		// 契約中の人がほかの画面でプランを選ぶと、?tab=plan 付きで戻ってくる。
		new URLSearchParams(window.location.search).get('tab') === 'plan' ? 'plan' : 'connection',
	)
	const [loading, setLoading] = useState(true)
	const tutorial = usePageTutorial('line-settings', { ready: !loading, tab: activeTab, setTab: setActiveTab })
	const [saving, setSaving] = useState(false)
	const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

	const [storeId, setStoreId] = useState<string | null>(null)
	const [lineSettings, setLineSettings] = useState<LineSettingsState>(DEFAULT_LINE_SETTINGS)
	const [profileData, setProfileData] = useState<ProfileData>(DEFAULT_PROFILE_DATA)
	const [passwordData, setPasswordData] = useState(DEFAULT_PASSWORD_DATA)

	const { isDirty: isLineDirty, setBaseline: setLineBaseline } = useDirtyBaseline(lineSettings, pickLineCredentials)
	const { isDirty: isProfileDirty, setBaseline: setProfileBaseline } = useDirtyBaseline(profileData)
	const isPasswordDirty = passwordData.newPassword !== '' || passwordData.confirmPassword !== ''

	const fetchData = useCallback(async () => {
		setLoading(true)
		try {
			// 認証付きで10秒タイムアウト
			const getUserWithTimeout = async () => {
				const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 10000))
				return Promise.race([supabase.auth.getUser(), timeout]) as Promise<{ data: { user: import('@supabase/supabase-js').User | null } }>
			}

			const { data: { user } } = await getUserWithTimeout()
			if (!user) {
				window.location.href = '/'
				return
			}

			// Profile
			const { data: profile } = await supabase
				.from('profiles')
				.select('*')
				.eq('id', user.id)
				.single()
			
			// Store
			const { data: stores } = await supabase
				.from('stores')
				.select('*')
				.eq('owner_id', user.id)
				.limit(1)

			const store = stores && stores.length > 0 ? stores[0] : null
			if (store) {
				setStoreId(store.id)
			}

			// Line Account
			// 保存側・Edge Function 側と同じく store_id を鍵にする。
			// user_id で引くと、代行セットアップ等で user_id がずれた行を取りこぼし、
			// 空欄のまま保存して既存の認証情報を空文字で上書きしてしまう。
			let lineAccount: LineAccountRow | null = null
			if (store) {
				const { data: lineAccounts } = await supabase
					.from('line_accounts')
					.select('*')
					.eq('store_id', store.id)
					.limit(1)
				lineAccount = lineAccounts && lineAccounts.length > 0 ? lineAccounts[0] : null
			}

			const loadedLineSettings: LineSettingsState = lineAccount
				? {
					channel_id: lineAccount.channel_id || '',
					channel_secret: lineAccount.channel_secret || '',
					channel_token: lineAccount.channel_access_token || '',
					bot_id: lineAccount.bot_id || '',
					line_user_id: lineAccount.line_user_id || '',
				}
				: DEFAULT_LINE_SETTINGS
			if (lineAccount) {
				setLineSettings(loadedLineSettings)
			}
			setLineBaseline(loadedLineSettings)

			const loadedProfileData: ProfileData = profile || store
				? {
					full_name: profile?.full_name || '',
					full_name_kana: profile?.full_name_kana || '',
					user_phone_number: profile?.phone_number || '',
					store_name: store?.name || '',
					postal_code: store?.postal_code || '',
					address: store?.address || '',
					store_phone_number: store?.phone_number || '',
					industry: store?.industry || '',
				}
				: DEFAULT_PROFILE_DATA
			if (profile || store) {
				setProfileData(loadedProfileData)
			}
			setProfileBaseline(loadedProfileData)
		} catch (error) {
			console.error('Error fetching data:', error)
			const err = error as { message?: string; status?: number }
			if (err.message === 'Timeout' || err.status === 401) {
				window.location.href = '/'
			}
		} finally {
			setLoading(false)
		}
	}, [setLineBaseline, setProfileBaseline])

	const handleSaveLineSettings = useCallback(async (): Promise<boolean> => {
		// コピー元の前後の空白・改行が入ると署名検証が常に失敗し、LINEのメッセージが無言で捨てられる
		const channelId = lineSettings.channel_id.trim()
		const channelSecret = lineSettings.channel_secret.trim()
		const channelToken = lineSettings.channel_token.replace(/\s+/g, '')
		if (!channelId || !channelSecret || !channelToken) {
			setMessage({ type: 'error', text: 'Channel ID・Channel Secret・Channel Access Token をすべて入力してください' })
			return false
		}

		setSaving(true)
		setMessage(null)
		try {
			const { data: { user } } = await supabase.auth.getUser()
			if (!user) throw new Error('認証エラー')

			// 1. Storeの確認・作成
			let currentStoreId = storeId
			if (!currentStoreId) {
				const { data: newStore, error: storeError } = await supabase
					.from('stores')
					.insert({ owner_id: user.id, name: 'My Store' })
					.select()
					.single()
				if (storeError) throw storeError
				currentStoreId = newStore.id
				setStoreId(newStore.id)
			}

		// 2. LINEアカウントの更新
		// 既存のレコードを確認
		const { data: existingLineAccount } = await supabase
			.from('line_accounts')
			.select('id, channel_id, channel_secret, channel_access_token')
			.eq('store_id', currentStoreId)
			.maybeSingle()

		const credentialsChanged =

		  !existingLineAccount ||

		  existingLineAccount.channel_id !== channelId ||

		  existingLineAccount.channel_secret !== channelSecret ||

		  existingLineAccount.channel_access_token !== channelToken


		let lineError
		if (existingLineAccount) {
			// 既存のレコードを更新
			const { error } = await supabase
				.from('line_accounts')
				.update({
					channel_id: channelId,
					channel_secret: channelSecret,
					channel_access_token: channelToken,
					// 認証情報を差し替えたときだけ、旧チャネルのBot情報が残らないよう取得し直す
					...(credentialsChanged ? { bot_id: null, line_user_id: null } : {}),
					updated_at: new Date().toISOString(),
				})
				.eq('store_id', currentStoreId)
			lineError = error
		} else {
			// 新規レコードを挿入
			const { error } = await supabase
				.from('line_accounts')
				.insert({
					user_id: user.id,
					store_id: currentStoreId,
					channel_id: channelId,
					channel_secret: channelSecret,
					channel_access_token: channelToken,
					updated_at: new Date().toISOString(),
				})
			lineError = error
		}

		if (lineError) throw lineError

			// 認証情報はDBに書けた。Bot情報の取得に失敗しても、入力値は保存済みなので未保存扱いにしない
			setLineBaseline({ ...lineSettings, channel_id: channelId, channel_secret: channelSecret, channel_token: channelToken })

			// 3. Bot情報の取得とline_user_idの保存 (Edge Function)
			// LINE設定を保存した後、少し待ってからBot情報を取得
			await new Promise(resolve => setTimeout(resolve, 500))
			
			const { data: botInfoData, error: funcError } = await supabase.functions.invoke('get-line-bot-info', {
				body: { storeId: currentStoreId }
			})
			
			// Bot User ID が取れないと line-webhook が destination から店舗を特定できず、
			// 署名検証に失敗して LINE からのメッセージが無言で捨てられる。
			// 「保存できた」で終わらせず、必ず利用者に伝える。
			let botUserId: string | null = null
			let botInfoReason = ''
			if (funcError) {
				console.warn('Bot info fetch warning:', funcError)
				botInfoReason = await toErrorMessageAsync(funcError)
			} else if (botInfoData) {
				// Edge Functionが既にデータベースを更新しているので、状態のみ更新
				const updates: Partial<typeof lineSettings> = {}
				if (botInfoData.userId) {
					updates.line_user_id = botInfoData.userId
					botUserId = botInfoData.userId
				}
				if (botInfoData.basicId) {
					updates.bot_id = botInfoData.basicId
				}
				if (Object.keys(updates).length > 0) {
					setLineSettings(prev => ({ ...prev, ...updates }))
				}
			}

			if (botUserId) {
				setMessage({ type: 'success', text: 'LINE設定を保存しました' })
				return true
			}
			// 画面移動の途中で保存した場合も、このエラーを読ませるために画面に留める
			setMessage({
				type: 'error',
				text: `LINE設定は保存しましたが、Bot情報を取得できませんでした。このままではLINEのメッセージを受信できません。Channel Access Token を確認して、もう一度保存してください。${botInfoReason ? `（${botInfoReason}）` : ''}`,
			})
			return false
		} catch (error) {
			console.error('Save Error:', error)
			setMessage({ type: 'error', text: `保存に失敗しました: ${toErrorMessage(error)}` })
			return false
		} finally {
			setSaving(false)
		}
	}, [storeId, lineSettings, setLineBaseline])

	const handleSaveProfile = useCallback(async (): Promise<boolean> => {
		// 保存中に入力が変わっても、DBに書いた値を基準にする
		const savedProfileData = profileData
		setSaving(true)
		setMessage(null)
		try {
			const { data: { user } } = await supabase.auth.getUser()
			if (!user) throw new Error('認証エラー')

			// Profile Update
			const { error: profileError } = await supabase
				.from('profiles')
				.update({
					full_name: profileData.full_name,
					full_name_kana: profileData.full_name_kana,
					phone_number: profileData.user_phone_number,
					updated_at: new Date().toISOString(),
				})
				.eq('id', user.id)

			if (profileError) throw profileError

			// Store Update
			// 店舗が未作成のまま黙って店舗情報を捨てないよう、無ければ先に作る
			let currentStoreId = storeId
			if (!currentStoreId) {
				const { data: newStore, error: storeInsertError } = await supabase
					.from('stores')
					.insert({ owner_id: user.id, name: profileData.store_name || 'My Store' })
					.select()
					.single()
				if (storeInsertError) throw storeInsertError
				currentStoreId = newStore.id
				setStoreId(newStore.id)
			}

			const { error: storeError } = await supabase
				.from('stores')
				.update({
					name: profileData.store_name,
					postal_code: profileData.postal_code,
					address: profileData.address,
					phone_number: profileData.store_phone_number,
					industry: profileData.industry,
					updated_at: new Date().toISOString(),
				})
				.eq('id', currentStoreId)

			if (storeError) throw storeError

			// Notify other components
			window.dispatchEvent(new Event('profile-updated'))
			setProfileBaseline(savedProfileData)
			setMessage({ type: 'success', text: '基本情報を保存しました' })
			return true
		} catch (error) {
			console.error('Save Error:', error)
			setMessage({ type: 'error', text: `保存に失敗しました: ${toErrorMessage(error)}` })
			return false
		} finally {
			setSaving(false)
		}
	}, [storeId, profileData, setProfileBaseline])

	const handleUpdatePassword = useCallback(async (): Promise<boolean> => {
		if (passwordData.newPassword.length < MIN_PASSWORD_LENGTH) {
			setMessage({ type: 'error', text: `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください` })
			return false
		}
		if (passwordData.newPassword !== passwordData.confirmPassword) {
			setMessage({ type: 'error', text: 'パスワードが一致しません' })
			return false
		}
		setSaving(true)
		setMessage(null)
		try {
			const { error } = await supabase.auth.updateUser({
				password: passwordData.newPassword
			})
			if (error) throw error
			setMessage({ type: 'success', text: 'パスワードを変更しました' })
			setPasswordData(DEFAULT_PASSWORD_DATA)
			return true
		} catch (error) {
			console.error('Password Update Error:', error)
			setMessage({ type: 'error', text: `パスワード変更に失敗しました: ${toErrorMessage(error)}` })
			return false
		} finally {
			setSaving(false)
		}
	}, [passwordData])

	const handleCopyWebhook = useCallback(() => {
		navigator.clipboard.writeText(WEBHOOK_URL)
		setMessage({ type: 'success', text: 'Webhook URLをコピーしました' })
	}, [])

	const handlePostalCodeSearch = useCallback(async () => {
		if (!profileData.postal_code || profileData.postal_code.length < 7) return

		try {
			const response = await fetch(`https://zipcloud.ibsnet.co.jp/api/search?zipcode=${profileData.postal_code}`)
			const data = (await response.json()) as { results?: { address1: string; address2: string; address3: string }[] }
			if (data.results && data.results[0]) {
				const result = data.results[0]
				const fullAddress = `${result.address1}${result.address2}${result.address3}`
				setProfileData((prev) => ({ ...prev, address: fullAddress }))
			} else {
				setMessage({ type: 'error', text: '住所が見つかりませんでした。' })
			}
		} catch (error) {
			console.error('Address search error:', error)
		}
	}, [profileData.postal_code])

	useEffect(() => {
		fetchData()
	}, [fetchData])

	// 3つのタブは1つの画面。別画面へ移る前に、変更のあるものをまとめて反映する
	const handleSaveAll = useCallback(async (): Promise<boolean> => {
		if (isLineDirty && !(await handleSaveLineSettings())) return false
		if (isProfileDirty && !(await handleSaveProfile())) return false
		if (isPasswordDirty && !(await handleUpdatePassword())) return false
		return true
	}, [isLineDirty, isProfileDirty, isPasswordDirty, handleSaveLineSettings, handleSaveProfile, handleUpdatePassword])

	useUnsavedChanges(isLineDirty || isProfileDirty || isPasswordDirty, handleSaveAll)

	if (loading) {
		return (
			<div className="flex justify-center items-center h-64">
				<Loader2 className="w-8 h-8 animate-spin text-primary-600" />
			</div>
		)
	}

	return (
		<div className="flex flex-col h-full">
			<Toast
				isVisible={!!message}
				message={message?.text || ''}
				type={message?.type || 'success'}
				onClose={() => setMessage(null)}
			/>

			<div className="shrink-0 z-20 bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/60 border-b border-gray-200 w-full">
				<div className="px-4 sm:px-8 py-4">
					{/* スマホでは操作ボタンを見出しの下の行に回す（全画面で同じ配置にする） */}
					<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
						<div className="min-w-0 flex-1 basis-56">
							<h1 className="text-xl sm:text-2xl font-bold text-gray-900 mb-1 whitespace-nowrap">LINE連携・設定</h1>
							<p className="text-sm text-gray-500">LINE公式アカウントとの連携設定や、アカウント情報の管理を行います。</p>
						</div>
					<div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
						<TutorialButton tutorial={tutorial} />
					</div>
					</div>
				</div>
			</div>

			<div className="flex-1 overflow-y-auto p-4 sm:p-8">
				<div className="w-full">
					<div data-tour="line-settings.tabs">
					<UnderlineTabs
						activeId={activeTab}
						onChange={setActiveTab}
						className="no-scrollbar"
						items={[
							{ id: 'connection', label: 'LINE連携', icon: Link2, tourId: 'line-settings.tab-connection' },
							{ id: 'basic_info', label: '基本情報', icon: Building2, tourId: 'line-settings.tab-basic-info' },
							{ id: 'ec_link', label: 'IToguchi EC', icon: Link2 },
							{ id: 'plan', label: 'プラン', icon: CreditCard, tourId: 'line-settings.tab-plan' },
							{ id: 'password', label: 'パスワード', icon: Lock },
							{ id: 'guide', label: '設定ガイド', icon: BookOpen, tourId: 'line-settings.tab-guide' },
						]}
					/>
					</div>

			<div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 sm:p-6">
				{activeTab === 'connection' && (
					<ConnectionTab
						lineSettings={lineSettings}
						onChange={setLineSettings}
						onSubmit={(e) => { e.preventDefault(); handleSaveLineSettings(); }}
						saving={saving}
						webhookUrl={WEBHOOK_URL}
					/>
				)}

				{activeTab === 'basic_info' && (
					<BasicInfoTab
						profileData={profileData}
						onChange={setProfileData}
						onSubmit={(e) => { e.preventDefault(); handleSaveProfile(); }}
						saving={saving}
						onPostalSearch={handlePostalCodeSearch}
					/>
				)}

				{activeTab === 'ec_link' && <EcLinkTab storeId={storeId} />}

				{activeTab === 'plan' && (
					<PlanTab />
				)}

				{activeTab === 'password' && (
					<PasswordTab
						newPassword={passwordData.newPassword}
						confirmPassword={passwordData.confirmPassword}
						onChangeNew={(v) => setPasswordData(prev => ({ ...prev, newPassword: v }))}
						onChangeConfirm={(v) => setPasswordData(prev => ({ ...prev, confirmPassword: v }))}
						onSubmit={(e) => { e.preventDefault(); handleUpdatePassword(); }}
						saving={saving}
					/>
				)}

				{activeTab === 'guide' && (
					<GuideTab
						webhookUrl={WEBHOOK_URL}
						onCopyWebhook={handleCopyWebhook}
						onNavigateConnection={() => setActiveTab('connection')}
					/>
				)}
			</div>
				</div>
			</div>
		</div>
	)
}
