import { act, fireEvent, render, screen } from '@testing-library/react'

import { FieldStageOverview } from '@/app/admin/field/FieldReadings'
import { FieldWorkspace } from '@/app/admin/field/FieldWorkspace'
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

test('ongoing confirmed nights await departure before review', async () => {
  jest.mocked(api).mockResolvedValue(snapshot)
  render(<FieldWorkspace onDirtyChange={jest.fn()} />)
  expect(await screen.findByText(labels.reviewAfterDeparture)).toBeVisible()
  expect(screen.queryByText(labels.allReviewed)).toBeNull()
  expect(screen.queryByRole('button', { name: labels.reviewNight })).toBeNull()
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
      ongoing: false,
      departure_at: '2026-09-18T09:00:00Z',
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
    <FieldStageOverview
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
