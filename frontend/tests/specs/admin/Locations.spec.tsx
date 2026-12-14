import { Refine } from '@refinedev/core'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { Locations } from '@/app/admin/ui/Locations/Locations'
import { dataProvider } from '@/admin/client'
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
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  expect(screen.queryByText('Location 0')).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'Reset list' }))
  expect(await screen.findByRole('link', { name: 'Location 0' })).toBeVisible()
})
