import { expect, it } from 'vitest'
import { AI_LIMIT_NOTE, PLANS } from './siteData'

it('決めた料金と中身を出し、AIの回数や「使い放題」は書かない', () => {
  expect([PLANS.free.price, PLANS.web.price, PLANS.pro.price]).toEqual(['¥0', '¥980', '¥2,980'])
  expect(PLANS.free.items).toContain('Web予約ページ')
  expect(PLANS.web.items).toEqual(['Freeの機能すべて', 'WebチャットのAI自動回答', 'Googleカレンダー連携'])
  expect(PLANS.pro.items).toContain('LINEのAI自動返信')
  expect(AI_LIMIT_NOTE).toBe('短い時間に利用が集中したときは、AIの回答を一時的に止めることがあります。時間がたつと自動で再開します。')
  const all = JSON.stringify([PLANS.web, PLANS.pro, AI_LIMIT_NOTE])
  expect(all).not.toMatch(/使い放題|AI[^"]*無制限|\d+回/)
})
