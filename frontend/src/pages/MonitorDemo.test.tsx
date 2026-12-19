import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import MonitorDemo from './MonitorDemo'

afterEach(cleanup)

it('通常のセッションと外部通信を隔離し、やり直すと体験用の画面を作り直す', () => {
  render(<MemoryRouter><MonitorDemo /></MemoryRouter>)
  const frame = screen.getByTitle('IToguchi 管理画面の体験版')
  expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  expect(frame.getAttribute('srcdoc')).toContain("connect-src 'none'")
  expect(frame.getAttribute('srcdoc')).toContain('/monitor-store.js')
  fireEvent.click(screen.getByRole('button', { name: '最初に戻す' }))
  expect(screen.getByTitle('IToguchi 管理画面の体験版')).not.toBe(frame)
})
