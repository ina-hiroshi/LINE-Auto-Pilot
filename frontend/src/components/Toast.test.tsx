import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Toast from './Toast'

it('自動で消えない知らせには、閉じるボタンを出す', () => {
  const onClose = vi.fn()
  const { rerender } = render(<Toast isVisible message='宛先' type='error' duration={0} onClose={onClose} />)
  fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
  expect(onClose).toHaveBeenCalledTimes(1)
  rerender(<Toast isVisible message='保存しました' onClose={onClose} />)
  expect(screen.queryByRole('button')).toBeNull()
})
