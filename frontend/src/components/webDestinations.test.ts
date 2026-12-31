import { expect, it } from 'vitest'
import { shortUrl, webDestinations } from './webDestinations'

const ID = '22222222-2222-4222-8222-222222222222'
it('チャットは使える店だけに出す', () => {
  expect(webDestinations('a b', true).map((d) => [d.id, d.label, d.path])).toEqual([
    ['home', '店舗ページ', '/s/a%20b'], ['book', '予約', '/s/a%20b/book'], ['chat', 'チャット', '/s/a%20b/chat'],
  ])
  const free = webDestinations(ID, false)
  expect(free.map((d) => d.id)).toEqual(['home', 'book'])
  expect(free[0].hint).not.toContain('チャット')
  expect(webDestinations(ID, true)[0].hint).toContain('チャット')
})
it('店舗IDだけを縮める', () => {
  expect(shortUrl('https://itoguchi.example', `/s/${ID}/book`)).toBe('itoguchi.example/s/22222222…/book')
  expect(shortUrl('http://localhost:5199', `/s/${ID}`)).toBe('localhost:5199/s/22222222…')
  expect(shortUrl('https://itoguchi.example', '/s/abc')).toBe('itoguchi.example/s/abc')
})
