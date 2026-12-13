import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'

import { Applicability } from '@/app/admin/ui/Tags/Applicability/Applicability'
import { RelationshipCollection } from '@/app/admin/ui/EntityList/RelationshipCollection/RelationshipCollection'
import { RelationshipPanel } from '@/app/admin/ui/EntityList/Relations/Relations'
import { IconPicker } from '@/app/admin/ui/IconPicker/IconPicker'
import { TagRegistry } from '@/app/admin/ui/Tags/TagRegistry/TagRegistry'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import { OrderedTable } from '@/app/admin/ui/OrderedTable/OrderedTable'
import {
  TagSelector,
  useTagOptions,
  type TagChoice,
} from '@/app/admin/ui/Tags/TagSelector/TagSelector'
import type { RegistryListingRow, TagDefinition, TagScope } from '@/admin/tags'

function response(items: unknown[]) {
  return Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ items, total: items.length }),
  } as Response)
}

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})

function searchEndpoint(items: (params: URLSearchParams) => unknown[]) {
  const mock = jest.fn((input) => {
    const url = new URL(String(input), 'http://localhost')
    return response(items(url.searchParams))
  })
  globalThis.fetch = mock

  return mock
}

function SelectorHarness({
  choices,
  onQueryChange,
  ...props
}: Pick<Parameters<typeof TagSelector>[0], 'choices' | 'select' | 'onClose' | 'membership'> & {
  onQueryChange?: (query: string) => void
}) {
  const [query, setQuery] = useState('')
  const options = useTagOptions(query, true)
  const byId = new Map(choices.map((choice) => [choice.tag.id, choice]))

  return (
    <TagSelector
      {...props}
      options={options}
      choices={options.items.flatMap((tag) => byId.get(tag.id) ?? [])}
      query={query}
      onQueryChange={(next) => {
        onQueryChange?.(next)
        setQuery(next)
      }}
    />
  )
}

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

test('a tag blocked by another member remains searchable with its reason', async () => {
  const available: TagDefinition = { ...baseTag, id: 'mountains', name: 'Mountains' }
  const blocked: TagDefinition = { ...baseTag, id: 'waymarked', name: 'Waymarked' }
  const other: TagDefinition = { ...baseTag, id: 'well-waymarked', name: 'Well waymarked' }
  const request = searchEndpoint(() => [blocked, other])
  const reason = 'Remove “Partly waymarked” first.'
  const select = jest.fn()
  render(
    <SelectorHarness
      choices={[
        { tag: available, action: 'add' },
        { tag: blocked, action: 'unavailable', reason },
        { tag: other, action: 'unavailable', reason },
      ]}
      select={select}
      onClose={jest.fn()}
    />,
  )
  const search = screen.getByRole('textbox', { name: 'Search tags' })
  expect(screen.getByText('Type at least 3 characters to search.')).toBeVisible()
  expect(screen.queryByText('Waymarked')).not.toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'WA' } })
  expect(screen.queryByText('Waymarked')).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
  fireEvent.change(search, {
    target: { value: 'WAYMARKED' },
  })
  const button = await screen.findByRole('button', { name: 'Unavailable Waymarked' })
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

test('group name matches return member tags in effective order with existing eligibility', async () => {
  const direction = { ...baseTag, group_id: 'direction', group_name: 'Direction' }
  const choices: TagChoice[] = [
    { tag: { ...direction, id: 'sobo', name: 'Southbound' }, action: 'move' },
    { tag: { ...direction, id: 'nobo', name: 'Northbound' }, action: 'unavailable' },
    { tag: { ...baseTag, id: 'waymarked', name: 'Waymarked' }, action: 'add' },
  ]
  searchEndpoint(() => choices.slice(0, 2).map(({ tag }) => tag))
  render(<SelectorHarness membership choices={choices} select={jest.fn()} onClose={jest.fn()} />)
  const search = screen.getByRole('textbox', { name: 'Search tags' })
  fireEvent.change(search, { target: { value: 'di' } })
  expect(screen.queryByRole('button', { name: 'Move Southbound' })).not.toBeInTheDocument()
  fireEvent.change(search, { target: { value: 'directi' } })
  const southbound = await screen.findByRole('button', { name: 'Move Southbound' })
  const northbound = screen.getByRole('button', { name: 'Unavailable Northbound' })
  expect(
    southbound.compareDocumentPosition(northbound) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(northbound).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Direction|Waymarked/ })).not.toBeInTheDocument()
})

test('a failed selection keeps its query and a successful retry resets and closes it', async () => {
  const tag: TagDefinition = { ...baseTag, id: 'walk', name: 'Walk' }
  searchEndpoint(() => [tag])
  const select = jest.fn().mockImplementationOnce(() => {
    throw new Error('Try selecting Walk again.')
  })
  const close = jest.fn()
  const updateQuery = jest.fn()
  render(
    <SelectorHarness
      choices={[{ tag, action: 'move' }]}
      membership
      select={select}
      onClose={close}
      onQueryChange={updateQuery}
    />,
  )
  const search = screen.getByRole('textbox', { name: 'Search tags' })
  fireEvent.change(search, { target: { value: 'walk' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Move Walk' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Try selecting Walk again.')
  expect(search).toHaveValue('walk')
  expect(close).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Move Walk' }))
  expect(select).toHaveBeenLastCalledWith(tag)
  expect(updateQuery).toHaveBeenLastCalledWith('')
  expect(close).toHaveBeenCalledTimes(1)
  expect(search).toHaveValue('')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByText('Type at least 3 characters to search.')).toBeVisible()
})

test('a registry match can move directly beyond the current window', () => {
  const items = Array.from({ length: 146 }, (_, index) => ({ id: 'item-' + String(index + 1) }))
  const move = jest.fn()
  render(
    <OrderedTable
      items={items}
      itemName={(item) => item.id}
      render={(item) => item.id}
      onChange={move}
      matchItem={(item) => item.id === 'item-114'}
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
  const { rerender } = render(<RelationshipCollection count={5} load={load} />)
  expect(await screen.findByRole('link', { name: 'Forest hike' })).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Search linked entities' })).not.toBeInTheDocument()
  rerender(<RelationshipCollection count={6} load={load} />)
  const search = screen.getByRole('textbox', { name: 'Search linked entities' })
  fireEvent.change(search, { target: { value: 'forest' } })
  await waitFor(() => {
    expect(load).toHaveBeenLastCalledWith(
      { query: 'forest', offset: 0, limit: 25 },
      expect.any(AbortSignal),
    )
  })
  expect(search).toBeVisible()
})

test('inline relationship search preserves the total and finds links beyond the first five', () => {
  const links = Array.from({ length: 6 }, (_, index) => ({
    id: String(index),
    name: index === 5 ? 'Forest hike' : `Walk ${String(index + 1)}`,
    entity: 'hike' as const,
  }))
  const { rerender } = render(<RelationshipPanel links={links.slice(0, 5)} />)
  expect(screen.getAllByRole('link')).toHaveLength(5)
  expect(screen.queryByRole('textbox', { name: 'Search linked entities' })).toBeNull()

  rerender(<RelationshipPanel links={links} />)
  const search = screen.getByRole('textbox', { name: 'Search linked entities' })
  fireEvent.change(search, { target: { value: 'forest' } })
  expect(screen.getByText('Linked hikes · 6')).toBeVisible()
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(screen.getByRole('link', { name: 'Forest hike' })).toHaveAttribute(
    'href',
    '/admin/hikes/5',
  )
})

test('registry combines effective applicability and member search in global order', async () => {
  const base = { kind: 'tag', icon: 'tag', member_count: 0, matching_member: null } as const
  const rows: RegistryListingRow[] = [
    { ...base, id: 'hike', name: 'Hike only', applies_to: ['hike'] },
    {
      ...base,
      id: 'marking',
      kind: 'group',
      name: 'Marking',
      applies_to: ['trail', 'hiking_area'],
      member_count: 1,
      matching_member: 'Painted blaze',
    },
    { ...base, id: 'trail', name: 'Trail only', applies_to: ['trail'] },
    { ...base, id: 'global', name: 'Anywhere', applies_to: null },
    { ...base, id: 'area', name: 'Area only', applies_to: ['hiking_area'] },
    { ...base, id: 'open', kind: 'group', name: 'Open group', applies_to: null },
  ]
  const request = searchEndpoint((params) => {
    const entity = params.get('entity')
    const query = params.get('query')

    return rows.filter(
      (row) =>
        (!entity || !row.applies_to || row.applies_to.some((value) => value === entity)) &&
        (!query || row.matching_member?.toLowerCase() === query),
    )
  })
  render(<TagRegistry onDirtyChange={jest.fn()} />)
  const filter = screen.getByRole('combobox', { name: 'Entity type' })
  const paths = () =>
    screen
      .getAllByRole('link')
      .flatMap((link) => (link.dataset.primaryLink ? [link.getAttribute('href')] : []))
  function choose(name: string) {
    fireEvent.mouseDown(filter)
    fireEvent.click(screen.getByRole('option', { name }))
  }
  await screen.findByRole('link', { name: 'Hike only' })
  expect(filter).toHaveTextContent('All entity types')
  expect(paths()).toEqual([
    '/admin/tags/hike',
    '/admin/tags/groups/marking',
    '/admin/tags/trail',
    '/admin/tags/global',
    '/admin/tags/area',
    '/admin/tags/groups/open',
  ])
  choose('Trails')
  await screen.findByRole('link', { name: 'Trail only' })
  expect(paths()).toEqual([
    '/admin/tags/groups/marking',
    '/admin/tags/trail',
    '/admin/tags/global',
    '/admin/tags/groups/open',
  ])
  const search = screen.getByRole('textbox', { name: 'Search tags, groups and members' })
  fireEvent.change(search, { target: { value: 'painted blaze' } })
  await screen.findByText('Matches member: Painted blaze')
  expect(paths()).toEqual(['/admin/tags/groups/marking'])
  choose('Hikes')
  expect(await screen.findByText('No matches')).toBeVisible()
  expect(paths()).toEqual([])
  choose('Hiking areas')
  await screen.findByText('Matches member: Painted blaze')
  expect(paths()).toEqual(['/admin/tags/groups/marking'])
  fireEvent.change(search, { target: { value: '' } })
  await screen.findByRole('link', { name: 'Area only' })
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining('/listing?query=&entity=hiking_area'),
    expect.anything(),
  )
  expect(paths()).toEqual([
    '/admin/tags/groups/marking',
    '/admin/tags/global',
    '/admin/tags/area',
    '/admin/tags/groups/open',
  ])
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
  expect(screen.getAllByRole('listitem').every((row) => row.dataset.unsaved !== undefined)).toBe(
    true,
  )
  expect(screen.getByRole('button', { name: 'Save order' })).toBeVisible()

  const handle = screen.getByRole('button', { name: 'Reorder item at position 1' })
  fireEvent.keyDown(handle, { key: ' ' })
  fireEvent.keyDown(handle, { key: 'ArrowDown' })
  expect(screen.getAllByRole('listitem').some((row) => row.dataset.unsaved !== undefined)).toBe(
    false,
  )
  expect(
    screen.getByRole('button', { name: 'Save order' }).closest('[data-persistence]'),
  ).toHaveAttribute('data-persistence', 'saved')
})

test('icon selection displays the identifier inline and associates validation with the chooser', async () => {
  const change = jest.fn()
  render(<IconPicker value="mountain" onChange={change} error="Check the icon." />)
  const choose = screen.getByRole('button', { name: 'Choose an icon' })
  expect(screen.queryByRole('textbox', { name: 'Icon' })).not.toBeInTheDocument()
  expect(choose).toHaveAccessibleDescription(/Icon.*Required.*mountain.*Check the icon/)
  await act(async () => {
    fireEvent.click(choose)
    await import(
      /* webpackChunkName: 'admin-icon-picker' */ '@/app/admin/ui/IconPickerDialog/IconPickerDialog'
    )
  })
  const picker = screen.getByRole('dialog', { name: 'Choose an icon' })
  fireEvent.change(within(picker).getByRole('textbox', { name: 'Search icons' }), {
    target: { value: 'sign right' },
  })
  fireEvent.click(within(picker).getByRole('button', { name: 'sign right' }))
  fireEvent.click(within(picker).getByRole('button', { name: 'Use icon' }))
  expect(change).toHaveBeenCalledWith('sign-right')
})

test('ordinary tag glyphs share the same bounded geometry request', async () => {
  const mock = jest.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ zeppelin: ['M3 19l9 -14l9 14'] }),
  })
  globalThis.fetch = mock
  const { container } = render(
    <>
      <AdminSupportedIcon icon="zeppelin" size={16} />
      <AdminSupportedIcon icon="zeppelin" size={20} />
      <AdminSupportedIcon icon="tag" size={20} />
    </>,
  )
  expect(mock).toHaveBeenCalledTimes(1)
  expect(mock).toHaveBeenCalledWith(
    expect.stringMatching(/^\/assets\/tag-icons\/outline-[a-f0-9]{20}\.json$/),
  )
  await waitFor(() => {
    expect(container.querySelectorAll('path[d="M3 19l9 -14l9 14"]')).toHaveLength(2)
  })
})
