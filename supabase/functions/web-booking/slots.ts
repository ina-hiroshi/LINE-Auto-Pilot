export function publicSlots(slots: { time: string; available: boolean }[], date: string, now: number) {
  return slots.map(slot => ({ time: slot.time, available: slot.available && Date.parse(date + "T" + slot.time + ":00+09:00") > now }))
}
