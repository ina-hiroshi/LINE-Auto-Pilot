import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { PageProps } from './WebStore'
import { type MailState, request, useGuest } from './WebStoreAuth'
import { type Contact, emptyContact, isEmail } from '../lib/webContact'
import { ContactFields, MailAddress } from './WebStoreGuest'
import { useSlots } from './WebStoreAvailability'
import { SlotPicker } from './WebStoreSlots'
import { formatJstDateLabel, getJstTodayString } from '../lib/jstDate'

type Reservation = { id: string; start_time: string; menu_id: string | null; staff_id: string | null }
type Profile = { email: string; mail_state: MailState }

export default function WebStoreBooking({ store, menus, staff }: PageProps) {
  const [params] = useSearchParams()
  const { token, signIn, signOut, syncToken } = useGuest(store.id)
  const maxDays = store.max_booking_days ?? 60
  const day = params.get('day') ?? ''
  const offset = Math.floor((Date.parse(day) - Date.parse(getJstTodayString())) / 86400000)
  const validDate = offset >= 0 && offset <= maxDays && /^\d{4}-\d{2}-\d{2}$/.test(day)
  const [week, setWeek] = useState(validDate ? Math.floor(offset / 7) : 0)
  const [menuId, setMenu] = useState(menus.find((m) => m.id === params.get('menu'))?.id ?? menus[0]?.id ?? '')
  const [staffId, setStaff] = useState('')
  const [value, setValue] = useState(validDate ? day + 'T' + params.get('time') : '')
  const [editing, setEditing] = useState('')
  const [contact, setContact] = useState<Contact>(emptyContact)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [revision, setRevision] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const clearGuest = useCallback(() => {
    setReservations([])
    setProfile(null)
    setContact(emptyContact)
  }, [])
  const { dates, slots, loading, error: slotError } = useSlots({
    storeId: store.id,
    menuId,
    staffId,
    week,
    maxDays,
    reservationId: editing,
    token,
    revision,
  })
  const [date, time] = value.split('T')
  const available = !loading && slots[date]?.some((slot) => slot.time === time && slot.available)
  const menu = menus.find((m) => m.id === menuId)
  useEffect(() => {
    if (!token) return
    let active = true
    request<{ reservations: Reservation[]; email: string; name: string | null; mail_state: MailState }>(store.id, 'list', {
      token,
    })
      .then((result) => {
        if (!active) return
        setReservations(result.reservations)
        setProfile({ email: result.email, mail_state: result.mail_state })
        setContact((previous) => ({ ...previous, name: previous.name || result.name || '' }))
      })
      .catch((error) => {
        if (!active) return
        setError(error.message)
        if (syncToken()) clearGuest()
      })
    return () => {
      active = false
    }
  }, [token, store.id, revision, syncToken, clearGuest])

  function reset() {
    setEditing('')
    setValue('')
    setConfirming(false)
    setError('')
    setNotice('')
  }

  async function submit(cancelId?: string) {
    const ready = !!token || (isEmail(contact.email) && contact.consent)
    if (busy || (cancelId ? !token : !available || !ready)) return
    if (cancelId && !window.confirm('この予約を取り消しますか？')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await request<{ success: boolean; email_sent?: boolean; token?: string; email?: string }>(
        store.id,
        cancelId ? 'cancel' : editing ? 'update' : 'create',
        cancelId ? { token, reservation_id: cancelId } : {
          ...(token ? { token } : { email: contact.email, consent: contact.consent }),
          date,
          time,
          menu_id: menuId || null,
          staff_id: staffId || null,
          ...(editing ? { reservation_id: editing } : { real_name: contact.name.trim() }),
        },
      )
      if (!result.success) throw new Error('予約内容を確認できませんでした。')
      if (result.token) signIn(result.token)
      reset()
      const message = cancelId ? '予約を取り消しました。' : editing ? '予約を変更しました。' : '予約を受け付けました。'
      setNotice(
        message +
          (cancelId
            ? ''
            : result.email_sent
              ? '確認メールを送りました。届かないときは、返信先を直してください。'
              : '確認メールを送信できませんでした。'),
      )
      setRevision((previous) => previous + 1)
    } catch (error) {
      setError(error instanceof Error ? error.message : '処理できませんでした。')
      setConfirming(false)
      if (token && syncToken()) {
        clearGuest()
        setEditing('')
      }
    } finally {
      setBusy(false)
    }
  }

  function startEdit(reservation: Reservation) {
    reset()
    setEditing(reservation.id)
    setMenu(reservation.menu_id ?? '')
    setStaff(reservation.staff_id ?? '')
    setWeek(0)
  }

  const staffName = staff.find((item) => item.id === staffId)?.name
  const canConfirm = available && (editing || (contact.name.trim() && (token || (isEmail(contact.email) && contact.consent))))
  const showMenu = menus.length > 0
  const showStaff = staff.length > 0
  return (
    <>
      <h1>{editing ? '予約の変更' : 'ご予約'}</h1>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="booking-layout">
        {!confirming && (
          <div className="booking-options">
            {showMenu && (
              <label>
                メニュー<select
                  disabled={busy}
                  value={menuId}
                  onChange={(event) => {
                    setMenu(event.target.value)
                    setValue('')
                  }}
                >
                  {menus.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            {showStaff && (
              <label>
                担当者<select
                  disabled={busy || !!editing}
                  value={staffId}
                  onChange={(event) => {
                    setStaff(event.target.value)
                    setValue('')
                  }}
                >
                  <option value="">指名なし</option>
                  {staff.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            <h2>日時を選ぶ</h2>
            <div className="switches">
              <button
                disabled={week <= 0 || busy}
                onClick={() => {
                  setWeek(week - 1)
                  setValue('')
                }}
              >
                前の週
              </button>
              <button
                disabled={week >= Math.floor(maxDays / 7) || busy}
                onClick={() => {
                  setWeek(week + 1)
                  setValue('')
                }}
              >
                次の週
              </button>
            </div>
            {slotError && <p role="alert">{slotError}</p>}
            {loading ? <p role="status">読み込み中</p> : (
              <>
                <p>◯ 予約可 × 予約不可 － 受付なし</p>
                <SlotPicker key={week} dates={dates} slots={slots} value={value} onChange={setValue} />
                {!Object.values(slots).some((items) => items.some((slot) => slot.available)) && (
                  <p>この週に予約できる時間はありません。</p>
                )}
              </>
            )}
          </div>
        )}
        <section className="summary">
          <h2>{confirming ? '予約内容の確認' : '予約内容'}</h2>
          {menu && (
            <p>
              {menu.name} {menu.duration_minutes != null && `${menu.duration_minutes}分`}{' '}
              {menu.price != null && `${menu.price.toLocaleString()}円`}
            </p>
          )}
          {showStaff && <p>{staffName ?? '指名なし'}</p>}
          <p>{available ? formatJstDateLabel(date) + ' ' + time : '日時を選んでください。'}</p>
          {confirming
            ? (
              <>
                {!editing && (
                  <>
                    <p>お名前 {contact.name}</p>
                    <p className="destination">
                      返信先<strong>{profile?.email ?? contact.email}</strong>
                    </p>
                  </>
                )}
                <button className="primary" disabled={busy || !available} onClick={() => void submit()}>
                  {busy ? '処理中' : editing ? '変更を確定する' : '予約を確定する'}
                </button>
                <button disabled={busy} onClick={() => setConfirming(false)}>選び直す</button>
              </>
            )
            : (
              <>
                {!editing && (token
                  ? (
                    <label>
                      お名前<input
                        value={contact.name}
                        maxLength={80}
                        autoComplete="name"
                        onChange={(event) => setContact({ ...contact, name: event.target.value })}
                      />
                    </label>
                  )
                  : <ContactFields value={contact} onChange={setContact} optionalName={false} />)}
                <button className="primary" disabled={!canConfirm || busy} onClick={() => setConfirming(true)}>
                  予約内容を確認する
                </button>
                {editing && <button disabled={busy} onClick={reset}>変更をやめる</button>}
              </>
            )}
        </section>
      </div>
      {token && !confirming && (
        <section>
          <h2>これからの予約</h2>
          {profile && (
            <MailAddress
              storeId={store.id}
              token={token}
              email={profile.email}
              mailState={profile.mail_state}
              onFixed={(value, email, sent) => {
                signIn(value)
                setProfile({ email, mail_state: sent ? 'sent' : 'failed' })
              }}
            />
          )}
          {reservations.length === 0 && <p>これからの予約はありません。</p>}
          {reservations.map((reservation) => (
            <div key={reservation.id}>
              <p>
                {new Date(reservation.start_time).toLocaleString('ja-JP', {
                  timeZone: 'Asia/Tokyo',
                  dateStyle: 'long',
                  timeStyle: 'short',
                })} {menus.find((m) => m.id === reservation.menu_id)?.name}
              </p>
              <button disabled={busy} onClick={() => startEdit(reservation)}>変更する</button>
              <button disabled={busy} onClick={() => void submit(reservation.id)}>取り消す</button>
            </div>
          ))}
          <button
            disabled={busy}
            onClick={() => {
              signOut()
              clearGuest()
              reset()
            }}
          >
            この端末から予約の情報を消す
          </button>
        </section>
      )}
    </>
  )
}
