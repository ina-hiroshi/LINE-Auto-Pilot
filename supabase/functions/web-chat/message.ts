export function chatMessage(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }

  const trimmed = value.trim()

  if (trimmed === '') {
    return null
  }

  // コードポイント数で長さを判定するために [...trimmed] で分割
  if ([...trimmed].length > 500) {
    return null
  }

  // NUL文字（\0）を含むかチェック
  if (trimmed.includes('\0')) {
    return null
  }

  return trimmed
}
