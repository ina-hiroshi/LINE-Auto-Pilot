import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createSupabaseMock, type SupabaseMock } from '../../test/supabaseMock'

let mock: SupabaseMock
vi.mock('../../lib/supabase', () => ({
  get supabase() {
    return mock.supabase
  },
}))
import WebQuestions from './WebQuestions'

let rows: { id: string; question: string; times: number }[] = []
let failed = false
const onSaved = vi.fn()
let answered: { data: unknown; error: unknown } = { data: true, error: null }
beforeEach(() => {
  rows = [{ id: 'q1', question: '駐車場は？', times: 3 }, { id: 'q2', question: '子連れでも大丈夫？', times: 1 }]
  failed = false
  answered = { data: true, error: null }
  mock = createSupabaseMock({
    user: { id: 'u' },
    handler: (op) => {
      if (op.table === 'stores') return { data: { id: 'store-1' }, error: null }
      if (failed) return { data: null, error: { message: 'x' } }
      if (op.method === 'delete') rows = rows.filter((row) => row.id !== op.filters.find((f) => f.column === 'id')?.value)
      return { data: [...rows], error: null }
    },
    rpc: () => {
      if (answered.data) rows = rows.slice(1)
      return answered
    },
  })
})
const write = (value: string) => fireEvent.change(screen.getByLabelText('「駐車場は？」への答え'), { target: { value } })
const saveButton = () => screen.getAllByRole('button', { name: '答えを保存する' })[0]

it('一覧に回数を出し、答えを書くまで保存できない', async () => {
  render(<WebQuestions storeId='store-1' onSaved={onSaved} />)
  expect(await screen.findByText('駐車場は？')).toBeInTheDocument()
  expect(screen.getByText('3回')).toBeInTheDocument()
  expect(screen.getByText(/質問の文もAIの資料に入る/)).toBeInTheDocument()
  expect(mock.filterValue(mock.findOps('web_questions')[0], 'store_id')).toBe('store-1')
  expect(saveButton()).toBeDisabled()
  write('  ')
  expect(saveButton()).toBeDisabled()
})
it('答えを保存すると一覧から消え、ほかの書きかけは残る', async () => {
  render(<WebQuestions storeId='store-1' onSaved={onSaved} />)
  await screen.findByText('駐車場は？')
  fireEvent.change(screen.getByLabelText('「子連れでも大丈夫？」への答え'), { target: { value: '書きかけ' } })
  write(' 2台あります。 ')
  fireEvent.click(saveButton())
  expect(await screen.findByText('保存しました。次からAIがこの内容で答えます。')).toBeInTheDocument()
  expect(mock.rpcCalls).toEqual([{ name: 'answer_web_question', args: { p_id: 'q1', p_answer: '2台あります。' } }])
  expect(onSaved).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.queryByText('駐車場は？')).toBeNull())
  expect(screen.getByLabelText('「子連れでも大丈夫？」への答え')).toHaveValue('書きかけ')
})
it('資料がいっぱいなら理由を伝え、書いた答えを残す', async () => {
  answered = { data: null, error: { message: 'knowledge_full' } }
  render(<WebQuestions storeId='store-1' onSaved={onSaved} />)
  await screen.findByText('駐車場は？')
  write('2台')
  fireEvent.click(saveButton())
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'AIの資料が上限の8,000文字に達しています。「AI学習データ」の資料を減らしてから保存してください。',
  )
  expect(screen.getByLabelText('「駐車場は？」への答え')).toHaveValue('2台')
  answered = { data: null, error: { message: 'x' } }
  fireEvent.click(saveButton())
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('保存できませんでした。もう一度お試しください。'))
})
it('答えずに一覧から外せる', async () => {
  render(<WebQuestions storeId='store-1' onSaved={onSaved} />)
  await screen.findByText('駐車場は？')
  fireEvent.click(screen.getAllByRole('button', { name: '一覧から外す' })[0])
  await waitFor(() => expect(screen.queryByText('駐車場は？')).toBeNull())
  expect(mock.filterValue(mock.findOps('web_questions', 'delete')[0], 'id')).toBe('q1')
  expect(screen.getByText('子連れでも大丈夫？')).toBeInTheDocument()
})
it('新しい質問をその場で出し、読めなければ知らせる', async () => {
  render(<WebQuestions storeId='store-1' onSaved={onSaved} />)
  await screen.findByText('駐車場は？')
  rows = [...rows, { id: 'q3', question: '年末は？', times: 1 }]
  await act(async () => {
    mock.emitRealtime('web_questions', { eventType: 'INSERT' })
  })
  expect(await screen.findByText('年末は？')).toBeInTheDocument()
  failed = true
  await act(async () => {
    mock.emitRealtime('web_questions', { eventType: 'INSERT' })
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('質問を読み込めませんでした。')
})

it('保存したときと外したときは、メニューの件数も数え直させる', async () => {
  const updated = vi.fn()
  window.addEventListener('web-store-updated', updated)
  render(<WebQuestions storeId='store-1' onSaved={onSaved} />)
  await screen.findByText('駐車場は？')
  updated.mockClear()
  write('2台')
  fireEvent.click(saveButton())
  await waitFor(() => expect(updated).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(screen.queryByText('駐車場は？')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: '一覧から外す' }))
  await waitFor(() => expect(updated).toHaveBeenCalledTimes(2))
  window.removeEventListener('web-store-updated', updated)
})

it('質問がなければ、その旨を伝える', async () => {
  rows = []
  render(<WebQuestions storeId='store-1' onSaved={onSaved} />)
  expect(await screen.findByText(/いまはありません/)).toBeInTheDocument()
})
