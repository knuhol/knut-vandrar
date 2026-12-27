import { Refine } from '@refinedev/core'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { LocationNavigation } from '@/app/admin/ui/Locations/LocationNavigation'
import { Locations } from '@/app/admin/ui/Locations/Locations'
import { AdminNavigate } from '@/app/admin/ui/useAdminNavigate'
import { dataProvider } from '@/admin/client'
import { editorDirectoryContext } from '@/admin/editorNavigation'
import { resources } from '@/admin/resources'

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})

test('shows every location across API pages and loads only the relationships opened by the editor', async () => {
  const calls: string[] = []
  const offsets: number[] = []
  const rows = [0, 100].map((index) => ({
    id: String(index),
    name: `Location ${String(index)}`,
    kind: index < 100 ? 'trail' : 'area',
    country_codes: ['SE'],
    hike_count: index === 0 ? 2 : 0,
    track_collection_count: index === 0 ? 1 : 0,
    single_track_collection: index === 0 ? { id: 'related', name: 'Named collection' } : null,
  }))
  globalThis.fetch = jest.fn((input) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
      'http://localhost',
    )
    const offset = Number(url.searchParams.get('offset'))
    calls.push(url.pathname)
    const directory = url.pathname.endsWith('/directory')
    if (directory) {
      offsets.push(offset)
    }
    const items = directory
      ? // Only representative rows are needed to exercise both directory pages.
        [rows[offset === 0 ? 0 : 1]]
      : [
          {
            id: 'related',
            name: 'Named hike',
          },
          { id: 'another', name: 'Another hike' },
        ]

    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ items, total: directory ? 101 : 2 }),
    } as Response)
  })
  const resource = resources.find((item) => item.name === 'locations')
  if (!resource) {
    throw new Error('Locations resource missing')
  }
  render(
    <Refine dataProvider={dataProvider} options={{ disableTelemetry: true }}>
      <Locations resource={resource} />
    </Refine>,
  )
  expect(await screen.findByRole('link', { name: 'Location 100' })).toHaveAttribute(
    'href',
    '/admin/locations/100',
  )
  expect(offsets).toEqual([0, 100])
  expect(calls.every((path) => path.endsWith('/directory'))).toBe(true)
  expect(screen.queryByRole('searchbox')).toBeNull()
  const toggle = (label: string, open: boolean) => {
    const details = screen.getByLabelText(label).closest('details')
    if (!details) {
      throw new Error('Missing relationship disclosure')
    }
    details.open = open
    fireEvent(details, new Event('toggle'))
  }
  expect(screen.getByRole('link', { name: 'Named collection' })).toHaveAttribute(
    'href',
    '/admin/track-collections/related',
  )
  expect(screen.queryByLabelText('1 route template for Location 0')).toBeNull()
  toggle('2 hikes for Location 0', true)
  expect(await screen.findByRole('link', { name: 'Named hike' })).toHaveAttribute(
    'href',
    '/admin/hikes/related',
  )
  toggle('2 hikes for Location 0', false)
  expect(screen.queryByText('Named hike')).toBeNull()
  expect(screen.getByText('Named collection')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Location list options' }))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: 'Location 100' } })
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Location type' }))
  fireEvent.click(screen.getByRole('option', { name: 'Hiking areas' }))
  fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Sort by' }))
  fireEvent.click(screen.getByRole('option', { name: 'Name Z–A' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  expect(screen.queryByText('Location 0')).toBeNull()
  expect(screen.getByRole('link', { name: 'Location 100' })).toHaveAttribute(
    'href',
    '/admin/locations/100?sort=title-desc&q=Location+100&status=area',
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Reset list' }))
  expect(await screen.findByRole('link', { name: 'Location 0' })).toBeVisible()
})

test('uses the complete directory order across pages and groups, and carries the active section', async () => {
  const firstPage = [
    { id: 'trail-alder', name: 'Alder ridge', kind: 'trail' },
    { id: 'area-cedar', name: 'Cedar ridge', kind: 'area' },
    { id: 'trail-pine', name: 'Pine ridge', kind: 'trail' },
  ]
  const lastPage = [
    { id: 'area-spruce', name: 'Spruce ridge', kind: 'area' },
    { id: 'trail-willow', name: 'Willow ridge', kind: 'trail' },
    { id: 'other', name: 'Zebra meadow', kind: 'area' },
  ]
  function response(items: typeof firstPage) {
    return { ok: true, json: () => Promise.resolve({ items, total: 103 }) } as Response
  }
  const last = Promise.withResolvers<Response>()
  const requestedOffset = (url: string) =>
    new URL(url, 'http://localhost').searchParams.get('offset')
  const fetchDirectory = jest.fn((url: string) =>
    requestedOffset(url) === '100' ? last.promise : Promise.resolve(response(firstPage)),
  )
  globalThis.fetch = (input) =>
    fetchDirectory(typeof input === 'string' || input instanceof URL ? input.toString() : input.url)
  const navigate = jest.fn()
  function editor(id: string, search = '') {
    const { options } = editorDirectoryContext('locations', new URLSearchParams(search))

    return (
      <Refine dataProvider={dataProvider} options={{ disableTelemetry: true }}>
        <AdminNavigate.Provider value={navigate}>
          <EditorSections initialSection="geography">
            <LocationNavigation id={id} options={options} />
          </EditorSections>
        </AdminNavigate.Provider>
      </Refine>
    )
  }
  const left = () => fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
  const right = () => fireEvent.keyDown(document.body, { key: 'ArrowRight' })

  const { rerender } = render(editor('trail-willow'))
  await waitFor(() => {
    expect(fetchDirectory).toHaveBeenCalledTimes(2)
  })
  expect(right()).toBe(true)
  expect(navigate).not.toHaveBeenCalled()
  await act(async () => {
    last.resolve(response(lastPage))
    await last.promise
  })
  await waitFor(() => {
    expect(left()).toBe(false)
  })
  expect(right()).toBe(false)
  expect(navigate.mock.calls).toEqual([
    ['/admin/locations/trail-pine?section=geography', undefined],
    ['/admin/locations/area-cedar?section=geography', undefined],
  ])
  expect(fetchDirectory.mock.calls.map(([url]) => requestedOffset(url))).toEqual(['0', '100'])

  const filter = 'sort=title-desc&q=RIDGE&status=area'
  navigate.mockClear()
  rerender(editor('area-spruce', filter))
  expect(left()).toBe(true)
  expect(right()).toBe(false)
  expect(navigate).toHaveBeenCalledWith(
    '/admin/locations/area-cedar?sort=title-desc&q=RIDGE&status=area&section=geography',
    undefined,
  )
  navigate.mockClear()
  rerender(editor('area-cedar', filter))
  expect(right()).toBe(true)
  rerender(editor('other', filter))
  expect(left()).toBe(true)
  expect(right()).toBe(true)
  expect(navigate).not.toHaveBeenCalled()
})
