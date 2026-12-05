import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'

import { Applicability } from '@/app/admin/ui/Tags/Applicability'
import { RelationshipCollection } from '@/app/admin/ui/EntityList/RelationshipCollection'
import { IconPicker } from '@/app/admin/ui/IconPicker'
import { TagRegistry } from '@/app/admin/ui/Tags/TagRegistry'
import { TagOrderList } from '@/app/admin/ui/Tags/TagOrderList'
import { TagSelector } from '@/app/admin/ui/Tags/TagSelector'
import type { TagDefinition, TagScope } from '@/admin/tags'

const baseTag = {
  icon: 'tag',
  group_id: 'waymarking',
  group_name: 'Waymarking',
  applies_to: null,
  usage_count: 1,
  position: 0,
}

test('inheritance keeps scope controls visible and links to the group', () => {
  render(
    <Applicability
      scope={['trail']}
      onChange={jest.fn()}
      inherited={{ id: 'waymarking', name: 'Waymarking' }}
    />,
  )
  expect(screen.getByRole('radio', { name: 'Selected types' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'All supported types' })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: 'Trails' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Hiking areas' })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Hiking areas' })).toBeDisabled()
  expect(screen.getByRole('link', { name: 'Edit Waymarking' })).toHaveAttribute(
    'href',
    '/admin/tags/groups/waymarking',
  )
})

function ScopeEditor() {
  const [scope, setScope] = useState<TagScope>(null)
  return <Applicability scope={scope} onChange={setScope} />
}

test('global applicability enables individual choices through Selected types', () => {
  render(<ScopeEditor />)
  for (const checkbox of screen.getAllByRole('checkbox')) {
    expect(checkbox).toBeDisabled()
    expect(checkbox).toBeChecked()
  }
  fireEvent.click(screen.getByRole('radio', { name: 'Selected types' }))
  const area = screen.getByRole('checkbox', { name: 'Hiking areas' })
  expect(area).toBeEnabled()
  fireEvent.click(area)
  expect(area).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'Trails' })).toBeChecked()
})

test('a tag blocked by another member remains searchable with its reason', () => {
  const available: TagDefinition = { ...baseTag, id: 'mountains', name: 'Mountains' }
  const blocked: TagDefinition = { ...baseTag, id: 'waymarked', name: 'Waymarked' }
  const other: TagDefinition = { ...baseTag, id: 'well-waymarked', name: 'Well waymarked' }
  const reason = 'Remove “Partly waymarked” first.'
  const select = jest.fn()
  render(
    <TagSelector
      choices={[
        { tag: available, action: 'add' },
        { tag: blocked, action: 'unavailable', reason },
        { tag: other, action: 'unavailable', reason },
      ]}
      select={select}
    />,
  )
  const search = screen.getByRole('textbox', { name: 'Search tags' })
  expect(screen.getByText('Type at least 3 characters to search.')).toBeVisible()
  expect(screen.queryByText('Waymarked')).not.toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'WA' } })
  expect(screen.queryByText('Waymarked')).not.toBeInTheDocument()
  fireEvent.change(search, {
    target: { value: 'WAYMARKED' },
  })
  const button = screen.getByRole('button', { name: 'Unavailable Waymarked' })
  expect(button).toBeDisabled()
  expect(button).toHaveAccessibleDescription(reason)
  expect(screen.getByRole('alert')).toHaveTextContent(reason)
  expect(
    screen.getByRole('button', { name: 'Unavailable Well waymarked' }),
  ).toHaveAccessibleDescription(reason)
  expect(screen.queryByText('Mountains')).toBeNull()
  fireEvent.click(button)
  expect(select).not.toHaveBeenCalled()
  fireEvent.change(search, { target: { value: 'w' } })
  expect(button).not.toBeInTheDocument()
})

test('group name matches return member tags in effective order with existing eligibility', () => {
  const direction = { ...baseTag, group_id: 'direction', group_name: 'Direction' }
  render(
    <TagSelector
      membership
      choices={[
        { tag: { ...direction, id: 'sobo', name: 'Southbound' }, action: 'move' },
        { tag: { ...direction, id: 'nobo', name: 'Northbound' }, action: 'unavailable' },
        { tag: { ...baseTag, id: 'waymarked', name: 'Waymarked' }, action: 'add' },
      ]}
      select={jest.fn()}
    />,
  )
  const search = screen.getByRole('textbox', { name: 'Search tags' })
  fireEvent.change(search, { target: { value: 'di' } })
  expect(screen.queryByRole('button', { name: 'Move Southbound' })).not.toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'directi' } })
  const southbound = screen.getByRole('button', { name: 'Move Southbound' })
  const northbound = screen.getByRole('button', { name: 'Unavailable Northbound' })
  expect(
    southbound.compareDocumentPosition(northbound) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(northbound).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Direction|Waymarked/ })).not.toBeInTheDocument()
})

test('a registry match can move directly beyond the current window', () => {
  const items = Array.from({ length: 146 }, (_, index) => ({ id: 'item-' + String(index + 1) }))
  const move = jest.fn()
  render(
    <TagOrderList
      items={items}
      itemName={(item) => item.id}
      render={(item) => item.id}
      onChange={move}
      matching={['item-114']}
    />,
  )
  expect(screen.getByText('1 of 1 match · Position 114')).toBeVisible()
  expect(screen.getByText('item-113')).toBeVisible()
  expect(screen.queryByText('item-1')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Move item at position 114' }))
  const dialog = screen.getByRole('region', { name: 'Move to position' })
  fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'New position' }), {
    target: { value: '2' },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
  expect(move).toHaveBeenCalledWith([
    items[0],
    items[113],
    ...items.slice(1, 113),
    ...items.slice(114),
  ])
})

test('linked entity search follows the overall collection size', async () => {
  const item = { id: 'h1', name: 'Forest hike', entity: 'hike' } as const
  const load = jest.fn().mockResolvedValue({ items: [item], total: 1 })
  const { rerender } = render(<RelationshipCollection count={12} load={load} />)
  expect(await screen.findByRole('link', { name: 'Forest hike' })).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Search linked entities' })).not.toBeInTheDocument()
  rerender(<RelationshipCollection count={13} load={load} />)
  const search = screen.getByRole('textbox', { name: 'Search linked entities' })
  fireEvent.change(search, { target: { value: 'forest' } })
  await waitFor(() => {
    expect(load).toHaveBeenLastCalledWith(
      { query: 'forest', offset: 0, limit: 12 },
      expect.any(AbortSignal),
    )
  })
  expect(search).toBeVisible()
})

test('global reorder displays the existing unsaved badge in the header before Save order', () => {
  render(
    <TagRegistry
      initial={{
        tags: [
          { ...baseTag, id: 'one', name: 'Forest', position: 0 },
          { ...baseTag, id: 'two', name: 'Coast', position: 1 },
        ],
        order: [
          { id: 'one', kind: 'tag' },
          { id: 'two', kind: 'tag' },
        ],
        groups: [],
      }}
      reorder
      onDirtyChange={jest.fn()}
    />,
  )
  const heading = screen.getByRole('heading', { name: 'Reorder tags' })
  const header = heading.closest('section')
  expect(header).not.toBeNull()
  expect(within(header as HTMLElement).queryByText('Unsaved')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Move item at position 1' }))
  const panel = screen.getByRole('region', { name: 'Move to position' })
  fireEvent.change(within(panel).getByRole('spinbutton', { name: 'New position' }), {
    target: { value: '2' },
  })
  fireEvent.click(within(panel).getByRole('button', { name: 'Move' }))
  expect(within(header as HTMLElement).getByText('Unsaved')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Save order' })).toBeVisible()
})

test('icon selection displays the identifier inline and associates validation with the chooser', () => {
  const change = jest.fn()
  render(<IconPicker value="mountain" onChange={change} error="Check the icon." />)
  const choose = screen.getByRole('button', { name: 'Choose an icon' })
  expect(screen.queryByRole('textbox', { name: 'Icon' })).not.toBeInTheDocument()
  expect(choose).toHaveAccessibleDescription(/Icon.*Required.*mountain.*Check the icon/)
  fireEvent.click(choose)
  const picker = screen.getByRole('dialog', { name: 'Choose an icon' })
  fireEvent.change(within(picker).getByRole('textbox', { name: 'Search icons' }), {
    target: { value: 'sign right' },
  })
  fireEvent.click(within(picker).getByRole('button', { name: 'sign right' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Use icon' }))
  expect(change).toHaveBeenCalledWith('sign-right')
})
