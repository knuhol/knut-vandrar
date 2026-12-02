import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import messages from '@/admin/messages/en.json'

import { api } from '@/admin/client'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { OvernightStaysEditor } from '@/app/admin/ui/OvernightStaysEditor'

jest.mock('@/admin/client')

test('choosing a nearby POI changes only the draft until Save', async () => {
  const request = jest.mocked(api)
  const stay = {
    id: 'stay-id',
    name: null,
    latitude: 59,
    longitude: 15,
    accommodation_type: 'tent',
    overnight_dates: ['2026-09-27'],
    night_count: 1,
    location_status: 'water',
  }
  request
    .mockResolvedValueOnce([stay])
    .mockResolvedValueOnce([
      {
        name: null,
        latitude: 59.001,
        longitude: 15.001,
        accommodation_type: 'shelter',
        distance_metres: 28,
        location_status: 'land',
      },
      {
        name: 'West shelter',
        latitude: 59.002,
        longitude: 15.002,
        accommodation_type: 'shelter',
        distance_metres: 93,
        location_status: 'land',
      },
    ])
    .mockResolvedValueOnce({
      ...stay,
      name: 'West shelter',
      latitude: 59.002,
      longitude: 15.002,
      location_status: 'land',
      accommodation_type: 'shelter',
    })

  render(
    <EditorSections>
      <AdminConfirmation />
      <OvernightStaysEditor hikeId="hike-id" onDirtyChange={jest.fn()} onRecorded={jest.fn()} />
    </EditorSections>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Overnight stays on the map' }))
  fireEvent.click(await screen.findByRole('button', { name: /2026-09-27 · Tent/ }))
  expect(screen.getByRole('alert')).toHaveTextContent('mapped water')
  fireEvent.click(screen.getByRole('button', { name: 'Find nearby accommodation' }))
  for (const label of await screen.findAllByText('Shelter')) {
    expect(label.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  }
  expect(screen.getByText(/28 m away/)).toBeVisible()
  expect(screen.getByText(/93 m away/)).toHaveTextContent('West shelter · Shelter · 93 m away')
  expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(15)

  const options = screen.getAllByRole('radio')
  const snap = screen.getByRole('button', { name: 'Snap to POI' })
  async function confirmSnap() {
    fireEvent.click(snap)
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: messages.overnightSnap }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  }
  fireEvent.click(options[1])
  fireEvent.click(snap)
  const cancel = within(screen.getByRole('dialog')).getByRole('button', { name: messages.cancel })
  expect(cancel).toHaveFocus()
  fireEvent.click(cancel)
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(15)
  await confirmSnap()
  const name = screen.getByRole('textbox', { name: 'Accommodation name' })
  expect(name).toHaveValue('West shelter')
  fireEvent.click(options[0])
  await confirmSnap()
  expect(name).toHaveValue('West shelter')
  fireEvent.click(options[1])
  await confirmSnap()
  await confirmSnap()
  expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(15.002)
  expect(request).toHaveBeenCalledTimes(2)

  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStay }))
  await waitFor(() => {
    expect(request).toHaveBeenLastCalledWith('hikes/hike-id/overnight-stays/stay-id', 'PATCH', {
      changes: [
        { path: ['name'], before: null, value: 'West shelter' },
        { path: ['latitude'], before: 59, value: 59.002 },
        { path: ['longitude'], before: 15, value: 15.002 },
        { path: ['accommodation_type'], before: 'tent', value: 'shelter' },
      ],
    })
  })
})

test('a saved stay at the POI can cancel and confirm repeated zero-distance snaps', async () => {
  const stay = {
    id: 'bosjon',
    name: 'Bosjön',
    latitude: 58.79361618044502,
    longitude: 14.647548794746399,
    accommodation_type: 'shelter',
    overnight_dates: ['2026-09-17'],
    night_count: 1,
    location_status: 'land',
  }
  const request = jest.mocked(api).mockReset()
  request.mockResolvedValueOnce([stay]).mockResolvedValueOnce([{ ...stay, distance_metres: 0 }])
  render(
    <EditorSections>
      <AdminConfirmation />
      <OvernightStaysEditor hikeId="h" onDirtyChange={jest.fn()} onRecorded={jest.fn()} />
    </EditorSections>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Overnight stays on the map' }))
  fireEvent.click(await screen.findByRole('button', { name: messages.overnightFindPois }))
  const snap = await screen.findByRole('button', { name: messages.overnightSnap })
  expect(screen.getByText(/0 m away/)).toBeVisible()
  for (const action of [messages.cancel, messages.overnightSnap, messages.overnightSnap]) {
    expect(snap).toBeEnabled()
    fireEvent.click(snap)
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: action }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    if (action === messages.cancel) {
      expect(screen.queryByText(messages.overnightSnapMatched)).not.toBeInTheDocument()
    } else {
      expect(await screen.findByText(messages.overnightSnapMatched)).toBeVisible()
    }
    expect(screen.getByRole('spinbutton', { name: 'Latitude' })).toHaveValue(stay.latitude)
    expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(stay.longitude)
  }
  expect(request).toHaveBeenCalledTimes(2)
})

test('a new stay has no saved baseline until creation is acknowledged', async () => {
  const request = jest.mocked(api).mockReset().mockResolvedValueOnce([])
  const dirty = jest.fn()
  render(
    <EditorSections>
      <OvernightStaysEditor hikeId="h" onDirtyChange={dirty} onRecorded={jest.fn()} />
    </EditorSections>,
  )
  fireEvent.click(screen.getByRole('button', { name: messages.overnightStays }))
  await screen.findByText(messages.overnightEmpty)
  fireEvent.click(screen.getByRole('button', { name: messages.overnightAdd }))
  expect(screen.getByText(messages.persistence.unpersisted)).toBeVisible()
  expect(dirty).toHaveBeenLastCalledWith(false)
  const name = screen.getByRole('textbox', { name: 'Accommodation name' })
  fireEvent.change(name, { target: { value: 'Camp' } })
  expect(dirty).toHaveBeenLastCalledWith(true)
  expect(screen.queryByText(messages.persistence.saved)).not.toBeInTheDocument()
  fireEvent.change(name, { target: { value: '' } })
  expect(screen.getByText(messages.persistence.unpersisted)).toBeVisible()
  expect(request).toHaveBeenCalledTimes(1)
  const acknowledgement = Promise.withResolvers<{
    id: string
    latitude: number
    longitude: number
    overnight_dates: string[]
    night_count: number
    accommodation_type: string
  }>()
  request.mockReturnValueOnce(acknowledgement.promise)
  fireEvent.change(screen.getByRole('spinbutton', { name: messages.overnightLatitude }), {
    target: { value: '59' },
  })
  fireEvent.change(screen.getByRole('spinbutton', { name: messages.overnightLongitude }), {
    target: { value: '15' },
  })
  fireEvent.change(screen.getByLabelText(/^First overnight date/), {
    target: { value: '2026-09-27' },
  })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStay }))
  expect(screen.queryByText(messages.persistence.saved)).not.toBeInTheDocument()
  await act(async () => {
    acknowledgement.resolve({
      id: 's',
      latitude: 59,
      longitude: 15,
      overnight_dates: ['2026-09-27'],
      night_count: 1,
      accommodation_type: 'tent',
    })
    await acknowledgement.promise
  })
  expect(screen.getByText(messages.persistence.saved)).toBeVisible()
  expect(dirty).toHaveBeenLastCalledWith(false)
})
