import { useState } from 'react'
import { formatJstDateLabel } from '../lib/jstDate'
import type { Slot } from './WebStoreAvailability'

export function SlotPicker({ dates, slots, value, onChange }: {
  dates: string[]; slots: Record<string, Slot[]>; value: string; onChange: (value: string) => void
}) {
  const [table, setTable] = useState(true)
  const [day, setDay] = useState('')
  const selectedDay = value.slice(0, 10) || (dates.includes(day) ? day : dates[0])
  const times = [...new Set(Object.values(slots).flat().map(slot => slot.time))].sort()
  return <div>
    <div className="switches">
      <button aria-pressed={table} onClick={() => setTable(true)}>予約表</button>
      <button aria-pressed={!table} onClick={() => setTable(false)}>日付から選ぶ</button>
    </div>
    {table ? <div className="schedule" tabIndex={0} role="region" aria-label="予約表">
      <table>
        <thead><tr><th>時間</th>{dates.map(date => <th key={date}>{formatJstDateLabel(date).replace(/^\d+年/, '')}</th>)}</tr></thead>
        <tbody>{times.map(time => <tr key={time}>
          <th scope="row">{time}</th>
          {dates.map(date => {
            const slot = slots[date]?.find(s => s.time === time)
            const key = date + 'T' + time
            return <td key={date}>{slot ? <button aria-pressed={value === key}
              aria-label={formatJstDateLabel(date) + ' ' + time + (slot.available ? ' 可' : ' 不可')}
              disabled={!slot.available} onClick={() => onChange(key)}>
              {!slot.available ? '×' : value === key ? '✓' : '◯'}
            </button> : '－'}</td>
          })}
        </tr>)}</tbody>
      </table>
    </div> : <>
      <div className="dates">{dates.map(date => <button key={date} aria-pressed={selectedDay === date}
        onClick={() => { setDay(date); onChange('') }}>{formatJstDateLabel(date).replace(/^\d+年/, '')}</button>)}</div>
      <div className="times">{slots[selectedDay]?.map(slot => <button key={slot.time}
        onClick={() => onChange(selectedDay + 'T' + slot.time)} aria-pressed={value === selectedDay + 'T' + slot.time}
        disabled={!slot.available}>{slot.time}</button>)}</div>
      {!slots[selectedDay]?.length && <p>この日に予約できる時間はありません。</p>}
    </>}
  </div>
}

