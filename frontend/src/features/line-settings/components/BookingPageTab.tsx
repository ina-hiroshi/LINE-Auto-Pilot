import { Globe, Palette, Plus, Edit, Trash2, User, Settings, List, CalendarDays, UserCheck, Upload } from 'lucide-react'
import { useMemo, useState, useRef, useCallback } from 'react'
import type { RefObject, ChangeEvent, DragEvent } from 'react'
import type { BookingSettings, BookingSystemType, Menu, Staff } from '../types'
import { BusinessDaysTab } from './BusinessDaysTab'
import { StaffShiftTab } from './StaffShiftTab'
import { DESIGN_THEMES } from '../../../constants/designThemes'
import PhonePreview from '../../../components/PhonePreview'
import Switch from '../../../components/Switch'
import WebPublishing from '../../../components/WebPublishing'
import type { WebDestination } from '../../../components/webDestinations'
import ProBadge from '../../../components/ProBadge'
import { UnderlineTabs } from '../../../components/UnderlineTabs'
import ProUpgradeButton from '../../../components/ProUpgradeButton'
import { supabase } from '../../../lib/supabase'
import { removeOrphanedStoreAssets } from '../../../lib/storageAssets'
import { resizeImageForUpload } from '../../../lib/resizeImageForUpload'
import { LOGO_LAYOUTS, type LogoLayout } from '../../../lib/bookingLogoLayout'

/** ロゴ配置の選択肢に添える、レイアウトの見取り図 */
function LogoLayoutDiagram({ layout }: { layout: LogoLayout }) {
  const box = 'bg-gray-400/80 rounded-[3px]'
  const line = 'bg-gray-300 rounded-full h-1'
  return (
    <div aria-hidden className="h-12 rounded bg-gray-100 flex items-center justify-center px-2">
      {layout === 'center' && (
        <div className="flex flex-col items-center gap-1.5 w-full">
          <div className={`${box} w-6 h-5`} />
          <div className={`${line} w-8`} />
        </div>
      )}
      {layout === 'inline' && (
        <div className="flex items-center gap-2 w-full">
          <div className={`${box} w-5 h-5 shrink-0`} />
          <div className="flex-1 space-y-1">
            <div className={`${line} w-full`} />
            <div className={`${line} w-2/3`} />
          </div>
        </div>
      )}
      {layout === 'banner' && <div className={`${box} w-full h-7`} />}
    </div>
  )
}

// プリセットカラー
const PRESET_COLORS = [
  { name: 'ブルー', color: '#3B82F6' },
  { name: 'シアン', color: '#00c3dc' },
  { name: 'グリーン', color: '#10B981' },
  { name: 'レッド', color: '#EF4444' },
  { name: 'オレンジ', color: '#F97316' },
  { name: 'パープル', color: '#8B5CF6' },
  { name: 'ピンク', color: '#EC4899' },
  { name: 'ブラック', color: '#1F2937' },
]
export type BookingPageTabId = 'share' | 'basic' | 'items' | 'design' | 'business-days' | 'staff-shift'

interface BookingPageTabProps {
  /** 指定すると親がタブを制御する（画面ツアーがタブを切り替えるため）。省略時は内部の state で動く */
  activeTab?: BookingPageTabId
  onActiveTabChange?: (tab: BookingPageTabId) => void
  storeId: string | null
  bookingSettings: BookingSettings
  /** DBに保存済みのロゴURL。これ以外のファイルは未保存なので、差し替え時に消してよい */
  savedLogoUrl: string
  staffList: Staff[]
  menuList: Menu[]
  previewRefreshKey: number
  iframeRef: RefObject<HTMLIFrameElement | null>
  onBookingSettingsChange: (next: BookingSettings) => void
  onAddStaff: () => void
  onEditStaff: (staff: Staff) => void
  onDeleteStaff: (id: string) => void
  onAddMenu: () => void
  onEditMenu: (menu: Menu) => void
  onDeleteMenu: (id: string) => void
  onRefreshPreview: () => void
  onToast: (message: string, type: 'success' | 'error') => void
  isPro: boolean
}

const BOOKING_SYSTEM_TYPES: { id: BookingSystemType; name: string; desc: string }[] = [
  { id: 'generic', name: '標準 (日時のみ)', desc: 'シンプルな日時選択' },
  { id: 'salon', name: 'サロン・美容室', desc: '担当者・メニュー選択' },
  { id: 'restaurant', name: '飲食店', desc: '人数・コース選択' }
]

/** お客様が予約のときに選ぶ項目 */
const BOOKING_OPTIONS = [
  { key: 'booking_enable_party_size', label: '人数', desc: '来店する人数を選べます' },
  { key: 'booking_enable_staff', label: '担当者', desc: '担当スタッフを指名できます' },
  { key: 'booking_enable_menu', label: 'メニュー・コース', desc: 'メニューやコースを選べます' },
] as const

const SLOT_OPTIONS = [15, 30, 60]

export function BookingPageTab({
  activeTab: controlledTab,
  onActiveTabChange,
  storeId,
  bookingSettings,
  savedLogoUrl,
  staffList,
  menuList,
  previewRefreshKey,
  onBookingSettingsChange,
  onAddStaff,
  onEditStaff,
  onDeleteStaff,
  onAddMenu,
  onEditMenu,
  onDeleteMenu,
  onRefreshPreview,
  onToast,
  iframeRef,
  isPro,
}: BookingPageTabProps) {
  const [internalTab, setInternalTab] = useState<BookingPageTabId>('basic')
  const activeTab = controlledTab ?? internalTab
  const setActiveTab = onActiveTabChange ?? setInternalTab
  const bookingUrl = useMemo(() => `/booking${storeId ? `?store_id=${storeId}` : ''}`, [storeId])
  const [webPage, setWebPage] = useState<WebDestination | null>(null)
  const shownPage = activeTab === 'share' ? webPage : null
  const [uploading, setUploading] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  /**
   * 表示中のロゴが未保存のアップロードなら実ファイルを消す。
   * 保存済みのロゴは、保存されずに離脱した場合にDBのURLが宙に浮くため消さない
   * （「設定を保存」が成功した時点で親が消す）。
   */
  const discardUnsavedLogo = useCallback(
    (nextUrls: string[] = []) =>
      removeOrphanedStoreAssets([bookingSettings.liff_logo_url], [...nextUrls, savedLogoUrl]),
    [bookingSettings.liff_logo_url, savedLogoUrl],
  )

  // ロゴ画像アップロード処理
  const handleLogoUpload = useCallback(async (file: File) => {
    if (!storeId) {
      onToast('店舗情報が取得できませんでした', 'error')
      return
    }

    // ファイルタイプの検証
    const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      onToast('対応形式: JPEG, PNG, GIF, WebP', 'error')
      return
    }

    // ファイルサイズの検証
    if (file.size > 5 * 1024 * 1024) {
      onToast('ファイルサイズは5MB以下にしてください', 'error')
      return
    }

    setUploading(true)
    try {
      // ファイル名を安全に生成
      const result = await resizeImageForUpload(file, 800)
      const fileName = `${storeId}/logo_${Date.now()}.${result.ext}`

      // アップロード実行
      const { data, error } = await supabase.storage
        .from('store-assets')
        .upload(fileName, result.blob, {
          cacheControl: '3600',
          upsert: true,
          contentType: result.contentType
        })

      if (error) {
        console.error('Storage upload error:', error)
        // 詳細なエラーハンドリング
        const errorMsg = error.message || ''
        if (errorMsg.includes('Bucket not found') || errorMsg.includes('bucket') || errorMsg.includes('404')) {
          onToast('ストレージバケット「store-assets」が見つかりません。管理者にお問い合わせください。', 'error')
        } else if (errorMsg.includes('row-level security') || errorMsg.includes('policy')) {
          onToast('アップロード権限がありません。再度ログインしてください。', 'error')
        } else if (errorMsg.includes('Invalid') || errorMsg.includes('Unsupported')) {
          onToast('無効なファイル形式です。JPEG, PNG, GIF, WebPのみ対応しています。', 'error')
        } else if (errorMsg.includes('too large') || errorMsg.includes('size')) {
          onToast('ファイルサイズが大きすぎます（5MB以下）', 'error')
        } else {
          onToast(`アップロードエラー: ${error.message}`, 'error')
        }
        return
      }

      // 公開URLを取得
      const { data: urlData } = supabase.storage
        .from('store-assets')
        .getPublicUrl(data.path)

      if (!urlData?.publicUrl) {
        onToast('画像URLの取得に失敗しました', 'error')
        return
      }

      // キャッシュバスティング用のタイムスタンプを付加
      const publicUrlWithCacheBust = `${urlData.publicUrl}?v=${Date.now()}`

      await discardUnsavedLogo([publicUrlWithCacheBust])

      // 設定を更新
      onBookingSettingsChange({ ...bookingSettings, liff_logo_url: publicUrlWithCacheBust })
      onToast('ロゴ画像をアップロードしました', 'success')
      
      // プレビューの強制更新 - iframeを直接リロード
      if (iframeRef?.current) {
        const currentSrc = iframeRef.current.src
        // URLにタイムスタンプを追加してキャッシュを無効化
        const separator = currentSrc.includes('?') ? '&' : '?'
        iframeRef.current.src = currentSrc.split('&_refresh=')[0].split('?_refresh=')[0] + separator + '_refresh=' + Date.now()
      }
      
      // 親コンポーネントの更新も呼び出し
      if (onRefreshPreview) {
        setTimeout(() => onRefreshPreview(), 100)
      }
    } catch (error) {
      console.error('Upload error:', error)
      const errorMessage = error instanceof Error ? error.message : '不明なエラー'
      onToast(`アップロードに失敗しました: ${errorMessage}`, 'error')
    } finally {
      setUploading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, bookingSettings, onBookingSettingsChange, onToast, onRefreshPreview])

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleLogoUpload(file)
    // inputをリセットして同じファイルを再選択可能にする
    if (e.target) e.target.value = ''
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleLogoUpload(file)
  }

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = () => {
    setIsDragging(false)
  }

  const handleLogoDelete = useCallback(() => {
    if (!bookingSettings.liff_logo_url) return

    void discardUnsavedLogo()
    onBookingSettingsChange({ ...bookingSettings, liff_logo_url: '' })
    onToast('ロゴ画像を削除しました', 'success')
  }, [bookingSettings, discardUnsavedLogo, onBookingSettingsChange, onToast])

  return (
    <div>
      <div data-tour="booking-settings.tabs">
        <UnderlineTabs
          activeId={activeTab}
          onChange={setActiveTab}
          justifyBetween
          items={[
            { id: 'share', label: '公開', icon: Globe },
            { id: 'basic', label: '基本設定', icon: Settings },
            { id: 'items', label: 'メニュー・スタッフ', icon: List },
            { id: 'design', label: 'デザイン', icon: Palette },
            {
              id: 'business-days',
              label: '営業日',
              icon: CalendarDays,
              tourId: 'booking-settings.tab-business-days',
            },
            {
              id: 'staff-shift',
              label: 'スタッフシフト',
              icon: UserCheck,
              tourId: 'booking-settings.tab-staff-shift',
            },
          ]}
        />
      </div>

        <div className="grid grid-cols-1 gap-12 pt-2 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-16">
          {/* 左カラム：設定 */}
          <div className="min-w-0 max-w-3xl space-y-12">
            {activeTab === 'share' && storeId && <WebPublishing storeId={storeId} onPreview={setWebPage} />}

            {/* 基本設定タブ */}
            {activeTab === 'basic' && (
              <>
                {/* 予約システムタイプ (プリセット選択) */}
                <div data-tour="booking-settings.type" className="space-y-4">
                  <h3 className="text-lg font-bold text-gray-900">予約の受け付け方
                  </h3>
                  <p className="-mt-3 text-sm text-gray-600">お店に近いものを選ぶと、下の「お客様が選ぶ項目」が自動で切り替わります。</p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {BOOKING_SYSTEM_TYPES.map((type) => (
                      <label
                        key={type.id}
                        className={`
                          relative cursor-pointer rounded-lg border-2 p-4 transition-all flex flex-col gap-2
                          ${bookingSettings.booking_system_type === type.id
                            ? 'border-primary-500 ring-2 ring-primary-100 bg-primary-50'
                            : 'border-gray-200 hover:border-gray-300 bg-gray-50'}
                        `}
                      >
                        <input
                          type="radio"
                          name="booking_system_type"
                          value={type.id}
                          checked={bookingSettings.booking_system_type === type.id}
                          onChange={(e) => {
                            const newType = e.target.value as BookingSystemType
                            // プリセットに応じてトグルを自動設定
                            let newSettings = { ...bookingSettings, booking_system_type: newType }
                            if (newType === 'generic') {
                              newSettings = { ...newSettings, booking_enable_party_size: false, booking_enable_staff: false, booking_enable_menu: false }
                            } else if (newType === 'salon') {
                              newSettings = { ...newSettings, booking_enable_party_size: false, booking_enable_staff: true, booking_enable_menu: true }
                            } else if (newType === 'restaurant') {
                              newSettings = { ...newSettings, booking_enable_party_size: true, booking_enable_staff: false, booking_enable_menu: true }
                            }
                            onBookingSettingsChange(newSettings)
                          }}
                          className="sr-only"
                        />
                        <div className="font-bold text-sm">{type.name}</div>
                        <div className="text-xs text-gray-500">{type.desc}</div>
                        {bookingSettings.booking_system_type === type.id && (
                          <div className="absolute top-2 right-2 w-4 h-4 bg-primary-500 rounded-full flex items-center justify-center">
                            <div className="w-2 h-2 bg-white rounded-full" />
                          </div>
                        )}
                      </label>
                    ))}
                  </div>
                </div>

                {/* 機能カスタマイズ（トグルスイッチ） */}
                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-gray-900">お客様が選ぶ項目
                  </h3>
                  <p className="-mt-3 text-sm text-gray-600">必要な項目だけを入れます。</p>
                  
                  <div className="divide-y divide-gray-200 border-y border-gray-200">
                    {BOOKING_OPTIONS.map((option) => (
                      <div key={option.key} className="flex items-center justify-between gap-4 py-3">
                        <div>
                          <p className="text-sm font-bold text-gray-900">{option.label}</p>
                          <p className="text-sm text-gray-600">{option.desc}</p>
                        </div>
                        <Switch label={`${option.label}を選べるようにする`} checked={!!bookingSettings[option.key]} onChange={() => onBookingSettingsChange({ ...bookingSettings, [option.key]: !bookingSettings[option.key] })} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* 枠設定（枠の間隔/同時枠） */}
                <div className="space-y-4">
                  <h3 className="text-lg font-bold text-gray-900">予約枠
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block mb-1.5 text-sm font-medium text-gray-700">枠の間隔</label>
                      <select
                        className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm"
                        value={bookingSettings.slot_interval_minutes}
                        onChange={(e) => onBookingSettingsChange({ ...bookingSettings, slot_interval_minutes: parseInt(e.target.value, 10) || 15 })}
                      >
                        {SLOT_OPTIONS.map((m) => (
                          <option key={m} value={m}>{m}分</option>
                        ))}
                        <option value={120}>120分</option>
                      </select>
                    </div>

                    <div>
                      <label className="block mb-1.5 text-sm font-medium text-gray-700">同じ時間に受ける件数</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm"
                          value={bookingSettings.capacity_per_slot}
                          onChange={(e) => onBookingSettingsChange({ ...bookingSettings, capacity_per_slot: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                        />
                      </div>
                      <p className="text-xs text-gray-500 mt-1">メニューごとの定員があれば、そちらを優先します。</p>
                    </div>

                    <div>
                      <label className="block mb-1.5 text-sm font-medium text-gray-700">予約受付期間</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={365}
                          className="h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm"
                          value={bookingSettings.max_booking_days || 60}
                          onChange={(e) => onBookingSettingsChange({ ...bookingSettings, max_booking_days: Math.max(1, parseInt(e.target.value, 10) || 60) })}
                        />
                        <span className="shrink-0 text-sm text-gray-600">日先まで</span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* メニュー・スタッフタブ */}
            {activeTab === 'items' && (
              <>
                {/* スタッフ管理 */}
                <div data-tour="booking-settings.menus" className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-gray-900">スタッフ
                    </h3>
                    <button
                      type="button"
                      onClick={onAddStaff}
                      aria-label="スタッフを追加"
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-primary-800 transition-colors hover:bg-primary-50"
                    >
                      <Plus size={16} aria-hidden /> 追加
                    </button>
                  </div>
                  
                  {staffList.length === 0 ? (
                    <div className="border-y border-gray-200 py-5 text-sm text-gray-600">
                      まだ登録がありません。担当者を指名できるようにするときに追加します。
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-200 border-y border-gray-200">
                      {staffList.map((staff) => (
                        <div key={staff.id} className="flex items-center justify-between gap-4 py-3">
                          <div className="flex items-center gap-3">
                            {staff.image_url ? (
                              <img src={staff.image_url} alt={staff.name} className="w-10 h-10 rounded-full object-cover" />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center">
                                <User size={20} className="text-gray-400" />
                              </div>
                            )}
                            <div>
                              <div className="font-medium text-sm">{staff.name}</div>
                              {staff.role && <div className="text-xs text-gray-500">{staff.role}</div>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onEditStaff(staff)}
                              aria-label={`${staff.name}を編集`}
                              className="flex h-11 w-11 cursor-pointer items-center justify-center text-gray-500 transition-colors hover:text-primary-600 hover:bg-primary-50 rounded"
                            >
                              <Edit size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteStaff(staff.id)}
                              aria-label={`${staff.name}を削除`}
                              className="flex h-11 w-11 cursor-pointer items-center justify-center text-gray-500 transition-colors hover:text-red-600 hover:bg-red-50 rounded"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* メニュー管理 */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-gray-900">メニュー
                    </h3>
                    <button
                      type="button"
                      onClick={onAddMenu}
                      aria-label="メニューを追加"
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-primary-800 transition-colors hover:bg-primary-50"
                    >
                      <Plus size={16} aria-hidden /> 追加
                    </button>
                  </div>

                  {menuList.length === 0 ? (
                    <div className="border-y border-gray-200 py-5 text-sm text-gray-600">
                      まだ登録がありません。追加すると、お客様が予約のときに選べます。
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-200 border-y border-gray-200">
                      {menuList.map((menu) => (
                        <div key={menu.id} className="flex items-center justify-between gap-4 py-3">
                          <div>
                            <div className="font-medium text-sm">{menu.name}</div>
                            <div className="text-xs text-gray-500 flex items-center gap-2 mt-1">
                              <span>{menu.duration_minutes}分</span>
                              <span>¥{menu.price?.toLocaleString()}</span>
                              {menu.capacity_per_slot && (
                                <span className="text-gray-600">
                                  定員 {menu.capacity_per_slot}名
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onEditMenu(menu)}
                              aria-label={`${menu.name}を編集`}
                              className="flex h-11 w-11 cursor-pointer items-center justify-center text-gray-500 transition-colors hover:text-primary-600 hover:bg-primary-50 rounded"
                            >
                              <Edit size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMenu(menu.id)}
                              aria-label={`${menu.name}を削除`}
                              className="flex h-11 w-11 cursor-pointer items-center justify-center text-gray-500 transition-colors hover:text-red-600 hover:bg-red-50 rounded"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* デザインタブ */}
            {activeTab === 'design' && (
              <>
                {/* Freeプラン制限表示（テーマ選択上部） */}
                {!isPro && (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div>
                        <p className="text-sm font-bold text-gray-900">デザインの変更はProプランで使えます</p>
                        <p className="mt-1 text-sm text-gray-600">いまのプランでは「シンプル」のテーマを使えます。</p>
                      </div>
                    </div>
                    <ProUpgradeButton variant="small-button" label="アップグレード" />
                  </div>
                )}

                {/* LIFFデザイン設定 */}
                <div className="space-y-12">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">デザインテーマ
                    </h3>
                    <p className="mb-4 text-sm text-gray-600">予約ページ全体の雰囲気を選びます。</p>
                    <div className="grid grid-cols-2 gap-3">
                      {DESIGN_THEMES.map((t) => {
                        const isLocked = !isPro && t.id !== 'simple'
                        return (
                          <div key={t.id} className="relative">
                            <label
                              className={`
                                relative rounded-lg border-2 p-4 transition-all flex flex-col items-center justify-center gap-2 h-28 w-full
                                ${bookingSettings.liff_template_id === t.id 
                                  ? 'border-primary-500 ring-2 ring-primary-100' 
                                  : 'border-gray-200'}
                                ${isLocked ? 'opacity-60 cursor-not-allowed bg-gray-50' : 'cursor-pointer hover:border-gray-300'}
                                ${!isLocked ? t.color : ''}
                              `}
                            >
                              <input
                                type="radio"
                                name="liff_template"
                                value={t.id}
                                checked={bookingSettings.liff_template_id === t.id}
                                onChange={(e) => onBookingSettingsChange({ ...bookingSettings, liff_template_id: e.target.value })}
                                className="sr-only"
                                disabled={isLocked}
                              />
                              <div className="text-center text-sm font-medium">{t.name}</div>
                              {t.description && (
                                <div className="text-center text-[10px] opacity-70 px-2">{t.description}</div>
                              )}
                              {bookingSettings.liff_template_id === t.id && (
                                <div className="absolute top-2 right-2 w-4 h-4 bg-primary-500 rounded-full flex items-center justify-center">
                                  <div className="w-2 h-2 bg-white rounded-full" />
                                </div>
                              )}
                              {isLocked && (
                                <div className="absolute top-2 right-2">
                                  <ProBadge />
                                </div>
                              )}
                            </label>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  <div>
                    <div className={`space-y-12 ${!isPro ? 'opacity-50 pointer-events-none select-none' : ''}`}>
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <label className="block text-lg font-bold text-gray-900">テーマカラー</label>
                        </div>
                        
                        {/* プリセットカラー */}
                        <div className="mb-4">
                          <p className="text-xs text-gray-500 mb-2">プリセットから選択</p>
                          <div className="flex flex-wrap gap-2">
                            {PRESET_COLORS.map((preset) => (
                              <button
                                key={preset.color}
                                type="button"
                                onClick={() => onBookingSettingsChange({ ...bookingSettings, liff_theme_color: preset.color })}
                                className={`w-8 h-8 rounded-full border-2 transition-all hover:scale-110 ${
                                  bookingSettings.liff_theme_color === preset.color 
                                    ? 'border-gray-800 ring-2 ring-offset-2 ring-gray-400' 
                                    : 'border-gray-200'
                                }`}
                                style={{ backgroundColor: preset.color }}
                                title={preset.name}
                              />
                            ))}
                          </div>
                        </div>

                        {/* カスタムカラー */}
                        <div>
                          <p className="text-xs text-gray-500 mb-2">カスタムカラー</p>
                          <div className="flex items-center gap-3">
                            <input
                              type="color"
                              value={bookingSettings.liff_theme_color}
                              onChange={(e) => onBookingSettingsChange({ ...bookingSettings, liff_theme_color: e.target.value })}
                              className="w-12 h-12 rounded-lg border-2 border-gray-200 p-1 cursor-pointer hover:border-gray-300 transition-colors"
                            />
                            <input
                              type="text"
                              value={bookingSettings.liff_theme_color}
                              onChange={(e) => onBookingSettingsChange({ ...bookingSettings, liff_theme_color: e.target.value })}
                              className="h-11 w-32 rounded-lg border border-gray-300 bg-white px-3 font-mono text-sm"
                              placeholder="#00c3dc"
                            />
                            <div 
                              className="w-12 h-12 rounded-lg border-2 border-gray-200"
                              style={{ backgroundColor: bookingSettings.liff_theme_color }}
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <label className="block text-lg font-bold text-gray-900">
                            ロゴ画像
                          </label>
                        </div>
                        
                        {/* ドラッグ&ドロップエリア */}
                        <div
                          onDrop={handleDrop}
                          onDragOver={handleDragOver}
                          onDragLeave={handleDragLeave}
                          className={`border-2 border-dashed rounded-lg p-6 text-center transition-all ${
                            isDragging 
                              ? 'border-primary-500 bg-primary-50' 
                              : 'border-gray-300 hover:border-gray-400 hover:bg-gray-50'
                          }`}
                        >
                          {bookingSettings.liff_logo_url ? (
                            <div className="space-y-3">
                              <img 
                                key={bookingSettings.liff_logo_url}
                                src={bookingSettings.liff_logo_url.includes('?') 
                                  ? bookingSettings.liff_logo_url 
                                  : `${bookingSettings.liff_logo_url}?t=${Date.now()}`}
                                alt="ロゴプレビュー" 
                                className="max-h-20 mx-auto rounded"
                                onError={(e) => {
                                  console.error('Logo image failed to load:', bookingSettings.liff_logo_url);
                                  (e.target as HTMLImageElement).style.display = 'none';
                                }}
                              />
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => fileInputRef.current?.click()}
                                  className="text-xs text-primary-600 hover:text-primary-700 underline"
                                  disabled={uploading}
                                >
                                  変更する
                                </button>
                                <span className="text-gray-300">|</span>
                                <button
                                  type="button"
                                  onClick={handleLogoDelete}
                                  className="text-xs text-red-600 hover:text-red-700 underline"
                                >
                                  削除
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <Upload size={32} className="mx-auto text-gray-400" />
                              <p className="text-sm text-gray-600">
                                画像をドラッグ&ドロップ<br />
                                <span className="text-xs text-gray-400">または</span>
                              </p>
                              <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                                disabled={uploading}
                              >
                                {uploading ? '処理中...' : 'ファイルを選択'}
                              </button>
                              <p className="text-xs text-gray-400">PNG, JPG, GIF (最大5MB)</p>
                            </div>
                          )}
                        </div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                        <p className="text-xs text-gray-500 mt-2">ヘッダーに表示されるロゴ画像をアップロードしてください。正方形のアイコンでも横長のロゴでも、切り抜かずにそのまま表示します。</p>

                        {/* ロゴの配置。選ぶとすぐ右のプレビューに反映される */}
                        <div className={`mt-4 ${bookingSettings.liff_logo_url ? '' : 'opacity-50'}`}>
                          <p className="text-xs font-semibold text-gray-600 mb-2">ロゴの配置</p>
                          <div role="radiogroup" aria-label="ロゴの配置" className="grid grid-cols-3 gap-2">
                            {LOGO_LAYOUTS.map((l) => {
                              const selected = bookingSettings.liff_logo_layout === l.id
                              return (
                                <button
                                  key={l.id}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  disabled={!bookingSettings.liff_logo_url}
                                  onClick={() => onBookingSettingsChange({ ...bookingSettings, liff_logo_layout: l.id })}
                                  className={`rounded-lg border-2 p-2 text-center transition-all disabled:cursor-not-allowed ${
                                    selected ? 'border-primary-500 bg-primary-50' : 'border-gray-200 bg-white hover:border-gray-300'
                                  }`}
                                >
                                  <LogoLayoutDiagram layout={l.id} />
                                  <span className={`mt-1.5 block text-xs font-medium ${selected ? 'text-primary-700' : 'text-gray-600'}`}>{l.label}</span>
                                </button>
                              )
                            })}
                          </div>
                          <p className="text-xs text-gray-500 mt-2">
                            {bookingSettings.liff_logo_url
                              ? LOGO_LAYOUTS.find((l) => l.id === bookingSettings.liff_logo_layout)?.hint
                              : 'ロゴをアップロードすると配置を選べます'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 営業日タブ */}
            {activeTab === 'business-days' && (
              <BusinessDaysTab storeId={storeId} onToast={onToast} onDataChange={onRefreshPreview} />
            )}

            {/* スタッフシフトタブ */}
            {activeTab === 'staff-shift' && (
              <StaffShiftTab storeId={storeId} staffList={staffList} onToast={onToast} onDataChange={onRefreshPreview} />
            )}

          </div>

          {/* 右カラム：プレビュー */}
          <div data-tour="booking-settings.preview" className="h-fit xl:sticky xl:top-0">
            <PhonePreview
              src={shownPage?.path ?? bookingUrl}
              caption={shownPage?.label ?? '予約フォーム'}
              refreshKey={previewRefreshKey}
              iframeRef={iframeRef}
              onRefresh={onRefreshPreview}
            />
          </div>
        </div>
    </div>
  )
}
