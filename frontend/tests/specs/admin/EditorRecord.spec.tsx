import { act, fireEvent, render, screen } from '@testing-library/react'

import { EditorRecord } from '@/app/admin/ui/EditorRecord/EditorRecord'
import messages from '@/admin/messages/en.json'

test('retains the focused draft through refresh, failure and retry and isolates new identities', async () => {
  const pending = Promise.withResolvers<{ name: string }>()
  const obsolete = Promise.withResolvers<{ name: string }>()
  const read = jest
    .fn()
    .mockResolvedValueOnce({ name: 'First' })
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ name: 'Refreshed' })
    .mockReturnValueOnce(obsolete.promise)
    .mockResolvedValueOnce({ name: 'Second' })
  const editor = (id: string) => (
    <EditorRecord<{ name: string }> key={id} read={read}>
      {({ name }, refresh) => (
        <>
          <h1>{name}</h1>
          <input aria-label="Draft" defaultValue={name} />
          <button onClick={refresh}>Refresh</button>
        </>
      )}
    </EditorRecord>
  )
  const { rerender } = render(editor('first'))
  expect(screen.getByText(messages.loading)).toBeInTheDocument()
  const draft = await screen.findByRole('textbox')
  draft.focus()
  fireEvent.change(draft, { target: { value: 'Local edit' } })
  fireEvent.click(screen.getByText('Refresh'))
  expect(screen.queryByText(messages.loading)).toBeNull()
  await act(async () => {
    pending.reject(new Error('Offline'))
    await pending.promise.catch(() => undefined)
  })
  expect(screen.getByText('Offline')).toBeInTheDocument()
  expect(draft).toHaveFocus()
  fireEvent.click(screen.getByText(messages.retry))
  await screen.findByText('Refreshed')
  expect(screen.getByRole('textbox')).toBe(draft)
  expect(draft).toHaveValue('Local edit')
  fireEvent.click(screen.getByText('Refresh'))
  rerender(editor('second'))
  expect(draft).not.toBeInTheDocument()
  expect(screen.getByText(messages.loading)).toBeInTheDocument()
  await screen.findByText('Second')
  await act(async () => {
    obsolete.resolve({ name: 'Obsolete' })
    await obsolete.promise
  })
  expect(screen.getByRole('textbox')).toHaveValue('Second')
})
