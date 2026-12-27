import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'
import { EditorSection } from '@/app/admin/ui/EditorSection/EditorSection'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { useDirectoryItems } from '@/app/admin/ui/EntityList/DirectoryRead'
import { HikeNavigation } from '@/app/admin/ui/HikeWorkspace/HikeNavigation'
import { useAdminNavigation } from '@/app/admin/ui/useAdminNavigation'
import { AdminNavigate, type AdminNavigation } from '@/app/admin/ui/useAdminNavigate'
import { editorDirectoryContext } from '@/admin/editorNavigation'
import type { AdminListItem } from '@/admin/listings'

jest.mock('@/app/admin/ui/EntityList/DirectoryRead', () => ({ useDirectoryItems: jest.fn() }))

const items: AdminListItem[] = [
  { id: 'older', title: 'Zebra trail', start_at: '2024-06-02T10:00:00Z', relations: [] },
  { id: 'first', title: 'Pine trail', start_at: '2025-08-03T10:00:00Z', relations: [] },
  { id: 'second', title: 'Alder trail', start_at: '2025-02-01T10:00:00Z', relations: [] },
]
const { options } = editorDirectoryContext(
  'hikes',
  new URLSearchParams('sort=title-desc&q=trail&status=completed'),
)

function Workspace({
  id,
  dirty = false,
  onNavigate,
}: {
  id: string
  dirty?: boolean
  onNavigate: AdminNavigation
}) {
  const { navigate } = useAdminNavigation(
    () => dirty,
    () => undefined,
    onNavigate,
  )

  return (
    <AdminNavigate.Provider value={navigate}>
      <AdminConfirmation />
      <EditorSections initialSection="journey">
        <HikeNavigation id={id} options={options} />
        <EditorSection sectionId="journey" title="General">
          <input defaultValue="Edited title" aria-label="Hike title" />
          <button
            type="button"
            onKeyDown={(event) => {
              event.preventDefault()
            }}
          >
            Handles arrow keys
          </button>
          <div role="tablist">
            <button type="button" role="tab">
              Language
            </button>
          </div>
        </EditorSection>
        <EditorSection sectionId="route" title="Route" />
      </EditorSections>
    </AdminNavigate.Provider>
  )
}

beforeEach(() => {
  jest.mocked(useDirectoryItems).mockReturnValue({
    items,
    total: items.length,
    pending: false,
    initialPending: false,
    error: null,
    retry: jest.fn(),
    more: false,
    fetching: false,
    loadMore: jest.fn(),
  })
})

test('uses the filtered directory order and carries the open section in both directions', async () => {
  const onNavigate = jest.fn()
  render(<Workspace id="second" onNavigate={onNavigate} />)
  fireEvent.click(screen.getByRole('button', { name: 'Route' }))
  expect(useDirectoryItems).toHaveBeenCalledWith('admin-listings/hikes', [
    { field: 'grouped', operator: 'eq', value: 'true' },
    { field: 'sort', operator: 'eq', value: 'title-desc' },
    { field: 'q', operator: 'eq', value: 'trail' },
    { field: 'status', operator: 'eq', value: 'completed' },
  ])
  fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
  await waitFor(() => {
    expect(onNavigate).toHaveBeenLastCalledWith(
      '/admin/hikes/first?sort=title-desc&q=trail&status=completed&section=route',
      undefined,
    )
  })
  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  await waitFor(() => {
    expect(onNavigate).toHaveBeenLastCalledWith(
      '/admin/hikes/older?sort=title-desc&q=trail&status=completed&section=route',
      undefined,
    )
  })
})

test.each([
  ['first', 'ArrowLeft'],
  ['older', 'ArrowRight'],
  ['excluded', 'ArrowLeft'],
  ['excluded', 'ArrowRight'],
])('leaves %s in place on %s at the boundary or outside the list', (id, key) => {
  const onNavigate = jest.fn()
  render(<Workspace id={id} onNavigate={onNavigate} />)
  expect(fireEvent.keyDown(document.body, { key })).toBe(true)
  expect(onNavigate).not.toHaveBeenCalled()
})

test('gives editors, keyboard controls, menus and modified keystrokes precedence', async () => {
  const onNavigate = jest.fn()
  const { rerender } = render(<Workspace id="second" onNavigate={onNavigate} />)
  for (const control of [
    screen.getByRole('textbox'),
    screen.getByRole('tab'),
    screen.getByRole('button', { name: 'Handles arrow keys' }),
  ]) {
    control.focus()
    fireEvent.keyDown(control, { key: 'ArrowRight' })
  }
  for (const modifier of ['altKey', 'ctrlKey', 'shiftKey', 'metaKey', 'repeat', 'isComposing']) {
    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight', [modifier]: true })).toBe(true)
  }
  rerender(
    <>
      <Workspace id="second" onNavigate={onNavigate} />
      <div role="menu" />
    </>,
  )
  await act(async () => {
    expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true)
    await Promise.resolve()
  })
  expect(onNavigate).not.toHaveBeenCalled()
})

test('gives the open section disclosure precedence while its toggle is visible', async () => {
  const onNavigate = jest.fn()
  function editor(toggleVisible: boolean) {
    return (
      <>
        <nav data-section-index>
          <button type="button" data-open style={{ display: toggleVisible ? 'block' : 'none' }}>
            Sections
          </button>
        </nav>
        <Workspace id="second" onNavigate={onNavigate} />
      </>
    )
  }
  const { rerender } = render(editor(true))
  expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true)
  expect(onNavigate).not.toHaveBeenCalled()

  rerender(editor(false))
  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  await waitFor(() => {
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })
})

test('keeps the editor usable and restores navigation after retrying a failed list read', async () => {
  const onNavigate = jest.fn()
  const directory = jest.mocked(useDirectoryItems)
  const ready = directory('admin-listings/hikes')
  const retry = jest.fn(() => {
    directory.mockReturnValue(ready)
  })
  directory.mockReturnValue({
    ...ready,
    error: { message: 'Hikes unavailable', statusCode: 503 },
    retry,
  })
  const workspace = <Workspace id="second" onNavigate={onNavigate} />
  const { rerender } = render(workspace)
  expect(screen.getByRole('textbox', { name: 'Hike title' })).toBeVisible()
  expect(fireEvent.keyDown(document.body, { key: 'ArrowRight' })).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retry).toHaveBeenCalledTimes(1)
  rerender(<Workspace id="second" onNavigate={onNavigate} />)

  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  await waitFor(() => {
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })
})

test('uses the existing discard confirmation and keeps the editor on cancel', async () => {
  const onNavigate = jest.fn()
  render(<Workspace id="second" dirty onNavigate={onNavigate} />)
  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  const dialog = await screen.findByRole('dialog')
  expect(onNavigate).not.toHaveBeenCalled()
  expect(fireEvent.keyDown(document.body, { key: 'ArrowLeft' })).toBe(true)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(await screen.findByRole('textbox', { name: 'Hike title' })).toHaveValue('Edited title')
  expect(onNavigate).not.toHaveBeenCalled()
  await waitFor(() => {
    expect(dialog).not.toBeInTheDocument()
  })

  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }),
  )
  await waitFor(() => {
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })
})
