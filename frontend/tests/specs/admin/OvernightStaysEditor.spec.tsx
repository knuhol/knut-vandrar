import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { api } from '@/admin/client'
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

  const options = screen.getAllByRole('button', { name: 'Use this accommodation' })
  fireEvent.click(options[1])
  const name = screen.getByRole('textbox', { name: 'Accommodation name' })
  expect(name).toHaveValue('West shelter')
  fireEvent.click(options[0])
  expect(name).toHaveValue('West shelter')
  fireEvent.click(options[1])
  expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(15.002)
  expect(request).toHaveBeenCalledTimes(2)

  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(request).toHaveBeenLastCalledWith(
      'hikes/hike-id/overnight-stays/stay-id',
      'PUT',
      expect.objectContaining({
        name: 'West shelter',
        latitude: 59.002,
        longitude: 15.002,
        accommodation_type: 'shelter',
      }),
    )
  })
})
