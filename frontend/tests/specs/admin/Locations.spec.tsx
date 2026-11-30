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
  const rows = Array.from({ length: 101 }, (_, index) => ({
    id: String(index),
    name: `Location ${String(index)}`,
    kind: index < 100 ? 'trail' : 'area',
    country_codes: ['SE'],
    regions: [],
    hike_count: index === 0 ? 1 : 0,
    track_collection_count: index === 0 ? 1 : 0,
  }))
  globalThis.fetch = jest.fn((input) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
      'http://localhost',
    )
    const offset = Number(url.searchParams.get('offset'))
    calls.push(url.pathname)
    const data = url.pathname.endsWith('/directory')
      ? rows
      : [
          {
            id: 'related',
            name: url.pathname.endsWith('/hikes') ? 'Named hike' : 'Named collection',
          },
        ]
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ items: data.slice(offset, offset + 100), total: data.length }),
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
  toggle('1 hike for Location 0', true)
  expect(await screen.findByRole('link', { name: 'Named hike' })).toHaveAttribute(
    'href',
    '/admin/hikes/related',
  )
  toggle('1 track collection for Location 0', true)
  expect(await screen.findByRole('link', { name: 'Named collection' })).toHaveAttribute(
    'href',
    '/admin/track-collections/related',
  )
  toggle('1 hike for Location 0', false)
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
  expect(screen.getByRole('link', { name: 'Location 0' })).toBeVisible()
})
