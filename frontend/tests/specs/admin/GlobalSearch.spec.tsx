import { Stack } from '@mui/material'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { AdminShell } from '@/app/admin/ui/AdminShell'
import { saveFormShortcut } from '@/admin/shortcuts'
import messages from '@/admin/messages/en.json'

const labels = messages.globalSearch
const previousFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = previousFetch
})

test('global search opens from the keyboard, focuses native links and returns to the opener', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: () =>
      Promise.resolve([
        {
          id: 'walk',
          entity: 'hike',
          title: 'Autumn walk',
          name_match: false,
          related: { id: 'trail', entity: 'trail', title: 'Kungsleden' },
        },
      ]),
  })
  render(
    <AdminShell active="hikes" canSignOut={() => true} onSignedOut={jest.fn()}>
      <button>Editor action</button>
    </AdminShell>,
  )
  const opener = screen.getByRole('button', { name: 'Editor action' })
  opener.focus()
  fireEvent.keyDown(opener, { key: 'k', metaKey: true, code: 'KeyK' })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.keyDown(opener, { altKey: true, shiftKey: true, code: 'KeyK' })
  const input = screen.getByRole('textbox', { name: labels.field })
  expect(input).toHaveFocus()
  fireEvent.change(input, { target: { value: 'Kungsleden' } })
  const hike = await screen.findByRole('link', { name: 'Autumn walk' })
  expect(hike).toHaveAttribute('href', '/admin/hikes/walk')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(hike).toHaveFocus()
  fireEvent.keyDown(hike, { key: 'ArrowDown' })
  const trail = screen.getByRole('link', { name: 'Kungsleden' })
  expect(trail).toHaveAttribute('href', '/admin/locations/trail')
  expect(trail).toHaveFocus()
  fireEvent.keyDown(trail, { key: 'Escape' })
  await waitFor(() => {
    expect(opener).toHaveFocus()
  })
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
