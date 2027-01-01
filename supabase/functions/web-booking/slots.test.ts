import { publicSlots } from './slots.ts'
Deno.test('過去の時刻と予約不可の枠は選べない', () => {
  const slots = [{time:'10:00',available:true},{time:'11:00',available:false},{time:'12:00',available:true}]
  const actual = publicSlots(slots, '2026-12-30', Date.parse('2026-12-30T10:00:00+09:00'))
  if (actual.map(s => s.available).join() !== 'false,false,true') throw Error('past')
  if (!slots[0].available || actual[2].time !== '12:00') throw Error('original')
})
