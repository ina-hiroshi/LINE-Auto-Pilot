const domains = [
  'gmail.com',
  'yahoo.co.jp',
  'icloud.com',
  'docomo.ne.jp',
  'ezweb.ne.jp',
  'au.com',
  'softbank.ne.jp',
  'i.softbank.jp',
  'outlook.jp',
  'outlook.com',
  'hotmail.com',
  'hotmail.co.jp',
  'ymail.ne.jp',
  'me.com',
]

/** 1文字の過不足・違い、または隣り合う2文字の入れ替わりだけなら true */
export function isNearMiss(input: string, domain: string): boolean {
  if (input === domain || input === '') return false
  const lenDiff = Math.abs(input.length - domain.length)
  if (lenDiff >= 2) return false
  let start = 0
  while (start < input.length && start < domain.length && input[start] === domain[start]) {
    start++
  }
  if (input.slice(start + 1) === domain.slice(start + 1)) return true
  if (input.slice(start + 1) === domain.slice(start)) return true
  if (input.slice(start) === domain.slice(start + 1)) return true
  if (
    input[start] === domain[start + 1] && input[start + 1] === domain[start] && input.slice(start + 2) === domain.slice(start + 2)
  ) return true
  return false
}

/** よくあるドメインの打ち間違いなら、直したアドレスを返す */
export function suggestEmail(email: string): string | null {
  const at = email.lastIndexOf('@')
  if (at < 1) return null
  const domain = email.slice(at + 1).toLowerCase()
  if (domains.includes(domain)) return null
  const candidate = domains.find((d) => isNearMiss(domain, d))
  return candidate ? email.slice(0, at + 1) + candidate : null
}
