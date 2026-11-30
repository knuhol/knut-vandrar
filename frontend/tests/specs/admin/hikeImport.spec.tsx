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
  expect(initialHikeSection({ ...hike, track_collection_id: null }, draft)).toBe('route')
  expect(initialHikeSection({ ...hike, english: null }, draft)).toBe('englishContent')
  expect(initialHikeSection({ ...hike, english: { title: ' ' } }, draft)).toBe('englishContent')
  expect(initialHikeSection(hike, draft)).toBe('translations')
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
