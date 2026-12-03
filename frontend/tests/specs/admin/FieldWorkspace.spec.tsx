import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { FieldHikeOverview, LiveTracking } from '@/app/admin/field/FieldReadings'
import { fieldHikingStatistics, relativeNightDate } from '@/app/admin/field/fieldPresentation'
import { FieldWorkspace } from '@/app/admin/field/FieldWorkspace'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation'
import { api } from '@/admin/client'
import type { FieldNight, FieldPoi, FieldWorkspaceRead, OngoingFieldHike } from '@/admin/field'
import messages from '@/admin/messages/en.json'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))

const labels = messages.field
const night: FieldNight = {
  id: 'night',
  revision: 'original',
  number: 1,
  date: '2026-09-17',
  confirmed: true,
  ongoing: true,
  attention: true,
  arrival_at: '2026-09-18T02:00:00Z',
  departure_at: null,
  accommodation_type: 'tent',
  name: null,
  has_detection_location: true,
}
const hike: OngoingFieldHike = {
  id: 'hike',
  name: 'Walk',
  time_zone: 'UTC',
  recorded_nights: 1,
  attention: [night],
  last_night: night,
  last_departure_at: null,
  tracking: { on: true, interval_minutes: 10, last_point: night.arrival_at },
  stages: null,
}
const poi: FieldPoi = {
  latitude: 59,
  longitude: 15,
  name: 'Trail shelter',
  distance_metres: 5,
  accommodation_type: 'shelter',
  location_status: 'land',
  automatic: true,
}
const snapshot = {
  ongoing: hike,
  planned: [],
  discovery: { ongoing: true, armed_at: null, can_arm: false },
  test: {},
  configuration_revision: 'configuration',
  connection_revision: 'connection',
} satisfies FieldWorkspaceRead

test.each([
  [messages.confirmActions.complete.button, 'completed'],
  [messages.confirmActions.cancelFieldHike.button, 'aborted'],
])('%s requires the hike name and an explicit press', async (action, status) => {
  const request = jest
    .mocked(api)
    .mockImplementation((path) => Promise.resolve(path.endsWith('/finish') ? null : snapshot))
  render(
    <>
      <AdminConfirmation />
      <FieldWorkspace onDirtyChange={jest.fn()} />
    </>,
  )

  async function openDialog() {
    fireEvent.click(await screen.findByRole('button', { name: labels.actions }))
    fireEvent.click(await screen.findByRole('menuitem', { name: action }))
    return within(await screen.findByRole('dialog'))
  }

  let dialog = await openDialog()
  await waitFor(() => {
    expect(dialog.getByRole('button', { name: labels.goBack })).toHaveFocus()
  })
  let input = dialog.getByRole('textbox', { name: labels.confirmHikeName })
  expect(dialog.getByText(/“Walk”.*stop live tracking/)).toBeVisible()
  expect(dialog.getByRole('button', { name: action })).toBeDisabled()
  fireEvent.change(input, { target: { value: 'walk' } })
  expect(dialog.getByRole('button', { name: action })).toBeDisabled()
  fireEvent.change(input, { target: { value: 'Walk' } })
  fireEvent.click(dialog.getByRole('button', { name: labels.goBack }))
  expect(request.mock.calls.some(([, method]) => method === 'POST')).toBe(false)
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  dialog = await openDialog()
  input = dialog.getByRole('textbox', { name: labels.confirmHikeName })
  expect(input).toHaveValue('')
  fireEvent.change(input, { target: { value: '  Walk  ' } })
  const confirm = dialog.getByRole('button', { name: action })
  expect(confirm).toBeEnabled()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(request.mock.calls.some(([, method]) => method === 'POST')).toBe(false)
  fireEvent.click(confirm)
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith('admin/field/hike/finish', 'POST', { status })
  })
})

test('ongoing confirmed nights can be reviewed before departure', async () => {
  let reviewed = false
  const request = jest.mocked(api).mockImplementation((path, method) => {
    if (method === 'PUT') {
      reviewed = true
      return Promise.resolve(null)
    }
    if (path.endsWith('/pois')) {
      return Promise.resolve([])
    }
    return Promise.resolve({
      ...snapshot,
      ongoing: { ...hike, attention: reviewed ? [] : [night] },
    })
  })
  render(<FieldWorkspace onDirtyChange={jest.fn()} />)
  await screen.findByText(labels.noMatches)
  expect(screen.getByText(new RegExp(labels.ongoingStay))).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: labels.reviewNight }))
  expect(request).toHaveBeenCalledWith(
    'admin/field/hike/nights/night',
    'PUT',
    expect.objectContaining({ revision: night.revision }),
  )
  expect(await screen.findByText(labels.allReviewed)).toBeVisible()
  expect(screen.getByText(new RegExp(labels.ongoingStay))).toBeVisible()
})

test.each([
  ['2026-03-28T22:59:59Z', 'Today'],
  ['2026-03-28T23:00:00Z', 'Yesterday'],
  ['2026-03-29T22:00:00Z', '2 days ago'],
  ['2026-03-30T22:00:00Z', '3 days ago'],
])('uses Stockholm calendar dates across the spring clock change at %s', (now, label) => {
  expect(relativeNightDate('2026-03-28T22:59:00Z', Date.parse(now), 'Europe/Stockholm')).toBe(label)
})

test('a replay updates the relative date at local midnight and keeps unsaved accommodation', async () => {
  jest.useFakeTimers()
  try {
    jest.setSystemTime(new Date('2026-12-03T12:00:00Z'))
    let time = '2026-03-28T22:59:30Z'
    const activeNight: FieldNight = {
      ...night,
      date: '2026-03-28',
      arrival_at: '2026-03-28T22:30:00Z',
    }
    jest.mocked(api).mockImplementation((path) =>
      Promise.resolve(
        path.endsWith('/pois')
          ? []
          : {
              ...snapshot,
              ongoing: {
                ...hike,
                attention: [activeNight],
                time_zone: 'Europe/Stockholm',
                replay: { time, status: 'running', speed: 60 },
              },
            },
      ),
    )
    render(<FieldWorkspace onDirtyChange={jest.fn()} />)
    expect(await screen.findByText('Today')).toBeVisible()
    await screen.findByText(labels.noMatches)
    const input = screen.getByRole('textbox', { name: labels.name })
    fireEvent.change(input, { target: { value: 'My trail camp' } })

    time = '2026-03-28T23:00:00Z'
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(screen.getByText('Yesterday')).toBeVisible()
    expect(screen.getByText('Sat, 28 Mar 2026')).toBeVisible()
    expect(input).toHaveValue('My trail camp')
  } finally {
    jest.useRealTimers()
  }
})

test('selecting the same POI again and polling preserve accommodation edits and snapping', async () => {
  jest.useFakeTimers()
  try {
    let activeNight: FieldNight = { ...night, confirmed: false }
    const request = jest.mocked(api).mockImplementation((path, method) => {
      if (path.endsWith('/pois')) {
        return Promise.resolve([poi])
      }
      if (method === 'PUT') {
        return Promise.resolve(null)
      }
      return Promise.resolve({
        ...snapshot,
        ongoing: { ...hike, attention: [activeNight], last_night: activeNight },
      })
    })
    render(<FieldWorkspace onDirtyChange={jest.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: labels.snap }))
    const name = screen.getByRole('textbox', { name: labels.name })
    fireEvent.change(name, { target: { value: 'My trail camp' } })
    fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.kind }))
    fireEvent.click(screen.getByRole('option', { name: messages.overnightTypes.tent }))
    fireEvent.click(screen.getByRole('button', { name: labels.selected }))
    expect(name).toHaveValue('My trail camp')

    activeNight = {
      ...activeNight,
      confirmed: true,
    }
    await act(() => jest.advanceTimersByTimeAsync(10_000))
    expect(screen.getByText(labels.unreviewed)).toBeVisible()
    expect(name).toHaveValue('My trail camp')
    fireEvent.click(screen.getByRole('button', { name: labels.reviewNight }))
    expect(request).toHaveBeenCalledWith('admin/field/hike/nights/night', 'PUT', {
      revision: night.revision,
      name: 'My trail camp',
      accommodation_type: 'tent',
      snap: { latitude: poi.latitude, longitude: poi.longitude },
    })
    await act(() => Promise.resolve())
  } finally {
    jest.useRealTimers()
  }
})

test.each([
  ['Svartå', 'Sixtorp', 'Svartå – Sixtorp · Stage 14'],
  ['Sixtorp', 'Svartå', 'Sixtorp – Svartå · Stage 14'],
  [null, null, 'Bergslagsleden 14'],
])('displays the current stage with start %s and end %s', (start, end, description) => {
  render(
    <FieldHikeOverview
      statistics={fieldHikingStatistics(undefined, 0)}
      stages={{
        completed: 0,
        total: 1,
        recorded_km: null,
        planned_km: 12,
        current: { start, end, name: 'Bergslagsleden 14', number: '14' },
      }}
    />,
  )
  expect(screen.getByText(description)).toBeVisible()
})

test('a stageless hike uses the canonical progress metrics and puts speed in live tracking', () => {
  const progress = {
    first_recorded_at: '2026-09-17T10:00:00Z',
    latest_recorded_at: '2026-09-19T09:55:00Z',
    average_metres_per_day: 30_000,
    walking_metres_per_hour: 4000,
    current_walking_metres_per_hour: 4200,
    tracking_interval_minutes: 10,
    completed: 60_000,
    remaining: 8000,
  }
  const now = Date.parse('2026-09-19T10:00:00Z')
  const statistics = fieldHikingStatistics(progress, now)
  render(
    <>
      <FieldHikeOverview progress={progress} statistics={statistics} />
      <LiveTracking tracking={hike.tracking} now={now} walkingSpeed={statistics.walkingSpeed} />
    </>,
  )

  const overview = within(screen.getByRole('region', { name: labels.overview }))
  expect(overview.getByText('30 km/day')).toBeVisible()
  expect(overview.getByText('2 h 30 m')).toBeVisible()
  expect(overview.getByText('2 days 0 hours')).toBeVisible()
  expect(overview.queryByRole('progressbar')).toBeNull()
  expect(overview.queryByText(labels.walkingSpeed)).toBeNull()
  expect(
    within(screen.getByRole('region', { name: labels.liveTracking })).getByText('4.2 km/h'),
  ).toBeVisible()
  expect(
    fieldHikingStatistics(
      { ...progress, average_metres_per_day: null, tracking_interval_minutes: null },
      now,
    ),
  ).toMatchObject({ estimate: undefined, walkingSpeed: undefined, elapsedTime: '2 days 0 hours' })
})

test('the overview leads with distance and elapsed, then stages and expedition statistics', () => {
  const start = 'Svartå visitor centre via the southern trail entrance'
  const end = 'Sixtorp through the nature reserve and around the eastern shore'
  render(
    <FieldHikeOverview
      stages={{
        completed: 13,
        total: 14,
        current: { start, end, number: '14', name: null },
        recorded_km: 124.4,
        planned_km: 286.6,
      }}
      statistics={{
        elapsedTime: '7 days 21 hours',
        averageProgress: '30 km/day',
        walkingSpeed: undefined,
        estimate: { value: '5 days', unit: 'days' },
      }}
    />,
  )

  const overview = within(screen.getByRole('region', { name: labels.overview }))
  const order = [
    overview.getByText('124.4 / 286.6 km'),
    overview.getByText('7 days 21 hours'),
    overview.getByRole('progressbar', { name: labels.stages }),
    overview.getByText(`${start} – ${end} · Stage 14`),
    overview.getByText('30 km/day'),
  ]
  for (const [index, node] of order.slice(1).entries()) {
    expect(
      order[index].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  }
  expect(overview.getByText(labels.distance)).toBeVisible()
})
