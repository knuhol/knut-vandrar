import { Stack } from '@mui/material'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { SearchWorkspace } from '@/app/admin/ui/SearchWorkspace/SearchWorkspace'
import { AdminShell } from '@/app/admin/ui/AdminShell/AdminShell'
import { saveFormShortcut } from '@/admin/shortcuts'
import messages from '@/admin/messages/en.json'

const labels = messages.globalSearch
const previousFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = previousFetch
})

test('search restores its query and results, supports keyboard browsing and clears storage', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: () =>
      Promise.resolve([
        {
          id: 'walk',
          entity: 'hike',
          title: 'Autumn walk',
          related: { id: 'trail', entity: 'trail', title: 'Kungsleden' },
        },
        {
          id: 'stages',
          entity: 'trackCollection',
          title: 'Route stages',
          related: { id: 'walk', entity: 'hike', title: 'Autumn walk' },
        },
      ]),
  })
  const workspace = () =>
    render(
      <AdminShell
        environment="local"
        route={{ workspace: 'search' }}
        canSignOut={() => true}
        onSignedOut={jest.fn()}
      >
        <SearchWorkspace />
      </AdminShell>,
    )
  const first = workspace()
  fireEvent.change(screen.getByRole('textbox', { name: labels.field }), {
    target: { value: 'Kungsleden' },
  })
  first.unmount()
  workspace()
  const input = screen.getByRole('textbox', { name: labels.field })
  expect(input).toHaveValue('Kungsleden')
  const hit = await screen
    .findByRole('region', { name: 'Hikes' })
    .then((group) => within(group).getByRole('link', { name: 'Autumn walk' }))
  expect(hit).toHaveAttribute('href', '/admin/hikes/walk')
  expect(hit.closest('li')).toHaveClass('MuiPaper-elevation1')
  expect(within(hit).getByText('Autumn walk')).toHaveClass('MuiTypography-listingName')
  const trail = screen.getByRole('link', { name: 'Kungsleden' })
  expect(trail).toHaveAttribute('href', '/admin/locations/trail')
  expect(within(trail).getByText('Kungsleden')).toHaveClass('MuiTypography-listingRelationship')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(hit).toHaveFocus()
  const stages = screen.getByRole('link', { name: 'Route stages' })
  expect(screen.getByText('Linked hike')).toBeVisible()
  expect(fireEvent.keyDown(hit, { key: 'ArrowDown' })).toBe(false)
  expect(stages).toHaveFocus()
  fireEvent.keyDown(stages, { key: 'ArrowUp' })
  expect(hit).toHaveFocus()
  fireEvent.keyDown(hit, { key: 'ArrowUp' })
  expect(input).toHaveFocus()
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(hit, { metaKey: true, key: 'k' })
  expect(input).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: labels.clear }))
  expect(input).toHaveFocus()
  expect(screen.queryByRole('link', { name: 'Autumn walk' })).toBeNull()
  expect(localStorage.length).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: labels.shortcuts }))
  expect(screen.getByRole('dialog')).toHaveAccessibleName(labels.shortcuts)
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

test('search reports empty, loading, failure and retry outcomes in the same status line', async () => {
  const request = jest
    .fn()
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) })
  globalThis.fetch = request
  render(<SearchWorkspace />)
  const status = screen.getByRole('status')
  expect(status).toBeEmptyDOMElement()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Unknown trail' } })
  expect(status).toHaveTextContent(messages.loading)
  fireEvent.click(await screen.findByRole('button', { name: messages.retry }))
  expect(status).toHaveTextContent(messages.loading)
  await waitFor(() => {
    expect(status).toHaveTextContent(labels.noResults)
  })
  expect(request).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: labels.clear }))
  expect(status).toBeEmptyDOMElement()
})

test('scoped save uses the enabled submit action of the focused form', () => {
  const submitted = jest.fn()
  render(
    <Stack
      component="form"
      onKeyDown={saveFormShortcut}
      onSubmit={(event) => {
        event.preventDefault()
        submitted()
      }}
    >
      <input aria-label="Name" />
      <button type="submit">Save</button>
    </Stack>,
  )
  const field = screen.getByRole('textbox')
  fireEvent.keyDown(field, { key: 's', metaKey: true })
  expect(submitted).not.toHaveBeenCalled()
  fireEvent.keyDown(field, { key: 'Enter', metaKey: true })
  expect(submitted).toHaveBeenCalledTimes(1)
  screen.getByRole<HTMLButtonElement>('button').disabled = true
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true })
  expect(submitted).toHaveBeenCalledTimes(1)
})

test('tag hits use one direct link and a pageable disclosure for multiple links', async () => {
  globalThis.fetch = jest.fn().mockImplementation((request: string) => {
    const usage = request.includes('/usage?')
    const body = usage
      ? { total: 14, items: [{ id: 'second', name: 'Forest trail', entity: 'trail' }] }
      : [
          {
            id: 'wetland',
            title: 'Wetland',
            entity: 'tag',
            tag_usage: [
              {
                entity: 'hiking_area',
                count: 1,
                first: { entity: 'hiking_area', id: 'low', name: 'Lowlands' },
              },
              {
                entity: 'trail',
                count: 14,
                first: { entity: 'trail', id: 'first', name: 'Other trail' },
              },
            ],
          },
        ]

    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) })
  })
  render(<SearchWorkspace />)
  fireEvent.change(screen.getByRole('textbox', { name: labels.field }), {
    target: { value: 'Wetland' },
  })
  expect(await screen.findByRole('link', { name: 'Lowlands' })).toHaveAttribute(
    'href',
    '/admin/locations/low',
  )
  const summary = screen.getByText('Linked trails').closest('summary')
  expect(summary).not.toBeNull()
  if (summary) {
    fireEvent.click(summary)
  }
  expect(await screen.findByRole('link', { name: 'Forest trail' })).toHaveAttribute(
    'href',
    '/admin/locations/second',
  )
  expect(screen.getByRole('textbox', { name: 'Search linked entities' })).toBeVisible()
})
