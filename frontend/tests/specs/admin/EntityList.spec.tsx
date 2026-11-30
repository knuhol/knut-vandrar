import { fireEvent, render, screen, within } from '@testing-library/react'
import { Refine } from '@refinedev/core'

import { dataProvider } from '@/admin/client'
import messages from '@/admin/messages/en.json'
import { EntityList } from '@/app/admin/ui/EntityList/EntityList'

const labels = messages.entityList
const hikes = [
  ...Array.from({ length: 240 }, (_, index) => ({
    id: `regular-${String(index)}`,
    title: `Walk ${String(index + 1).padStart(3, '0')}`,
    status: 'planned',
    published: true,
  })),
  {
    id: 'later-result',
    title: 'Winter crossing',
    status: 'aborted',
    published: false,
    context: 'Kungsleden',
    start_at: '2026-04-04T22:30:00Z',
    time_zone: 'Europe/Stockholm',
    distance_km: 32,
    thumbnail_url: '/api/hikes/later-result/cover-image?variant=card&v=abc',
  },
]

const previousFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = previousFetch
})

function renderHikes(data = hikes) {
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
      json: () => Promise.resolve({ items: rows.slice(start, end), total: rows.length }),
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

test('paginates a large list and searches beyond the loaded page', async () => {
  const { calls } = renderHikes()
  await screen.findByText('1–20 of 241 results')
  expect(calls[0].has('status')).toBe(false)
  expect(calls[0].get('sort')).toBe('recent')
  expect(screen.getAllByRole('listitem')).toHaveLength(20)
  expect(screen.queryByText(labels.reset)).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: messages.next }))
  await screen.findByText('21–40 of 241 results')
  expect(screen.getByRole('link', { name: 'Edit Walk 021' })).toBeVisible()

  const search = screen.getByRole('searchbox', { name: 'Search hikes' })
  fireEvent.change(search, { target: { value: '  winter  ' } })
  const row = await screen.findByRole('link', { name: 'Edit Winter crossing' })
  expect(calls.at(-1)?.get('q')).toBe('winter')
  expect(calls.at(-1)?.get('offset')).toBe('0')
  expect(row).toHaveAttribute('href', '/admin/hikes/later-result')
  expect(row).toHaveAccessibleDescription('Kungsleden · 5 Apr 2026 · 32 km Aborted Draft')
  expect(screen.getByRole('status')).toHaveTextContent(labels.result)
  expect(screen.queryByText('later-result')).not.toBeInTheDocument()

  const thumbnail = within(row).getByAltText('')
  expect(thumbnail).toHaveAttribute(
    'src',
    expect.stringMatching(
      /\/api\/admin\/backend\/hikes\/later-result\/cover-image\?variant=card&v=abc$/,
    ),
  )
  expect(thumbnail).toHaveAttribute('loading', 'lazy')
  fireEvent.error(thumbnail)
  expect(thumbnail).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: labels.reset }))
  await screen.findByText('1–20 of 241 results')
  expect(search).toHaveValue('')
  expect(search).toHaveFocus()
})

test('filter and sort are explicit, reset the page, and start fresh on return', async () => {
  const { calls, unmount } = renderHikes()
  await screen.findByText('1–20 of 241 results')
  select(labels.sort, labels.titleDescending)
  await screen.findByRole('link', { name: 'Edit Winter crossing' })
  expect(calls.at(-1)?.get('sort')).toBe('title-desc')
  fireEvent.click(screen.getByRole('button', { name: messages.next }))
  await screen.findByText('21–40 of 241 results')

  select(labels.lifecycle, messages.hikeWorkflow.aborted)
  await screen.findByRole('link', { name: 'Edit Winter crossing' })
  expect(calls.at(-1)?.get('status')).toBe('aborted')
  expect(calls.at(-1)?.get('offset')).toBe('0')
  expect(screen.getByRole('combobox', { name: /Hike status/ })).toHaveTextContent('Aborted')
  expect(screen.getByRole('status')).toHaveTextContent(labels.result)

  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
  await screen.findByText('1–20 of 241 results')
  expect(screen.getByRole('combobox', { name: /Hike status/ })).toHaveTextContent(
    labels.allStatuses,
  )

  select(labels.lifecycle, messages.hikeWorkflow.aborted)
  await screen.findByRole('link', { name: 'Edit Winter crossing' })
  unmount()
  renderHikes()
  await screen.findByText('1–20 of 241 results')
  expect(screen.getByRole('combobox', { name: /Hike status/ })).toHaveTextContent(
    labels.allStatuses,
  )
  expect(screen.getByRole('combobox', { name: /Sort by/ })).toHaveTextContent(labels.recent)
})

test('distinguishes an empty collection from a search with no matches', async () => {
  const { unmount } = renderHikes([])
  expect(await screen.findByText(messages.noRecordsYet)).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('0 results')
  unmount()

  renderHikes()
  await screen.findByText('1–20 of 241 results')
  const search = screen.getByRole('searchbox', { name: 'Search hikes' })
  fireEvent.change(search, { target: { value: 'no such hike' } })
  expect(await screen.findByText(labels.noMatches)).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('0 results')
  expect(screen.queryByText(messages.noRecordsYet)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: labels.reset })).toBeVisible()
})
