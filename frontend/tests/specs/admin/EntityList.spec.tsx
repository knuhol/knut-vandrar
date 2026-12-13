import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Refine } from '@refinedev/core'

import { dataProvider } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { EntityList } from '@/app/admin/ui/EntityList/EntityList'

const labels = messages.entityList
const winterHike = {
  id: 'later-result',
  title: 'Winter crossing',
  status: 'aborted',
  published: false,
  context: 'Kungsleden',
  relations: [{ id: 'trail-id', name: 'Kungsleden', entity: 'trail', role: 'location' }],
  start_at: '2026-04-04T22:30:00Z',
  time_zone: 'Europe/Stockholm',
  distance_km: 32,
  thumbnail_url: '/api/hikes/later-result/cover-image?variant=card&v=abc',
}
const plannedHikes = Array.from({ length: 200 }, (_, index) => ({
  id: `regular-${String(index)}`,
  title: `Walk ${String(index + 1).padStart(3, '0')}`,
  status: 'planned',
  published: true,
  relations: [],
}))

const previousFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = previousFetch
})

function renderHikes(
  data: ((typeof plannedHikes)[number] | typeof winterHike)[] = [plannedHikes[0], winterHike],
  completeSearch?: Promise<void>,
) {
  const calls: URLSearchParams[] = []
  globalThis.fetch = jest.fn((input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === 'string' || input instanceof URL ? input : input.url,
      'http://localhost',
    )
    expect(url.pathname).toBe('/api/admin/backend/admin-listings/hikes')
    calls.push(url.searchParams)
    const status = url.searchParams.get('status')
    const term = url.searchParams.get('q')?.toLowerCase()
    const rows = data.filter(
      (row) =>
        (!status || row.status === status) && (!term || row.title.toLowerCase().includes(term)),
    )
    if (url.searchParams.get('sort') === 'title-desc') {
      rows.reverse()
    }
    const start = Number(url.searchParams.get('offset'))
    const end = start + Number(url.searchParams.get('limit'))

    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => {
        if (term && completeSearch) {
          await completeSearch
        }
        return { items: rows.slice(start, end), total: rows.length }
      },
    } as Response)
  })
  const view = render(
    <Refine dataProvider={dataProvider} options={{ disableTelemetry: true }}>
      <EntityList resource="hikes" label="Hikes" />
    </Refine>,
  )

  return { ...view, calls }
}

function select(label: string, value: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: new RegExp(label) }))
  fireEvent.click(screen.getByRole('option', { name: value }))
}

function options() {
  fireEvent.click(screen.getByRole('button', { name: messages.directories.options }))
  return within(screen.getByRole('dialog'))
}

test('appends bounded pages on demand', async () => {
  const { calls } = renderHikes([...plannedHikes, winterHike])
  await screen.findByText('Walk 001')
  expect(screen.queryByText('Walk 101')).not.toBeInTheDocument()
  expect(calls.map((query) => query.get('offset'))).toEqual(['0'])
  fireEvent.click(screen.getByRole('button', { name: messages.loadMoreRecords }))
  await screen.findByText('Walk 101')
  expect(screen.queryByText(winterHike.title)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: messages.loadMoreRecords }))
  await screen.findByText(winterHike.title)
  expect(screen.getByText('Walk 001')).toBeInTheDocument()
  expect(screen.getByText('Walk 200')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: messages.loadMoreRecords })).not.toBeInTheDocument()
  expect(calls.map((query) => query.get('offset'))).toEqual(['0', '100', '200'])
})

test('renders hike metadata, native destinations and the missing-cover fallback', async () => {
  renderHikes([winterHike])
  const link = await screen.findByRole('link', { name: winterHike.title })
  expect(link).toHaveAttribute('href', '/admin/hikes/later-result')
  expect(screen.queryByText(messages.published)).not.toBeInTheDocument()
  const row = within(link.closest('li') ?? document.body)
  expect(row.getByText('Aborted')).toBeVisible()
  expect(row.getByText('Draft')).toBeVisible()
  expect(row.getByText('5 Apr 2026')).toBeVisible()
  expect(row.queryByText('32 km')).not.toBeInTheDocument()
  expect(row.getByRole('link', { name: 'Kungsleden' })).toHaveAttribute(
    'href',
    '/admin/locations/trail-id',
  )
  const cover = row.getByAltText('')
  expect(cover).toHaveAttribute('src', expect.stringContaining('/cover-image?variant=card&v=abc'))
  const thumbnail = cover.parentElement
  fireEvent.error(cover)
  expect(cover).not.toBeInTheDocument()
  expect(thumbnail?.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument()
})

test('search finds a hike outside the initially loaded page', async () => {
  const response = Promise.withResolvers<void>()
  const { calls } = renderHikes([...plannedHikes.slice(0, 100), winterHike], response.promise)
  await screen.findByText('Walk 001')
  expect(screen.queryByText(winterHike.title)).not.toBeInTheDocument()
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  const dialog = options()
  const dialogElement = screen.getByRole('dialog')
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: ' winter ' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }))
  await act(async () => {
    response.resolve()
    await response.promise
  })
  const result = await screen.findByText(winterHike.title)
  await waitFor(() => {
    expect(dialogElement).not.toBeInTheDocument()
  })
  expect(calls.at(-1)?.get('q')).toBe('winter')
  expect(screen.getByRole('status')).toHaveTextContent('winter')
  expect(screen.getAllByRole('listitem')).toEqual([result.closest('li')])
  fireEvent.click(screen.getByRole('button', { name: labels.reset }))
  expect(await screen.findByText('Walk 001')).toBeVisible()
})

test('filters and sorts are visible when applied and reset on history restoration', async () => {
  const { calls } = renderHikes()
  await screen.findByRole('link', { name: 'Walk 001' })
  const dialog = options()
  select(labels.lifecycle, messages.hikeWorkflow.aborted)
  select(labels.sort, labels.titleDescending)
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }))
  await screen.findByRole('link', { name: 'Winter crossing' })
  expect(screen.getByRole('status')).toHaveTextContent('1 result · Aborted · Name Z–A')
  expect(calls.at(-1)?.get('status')).toBe('aborted')
  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
  expect(await screen.findByRole('link', { name: 'Walk 001' })).toBeVisible()
  expect(screen.queryByRole('status')).toBeNull()
})

test('distinguishes an empty collection from a filtered result', async () => {
  renderHikes([])
  expect(await screen.findByText(messages.noRecordsYet)).toBeVisible()
  const dialog = options()
  fireEvent.change(dialog.getByRole('searchbox'), { target: { value: 'absent' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Done' }))
  expect(await screen.findByText(labels.noMatches)).toBeVisible()
  expect(await screen.findByRole('status')).toHaveTextContent('0 results')
})

test('keeps ongoing and upcoming separate from descending local calendar years', async () => {
  const base = plannedHikes[0]
  renderHikes([
    { ...base, id: 'active', title: 'Walking', status: 'ongoing' },
    { ...base, id: 'planned', title: 'Next trip', status: 'planned' },
    {
      ...base,
      id: 'last',
      title: 'Last year',
      status: 'completed',
      start_at: '2025-03-10T00:00:00Z',
    },
    {
      ...base,
      id: 'first',
      title: 'Local new year',
      status: 'completed',
      start_at: '2025-12-31T23:30:00Z',
      time_zone: 'Europe/Stockholm',
    },
  ])
  await screen.findByRole('link', { name: 'Walking' })
  expect(
    screen.getAllByRole('heading', { level: 2 }).map((element) => element.textContent),
  ).toEqual(['Ongoing', 'Upcoming', '2026', '2025'])
  expect(
    within(screen.getByRole('region', { name: '2026' })).getByRole('link', {
      name: 'Local new year',
    }),
  ).toBeVisible()
})
