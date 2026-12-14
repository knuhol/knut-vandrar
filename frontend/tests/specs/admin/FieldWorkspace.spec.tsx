import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { FieldHikeOverview, LiveTracking } from '@/app/admin/field/FieldReadings/FieldReadings'
import { fieldHikingStatistics, relativeNightDate } from '@/app/admin/field/fieldPresentation'
import { FieldWorkspace } from '@/app/admin/field/FieldWorkspace/FieldWorkspace'
import { OvernightOverview } from '@/app/admin/field/OvernightOverview/OvernightOverview'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import { ApiError, api } from '@/admin/client'
import type * as AdminClient from '@/admin/client'
import type { FieldNight, FieldPoi, FieldWorkspaceRead, OngoingFieldHike } from '@/admin/field'
import messages from '@/admin/messages/en.json'

jest.mock('@/admin/client', () => ({
  ...jest.requireActual<typeof AdminClient>('@/admin/client'),
  api: jest.fn(),
}))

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
  has_active_night: true,
  last_departure_at: null,
  tracking: {
    polling_health: 'healthy',
    poll_error: null,
    interval_minutes: 10,
    last_point: night.arrival_at,
  },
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
  polling: {
    as_of: '2026-09-18T02:05:10Z',
    mode: 'ongoing',
    health: 'healthy',
    outcome: 'empty',
    attempt_age_seconds: 10,
    success_age_seconds: 10,
    interval_seconds: 120,
    covered_until: '2026-09-18T02:05:00Z',
    next_attempt_at: '2026-09-18T02:07:00Z',
  },
  planned: [],
  discovery: { ongoing: true, armed_at: null, can_arm: false },
  test: {},
  configuration_revision: 'configuration',
  connection_revision: 'connection',
} satisfies FieldWorkspaceRead

test('armed discovery identifies a rate limit and keeps aging the last success while offline', async () => {
  jest.useFakeTimers()
  try {
    const retry = '2026-09-18T03:05:00Z'
    const armed = {
      ...snapshot,
      ongoing: null,
      discovery: { ongoing: false, armed_at: night.arrival_at, can_arm: true },
      polling: {
        ...snapshot.polling,
        mode: 'armed',
        health: 'failed',
        outcome: 'backoff',
        success_age_seconds: 300,
        next_attempt_at: retry,
      },
    } satisfies FieldWorkspaceRead
    jest.mocked(api).mockResolvedValueOnce(armed).mockRejectedValue(new Error('Offline'))
    render(<FieldWorkspace onDirtyChange={jest.fn()} />)
    const panel = within(await screen.findByRole('region', { name: labels.discovery }))
    expect(panel.getByText(messages.garmin.armed)).toBeVisible()
    expect(panel.getByText(labels.failed)).toBeVisible()
    expect(panel.getByText(messages.garmin.pollResults.backoff)).toBeVisible()
    expect(panel.getByText('2 min')).toBeVisible()
    expect(panel.getByText('5 minutes ago')).toBeVisible()
    expect(panel.getByText(messages.garmin.retryDue)).toBeVisible()
    const formatted = adminDateTimeFormatter({ seconds: true })
    expect(panel.getByText(formatted.format(Date.parse(retry)))).toBeVisible()
    expect(
      panel.getByText(formatted.format(Date.parse(snapshot.polling.covered_until))),
    ).toBeVisible()
    await act(async () => {
      await jest.advanceTimersByTimeAsync(61_000)
    })
    expect(screen.getByText('Offline')).toBeVisible()
    expect(panel.getByText('6 minutes ago')).toBeVisible()
  } finally {
    jest.useRealTimers()
  }
})

test('live point age uses elapsed time from the server snapshot on a slow device clock', () => {
  const readAt = Date.parse('2026-09-18T02:01:00Z')
  const polling = { ...snapshot.polling, as_of: '2026-09-18T02:16:00Z', readAt }
  const view = render(<LiveTracking tracking={hike.tracking} now={readAt} polling={polling} />)
  expect(screen.getByText('16 / 10 min · Point overdue')).toBeVisible()
  view.rerender(
    <LiveTracking tracking={hike.tracking} now={readAt + 5 * 60_000} polling={polling} />,
  )
  expect(screen.getByText('21 / 10 min · Point stale')).toBeVisible()
})

test('stale polling keeps the previous result separate from the health warning', () => {
  const now = Date.parse(snapshot.polling.covered_until)
  const polling = { ...snapshot.polling, health: 'stale' as const, readAt: now }
  render(
    <LiveTracking
      tracking={{ ...hike.tracking, polling_health: 'stale' }}
      polling={polling}
      now={now}
    />,
  )
  expect(screen.getByText(messages.garmin.pollStale)).toBeVisible()
  expect(screen.getByText(messages.garmin.pollResults.empty)).toBeVisible()
  expect(screen.getByText(labels.stale)).toBeVisible()
  expect(screen.getByRole('link', { name: labels.settings })).toBeVisible()
})

test.each(['authentication_failed', 'feed_failed', 'internal_failed'] as const)(
  'Field distinguishes %s from a successful poll without new points',
  (outcome) => {
    const now = Date.parse(snapshot.polling.covered_until)
    const polling = { ...snapshot.polling, readAt: now }
    const tracking = { ...hike.tracking, polling_health: 'failed' as const }
    const view = render(
      <LiveTracking
        tracking={tracking}
        now={now}
        polling={{ ...polling, health: 'failed', outcome, success_age_seconds: null }}
      />,
    )
    expect(screen.getByText(messages.garmin.pollResults[outcome])).toBeVisible()
    expect(screen.getByText('—')).toBeVisible()
    view.rerender(<LiveTracking tracking={hike.tracking} now={now} polling={polling} />)
    expect(screen.getByText(messages.garmin.pollResults.empty)).toBeVisible()
    expect(screen.queryByText(messages.garmin.pollResults[outcome])).not.toBeInTheDocument()
  },
)

test('a failed connection retest blocks discovery without preventing a planned start', async () => {
  const verified = {
    ...snapshot,
    ongoing: null,
    can_start_live: true,
    planned: [{ id: 'planned', name: 'Planned hike', time_zone: 'UTC', planned_start_at: null }],
    discovery: { ongoing: false, armed_at: null, can_arm: true },
    test: {
      result: { status: 'empty', tested_at: new Date().toISOString() },
      valid_until: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    },
  } satisfies FieldWorkspaceRead
  jest
    .mocked(api)
    .mockImplementation((path) =>
      path.endsWith('/connection-test')
        ? Promise.reject(new Error('Connection interrupted'))
        : Promise.resolve(verified),
    )
  render(<FieldWorkspace onDirtyChange={jest.fn()} />)
  const start = await screen.findByRole('button', {
    name: messages.confirmActions.startHike.button,
  })
  expect(start).toBeEnabled()
  expect(screen.getByRole('button', { name: labels.arm })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: new RegExp(labels.fieldTest) }))
  fireEvent.click(await screen.findByRole('button', { name: messages.garmin.test }))
  expect(await screen.findByText('Connection interrupted')).toBeVisible()
  expect(start).toBeEnabled()
  expect(screen.getByRole('button', { name: labels.arm })).toBeDisabled()
})

test('a rejected snap refreshes nearby results and keeps the overnight draft', async () => {
  const replacement = { ...poi, latitude: 59.005, name: 'Updated shelter' }
  let stale = false
  const request = jest.mocked(api).mockImplementation((path, method) => {
    if (method === 'PUT') {
      if (stale) {
        return Promise.resolve(null)
      }
      stale = true

      return Promise.reject(
        new ApiError('Choose an accommodation from the current nearby results.', 422),
      )
    }
    return Promise.resolve(path.endsWith('/pois') ? [stale ? replacement : poi] : snapshot)
  })
  render(<FieldWorkspace onDirtyChange={jest.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: labels.snap }))
  const name = screen.getByRole('textbox', { name: labels.name })
  fireEvent.change(name, { target: { value: 'My camp' } })
  fireEvent.click(screen.getByRole('button', { name: labels.reviewNight }))
  expect(await screen.findByText(replacement.name)).toBeVisible()
  expect(name).toHaveValue('My camp')
  expect(screen.getByRole('alert')).toHaveTextContent(labels.snapUnavailable)
  expect(screen.queryByText(labels.snapOnSave)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: labels.reviewNight }))
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith(
      'admin/field/hike/nights/night',
      'PUT',
      expect.objectContaining({ name: 'My camp', snap: null }),
    )
  })
})

test.each([
  [messages.confirmActions.complete.button, 'completed'],
  [messages.confirmActions.cancelFieldHike.button, 'aborted'],
])('%s requires the hike name and an explicit press', async (action, status) => {
  const request = jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(path.endsWith('/finish') ? { final_mapshare_error: 'Timeout' } : snapshot),
    )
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
  expect(await screen.findByText(/final MapShare retrieval failed/)).toHaveTextContent('Timeout')
})

test('confirmation runs early detection and opens the standard overnight review', async () => {
  jest.useFakeTimers()
  try {
    let detected = false
    const detection = Promise.withResolvers<null>()
    const request = jest.mocked(api).mockImplementation((path) => {
      if (path.endsWith('/detect')) {
        return detection.promise.then(() => {
          detected = true
          return null
        })
      }
      if (path.endsWith('/pois')) {
        return Promise.resolve([])
      }

      return Promise.resolve({
        ...snapshot,
        ongoing: {
          ...hike,
          attention: detected ? [{ ...night, confirmed: false }] : [],
          last_night: detected ? night : null,
          has_active_night: detected,
        },
      })
    })
    render(
      <>
        <AdminConfirmation />
        <FieldWorkspace onDirtyChange={jest.fn()} />
      </>,
    )
    const action = messages.confirmActions.reportNight
    const report = await screen.findByRole('button', { name: labels.reportNight })
    fireEvent.click(report)
    const dialog = within(await screen.findByRole('dialog', { name: action.title }))
    expect(request.mock.calls.some(([, method]) => method === 'POST')).toBe(false)
    fireEvent.click(dialog.getByRole('button', { name: messages.cancel }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(request.mock.calls.some(([, method]) => method === 'POST')).toBe(false)

    fireEvent.click(report)
    const finishDetection = await screen.findByRole('button', { name: action.button })
    await act(async () => {
      fireEvent.click(finishDetection)
      detection.resolve(null)
      await detection.promise
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: labels.confirmNight })).toBeVisible()
    expect(screen.queryByRole('button', { name: labels.reportNight })).not.toBeInTheDocument()
    expect(request).toHaveBeenCalledWith('admin/field/hike/nights/detect', 'POST')
    expect(request.mock.calls.some(([, method]) => method === 'PUT')).toBe(false)
  } finally {
    jest.useRealTimers()
  }
})

test('rejecting a night requires confirmation and only then makes reporting available', async () => {
  let rejected = false
  const request = jest.mocked(api).mockImplementation((path, method) => {
    if (method === 'DELETE') {
      rejected = true
      return Promise.resolve(null)
    }
    if (path.endsWith('/pois')) {
      return Promise.resolve([])
    }

    return Promise.resolve({
      ...snapshot,
      ongoing: {
        ...hike,
        attention: rejected ? [] : [night],
        last_night: rejected ? null : night,
        has_active_night: !rejected,
      },
    })
  })
  render(
    <>
      <AdminConfirmation />
      <FieldWorkspace onDirtyChange={jest.fn()} />
    </>,
  )

  const action = messages.confirmActions.rejectNight
  const reject = await screen.findByRole('button', { name: action.button })
  expect(screen.queryByRole('button', { name: labels.reportNight })).not.toBeInTheDocument()
  fireEvent.click(reject)
  const dialog = within(await screen.findByRole('dialog', { name: action.title }))
  expect(request.mock.calls.some(([, method]) => method === 'DELETE')).toBe(false)
  fireEvent.click(dialog.getByRole('button', { name: messages.cancel }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  expect(request.mock.calls.some(([, method]) => method === 'DELETE')).toBe(false)

  fireEvent.click(reject)
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: action.title })).getByRole('button', {
      name: action.button,
    }),
  )
  expect(await screen.findByRole('button', { name: labels.reportNight })).toBeVisible()
  expect(request).toHaveBeenCalledWith('admin/field/hike/nights/night?revision=original', 'DELETE')
})

test('time since last departure is hidden during an active overnight and returns after departure', () => {
  const now = Date.parse('2026-09-18T10:00:00Z')
  const reviewed = { ...hike, attention: [], last_departure_at: '2026-09-17T09:00:00Z' }
  const { rerender } = render(<OvernightOverview hike={reviewed} now={now} reportAction={null} />)
  expect(screen.getByText(labels.recordedNights)).toBeVisible()
  expect(screen.queryByText(labels.sinceDeparture)).not.toBeInTheDocument()

  const departure = '2026-09-18T09:00:00Z'
  rerender(
    <OvernightOverview
      hike={{
        ...reviewed,
        last_departure_at: departure,
        last_night: { ...night, ongoing: false, departure_at: departure },
      }}
      now={now}
      reportAction={null}
    />,
  )
  expect(screen.getByText(labels.sinceDeparture)).toBeVisible()
  expect(screen.getByText('1 h')).toBeVisible()
})

test.each([true, false])(
  'reporting with an empty review queue and active stay %s',
  async (active) => {
    jest.mocked(api).mockResolvedValue({
      ...snapshot,
      ongoing: {
        ...hike,
        attention: [],
        has_active_night: active,
        last_night: {
          ...night,
          ongoing: active,
          departure_at: active ? null : '2026-09-18T09:00:00Z',
        },
      },
    })
    render(<FieldWorkspace onDirtyChange={jest.fn()} />)
    await screen.findByText(labels.allReviewed)
    const report = screen.queryByRole('button', { name: labels.reportNight })
    if (active) {
      expect(report).not.toBeInTheDocument()
    } else {
      expect(report).toBeVisible()
    }
  },
)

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
  const timingGroup = () =>
    within(screen.getByRole('region', { name: labels.overnights })).getByText(/18 Sept? 2026/)
      .parentElement?.parentElement
  expect(timingGroup()).toHaveAttribute('data-separated')
  expect(screen.getByText(new RegExp(labels.ongoingStay))).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: labels.reviewNight }))
  expect(request).toHaveBeenCalledWith(
    'admin/field/hike/nights/night',
    'PUT',
    expect.objectContaining({ revision: night.revision }),
  )
  expect(await screen.findByText(labels.allReviewed)).toBeVisible()
  const overnightPanel = screen.getByRole('region', { name: labels.overnights })
  expect(within(overnightPanel).getByRole('status')).toHaveTextContent(labels.saved)
  const accommodationGroup = timingGroup()?.nextElementSibling
  expect(timingGroup()).toHaveAttribute('data-spaced')
  expect(accommodationGroup).toHaveAttribute('data-spaced')
  expect(timingGroup()).not.toHaveAttribute('data-separated')
  expect(accommodationGroup).not.toHaveAttribute('data-separated')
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
    expect(screen.queryByText(messages.garmin.lastResult)).not.toBeInTheDocument()
    const panels = screen.getAllByRole('region')
    expect(panels.map((panel) => panel.getAttribute('aria-label'))).toEqual([
      labels.overview,
      labels.overnights,
      labels.liveTracking,
      messages.developer.operational,
    ])
    for (const header of [
      screen.getByRole('heading', { name: hike.name ?? '' }),
      screen.getByText(messages.hikeWorkflow.ongoing),
    ]) {
      expect(
        header.compareDocumentPosition(panels[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }
    await screen.findByText(labels.noMatches)
    const input = screen.getByRole('textbox', { name: labels.name })
    fireEvent.change(input, { target: { value: 'My trail camp' } })

    time = '2026-03-28T23:00:00Z'
    await act(() => jest.advanceTimersByTimeAsync(1000))
    const relative = screen.getByText('Yesterday')
    const absolute = screen.getByText('Sat, 28 Mar 2026')
    expect(absolute.nextElementSibling).toBe(relative)
    expect(relative).toBeVisible()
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
        return Promise.resolve([poi, { ...poi, longitude: 15.01, name: 'Forest camp' }])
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

    const options = await screen.findAllByRole('button', { name: labels.snap })
    expect(options).toHaveLength(2)
    fireEvent.click(options[0])
    expect(screen.getByText(labels.snapOnSave)).toBeVisible()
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
  ['Svartå', 'Sixtorp', '14 · Svartå → Sixtorp'],
  ['Sixtorp', 'Svartå', '14 · Sixtorp → Svartå'],
  [null, null, '14'],
])('displays the current stage with start %s and end %s', (start, end, description) => {
  render(
    <FieldHikeOverview
      statistics={fieldHikingStatistics(undefined, 0)}
      stages={{
        completed: 13,
        total: 17,
        recorded_km: null,
        planned_km: 12,
        current: { ordinal: 14, start, end, label: description, number: '14' },
      }}
    />,
  )
  expect(screen.getByText(description)).toBeVisible()
  expect(screen.getByText('Stage 14 out of 17')).toBeVisible()
  expect(screen.queryByRole('progressbar')).toBeNull()
})

test('a skipped stage still counts toward the ordinal of an unnumbered stage', () => {
  render(
    <FieldHikeOverview
      stages={{
        completed: 1,
        total: 7,
        recorded_km: 17,
        planned_km: 113,
        current: {
          ordinal: 3,
          start: 'Fältjägarstugan',
          end: 'Helags',
          label: 'Fältjägarstugan → Helags',
          number: '',
        },
      }}
      statistics={fieldHikingStatistics(undefined, 0)}
    />,
  )
  expect(screen.getByText('Fältjägarstugan → Helags')).toBeVisible()
  expect(screen.getByText('Stage 3 out of 7')).toBeVisible()
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '17 / 113 km')
})

test('a reverse hike shows its stage in hike order', () => {
  render(
    <FieldHikeOverview
      stages={{
        completed: 1,
        total: 62,
        recorded_km: 10,
        planned_km: 588,
        current: {
          ordinal: 2,
          start: 'Kvarnsjön',
          end: 'Berga vägskäl',
          label: '61 · Kvarnsjön → Berga vägskäl',
          number: '61',
        },
      }}
      statistics={fieldHikingStatistics(undefined, 0)}
    />,
  )
  expect(screen.getByText('Stage 2 out of 62')).toBeVisible()
  expect(screen.getByText('61 · Kvarnsjön → Berga vägskäl')).toBeVisible()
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
  expect(overview.getByText('2 h 30 min')).toBeVisible()
  expect(overview.getByText('2 days 0 hours')).toBeVisible()
  expect(overview.getByText('60 km')).toBeVisible()
  expect(overview.queryByText(/Stage .* out of/)).not.toBeInTheDocument()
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

test('a failed poll and an overdue fix are independent and recovery clears the poll failure', () => {
  const now = Date.parse(night.arrival_at ?? '') + 16 * 60_000
  const tracking = { ...hike.tracking, polling_health: 'failed' as const, poll_error: 'Timeout' }
  const view = render(<LiveTracking tracking={tracking} now={now} />)
  expect(screen.getByText(labels.failed).closest('.MuiChip-root')).toHaveClass('MuiChip-colorError')
  expect(screen.getByText('Timeout')).toBeVisible()
  expect(screen.getByText(/Point overdue/)).toBeVisible()
  expect(screen.queryByText(labels.on)).not.toBeInTheDocument()

  view.rerender(<LiveTracking tracking={hike.tracking} now={now} />)
  expect(screen.getByText(labels.on).closest('.MuiChip-root')).toHaveClass('MuiChip-colorSuccess')
  expect(screen.queryByText('Timeout')).not.toBeInTheDocument()
  expect(screen.getByText(/Point overdue/)).toBeVisible()
})

test('the overview rounds distances for display and tracks their unrounded ratio', () => {
  const start = 'Svartå visitor centre via the southern trail entrance'
  const end = 'Sixtorp through the nature reserve and around the eastern shore'
  render(
    <FieldHikeOverview
      stages={{
        completed: 7,
        total: 17,
        current: { ordinal: 8, start, end, number: '8', label: `8 · ${start} → ${end}` },
        recorded_km: 117.2,
        planned_km: 286.6,
      }}
      progress={{
        first_recorded_at: null,
        latest_recorded_at: null,
        average_metres_per_day: null,
        walking_metres_per_hour: null,
        current_walking_metres_per_hour: null,
        tracking_interval_minutes: null,
        completed: 124_400,
        remaining: 162_200,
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
  const bar = overview.getByRole('progressbar', { name: labels.distanceProgress })
  const order = [
    overview.getByText('7 days 21 hours'),
    overview.getByText('124 / 287 km'),
    bar,
    overview.getByText('Stage 8 out of 17'),
    overview.getByText(`8 · ${start} → ${end}`),
    overview.getByText('30 km/day'),
  ]
  for (const [index, node] of order.slice(1).entries()) {
    expect(
      order[index].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  }
  expect(overview.getByText(labels.distance)).toBeVisible()
  expect(overview.queryByText('Stages completed')).toBeNull()
  expect(bar).toHaveAttribute('aria-valuetext', '124 / 287 km')
  expect(bar.firstElementChild).toHaveStyle({
    transform: `translateX(${String((124.4 / 286.6) * 100 - 100)}%)`,
  })
  expect(overview.getByText(labels.averageProgress).closest('dl')?.parentElement).toHaveAttribute(
    'data-separated',
  )
})

test('the overview shows full progress once tracking reaches the end of the planned route', () => {
  render(
    <FieldHikeOverview
      stages={{ completed: 17, total: 17, current: null, recorded_km: 238, planned_km: 286.6 }}
      progress={{
        first_recorded_at: null,
        latest_recorded_at: null,
        average_metres_per_day: null,
        walking_metres_per_hour: null,
        current_walking_metres_per_hour: null,
        tracking_interval_minutes: null,
        completed: 286_600,
        remaining: 0,
      }}
      statistics={{
        averageProgress: '20 km/day',
        elapsedTime: '13 days 23 hours',
        walkingSpeed: undefined,
        estimate: undefined,
      }}
    />,
  )

  expect(screen.getByText('287 / 287 km')).toBeVisible()
  const bar = screen.getByRole('progressbar', { name: labels.distanceProgress })
  expect(bar).toHaveAttribute('aria-valuenow', '100')
  expect(bar.firstElementChild).toHaveStyle({ transform: 'translateX(0%)' })
  const statistics = bar.parentElement?.nextElementSibling
  expect(statistics).toHaveTextContent('20 km/day')
  expect(statistics).toHaveAttribute('data-spaced')
  expect(statistics).not.toHaveAttribute('data-separated')
})

test('a stageless route shows distance progress up to the planned distance', () => {
  render(
    <FieldHikeOverview
      stages={{ completed: 0, total: 0, current: null, recorded_km: 12.6, planned_km: 12.4 }}
      statistics={fieldHikingStatistics(undefined, 0)}
    />,
  )

  const bar = screen.getByRole('progressbar', { name: labels.distanceProgress })
  expect(bar).toHaveAttribute('aria-valuenow', '100')
  expect(bar).toHaveAttribute('aria-valuetext', '13 / 12 km')
  expect(screen.queryByText(/Stage .* out of/)).toBeNull()
})
