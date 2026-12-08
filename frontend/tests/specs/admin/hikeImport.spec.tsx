import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { api } from '@/admin/client'
import { initialHikeSection } from '@/admin/hikeWorkflow'
import messages from '@/admin/messages/en.json'
import type { Json } from '@/admin/resources'
import { HikeImport, HikeTemplateUpload } from '@/app/admin/ui/HikeImport'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))

test('previews a custom route, requires relative direction, and creates a planned draft', async () => {
  const requestId = 'a0000000-0000-4000-8000-000000000001'
  jest.spyOn(crypto, 'randomUUID').mockReturnValue(requestId)
  jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) => {
      if (path.startsWith('locations?')) {
        return Promise.resolve({
          items: [{ id: 'loc', name: 'Forest area', published: true }],
          total: 1,
        })
      }
      if (path === 'hike-imports/preview/planning') {
        return Promise.resolve({ title: 'Trail walk', point_count: 4 })
      }
      return Promise.resolve({ id: 'draft-id' })
    })
  const onSaved = jest.fn()
  render(<HikeImport onSaved={onSaved} />)
  const labels = messages.hikeImport
  expect(screen.queryByRole('textbox', { name: labels.timeZone })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: labels.required })).toHaveAccessibleDescription(
    messages.editor.readiness.missing,
  )
  expect(screen.getByText(labels.locationMissing)).toBeVisible()
  fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.locationMode }))
  fireEvent.click(await screen.findByRole('option', { name: 'Forest area' }))
  expect(screen.getByRole('button', { name: labels.required })).toHaveAccessibleDescription(
    messages.editor.readiness.ready,
  )
  fireEvent.click(screen.getByRole('button', { name: labels.optional }))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.routeMode }))
  fireEvent.click(screen.getByRole('option', { name: labels.stageless }))
  fireEvent.change(screen.getByLabelText(labels.planning), {
    target: { files: [new File(['<gpx/>'], 'route.gpx')] },
  })
  expect(await screen.findByText(/route.gpx.*4/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Create hike' }))
  expect(await screen.findByText(messages.routeScope.required)).toBeInTheDocument()
  expect(onSaved).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('radio', { name: messages.routeScope.backward }))
  fireEvent.click(screen.getByRole('button', { name: 'Create hike' }))
  await waitFor(() => {
    expect(onSaved).toHaveBeenCalledWith('draft-id')
  })
  expect(api).toHaveBeenLastCalledWith('hike-imports', 'POST', {
    request_id: requestId,
    location_id: 'loc',
    status: 'planned',
    template: {
      mode: 'custom',
      direction: 'backward',
      template_id: null,
      start_stage: null,
      end_stage: null,
      planning: { filename: 'route.gpx', content: 'PGdweC8+' },
    },
    recorded: null,
    mapshare: null,
  })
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
      translation_blockers: [{ locale: 'sv', field_type: 'location.name' }],
    }),
  ).toBe('route')
  expect(
    initialHikeSection(hike, {
      ...draft,
      translation_blockers: [{ locale: 'sv', field_type: 'hike.geographic_label' }],
    }),
  ).toBe('geography')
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
  jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve<Json>(path.endsWith('/datasets') ? {} : { title: 'Expedition recording' }),
    )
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
    .mockImplementation((path, method) =>
      method === 'PUT'
        ? acknowledgement.promise
        : Promise.resolve(path.endsWith('/datasets') ? {} : {}),
    )
  const props = { id: 'hike-id', revision: 'saved', onSaved }
  const { rerender } = render(<HikeImport {...props} />)
  fireEvent.change(screen.getByLabelText(messages.hikeImport.recorded), {
    target: { files: [file] },
  })
  await screen.findByText('actual.gpx')
  fireEvent.click(
    within(screen.getByRole('region', { name: messages.hikeImport.actualRoute })).getByRole(
      'button',
      { name: messages.hikeImport.add },
    ),
  )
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

test('keeps a locked custom route panel readable and disables only its source selector', () => {
  render(
    <HikeTemplateUpload
      id="published-hike"
      source={{ status: 'completed', published: true, track_collection_id: 'route' }}
      onWriteChange={jest.fn()}
      onDirtyChange={jest.fn()}
      disabled={false}
    />,
  )
  const panel = screen.getByRole('region', { name: messages.hikeImport.uploadRoute })
  expect(panel).not.toHaveAttribute('data-admin-disabled-panel')
  expect(panel.querySelector('svg')).toHaveClass('tabler-icon-map-route')
  expect(within(panel).getByRole('combobox')).toHaveAttribute('aria-disabled', 'true')
  expect(within(panel).getByText(messages.hikeImport.unpublishToReplace)).toHaveClass(
    'MuiFormHelperText-root',
  )
})
