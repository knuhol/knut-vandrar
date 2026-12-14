import { act, fireEvent, render, screen, within } from '@testing-library/react'

import { AdminPage } from '@/app/admin/ui/AdminPage/AdminPage'
import { EditorRecord } from '@/app/admin/ui/EditorRecord/EditorRecord'
import messages from '@/admin/messages/en.json'

test('reveals the editor after dependent reads and keeps the draft mounted during refresh', async () => {
  const record = Promise.withResolvers<{ name: string }>()
  const details = Promise.withResolvers<{ name: string }>()
  const refreshing = Promise.withResolvers<{ name: string }>()
  const readRecord = () => record.promise
  const readDetails = jest
    .fn()
    .mockReturnValueOnce(details.promise)
    .mockReturnValueOnce(refreshing.promise)
  render(
    <>
      <nav>Administration</nav>
      <main>
        <AdminPage>
          <EditorRecord read={readRecord}>
            {({ name }) => (
              <>
                <h1>{name}</h1>
                <EditorRecord<{ name: string }> read={readDetails}>
                  {(data, refresh) => (
                    <>
                      <input aria-label="Draft" defaultValue={data.name} />
                      <button onClick={refresh}>Refresh</button>
                    </>
                  )}
                </EditorRecord>
              </>
            )}
          </EditorRecord>
        </AdminPage>
      </main>
    </>,
  )

  expect(screen.getByRole('navigation')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent(messages.loading)
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  await act(async () => {
    record.resolve({ name: 'Editor' })
    await record.promise
  })
  expect(screen.getByText('Editor')).not.toBeVisible()
  expect(await screen.findByRole('progressbar', { name: messages.loading })).toBeVisible()
  await act(async () => {
    details.resolve({ name: 'Saved' })
    await details.promise
  })
  const input = await screen.findByRole('textbox', { name: 'Draft' })
  expect(input).toHaveValue('Saved')
  expect(screen.getByRole('heading', { name: 'Editor' })).toBeVisible()

  fireEvent.change(input, { target: { value: 'Local edit' } })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  expect(input).toBeVisible()
  await act(async () => {
    refreshing.reject(new Error('Offline'))
    await refreshing.promise.catch(() => undefined)
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
  expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(input)
  expect(input).toHaveValue('Local edit')
})

test('shows one retryable error for an initial failure while keeping the shell visible', async () => {
  const retry = Promise.withResolvers<{ name: string }>()
  const read = jest
    .fn()
    .mockRejectedValueOnce(new Error('Could not load'))
    .mockReturnValueOnce(retry.promise)
  render(
    <>
      <nav>Administration</nav>
      <AdminPage>
        <EditorRecord<{ name: string }> read={read}>{({ name }) => <h1>{name}</h1>}</EditorRecord>
      </AdminPage>
    </>,
  )
  const failure = await screen.findByRole('alert')
  expect(failure).toHaveTextContent('Could not load')
  expect(screen.getByRole('navigation')).toBeVisible()
  fireEvent.click(within(failure).getByRole('button', { name: messages.retry }))
  expect(await screen.findByRole('progressbar')).toBeVisible()
  await act(async () => {
    retry.resolve({ name: 'Ready' })
    await retry.promise
  })
  expect(await screen.findByRole('heading', { name: 'Ready' })).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
