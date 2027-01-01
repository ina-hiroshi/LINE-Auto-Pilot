import { describe, expect, it } from 'vitest'
import { isNearMiss, suggestEmail } from './emailTypo'

describe('メールアドレスの打ち間違い', () => {
  it('1文字の違いと、隣の文字の入れ替わりを見つける', () => {
    for (const bad of ['gmial.com', 'gmai.com', 'gmaill.com', 'gmail.con', 'gnail.com', 'gmail.co']) {
      expect(isNearMiss(bad, 'gmail.com')).toBe(true)
    }
    for (const other of ['gmail.com', 'example.com', 'gmal.con', '']) expect(isNearMiss(other, 'gmail.com')).toBe(false)
  })
  it('直したアドレスを返す', () => {
    expect(suggestEmail('Taro@gmial.com')).toBe('Taro@gmail.com')
    expect(suggestEmail('taro@yahoo.co.j')).toBe('taro@yahoo.co.jp')
    expect(suggestEmail('taro@docmo.ne.jp')).toBe('taro@docomo.ne.jp')
  })
  it('正しいアドレス、別の会社のアドレス、入力の途中では何も言わない', () => {
    for (
      const ok of [
        'taro@gmail.com',
        'taro@GMAIL.com',
        'taro@hotmail.com',
        'taro@hotmail.co.jp',
        'taro@outlook.jp',
        'taro@example.co.jp',
        'taro',
        'taro@',
        '',
      ]
    ) expect(suggestEmail(ok)).toBeNull()
  })
})
