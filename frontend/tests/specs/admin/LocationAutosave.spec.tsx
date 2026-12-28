import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type * as NextNavigationModule from 'next/navigation'
import { ReadonlyURLSearchParams, useSearchParams } from 'next/navigation'
import type * as AdminClientModule from '@/admin/client'
import { api, ApiError } from '@/admin/client'
import type { Confirmation } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { AUTOSAVE_DELAY_MS, withField, type Change } from '@/admin/persistence'
import { record, resources, type Json } from '@/admin/resources'
import { AdminPage } from '@/app/admin/ui/AdminPage/AdminPage'
import { AdminConfirmation } from '@/app/admin/ui/AdminConfirmation/AdminConfirmation'
import { useDirectoryItems } from '@/app/admin/ui/EntityList/DirectoryRead'
import { ResourceEditor } from '@/app/admin/ui/ResourceEditor/ResourceEditor'
import { AdminNavigate, type AdminNavigation } from '@/app/admin/ui/useAdminNavigate'
import { useAdminNavigation } from '@/app/admin/ui/useAdminNavigation'

jest.mock('@/admin/client', () => ({
  ...jest.requireActual<typeof AdminClientModule>('@/admin/client'),
  api: jest.fn(),
}))
jest.mock('@/app/admin/ui/EntityList/DirectoryRead', () => ({ useDirectoryItems: jest.fn() }))
jest.mock('next/navigation', () => ({
  ...jest.requireActual<typeof NextNavigationModule>('next/navigation'),
  useSearchParams: jest.fn(),
}))

const resource = resources.find(({ name }) => name === 'locations')
const PATH = 'locations/test-location'
const WEBSITE = 'https://example.com/trail'

async function renderLocation(
  published: boolean,
  fail = false,
  overrides: Record<string, Json> = {},
  onNavigate?: AdminNavigation,
) {
  if (!resource) {
    throw new Error('Missing location resource')
  }
  let location: Record<string, Json> = {
    id: 'test-location',
    name: 'Trail',
    kind: 'trail',
    published,
    official_url: null,
    country_codes: ['SE'],
    hiking_months: null,
    water_sources_status: 'known',
    overnight_options_status: 'known',
    overnight_restrictions_status: 'known',
    ...overrides,
  }
  jest
    .mocked(api)
    .mockReset()
    .mockImplementation((route, method, body) => {
      if (route === PATH && method === 'PATCH') {
        if (fail) {
          return Promise.reject(
            new ApiError('Website could not be saved.', 422, [
              { path: ['official_url'], message: 'Enter an official website.' },
            ]),
          )
        }
        location = (body as { changes: Change[] }).changes.reduce(
          (saved, change) => record(withField(saved, change.path, change.value)),
          record(location),
        )

        return Promise.resolve(location)
      }
      return Promise.resolve(route === PATH + '?locale=cs' ? location : [])
    })
  const locationResource = resource
  let dirty = false
  function Workspace() {
    const { navigate } = useAdminNavigation(
      () => dirty,
      () => {
        dirty = false
      },
      onNavigate,
    )
    return (
      <AdminNavigate.Provider value={navigate}>
        {onNavigate && <AdminConfirmation />}
        <AdminPage>
          <ResourceEditor
            resource={locationResource}
            recordId="test-location"
            onDirtyChange={(changed) => {
              dirty = changed
            }}
          />
        </AdminPage>
      </AdminNavigate.Provider>
    )
  }
  await act(() => Promise.resolve(render(<Workspace />)))

  return (changes: Record<string, Json>) => {
    location = { ...location, ...changes }
  }
}

async function openSection(name: string) {
  const heading = screen.getByRole('button', { name })
  await act(() => Promise.resolve(fireEvent.click(heading)))
  const section = heading.closest<HTMLElement>('[data-admin-section]')
  if (!section) {
    throw new Error('Missing location section')
  }
  const form = within(section)

  return { form, heading }
}

async function openLocation(published: boolean, fail = false) {
  await renderLocation(published, fail)
  const { form, heading } = await openSection('Location information')

  return { form, heading, input: form.getByRole('textbox', { name: 'Official website' }) }
}

function locationPatches() {
  return jest
    .mocked(api)
    .mock.calls.filter(([route, method]) => route === PATH && method === 'PATCH')
}

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = jest.fn()
  window.history.replaceState(null, '', window.location.pathname)
  jest.mocked(useSearchParams).mockReturnValue(new ReadonlyURLSearchParams())
  const items = [
    { id: 'test-location', name: 'Trail', kind: 'trail' },
    { id: 'next-location', name: 'Area', kind: 'area' },
  ]
  jest.mocked(useDirectoryItems).mockReturnValue({
    items,
    total: items.length,
    pending: false,
    initialPending: false,
    error: null,
    retry: jest.fn(),
    more: false,
    fetching: false,
    loadMore: jest.fn(),
  })
})

test.each([
  ['trail', 'Location information'],
  ['unavailable', 'General'],
])('opens the available section for section=%s', async (section, heading) => {
  jest.mocked(useSearchParams).mockReturnValue(new ReadonlyURLSearchParams({ section }))
  await renderLocation(true)
  expect(screen.getByRole('button', { name: heading })).toHaveAttribute('aria-expanded', 'true')
})

test('a location publication review keeps the trigger focusable and prevents duplicate reads', async () => {
  await renderLocation(false, false, {}, jest.fn())
  const trigger = screen.getByRole('button', { name: 'Publish location' })
  const review = Promise.withResolvers<Json>()
  jest.mocked(api).mockReturnValueOnce(review.promise)
  act(() => {
    trigger.focus()
  })
  fireEvent.click(trigger)
  expect(trigger).toBeEnabled()
  expect(trigger).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(trigger)
  expect(jest.mocked(api).mock.calls.filter(([url]) => url === PATH + '/publication')).toHaveLength(
    1,
  )
  await act(async () => {
    review.resolve({ published: false, name: 'Trail', revision: 'r', hikes: [] })
    await review.promise
  })
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => {
    expect(trigger).not.toHaveAttribute('aria-disabled')
    expect(trigger).toHaveFocus()
  })
})

test('location arrows guard published edits and never submit them', async () => {
  const navigate = jest.fn()
  await renderLocation(true, false, {}, navigate)
  const { form } = await openSection('Location information')
  const input = form.getByRole('textbox', { name: 'Official website' })
  fireEvent.change(input, { target: { value: WEBSITE } })
  act(() => {
    input.focus()
  })
  expect(fireEvent.keyDown(input, { key: 'ArrowRight' })).toBe(true)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  act(() => {
    input.blur()
  })
  const callsBeforeNavigation = jest.mocked(api).mock.calls.length
  const right = () => fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  right()
  const dialog = await screen.findByRole('dialog')
  expect(right()).toBe(true)
  expect(navigate).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => {
    expect(dialog).not.toBeInTheDocument()
  })
  expect(input).toHaveValue(WEBSITE)
  expect(navigate).not.toHaveBeenCalled()

  right()
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard changes' }),
  )
  await waitFor(() => {
    expect(navigate).toHaveBeenCalledWith('/admin/locations/next-location?section=trail', undefined)
  })
  const writes = jest
    .mocked(api)
    .mock.calls.slice(callsBeforeNavigation)
    .filter(([, method]) => method && method !== 'GET')
    .map(([route, method]) => [route, method])
  expect(writes).toHaveLength(0)
})

test.each([false, true])(
  'location section saving follows publication state %s',
  async (published) => {
    const { form, input } = await openLocation(published)
    jest.useFakeTimers()
    try {
      const authoring = published ? messages.persistence.explicit : messages.persistence.autosave
      expect(form.getByText(authoring)).toBeVisible()
      fireEvent.change(input, { target: { value: WEBSITE } })
      await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 1))
      expect(locationPatches()).toHaveLength(0)
      if (published) {
        await act(() => jest.advanceTimersByTimeAsync(1))
        expect(locationPatches()).toHaveLength(0)
        fireEvent.click(form.getByRole('button', { name: 'Save location information' }))
        await act(() => jest.advanceTimersByTimeAsync(0))
      } else {
        await act(() => jest.advanceTimersByTimeAsync(1))
      }
      expect(locationPatches()).toEqual([
        [
          PATH,
          'PATCH',
          {
            changes: [{ path: ['official_url'], before: null, value: WEBSITE }],
            context: { published },
          },
        ],
      ])
      expect(form.getByText(messages.persistence.saved)).toBeVisible()
    } finally {
      jest.useRealTimers()
    }
  },
)

test('a rejected location autosave keeps the edit visible with inline validation', async () => {
  const { form, heading, input } = await openLocation(false, true)
  jest.useFakeTimers()
  try {
    act(() => {
      input.focus()
    })
    fireEvent.change(input, { target: { value: WEBSITE } })
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(input).toHaveValue(WEBSITE)
    expect(input).toHaveFocus()
    expect(heading).toHaveAttribute('aria-expanded', 'true')
    expect(input).toHaveAccessibleDescription('Enter an official website.')
    expect(form.getByText(messages.persistence.invalid)).toBeVisible()
    expect(form.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument()
  } finally {
    jest.useRealTimers()
  }
})

test('hiking months stay neutral until the first selection and resume after the last month is cleared', async () => {
  await renderLocation(false)
  const { form } = await openSection('Hiking season')
  jest.useFakeTimers()
  try {
    fireEvent.click(form.getByRole('button', { name: messages.add + messages.hikingMonthsLabel }))
    const months = form.getByRole('group', { name: messages.hikingMonthsLabel })
    const june = form.getByRole('button', { name: 'June' })
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2))
    expect(locationPatches()).toHaveLength(0)
    expect(months).toHaveAccessibleDescription(messages.selectHikingMonths)
    expect(months).not.toHaveAttribute('aria-invalid', 'true')
    expect(form.queryByText(messages.persistence.invalid)).not.toBeInTheDocument()
    const formElement = months.closest('form')
    if (!formElement) {
      throw new Error('Missing hiking season form')
    }
    fireEvent.submit(formElement)
    expect(locationPatches()).toHaveLength(0)
    expect(form.getByRole('alert')).toHaveTextContent(messages.selectHikingMonths)
    expect(form.getByText(messages.persistence.invalid)).toBeVisible()

    fireEvent.click(june)
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(locationPatches()[0]?.[2]).toMatchObject({
      changes: [{ path: ['hiking_months'], before: null, value: [6] }],
    })
    expect(form.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(june)
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2))
    expect(locationPatches()).toHaveLength(1)
    expect(months).not.toHaveAttribute('aria-invalid', 'true')

    fireEvent.click(form.getByRole('button', { name: messages.remove }))
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(locationPatches()[1]?.[2]).toMatchObject({
      changes: [{ path: ['hiking_months'], before: [6], value: null }],
    })
  } finally {
    jest.useRealTimers()
  }
})

test.each([
  [
    'Water sources',
    'Add water source',
    'Water source',
    'Natural water',
    'water_sources',
    'natural',
  ],
  [
    'Overnight stays and rules',
    'Add option',
    'Overnight option',
    'Tent',
    'overnight_options',
    'tent',
  ],
  [
    'Overnight stays and rules',
    'Add restriction',
    'Restriction',
    'Fees apply',
    'overnight_restrictions',
    'fees_apply',
  ],
])(
  '%s waits for the first selection in a new row',
  async (section, add, label, name, key, value) => {
    await renderLocation(false)
    const { form } = await openSection(section)
    jest.useFakeTimers()
    try {
      fireEvent.click(form.getByRole('button', { name: add }))
      const select = form.getByRole('combobox', { name: new RegExp(label, 'i') })
      fireEvent.blur(select)
      await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2))
      expect(locationPatches()).toHaveLength(0)
      expect(select).not.toHaveAttribute('aria-invalid', 'true')
      expect(form.queryByText(messages.persistence.invalid)).not.toBeInTheDocument()
      fireEvent.mouseDown(select)
      fireEvent.click(screen.getByRole('option', { name }))
      await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
      expect(locationPatches()[0]?.[2]).toMatchObject({
        changes: [{ path: [key], before: [], value: [value] }],
      })
    } finally {
      jest.useRealTimers()
    }
  },
)

test('water sources show natural first without changing the saved row indexes', async () => {
  await renderLocation(false, false, { water_sources: ['tap', 'natural'] })
  const { form } = await openSection('Water sources')
  const sources = form.getAllByRole('combobox', { name: /Water source/i })
  expect(sources[0]).toHaveTextContent('Natural water')
  expect(sources[1]).toHaveTextContent('Tap water')
  expect(locationPatches()).toHaveLength(0)
  fireEvent.mouseDown(sources[0])
  expect(screen.getAllByRole('option')[0]).toHaveTextContent('Natural water')
  fireEvent.click(screen.getByRole('option', { name: 'Bottled water (paid)' }))
  expect(sources[0]).toHaveTextContent('Bottled water (paid)')
  expect(sources[1]).toHaveTextContent('Tap water')
})

test('trail geometry uses a searchable reference without a redundant popup title', async () => {
  await renderLocation(false)
  const { form } = await openSection('Location and geography')
  const field = form.getByRole('combobox', { name: 'Route template' })
  expect(field).toHaveAttribute('placeholder', messages.geometry.searchTemplates)
  expect(form.getByRole('button', { name: 'Open' })).not.toHaveAttribute('title')
  expect(form.getByText(messages.geometry.chooseTemplate)).toBeVisible()
})

test('pending geometry stays separate from the saved file until cancellation', async () => {
  await renderLocation(true, false, { kind: 'area', polygon_filename: 'saved.geojson' })
  const { form } = await openSection('Location and geography')
  const labels = messages.geometry
  const optimize = form.getByRole('checkbox', { name: labels.optimize })
  expect(optimize).not.toBeChecked()
  fireEvent.click(optimize)
  fireEvent.change(form.getByLabelText(labels.replace), {
    target: { files: [new File(['{}'], 'pending.geojson')] },
  })
  expect(form.getByText(labels.saved)).toBeVisible()
  expect(form.getByText(labels.active)).toBeVisible()
  expect(form.getByRole('separator')).toBeVisible()
  expect(form.getByText(labels.replacement)).toBeVisible()
  expect(form.getByText('pending.geojson')).toBeVisible()
  expect(form.getByRole('checkbox', { name: labels.optimize })).toBeChecked()
  fireEvent.click(form.getByRole('button', { name: messages.cancel }))
  expect(form.queryByRole('separator')).not.toBeInTheDocument()
  expect(form.queryByText('pending.geojson')).not.toBeInTheDocument()
  expect(form.getByText('saved.geojson')).toBeVisible()
  expect(form.getByRole('checkbox', { name: labels.optimize })).not.toBeChecked()
})

test('a stale draft replacement keeps its file and optimization until explicit resolution', async () => {
  await renderLocation(false, false, {
    kind: 'area',
    polygon_filename: 'old.geojson',
    polygon_revision: 'old',
  })
  const { form } = await openSection('Location and geography')
  const labels = messages.geometry
  const mock = jest.mocked(api)
  const writes = () => mock.mock.calls.filter(([route]) => route.startsWith(PATH + '/polygon?'))
  const file = new File(['{}'], 'ours.geojson')
  jest.useFakeTimers()
  try {
    mock.mockRejectedValueOnce(
      new ApiError('Changed', 412, [], {
        code: 'polygon_changed',
        polygon_filename: 'new.geojson',
        polygon_revision: 'new',
      }),
    )
    fireEvent.click(form.getByRole('checkbox', { name: labels.optimize }))
    fireEvent.change(form.getByLabelText(labels.replace), { target: { files: [file] } })
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(form.getByText('new.geojson')).toBeVisible()
    expect(form.getByText('ours.geojson')).toBeVisible()
    expect(form.getByText(labels.conflict)).toBeVisible()
    const optimize = form.getByRole('checkbox', { name: labels.optimize })
    expect(optimize).toBeChecked()
    fireEvent.click(optimize)
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    fireEvent.click(optimize)
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    const retry = () =>
      act(() =>
        Promise.resolve(fireEvent.click(form.getByRole('button', { name: messages.retry }))),
      )
    await retry()
    expect(writes()).toHaveLength(1)
    expect(writes()[0][0]).toContain('expected=old')
    window.addEventListener(
      'admin-confirm',
      (event) => {
        event.preventDefault()
        const { detail } = event as CustomEvent<Confirmation>
        expect(detail.action).toBe('conflict')
        detail.resolve(true)
      },
      { once: true },
    )
    await retry()
    expect(writes()).toHaveLength(2)
    expect(writes()[1]).toEqual([
      PATH + '/polygon?expected=new&draft_only=true&filename=ours.geojson&optimize=true',
      'PUT',
      file,
    ])
    expect(form.queryByText(labels.conflict)).toBeNull()
  } finally {
    jest.useRealTimers()
  }
})

test('published polygon failures offer Retry and reuse the staged upload', async () => {
  await renderLocation(true, false, { kind: 'area' })
  const { form } = await openSection('Location and geography')
  const file = new File(['{}'], 'area.geojson')
  fireEvent.change(form.getByLabelText(messages.geometry.upload), { target: { files: [file] } })
  jest.mocked(api).mockRejectedValueOnce(new ApiError('Unavailable', 503))
  const save = 'Save location and geography'
  await act(() => Promise.resolve(fireEvent.click(form.getByRole('button', { name: save }))))
  expect(form.getByText(messages.geometry.failed)).toBeVisible()
  expect(form.queryByRole('button', { name: save })).toBeNull()
  await act(() =>
    Promise.resolve(fireEvent.click(form.getByRole('button', { name: messages.retry }))),
  )
  expect(
    jest.mocked(api).mock.calls.filter(([, method, body]) => method === 'PUT' && body === file),
  ).toHaveLength(2)
  expect(form.getByRole('button', { name: save })).toBeVisible()
})

test('concurrent publication keeps the staged polygon until an explicit published retry', async () => {
  const update = await renderLocation(false, false, {
    kind: 'area',
    polygon_filename: 'saved.geojson',
    polygon_revision: 'original',
  })
  const { form } = await openSection('Location and geography')
  const file = new File(['{}'], 'replacement.geojson')
  const mock = jest.mocked(api)
  const writes = () => mock.mock.calls.filter(([route]) => route.startsWith(PATH + '/polygon?'))
  const optimize = () => form.getByRole('checkbox', { name: messages.geometry.optimize })
  jest.useFakeTimers()
  try {
    fireEvent.click(optimize())
    fireEvent.change(form.getByLabelText(messages.geometry.replace), { target: { files: [file] } })
    update({ published: true })
    mock.mockRejectedValueOnce(
      new ApiError(messages.persistence.changed, 412, [], { code: 'context_changed' }),
    )
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(form.getByText(messages.persistence.explicit)).toBeVisible()
    expect(form.getByText('saved.geojson')).toBeVisible()
    expect(form.getByText(file.name)).toBeVisible()
    expect(optimize()).toBeChecked()
    fireEvent.click(optimize())
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    fireEvent.click(optimize())
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(writes()).toHaveLength(1)
    expect(writes()[0][0]).toContain('draft_only=true')
    mock.mockImplementationOnce(() => {
      update({ polygon_filename: file.name, polygon_revision: 'updated' })

      return Promise.resolve({})
    })
    await act(() =>
      Promise.resolve(fireEvent.click(form.getByRole('button', { name: messages.retry }))),
    )
    expect(writes()).toHaveLength(2)
    expect(writes()[1]).toEqual([
      PATH +
        '/polygon?expected=original&draft_only=false&filename=replacement.geojson&optimize=true',
      'PUT',
      file,
    ])
    expect(form.getByText(file.name)).toBeVisible()
    expect(form.queryByText('saved.geojson')).toBeNull()
    expect(form.queryByRole('button', { name: messages.retry })).toBeNull()
    expect(form.getByText(messages.persistence.explicit)).toBeVisible()
  } finally {
    jest.useRealTimers()
  }
})
