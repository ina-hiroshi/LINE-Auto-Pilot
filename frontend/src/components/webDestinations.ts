export type WebDestinationId = 'home' | 'book' | 'chat'
export type WebDestination = { id: WebDestinationId; label: string; hint: string; path: string }

/** お客様に渡せるページ。チャットは、AIが答えられるプランの店だけに出す。 */
export function webDestinations(storeId: string, chat: boolean): WebDestination[] {
  const base = `/s/${encodeURIComponent(storeId)}`
  const list: WebDestination[] = [
    {
      id: 'home',
      label: '店舗ページ',
      path: base,
      hint: chat
        ? 'メニューと営業時間を見て、予約にもチャットにも進めます。迷ったら、このリンクを渡してください。'
        : 'メニューと営業時間を見て、予約に進めます。迷ったら、このリンクを渡してください。',
    },
    {
      id: 'book',
      label: '予約',
      path: `${base}/book`,
      hint: '開くとすぐに予約を始められます。ホームページの予約ボタンに向いています。',
    },
    {
      id: 'chat',
      label: 'チャット',
      path: `${base}/chat`,
      hint: 'お客様の質問に、AIがその場で答えます。',
    },
  ]
  return chat ? list : list.filter((item) => item.id !== 'chat')
}

/** 長い店舗IDを縮めて、行き先が分かる形で見せる。 */
export function shortUrl(origin: string, path: string): string {
  return origin.replace(/^https?:\/\//, '') + path.replace(/^(\/s\/[^/]{8})[^/]+/, '$1…')
}
