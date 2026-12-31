import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'

const price = vi.hoisted(() => ({ web: 'price_web' as string | undefined }))
vi.mock('../../../constants/stripe', () => ({
  get WEB_PRICE_ID() {
    return price.web
  },
}))
import { PlanCards } from './PlanCards'
import { planChangeMessage } from './planChangeMessage'

function setup(currentPlan: string, hasUsedTrial = false) {
  const onSelect = vi.fn(), onDowngrade = vi.fn()
  render(<PlanCards currentPlan={currentPlan} hasUsedTrial={hasUsedTrial} processing={false} onSelect={onSelect} onDowngrade={onDowngrade} />)
  const card = (name: string) => within(screen.getByRole('region', { name }))
  return { onSelect, onDowngrade, card }
}

it('3つのプランの料金と中身を出し、無料の人は Web と Pro を選べる', () => {
  const { card, onSelect } = setup('free')
  expect(card('Free').getByText('¥0')).toBeInTheDocument()
  expect(card('Web').getByText('¥980')).toBeInTheDocument()
  expect(card('Pro').getByText('¥2,980')).toBeInTheDocument()
  expect(card('Web').getByText('WebチャットのAI自動回答')).toBeInTheDocument()
  expect(card('Free').getByText('現在のプラン')).toBeInTheDocument()
  expect(card('Web').getByText('公開の日から30日間無料')).toBeInTheDocument()
  expect(card('Pro').getByText('連携の日から30日間無料')).toBeInTheDocument()
  expect(screen.getByText(/時間がたつと自動で再開します/)).toBeInTheDocument()
  fireEvent.click(card('Web').getByRole('button', { name: 'Webプランを選択' }))
  fireEvent.click(card('Pro').getByRole('button', { name: 'Proプランを選択' }))
  expect(onSelect.mock.calls).toEqual([['web'], ['pro']])
})

it('契約中はプランの変更と Free への変更を選べ、無料期間は案内しない', () => {
  const { card, onSelect, onDowngrade } = setup('web', true)
  expect(card('Web').getByText('現在のプラン')).toBeInTheDocument()
  expect(screen.queryByText(/30日間無料/)).toBeNull()
  fireEvent.click(card('Pro').getByRole('button', { name: 'Proプランに変更' }))
  expect(onSelect).toHaveBeenCalledWith('pro')
  fireEvent.click(card('Free').getByRole('button', { name: 'Freeプランに変更' }))
  expect(onDowngrade).toHaveBeenCalledTimes(1)
})

it('Webの価格が未設定なら、申し込めないことを伝える', () => {
  price.web = undefined
  const { card } = setup('free')
  expect(card('Web').getByRole('button', { name: '準備中' })).toBeDisabled()
  price.web = 'price_web'
})

it('変更の前に、料金、切り替わる時期、差額の扱いを伝える', () => {
  expect(planChangeMessage('pro')).toBe('Proプラン（月2,980円・税込）に変更します。すぐに切り替わり、差額は日割りで次回の請求に加わります。無料お試し中の場合、残りの期間はそのまま無料です。')
  expect(planChangeMessage('web')).toBe('Webプラン（月980円・税込）に変更します。すぐに切り替わり、LINEのAI自動返信など、Proだけの機能は使えなくなります。差額は日割りで次回の請求から差し引きます。無料お試し中の場合、残りの期間はそのまま無料です。')
})
