import { createRef } from 'react'
import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import PhonePreview from './PhonePreview'

it('選んだページを出し、読み込み直せる', () => {
  const onRefresh = vi.fn()
  const ref = createRef<HTMLIFrameElement>()
  render(<PhonePreview src='/s/1/book' caption='予約' refreshKey={0} iframeRef={ref} onRefresh={onRefresh} />)
  const frame = screen.getByTitle('お客様の画面のプレビュー')
  expect(frame).toHaveAttribute('src', '/s/1/book')
  expect(ref.current).toBe(frame)
  expect(screen.getByText('予約')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'プレビューを読み込み直す' }))
  expect(onRefresh).toHaveBeenCalledTimes(1)
})
