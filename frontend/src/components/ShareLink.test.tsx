import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ShareLink from './ShareLink'
import { webDestinations } from './webDestinations'

const writeText = vi.fn()
beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})
const list = webDestinations('store-1', true)

it('選んだ行き先のURLだけを見せて、コピーできる', async () => {
  const onSelect = vi.fn()
  render(<ShareLink destinations={list} selected='book' onSelect={onSelect} />)
  expect(screen.getByRole('radio', { name: '予約' })).toBeChecked()
  expect(screen.getAllByRole('link')).toHaveLength(1)
  const url = window.location.origin + '/s/store-1/book'
  expect(screen.getByRole('link', { name: 'ページを開く' })).toHaveAttribute('href', url)
  fireEvent.click(screen.getByRole('button', { name: 'URLをコピー' }))
  expect(await screen.findByRole('button', { name: 'コピーしました' })).toBeInTheDocument()
  expect(writeText).toHaveBeenLastCalledWith(url)
  fireEvent.click(screen.getByRole('button', { name: 'ホームページ用のHTMLをコピー' }))
  expect(await screen.findByRole('button', { name: 'HTMLをコピーしました' })).toBeInTheDocument()
  expect(writeText).toHaveBeenLastCalledWith(`<a href="${url}">予約</a>`)
  fireEvent.click(screen.getByRole('radio', { name: 'チャット' }))
  expect(onSelect).toHaveBeenCalledWith('chat')
})

it('コピーできないときは知らせる', async () => {
  writeText.mockRejectedValue(new Error('x'))
  render(<ShareLink destinations={list} selected='home' onSelect={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'URLをコピー' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('コピーできませんでした')
  expect(screen.queryByRole('button', { name: 'コピーしました' })).toBeNull()
})
