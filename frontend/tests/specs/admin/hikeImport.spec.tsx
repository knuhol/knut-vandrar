import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { api } from '@/admin/client'
import { initialHikeSection } from '@/admin/hikeWorkflow'
import messages from '@/admin/messages/en.json'
import { HikeImport } from '@/app/admin/ui/HikeImport'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))

test('reviews a GPX upload before creating and opening the draft', async () => {
  const file = new File(['<gpx/>'], 'route.gpx')
  Object.defineProperty(file, 'text', { value: () => Promise.resolve('<gpx/>') })
  jest.spyOn(crypto, 'randomUUID').mockReturnValue('a0000000-0000-4000-8000-000000000001')
  jest
    .mocked(api)
    .mockResolvedValueOnce({
      source: 'planning',
      title: 'Trail walk',
      point_count: 4,
      distance_km: 2.5,
      time_zones: ['Europe/Stockholm'],
    })
    .mockResolvedValueOnce({ id: 'draft-id' })
  const onSaved = jest.fn().mockResolvedValue(undefined)
  render(<HikeImport onSaved={onSaved} />)
  const labels = messages.hikeImport
  const details = screen.getByRole('button', { name: messages.hikeWorkflow.details })
  const route = screen.getByRole('button', { name: messages.hikeWorkflow.route })
  expect(details).toHaveAttribute('aria-expanded', 'true')
  expect(route).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('textbox', { name: labels.timeZone })).not.toBeInTheDocument()
  const create = screen.getByRole('button', { name: labels.create })
  expect(create).toBeDisabled()
  fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.locationMode }))
  fireEvent.click(screen.getByRole('option', { name: labels.createArea }))
  fireEvent.change(screen.getByRole('textbox', { name: labels.areaName }), {
    target: { value: 'Forest area' },
  })
  fireEvent.click(route)
  expect(details).toHaveAttribute('aria-expanded', 'false')
  expect(details).toHaveAccessibleDescription(expect.stringContaining('Forest area'))
  expect(route).toHaveAttribute('aria-expanded', 'true')
  const template = screen.getByRole('region', { name: labels.collection })
  expect(template).toContainElement(screen.getByRole('combobox', { name: labels.routeMode }))
  expect(template).toContainElement(screen.getByLabelText(labels.planning))
  const timeZonePanel = screen.getByRole('region', { name: labels.timeZone })
  expect(timeZonePanel).toContainElement(screen.getByRole('textbox', { name: labels.timeZone }))
  expect(template).not.toContainElement(timeZonePanel)
  fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.routeMode }))
  fireEvent.click(screen.getByRole('option', { name: labels.existingCollection }))
  expect(screen.getByRole('combobox', { name: labels.collection })).toBeInTheDocument()
  fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.routeMode }))
  fireEvent.click(screen.getByRole('option', { name: labels.stageless }))
  fireEvent.change(screen.getByLabelText(labels.planning), { target: { files: [file] } })
  expect(await screen.findByDisplayValue('Trail walk')).toBeInTheDocument()
  expect(api).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('textbox', { name: labels.timeZone })).toHaveValue('Europe/Stockholm')
  fireEvent.click(details)
  expect(route).toHaveAccessibleDescription(expect.stringContaining('route.gpx'))
  expect(screen.getByRole('textbox', { name: labels.areaName })).toHaveValue('Forest area')
  fireEvent.change(screen.getByRole('textbox', { name: labels.title }), {
    target: { value: 'Forest walk' },
  })
  fireEvent.click(route)
  expect(details).toHaveAccessibleDescription(expect.stringContaining('Forest walk'))
  fireEvent.click(screen.getByRole('button', { name: messages.hikeWorkflow.recordedSources }))
  const actualRoute = screen.getByRole('region', { name: labels.actualRoute })
  expect(actualRoute).toContainElement(
    screen.getByRole('checkbox', { name: messages.recordedPlanningRoute }),
  )
  expect(screen.getByRole('checkbox', { name: messages.recordedPlanningRoute })).toBeDisabled()
  fireEvent.click(create)
  await waitFor(() => {
    expect(onSaved).toHaveBeenCalledWith('draft-id')
  })
  expect(api).toHaveBeenLastCalledWith(
    'hike-imports',
    'POST',
    expect.objectContaining({
      files: [{ role: 'planning', content: '<gpx/>', name: 'route.gpx', archive: false }],
      status: 'planned',
      location_name: 'Forest area',
      title: 'Forest walk',
    }),
  )
})

test('shows actual route and inReach tracking independently of the route template on an existing hike', () => {
  render(<HikeImport id="hike-id" onSaved={jest.fn()} />)
  const labels = messages.hikeImport
  expect(screen.queryByRole('combobox', { name: labels.routeMode })).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.getByLabelText(labels.recorded)).toHaveAttribute('accept', '.gpx,.zip')
  expect(screen.getByLabelText(labels.mapshare)).toHaveAttribute('accept', '.kml')
  expect(screen.getByRole('region', { name: labels.actualRoute })).toContainElement(
    screen.getByLabelText(labels.recorded),
  )
  expect(screen.getByRole('region', { name: messages.garmin.title })).toContainElement(
    screen.getByLabelText(labels.mapshare),
  )
})

test('opens the first unfinished section when reopening a hike draft', () => {
  const hike = {
    location_id: 'forest',
    track_collection_id: 'route',
    status: 'completed',
    actual_start_at: '2026-07-01T08:00:00Z',
    actual_end_at: '2026-07-01T13:00:00Z',
    english: { title: 'Forest walk' },
  }
  const draft = { published: false }
  expect(
    initialHikeSection({ ...hike, actual_end_at: null, track_collection_id: null }, draft),
  ).toBe('journey')
  expect(initialHikeSection({ ...hike, track_collection_id: null }, draft)).toBe('publish')
  expect(initialHikeSection({ ...hike, english: null }, draft)).toBe('journey')
  expect(initialHikeSection({ ...hike, english: { title: ' ' } }, draft)).toBe('journey')
  expect(
    initialHikeSection(hike, {
      ...draft,
      translation_blockers: [{ locale: 'sv', field_type: 'hike.title' }],
    }),
  ).toBe('journey')
  expect(
    initialHikeSection(hike, {
      ...draft,
      available_translations: [
        { locale: 'sv', slug: 'skogsvandring' },
        { locale: 'cs', slug: 'lesni-tura' },
      ],
    }),
  ).toBe('publish')
  expect(initialHikeSection(hike, { published: true })).toBeUndefined()
})

test('removing a historical recording also clears the dirty state when its preview names the hike', async () => {
  const changed = jest.fn()
  jest.mocked(api).mockResolvedValueOnce({ source: 'recorded', title: 'Expedition recording' })
  render(<HikeImport id="hike-id" onDirtyChange={changed} onSaved={jest.fn()} />)
  fireEvent.change(screen.getByLabelText(messages.hikeImport.recorded), {
    target: { files: [new File(['<gpx/>'], 'recording.gpx')] },
  })
  fireEvent.click(await screen.findByRole('button', { name: messages.hikeImport.remove }))
  await waitFor(() => {
    expect(changed).toHaveBeenLastCalledWith(false)
  })
  expect(screen.queryByText('recording.gpx')).not.toBeInTheDocument()
})

test('shows import processing followed by the editor refresh after the files are saved', async () => {
  const acknowledgement = Promise.withResolvers<{ id: string }>()
  const onSaved = jest.fn()
  const file = new File(['<gpx/>'], 'actual.gpx')
  Object.defineProperty(file, 'text', { value: () => Promise.resolve('<gpx/>') })
  jest
    .mocked(api)
    .mockReset()
    .mockResolvedValueOnce({ source: 'recorded' })
    .mockReturnValueOnce(acknowledgement.promise)
  const props = { id: 'hike-id', onSaved }
  const { rerender } = render(<HikeImport {...props} />)
  fireEvent.change(screen.getByLabelText(messages.hikeImport.recorded), {
    target: { files: [file] },
  })
  await screen.findByText('actual.gpx')
  fireEvent.click(screen.getByRole('button', { name: messages.hikeImport.add }))
  expect(
    screen.getByRole('progressbar', { name: messages.hikeImport.applyingSources }),
  ).toBeVisible()
  expect(onSaved).not.toHaveBeenCalled()

  acknowledgement.resolve({ id: 'hike-id' })
  await waitFor(() => {
    expect(onSaved).toHaveBeenCalledWith('hike-id')
  })
  rerender(<HikeImport {...props} refreshingImport />)
  expect(
    screen.getByRole('progressbar', { name: messages.hikeImport.refreshingPrefilled }),
  ).toBeVisible()
  expect(screen.queryByText('actual.gpx')).not.toBeInTheDocument()

  rerender(<HikeImport {...props} />)
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
})
