export type Contact = { email: string; name: string; consent: boolean }
export const emptyContact: Contact = { email: '', name: '', consent: false }

export function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}
