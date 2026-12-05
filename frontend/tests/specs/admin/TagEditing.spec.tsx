import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { TagEditor } from '@/app/admin/ui/Tags/TagEditor'
import { TagGroupEditor } from '@/app/admin/ui/Tags/TagGroupEditor'
import * as adminClient from '@/admin/client'
import type { TagDefinition, TagGroup } from '@/admin/tags'

jest.mock('@/admin/client', () => ({
  ...jest.requireActual<typeof adminClient>('@/admin/client'),
  api: jest.fn(),
}))

const { api } = adminClient
const groupId = 'example-group'
function member(id: string, name: string, position: number): TagDefinition {
  return {
    id,
    name,
    position,
    icon: 'tag',
    group_id: groupId,
    group_name: 'Landscapes',
    applies_to: null,
    usage_count: 0,
  }
}

const members = [member('a', 'Alpine', 0), member('b', 'Forest', 1), member('c', 'Coastal', 2)]
const group: TagGroup = { id: groupId, name: 'Landscapes', applies_to: null, position: 0, members }

beforeEach(() => {
  jest.mocked(api).mockReset().mockResolvedValue([])
})

test('tag creation shows and focuses field validation for a blank name and missing icon', async () => {
  render(<TagEditor groups={[]} onDirtyChange={jest.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Create tag' }))
  const name = screen.getByRole('textbox', { name: 'Name · English' })
  expect(name).toHaveAttribute('aria-invalid', 'true')
  expect(name).toHaveAccessibleDescription('Enter an English name.')
  expect(screen.getByRole('button', { name: 'Choose an icon' })).toHaveAttribute(
    'aria-invalid',
    'true',
  )
  expect(screen.getByText('Check highlighted fields')).toBeVisible()
  expect(api).not.toHaveBeenCalled()
  await waitFor(() => {
    expect(name).toHaveFocus()
  })
})

test('group creation validates its name in the shared footer and retains pending input', () => {
  render(<TagGroupEditor tags={members} onDirtyChange={jest.fn()} />)
  const name = screen.getByRole('textbox', { name: 'Name' })
  fireEvent.change(name, { target: { value: ' ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create group' }))
  expect(name).toHaveValue(' ')
  expect(name).toHaveAccessibleDescription('Enter a group name.')
  expect(screen.getByText('Check highlighted fields')).toBeVisible()
  expect(screen.getAllByText('Unsaved').some((badge) => badge.closest('h1') === null)).toBe(true)
  expect(api).not.toHaveBeenCalled()
})

test('member reordering, removal and inline edits remain pending through rejection and can be reverted independently', async () => {
  const dirtyChanged = jest.fn()
  jest
    .mocked(api)
    .mockImplementation((path) =>
      path === 'admin/tags/groups/' + groupId
        ? Promise.reject(new Error('Offline'))
        : Promise.resolve([]),
    )
  render(<TagGroupEditor initial={group} tags={members} onDirtyChange={dirtyChanged} />)
  const handle = screen.getByRole('button', { name: 'Reorder item at position 1' })
  fireEvent.keyDown(handle, { key: ' ' })
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  fireEvent.keyDown(handle, { key: ' ' })
  const pending = screen.getByRole('group', { name: 'Pending member changes' })
  expect(within(pending).getAllByText(/Order changed/)).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Edit in group Alpine' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Name · English' }), {
    target: { value: 'Alpine meadows' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Remove from group Coastal' }))
  expect(within(pending).getByText(/Edited.*Alpine meadows/)).toBeVisible()
  expect(within(pending).getByText(/Removed.*Coastal/)).toBeVisible()
  expect(dirtyChanged).toHaveBeenLastCalledWith(true)

  fireEvent.click(screen.getByRole('button', { name: 'Save group' }))
  expect(await screen.findByText('Offline')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Name · English' })).toHaveValue('Alpine meadows')
  expect(within(pending).getByText(/Removed.*Coastal/)).toBeVisible()
  expect(screen.queryByText('Saved')).not.toBeInTheDocument()

  fireEvent.click(within(pending).getByRole('button', { name: /Undo.*Removed.*Coastal/ }))
  fireEvent.click(within(pending).getByRole('button', { name: /Undo.*Edited.*Alpine meadows/ }))
  fireEvent.click(within(pending).getByRole('button', { name: 'Undo order changes' }))
  expect(screen.queryByRole('group', { name: 'Pending member changes' })).not.toBeInTheDocument()
  expect(screen.getByText('Saved')).toBeVisible()
  expect(dirtyChanged).toHaveBeenLastCalledWith(false)
})
