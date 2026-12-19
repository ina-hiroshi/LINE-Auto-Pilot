// sandbox 内では通常の Storage は使えない。画面を閉じた時点で各値を破棄する。
for (const name of ['localStorage', 'sessionStorage']) {
  const values = new Map<string, string>()
  Object.defineProperty(window, name, { value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, String(value)),
    removeItem: (key: string) => values.delete(key),
    clear: () => values.clear(),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() { return values.size },
  } })
}

window.fetch = async () => {
  throw new Error('体験版では外部サービスに接続できません。')
}
// MemoryRouter 内の遷移は React が処理する。通常のリンクでは画面から出さない。
document.addEventListener('click', event => {
  if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
})
