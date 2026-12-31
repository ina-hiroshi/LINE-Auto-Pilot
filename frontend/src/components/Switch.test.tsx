import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Switch from './Switch'

it('いまの状態を伝え、押すと切り替えを頼む', () => {
  const onChange = vi.fn()
  const { rerender } = render(<Switch label='公開する' checked={false} onChange={onChange} />)
  const button = screen.getByRole('switch', { name: '公開する' })
  expect(button).toHaveAttribute('aria-checked', 'false')
  expect(button).toHaveAttribute('type', 'button')
  fireEvent.click(button)
  expect(onChange).toHaveBeenCalledTimes(1)
  rerender(<Switch label='公開する' checked disabled onChange={onChange} />)
  expect(button).toHaveAttribute('aria-checked', 'true')
  expect(button).toBeDisabled()
})
