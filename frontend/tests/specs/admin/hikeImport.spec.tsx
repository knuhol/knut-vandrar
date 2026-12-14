import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { api } from '@/admin/client'
import { initialHikeSection } from '@/admin/hikeWorkflow'
import messages from '@/admin/messages/en.json'
import { record, type Json } from '@/admin/resources'
import { HikeDatasets, useHikeDatasets } from '@/app/admin/ui/HikeDatasets'
import { SectionSave } from '@/app/admin/ui/SectionSave'
import { HikeImport, HikeTemplateUpload } from '@/app/admin/ui/HikeImport'
import { DraftOwner } from '@/app/admin/ui/PersistenceControls/PersistenceControls'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))

test('creating a past hike reveals and focuses its required actual-route upload', async () => {
  const stages = [{ position: 1, start: null, end: null, label: null }]
  const call = jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve<Json>(
        path.startsWith('locations?')
          ? { items: [{ id: 'loc', name: 'Forest area', published: true }], total: 1 }
          : { name: 'Trail', filename: 'walk.gpx', total: 1, preserve: stages, reverse: stages },
      ),
    )
  render(<HikeImport onSaved={jest.fn()} />)
  const labels = messages.hikeImport
  const locate = screen.getByRole('combobox', { name: labels.locationMode })
  fireEvent.mouseDown(locate)
  fireEvent.click(await screen.findByRole('option', { name: 'Forest area' }))
  fireEvent.click(screen.getByRole('button', { name: labels.past }))
  const preparation = screen.getByRole('button', { name: labels.optional })
  fireEvent.click(preparation)
  const selectMode = (mode: string) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.routeMode }))
    fireEvent.click(screen.getByRole('option', { name: mode }))
  }
  selectMode(labels.derive)
  fireEvent.click(preparation)
  expect(preparation).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(screen.getByRole('button', { name: 'Create hike' }))

  const recording = screen.getByLabelText(labels.recorded)
  const tracking = screen.getByLabelText(labels.mapshare)
  await waitFor(() => {
    expect(recording).toHaveFocus()
  })
  expect(preparation).toHaveAttribute('aria-expanded', 'true')
  expect(preparation).toHaveAccessibleDescription(messages.editor.readiness.missing)
  expect(recording).toBeRequired()
  expect(recording).toHaveAttribute('aria-invalid', 'true')
  expect(recording).toHaveAccessibleDescription(labels.recordedRequired)
  expect(tracking).not.toBeRequired()
  expect(tracking).not.toHaveAttribute('aria-invalid')
  expect(screen.getByText(messages.persistence.invalid)).toBeVisible()
  expect(call.mock.calls.some(([path]) => path === 'hike-imports')).toBe(false)

  const gpx = new File(['<gpx/>'], 'walk.gpx')
  fireEvent.change(recording, { target: { files: [gpx] } })
  const preserve = await screen.findByRole('radio', { name: messages.templatePreparation.preserve })
  expect(recording).not.toHaveAttribute('aria-invalid')
  expect(preparation).toHaveAccessibleDescription(messages.editor.readiness.missing)
  fireEvent.click(preserve)
  expect(preparation).toHaveAccessibleDescription(messages.editor.readiness.ready)
  fireEvent.click(screen.getByRole('button', { name: labels.remove }))
  fireEvent.click(screen.getByRole('button', { name: 'Create hike' }))
  expect(recording).toHaveAttribute('aria-invalid', 'true')
  selectMode(labels.noTemplate)
  expect(recording).not.toBeRequired()
  expect(recording).not.toHaveAttribute('aria-invalid')
  expect(preparation).toHaveAccessibleDescription(messages.editor.readiness.optional)
})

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
      if (path === 'hike-imports/template-preview') {
        const stages = [{ position: 1, start: null, end: null, label: null }]
        return Promise.resolve({
          name: 'Trail walk',
          filename: 'route.gpx',
          total: 1,
          preserve: stages,
          reverse: stages,
        })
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
  const copy = messages.templatePreparation
  fireEvent.change(screen.getByLabelText(copy.upload), {
    target: { files: [new File(['<gpx/>'], 'route.gpx')] },
  })
  expect(await screen.findByText(/route.gpx.*1 GPX file/)).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: copy.preserve })).not.toBeChecked()
  expect(screen.getByRole('radio', { name: copy.reverse })).not.toBeChecked()
  expect(
    screen.queryByRole('radio', { name: messages.routeScope.backward }),
  ).not.toBeInTheDocument()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Create hike' }))
    await Promise.resolve()
  })
  expect(onSaved).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('radio', { name: copy.reverse }))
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
      start_position: null,
      end_position: null,
      orientation: 'reverse',
      template_name: 'Trail walk',
      planning: { filename: 'route.gpx', content: 'PGdweC8+' },
    },
    recorded: null,
    mapshare: null,
  })
})

function DatasetForm() {
  const datasets = useHikeDatasets('hike-id', 'saved')
  return (
    <SectionSave
      title="Actual route files"
      signature={datasets.key}
      isLocked={() => false}
      busy={false}
      pending={false}
      blocked={false}
      autosave={false}
      report={jest.fn()}
      save={async () => {
        if (!(await datasets.confirm([]))) {
          return
        }
        const body = await datasets.prepare([])
        if (body) {
          await api('hikes/hike-id', 'PATCH', { changes: [], datasets: body })
          datasets.accept()
        }
      }}
    >
      <HikeDatasets datasets={datasets} disabled={false} ongoing={false} />
    </SectionSave>
  )
}

test('shows actual route and inReach tracking independently of the route template on an existing hike', async () => {
  jest.mocked(api).mockReset().mockResolvedValue({})
  render(<DatasetForm />)
  const labels = messages.hikeImport
  expect(screen.queryByRole('combobox', { name: labels.routeMode })).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  await waitFor(() => {
    expect(screen.getByLabelText(labels.recorded)).toBeEnabled()
  })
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

test('reverting a file selection clears the pending import and its preview', async () => {
  jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve<Json>(path.endsWith('/datasets') ? {} : { title: 'Expedition recording' }),
    )
  render(<DatasetForm />)
  const recorded = screen.getByLabelText(messages.hikeImport.recorded)
  await waitFor(() => {
    expect(recorded).toBeEnabled()
  })
  fireEvent.change(recorded, { target: { files: [new File(['<gpx/>'], 'recording.gpx')] } })
  fireEvent.click(await screen.findByRole('button', { name: messages.hikeImport.remove }))
  expect(screen.queryByText('recording.gpx')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save actual route files' }))
  expect(jest.mocked(api).mock.calls.filter(([, method]) => method === 'PATCH')).toHaveLength(0)
})

test('previews both files and saves them in the same scoped PATCH', async () => {
  const request = jest.mocked(api).mockReset().mockResolvedValue({ point_count: 2 })
  render(<DatasetForm />)
  const recorded = screen.getByLabelText(messages.hikeImport.recorded)
  await waitFor(() => {
    expect(recorded).toBeEnabled()
  })
  const gpx = new File(['<gpx/>'], 'actual.gpx')
  const kml = new File(['<kml/>'], 'tracking.kml')
  for (const [input, file, content] of [
    [recorded, gpx, '<gpx/>'],
    [screen.getByLabelText(messages.hikeImport.mapshare), kml, '<kml/>'],
  ] as const) {
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) })
    fireEvent.change(input, { target: { files: [file] } })
  }
  await screen.findByText(/actual.gpx/)
  await screen.findByText(/tracking.kml/)
  expect(
    request.mock.calls.filter(([, method]) => method === 'PUT' || method === 'PATCH'),
  ).toHaveLength(0)
  expect(screen.queryByRole('button', { name: /add to this hike/i })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Save actual route files' }))
  await waitFor(() => {
    const saved = request.mock.calls.find(
      ([path, method]) => path === 'hikes/hike-id' && method === 'PATCH',
    )
    const payload = saved?.[2]
    const requestId =
      payload instanceof File ? undefined : record(record(payload).datasets).request_id
    expect(typeof requestId).toBe('string')
    expect(saved).toEqual([
      'hikes/hike-id',
      'PATCH',
      {
        changes: [],
        datasets: {
          request_id: requestId,
          expected: 'saved',
          recorded: { filename: 'actual.gpx', content: 'PGdweC8+' },
          mapshare: { filename: 'tracking.kml', content: 'PGttbC8+' },
        },
      },
    ])
  })
  await waitFor(() => {
    expect(screen.queryByText(/actual.gpx/)).not.toBeInTheDocument()
  })
})

test('keeps a locked custom route explanation readable and retains the selector when unlocked', () => {
  const handlers = { onWriteChange: jest.fn(), onDirtyChange: jest.fn() }
  const { rerender } = render(
    <HikeTemplateUpload
      id="published-hike"
      source={{ status: 'completed', published: true, track_collection_id: 'route' }}
      {...handlers}
      disabled={false}
    />,
  )
  const panel = screen.getByRole('region', { name: messages.hikeImport.uploadRoute })
  const selector = within(panel).getByRole('combobox')
  expect(panel.querySelector('[data-admin-disabled-panel]')).toContainElement(selector)
  const helper = screen.getByText(messages.hikeImport.unpublishToReplace)
  expect(panel).toContainElement(helper)
  expect(helper.closest('[data-admin-disabled-panel]')).toBeNull()
  expect(panel).toHaveAccessibleDescription(messages.hikeImport.unpublishToReplace)
  expect(panel.querySelector('svg')).toHaveClass('tabler-icon-map-route')
  expect(selector).toHaveAttribute('aria-disabled', 'true')
  expect(helper).toHaveClass('MuiFormHelperText-root')

  rerender(
    <HikeTemplateUpload
      id="published-hike"
      source={{ status: 'completed', published: false, track_collection_id: 'route' }}
      {...handlers}
      disabled={false}
    />,
  )
  expect(within(panel).getByRole('combobox')).toBe(selector)
  expect(selector).not.toHaveAttribute('aria-disabled')
  expect(helper).not.toBeInTheDocument()
})

test('attaching a template to a draft keeps an explicit attach action', () => {
  render(
    <DraftOwner.Provider value="draft-editor">
      <HikeTemplateUpload
        id="planned-hike"
        source={{ status: 'planned', published: false }}
        onWriteChange={jest.fn()}
        onDirtyChange={jest.fn()}
        disabled={false}
      />
    </DraftOwner.Provider>,
  )
  const labels = messages.hikeImport
  fireEvent.mouseDown(screen.getByRole('combobox', { name: labels.routeMode }))
  fireEvent.click(screen.getByRole('option', { name: labels.stageless }))
  expect(screen.getByRole('button', { name: labels.addTemplate })).toBeVisible()
})

test('recorded archives show filenames without the first track overview', async () => {
  jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve<Json>(
        path.endsWith('/datasets')
          ? {}
          : {
              parts: ['day-one.gpx', 'day-two.gpx'],
              title: 'Day one',
              first: '2026-06-01',
              last: '2026-06-02',
            },
      ),
    )
  render(<DatasetForm />)
  const recorded = screen.getByLabelText(messages.hikeImport.recorded)
  const zip = new File(['archive'], 'hike.zip')
  await waitFor(() => {
    expect(recorded).toBeEnabled()
  })
  fireEvent.change(recorded, { target: { files: [zip] } })
  expect(await screen.findByText('day-two.gpx')).toBeVisible()
  expect(screen.getByText('hike.zip · 2 GPX files')).toBeVisible()
  expect(screen.queryByText('Day one')).not.toBeInTheDocument()
  expect(screen.queryByText('2026-06-01')).not.toBeInTheDocument()
})

test('dataset removal can be cancelled and confirmed without an early write', async () => {
  const request = jest.mocked(api).mockReset().mockResolvedValue({ recorded: true })
  render(
    <>
      <DatasetForm />
      <AdminConfirmation />
    </>,
  )
  fireEvent.click(await screen.findByRole('button', { name: messages.hikeImport.removeDataset }))
  const save = screen.getByRole('button', { name: 'Save actual route files' })
  const writes = () => request.mock.calls.filter(([, method]) => method === 'PATCH')
  fireEvent.click(save)
  const dialog = await screen.findByRole('dialog')
  expect(writes()).toHaveLength(0)
  expect(screen.queryByRole('progressbar', { hidden: true })).not.toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: messages.cancel }))
  expect(writes()).toHaveLength(0)
  expect(await screen.findByText(messages.hikeImport.pendingRemoval)).toBeVisible()
  fireEvent.click(save)
  const confirm = await screen.findByRole('dialog')
  fireEvent.click(
    within(confirm).getByRole('button', { name: messages.confirmActions.replace.button }),
  )
  await waitFor(() => {
    expect(writes()).toHaveLength(1)
  })
})
