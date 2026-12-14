import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import messages from '@/admin/messages/en.json'

import { api } from '@/admin/client'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { OvernightStaysEditor } from '@/app/admin/ui/OvernightStaysEditor/OvernightStaysEditor'

jest.mock('@/admin/client')

function openEditor() {
  return render(
    <EditorSections>
      <AdminConfirmation />
      <OvernightStaysEditor hikeId="hike-id" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
}

test('a hike without a local 04:00 cutoff has a disabled overnight section and no review read', () => {
  const request = jest.mocked(api).mockReset()
  render(
    <EditorSections
      structure={[{ id: 'overnight-stays', title: messages.overnightStays, progress: 'unknown' }]}
      initialSection="overnight-stays"
    >
      <OvernightStaysEditor hikeId="day-hike" unavailable onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  const section = screen.getByRole('button', { name: messages.overnightStays })
  expect(section).toBeDisabled()
  expect(section).toHaveAttribute('aria-expanded', 'false')
  expect(section).toHaveAccessibleDescription(
    messages.editor.readiness.inapplicable + ' ' + messages.editor.overnightCutoff,
  )
  expect(request).not.toHaveBeenCalled()
})

test.each(['enabled', 'disabled', 'mixed'] as const)(
  'choosing a nearby POI preserves individual wands when initially %s',
  async (initial) => {
    const request = jest.mocked(api)
    const groups = {
      accommodation: ['accommodation_type', 'name'],
      overnight_coordinates: ['latitude', 'longitude'],
      overnight_dates: ['overnight_dates'],
      arrival: ['arrival_at'],
      departure: ['departure_at'],
    }
    const automation = Object.fromEntries(
      Object.entries(groups).map(([group, fields]) => {
        const enabled = initial === 'enabled' || (initial === 'mixed' && group !== 'arrival')
        return [group, { fields, enabled, source: enabled ? 'recorded' : 'manual' }]
      }),
    )
    const savedAutomation = {
      ...automation,
      accommodation: { ...automation.accommodation, enabled: false, source: 'manual' },
      overnight_coordinates: {
        ...automation.overnight_coordinates,
        enabled: false,
        source: 'manual',
      },
    }
    const stay = {
      id: 'stay-id',
      name: null,
      latitude: 59,
      longitude: 15,
      accommodation_type: 'tent',
      overnight_dates: ['2026-09-27'],
      night_count: 1,
      location_status: 'water',
      automation,
    }
    const pois = [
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
    ]
    const saved = {
      ...stay,
      name: 'West shelter',
      latitude: 59.002,
      longitude: 15.002,
      location_status: 'land',
      accommodation_type: 'shelter',
      automation: savedAutomation,
    }
    const pending = Promise.withResolvers<typeof saved>()
    request
      .mockReset()
      .mockResolvedValueOnce([stay])
      .mockResolvedValueOnce(pois)
      .mockRejectedValueOnce(new Error('Save unavailable'))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce([saved])

    function assertWands(expected: typeof automation) {
      const labels = {
        accommodation: [messages.overnightAccommodation],
        overnight_coordinates: [messages.overnightLatitude, messages.overnightLongitude],
        overnight_dates: [messages.overnightFirstDate, messages.overnightCount],
        arrival: [messages.overnightArrival],
        departure: [messages.overnightDeparture],
      } as const
      const controls = [...document.querySelectorAll('button[aria-haspopup="dialog"]')]
      for (const [group, names] of Object.entries(labels)) {
        for (const name of names) {
          const wand = controls.find(
            (control) => control.getAttribute('aria-label') === `${name} · ${messages.wand.title}`,
          )
          expect(wand?.querySelector('svg')).toHaveClass(
            expected[group].enabled ? 'tabler-icon-wand' : 'tabler-icon-wand-off',
          )
        }
      }
    }

    const editor = openEditor()
    fireEvent.click(screen.getByRole('button', { name: 'Overnight stays on the map' }))
    fireEvent.click(await screen.findByRole('button', { name: /2026-09-27 · Tent/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('mapped water')
    assertWands(automation)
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
    const find = screen.getByRole('button', { name: messages.overnightFindPois })
    expect(find).toBeEnabled()
    expect(screen.queryByRole('button', { name: messages.overnightSnap })).not.toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(15.002)
    expect(request).toHaveBeenCalledTimes(2)
    assertWands(savedAutomation)

    const save = screen.getByRole('button', { name: messages.persistence.saveStay })
    fireEvent.click(save)
    expect(await screen.findByText('Save unavailable')).toBeVisible()
    expect(screen.getByRole('radio', { name: /West shelter/ })).toBeChecked()
    expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(15.002)
    assertWands(savedAutomation)
    fireEvent.click(save)
    assertWands(savedAutomation)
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
    await act(async () => {
      pending.resolve(saved)
      await pending.promise
    })
    assertWands(savedAutomation)
    editor.unmount()
    openEditor()
    fireEvent.click(screen.getByRole('button', { name: 'Overnight stays on the map' }))
    fireEvent.click(await screen.findByRole('button', { name: /2026-09-27 · West shelter/ }))
    assertWands(savedAutomation)
  },
)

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
  request.mockResolvedValueOnce([stay]).mockResolvedValue([{ ...stay, distance_metres: 0 }])
  render(
    <EditorSections>
      <AdminConfirmation />
      <OvernightStaysEditor hikeId="h" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Overnight stays on the map' }))

  async function findPoi() {
    fireEvent.click(await screen.findByRole('button', { name: messages.overnightFindPois }))
    expect(await screen.findByText(/0 m away/)).toBeVisible()
  }
  async function respond(action: string) {
    const snap = screen.getByRole('button', { name: messages.overnightSnap })
    expect(snap).toBeEnabled()
    fireEvent.click(snap)
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: action }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('spinbutton', { name: 'Latitude' })).toHaveValue(stay.latitude)
    expect(screen.getByRole('spinbutton', { name: 'Longitude' })).toHaveValue(stay.longitude)
  }

  await findPoi()
  await respond(messages.cancel)
  expect(screen.getByText(/0 m away/)).toBeVisible()
  for (let attempt = 0; attempt < 2; attempt++) {
    await respond(messages.overnightSnap)
    expect(await screen.findByRole('button', { name: messages.overnightFindPois })).toBeEnabled()
    expect(screen.queryByText(/0 m away/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    if (attempt === 0) {
      await findPoi()
    }
  }
  expect(request).toHaveBeenCalledTimes(3)
  expect(request.mock.calls.every(([, method]) => method === undefined)).toBe(true)
})

test('a new stay has no saved baseline until creation is acknowledged', async () => {
  const request = jest.mocked(api).mockReset().mockResolvedValueOnce([])
  const dirty = jest.fn()
  render(
    <EditorSections>
      <OvernightStaysEditor hikeId="h" onDirtyChange={dirty} />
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
  fireEvent.change(screen.getByLabelText(/^First overnight date/, { selector: 'input' }), {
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

test('reloads imported stays without replacing unsaved edits in the detail panel', async () => {
  const stay = {
    id: 'first-stay',
    name: 'First shelter',
    latitude: 59,
    longitude: 15,
    accommodation_type: 'shelter',
    overnight_dates: ['2026-09-27'],
    night_count: 1,
    location_status: 'land',
  }
  const imported = {
    ...stay,
    id: 'imported-stay',
    name: 'Imported shelter',
    overnight_dates: ['2026-09-28'],
  }
  jest.mocked(api).mockReset().mockResolvedValueOnce([stay]).mockResolvedValueOnce([stay, imported])
  const onDirtyChange = jest.fn()
  const editor = (version: number) => (
    <EditorSections>
      <OvernightStaysEditor hikeId="h" snapshot={version} onDirtyChange={onDirtyChange} />
    </EditorSections>
  )
  const { rerender } = render(editor(0))
  fireEvent.click(screen.getByRole('button', { name: 'Overnight stays on the map' }))
  fireEvent.click(await screen.findByRole('button', { name: /First shelter/ }))
  const name = screen.getByRole('textbox', { name: 'Accommodation name' })
  fireEvent.change(name, { target: { value: 'My shelter name' } })

  rerender(editor(1))
  expect(await screen.findByRole('button', { name: /Imported shelter/ })).toBeVisible()
  expect(name).toHaveValue('My shelter name')
  expect(onDirtyChange).toHaveBeenLastCalledWith(true)
})

test.each([true, false])(
  'confirms and persists overnight bulk actions enabled=%s, without a manual save',
  async (enabled) => {
    const group = { fields: ['name'], enabled: !enabled, source: 'manual' }
    const stay = {
      id: 'stay-id',
      name: 'West shelter',
      latitude: 59,
      longitude: 15,
      accommodation_type: 'shelter',
      overnight_dates: ['2026-09-27'],
      night_count: 1,
      automation: { accommodation: group },
    }
    const saved = {
      stays: [{ ...stay, automation: { accommodation: { ...group, enabled } } }],
      overnight_register: { ...group, enabled },
    }
    const reconciliation = Promise.withResolvers<void>()
    const onBulkSaved = jest.fn(() => reconciliation.promise)
    const onDirtyChange = jest.fn()
    const request = jest.mocked(api).mockReset().mockResolvedValueOnce([stay])
    render(
      <EditorSections>
        <AdminConfirmation />
        <OvernightStaysEditor
          hikeId="hike-id"
          revision="revision"
          onBulkSaved={onBulkSaved}
          onDirtyChange={onDirtyChange}
        />
      </EditorSections>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Overnight stays on the map' }))
    const label = messages.bulkWands[enabled ? 'enable' : 'disable']
    const bulk = screen.getByRole('button', { name: label })
    await waitFor(() => {
      expect(bulk).toBeEnabled()
    })
    fireEvent.click(bulk)
    expect(request).toHaveBeenCalledTimes(1)
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: messages.cancel }),
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(request).toHaveBeenCalledTimes(1)

    request.mockResolvedValueOnce(saved)
    fireEvent.click(bulk)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }))
    await waitFor(() => {
      expect(onBulkSaved).toHaveBeenCalledTimes(1)
    })
    const path = 'hikes/hike-id/overnight-stays'
    expect(request.mock.calls).toEqual([
      [`${path}/review`],
      [
        `${path}/automation`,
        'PATCH',
        { enabled, expected_revision: 'revision', expected_stays: [stay] },
      ],
    ])
    expect(
      await screen.findByRole('progressbar', { name: messages.persistence.saving }),
    ).toBeVisible()
    await act(() => {
      reconciliation.resolve()
      return reconciliation.promise
    })
    expect(screen.queryByRole('progressbar', { name: messages.persistence.saving })).toBeNull()
    expect(bulk).toBeDisabled()
    expect(screen.queryByRole('button', { name: messages.persistence.revertWands })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save overnight stays' })).toBeNull()
    expect(onDirtyChange.mock.calls).toEqual([[false]])
  },
)

test('keeps independent arrival and departure offsets during the same repeated local hour', async () => {
  const arrival = '2026-10-25T00:30:00.123456Z'
  const departure = '2026-10-25T01:30:00.654321Z'
  const stay = {
    id: 'stay',
    name: null,
    latitude: 59,
    longitude: 15,
    accommodation_type: 'tent',
    overnight_dates: ['2026-10-25'],
    night_count: 1,
    arrival_at: arrival,
    departure_at: departure,
  }
  const request = jest
    .mocked(api)
    .mockReset()
    .mockResolvedValueOnce([stay])
    .mockResolvedValueOnce({
      ...stay,
      arrival_at: '2026-10-25T00:31:00.000Z',
      departure_at: '2026-10-25T01:31:00.000Z',
    })
  render(
    <EditorSections>
      <OvernightStaysEditor hikeId="h" hikeZone="Europe/Stockholm" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Overnight stays on the map' }))
  fireEvent.click(await screen.findByRole('button', { name: /2026-10-25 · Tent/ }))
  const input = (label: string) => screen.getByLabelText(label, { selector: 'input' })
  const arrive = input(messages.overnightArrival)
  const leave = input(messages.overnightDeparture)
  fireEvent.change(leave, { target: { value: '2026-03-29T02:48' } })
  fireEvent.change(arrive, { target: { value: '2026-03-29T02:31' } })
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStay }))
  expect(arrive).toHaveValue('2026-03-29T02:31')
  expect(arrive).toBeInvalid()
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.change(arrive, { target: { value: '2026-10-25T02:31' } })
  expect(arrive).toBeValid()
  expect(leave).toBeInvalid()
  expect(screen.getByText(messages.persistence.invalid)).toBeVisible()
  fireEvent.change(leave, { target: { value: '2026-10-25T02:31' } })
  expect(leave).toBeValid()
  expect(screen.queryByText(messages.persistence.invalid)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveStay }))
  await waitFor(() => {
    expect(request).toHaveBeenCalledWith('hikes/h/overnight-stays/stay', 'PATCH', {
      changes: [
        { path: ['arrival_at'], before: arrival, value: '2026-10-25T00:31:00.000Z' },
        { path: ['departure_at'], before: departure, value: '2026-10-25T01:31:00.000Z' },
      ],
    })
  })
})
