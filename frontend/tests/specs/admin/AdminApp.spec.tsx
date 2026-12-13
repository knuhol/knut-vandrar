import type * as ReactModule from 'react'
import { duration } from '@mui/material/styles'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type * as TranslationFieldModule from '@/app/admin/ui/ManagedTranslationField/ManagedTranslationField'
import type * as HikeFieldsModule from '@/app/admin/ui/HikeWorkspace/HikeFields/HikeFields'
import type * as SectionModule from '@/app/admin/ui/EditorSection/EditorSection'
import type * as AdminClientModule from '@/admin/client'

import { AdminApp } from '@/app/admin/ui/AdminApp'
import { adminNavigation, adminRoute, entityHref } from '@/admin/routes'
import { resources, type Json } from '@/admin/resources'
import { api, ApiError } from '@/admin/client'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import type { MapShareOperations } from '@/admin/mapshare'
import messages from '@/admin/messages/en.json'

jest.mock('@refinedev/core', () => ({
  Refine: ({ children }: { children: ReactModule.ReactNode }) => <>{children}</>,
  useInfiniteList: () => ({
    query: {
      data: {
        pages: [
          { data: [{ id: 'hike-id', title: 'Muddus', published: false, relations: [] }], total: 1 },
        ],
      },
    },
  }),
  useList: () => ({
    result: {
      data: [{ id: 'hike-id', title: 'Muddus', published: false, relations: [] }],
      total: 1,
    },
    query: { refetch: jest.fn() },
  }),
}))
jest.mock('@/admin/client', () => ({
  ...jest.requireActual<typeof AdminClientModule>('@/admin/client'),
  api: jest.fn(),
  dataProvider: {},
}))
jest.mock('@/app/admin/ui/Fields/Fields', () => ({
  Fields: () => <div>Fields</div>,
}))
jest.mock('@/app/admin/ui/HikeWorkspace/HikeFields/HikeFields', () => {
  const { useContext } = jest.requireActual<typeof ReactModule>('react')
  const { ManagedTranslationScope } = jest.requireActual<typeof TranslationFieldModule>(
    '@/app/admin/ui/ManagedTranslationField/ManagedTranslationField',
  )
  const actual = jest.requireActual<typeof HikeFieldsModule>(
    '@/app/admin/ui/HikeWorkspace/HikeFields/HikeFields',
  )

  return {
    HikeFields: function HikeFields({
      scope: fieldScope,
      ...props
    }: ReactModule.ComponentProps<typeof actual.HikeFields>) {
      const scope = useContext(ManagedTranslationScope)
      return (
        <>
          <actual.HikeFields {...props} scope={fieldScope} />
          {fieldScope === 'journey' && (
            <button type="button" onClick={scope?.onSaved}>
              Acknowledge translation save
            </button>
          )}
        </>
      )
    },
  }
})
jest.mock('@/app/admin/ui/GalleryEditor/GalleryEditor', () => {
  const { EditorSection } = jest.requireActual<typeof SectionModule>(
    '@/app/admin/ui/EditorSection/EditorSection',
  )
  return {
    GalleryEditor: () => (
      <EditorSection sectionId="gallery" title="Photos">
        <div>Photo editor</div>
      </EditorSection>
    ),
  }
})
jest.mock('@/app/admin/ui/AchievementsEditor/AchievementsEditor', () => ({
  AchievementsEditor: () => <div>Achievement editor</div>,
}))
jest.mock('@/app/admin/ui/Translations/Translations', () => ({ TranslationRequest: () => null }))
jest.mock('@/app/admin/ui/ImagePreview/ImagePreview', () => ({
  ImagePreview: ({ src, onError }: { src: string; onError: () => void }) => (
    <button type="button" data-src={src} onClick={onError}>
      Simulate preview failure
    </button>
  ),
}))

beforeEach(() => {
  window.history.replaceState(null, '', window.location.pathname)
  HTMLElement.prototype.scrollIntoView = jest.fn()
})

test.each([true, false])(
  'the location logo picker accepts SVG and follows publication state %s',
  async (published) => {
    const id = 'vector-location'
    const file = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'trail.svg', {
      type: 'image/svg+xml',
    })
    const path = `locations/${id}/logo`
    const uploadPath = path + '?expected=none' + (published ? '' : '&draft_only=true')
    let saved: Json = { id, kind: 'trail', name: 'Vector Trail', published }
    const request = jest
      .mocked(api)
      .mockReset()
      .mockImplementation((route, method) => {
        if (method === 'PUT' && route === uploadPath) {
          saved = {
            id,
            kind: 'trail',
            name: 'Vector Trail',
            published,
            image_revision: 'saved-svg',
            logo_url: '/api/' + path,
          }
          return Promise.resolve(saved)
        }
        return Promise.resolve(
          route === `locations/${id}?locale=en` ? saved : { items: [], total: 0 },
        )
      })
    const route = adminRoute(['locations', id])
    if (!route) {
      throw new Error('Missing location editor route')
    }
    render(<AdminApp environment="local" route={route} />)
    fireEvent.click(await screen.findByRole('button', { name: messages.editor.logo }))
    const picker = screen.getByLabelText(messages.image, { selector: 'input' })
    expect(picker.getAttribute('accept')?.split(',')).toEqual(
      expect.arrayContaining(['image/svg+xml', '.svg']),
    )
    fireEvent.change(picker, { target: { files: [file] } })
    expect(screen.getByText(file.name)).toBeVisible()
    expect(request.mock.calls.some(([, method]) => method === 'PUT')).toBe(false)
    if (published) {
      fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveImage }))
    } else {
      expect(
        screen.queryByRole('button', { name: messages.persistence.saveImage }),
      ).not.toBeInTheDocument()
    }
    expect(
      await screen.findByRole('button', { name: 'Simulate preview failure' }, { timeout: 3000 }),
    ).toHaveAttribute(
      'data-src',
      expect.stringContaining('/api/admin/backend/' + path + '?preview='),
    )
    expect(request).toHaveBeenCalledWith(uploadPath, 'PUT', file)
  },
)

test('opening a hike loads the photo and achievement editors without React errors', async () => {
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(
        path === 'hikes/hike-id?locale=en'
          ? { id: 'hike-id', status: 'planned', published: false, english_title: 'Muddus' }
          : [],
      ),
    )
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    render(
      <AdminApp
        environment="local"
        route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
      />,
    )
    await screen.findByText('Photo editor')
    const trail = screen.getByRole('navigation', { name: messages.adminBreadcrumbs.label })
    expect(within(trail).getByRole('link', { name: 'Hikes' })).toHaveAttribute(
      'href',
      '/admin/hikes',
    )
    expect(trail.querySelector('[aria-current="page"]')).toHaveTextContent('Muddus')
    expect(within(trail).queryByRole('link', { name: 'Muddus' })).not.toBeInTheDocument()
    expect(screen.getByText(messages.draft)).toBeInTheDocument()
    expect(screen.getByText('Achievement editor')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  } finally {
    error.mockRestore()
  }
})

test('recorded source uploads are unavailable while a hike is ongoing', async () => {
  const request = jest.mocked(api).mockReset()
  request.mockImplementation((path) =>
    Promise.resolve(
      path === 'hikes/hike-id?locale=en'
        ? { id: 'hike-id', status: 'ongoing', published: true, english_title: 'Muddus' }
        : [],
    ),
  )
  render(
    <AdminApp
      environment="local"
      route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
    />,
  )
  await screen.findByRole('heading', { name: 'Muddus' })
  fireEvent.click(screen.getByRole('button', { name: messages.hikeEditor.sections.tracking }))
  expect(await screen.findByText(messages.hikeImport.noSourcesOngoing)).toBeVisible()
  expect(screen.getByLabelText(messages.hikeImport.recorded)).toBeDisabled()
  expect(screen.getByLabelText(messages.hikeImport.mapshare)).toBeDisabled()
})

test('adding a draft information card waits for its URL before attempting a section save', async () => {
  const request = jest.mocked(api).mockReset()
  request.mockImplementation((path) =>
    Promise.resolve(
      path === 'hikes/hike-id?locale=en'
        ? { id: 'hike-id', status: 'planned', published: false, cards: [] }
        : [],
    ),
  )
  render(
    <AdminApp
      environment="local"
      route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
    />,
  )
  const cards = await screen.findByRole('button', { name: messages.hikeEditor.sections.cards })
  expect(cards).toHaveAccessibleDescription('Optional 0 cards')
  fireEvent.click(cards)
  const add = await screen.findByRole('button', { name: messages.hikeEditor.addCard })
  jest.useFakeTimers()
  try {
    fireEvent.click(add)
    await act(() => jest.advanceTimersByTimeAsync(1000))
    const form = add.closest('form')
    if (!form) {
      throw new Error('Missing information cards form')
    }
    const section = within(form)
    expect(section.getByText(messages.persistence.unpersisted)).toBeVisible()
    expect(section.getByText(messages.persistence.waitCardUrl)).toBeVisible()
    expect(section.queryByText(messages.persistence.invalid)).not.toBeInTheDocument()
    expect(request.mock.calls.some(([, method]) => method === 'PATCH')).toBe(false)
  } finally {
    jest.useRealTimers()
  }
})

test('publishing a hike draft requires confirmation', async () => {
  let published = false
  jest.mocked(api).mockImplementation((path) => {
    if (path === 'hike-imports/hike-id/publish?expected=rev') {
      published = true
    }
    return Promise.resolve(
      path === 'hikes/hike-id?locale=en'
        ? { id: 'hike-id', status: 'planned', published, publication_revision: 'rev' }
        : [],
    )
  })
  render(
    <AdminApp
      environment="local"
      route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
    />,
  )
  const publish = await screen.findByRole('button', { name: messages.hikeImport.publish })
  fireEvent.click(publish)
  expect(await screen.findByRole('dialog')).toHaveTextContent(messages.hikeWorkflow.confirmPublish)
  fireEvent.click(screen.getByRole('button', { name: messages.cancel }))
  expect(api).not.toHaveBeenCalledWith('hike-imports/hike-id/publish?expected=rev', 'POST')
  fireEvent.click(publish)
  fireEvent.click(screen.getByRole('button', { name: messages.confirmActions.publish.button }))
  await waitFor(() => {
    expect(api).toHaveBeenCalledWith('hike-imports/hike-id/publish?expected=rev', 'POST')
  })
  await waitFor(() => {
    expect(
      screen.queryByRole('button', { name: messages.hikeWorkflow.publish }),
    ).not.toBeInTheDocument()
  })
})

test('publishing uses the refreshed hike revision after a translation save', async () => {
  let revision = 'old'
  const read = 'hikes/hike-id?locale=en'
  jest
    .mocked(api)
    .mockClear()
    .mockImplementation((path) =>
      Promise.resolve(
        path === read
          ? { id: 'hike-id', status: 'planned', published: false, publication_revision: revision }
          : [],
      ),
    )
  render(
    <AdminApp
      environment="local"
      route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
    />,
  )
  const saved = (
    await screen.findAllByRole('button', { name: 'Acknowledge translation save', hidden: true })
  )[0]
  revision = 'translated'
  fireEvent.click(saved)
  const publish = screen.getByRole('button', { name: messages.hikeImport.publish })
  await waitFor(() => {
    expect(jest.mocked(api).mock.calls.filter(([path]) => path === read)).toHaveLength(2)
    expect(publish).toBeEnabled()
  })
  fireEvent.click(publish)
  fireEvent.click(screen.getByRole('button', { name: messages.confirmActions.publish.button }))
  await waitFor(() => {
    expect(api).toHaveBeenCalledWith('hike-imports/hike-id/publish?expected=translated', 'POST')
  })
})

test('a stale publication revision refreshes the hike and a retry reveals field blockers', async () => {
  jest.useFakeTimers()
  try {
    let revision = 'old'
    const request = jest.mocked(api)
    request.mockImplementation((path) => {
      if (path === 'hike-imports/hike-id/publish?expected=old') {
        revision = 'fresh'
        return Promise.reject(new ApiError(messages.persistence.changed, 412))
      }
      if (path === 'hike-imports/hike-id/publish?expected=fresh') {
        return Promise.reject(
          new ApiError('Required for publication', 422, [
            { path: ['actual_end_at'], message: 'Enter the actual end date.' },
          ]),
        )
      }

      return Promise.resolve(
        path === 'hikes/hike-id?locale=en'
          ? {
              id: 'hike-id',
              status: 'completed',
              published: false,
              publication_revision: revision,
              time_zone: 'Europe/Stockholm',
            }
          : [],
      )
    })
    render(
      <AdminApp
        environment="local"
        route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
      />,
    )
    const publish = await screen.findByRole('button', { name: messages.hikeImport.publish })
    async function confirmPublish() {
      fireEvent.click(publish)
      const dialog = screen.getByRole('dialog')
      await act(async () => {
        fireEvent.click(
          within(dialog).getByRole('button', { name: messages.confirmActions.publish.button }),
        )
        await jest.advanceTimersByTimeAsync(duration.leavingScreen)
      })
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })
    }

    await confirmPublish()
    const notice = await screen.findByText(messages.hikeWorkflow.publicationChanged)
    expect(notice.closest('#publish')).toBeNull()
    expect(notice.closest('[data-entity-action-messages]')).toHaveAttribute(
      'data-entity-action-messages',
      'information',
    )
    expect(screen.queryByText(messages.hikeWorkflow.notPublishable)).not.toBeInTheDocument()
    await waitFor(() => {
      expect(publish).toBeEnabled()
    })

    await confirmPublish()
    const failure = await screen.findByText(messages.hikeWorkflow.notPublishable)
    expect(failure.closest('[data-entity-action-messages]')).toHaveAttribute(
      'data-entity-action-messages',
      'error',
    )
    expect(failure.parentElement).toHaveTextContent('Enter the actual end date.')
    await waitFor(() => {
      const journey = document.querySelector('#journey')
      expect(journey).toHaveTextContent('Enter the actual end date.')
      expect(journey).toHaveTextContent(messages.editor.validationError)
    })
    expect(screen.queryByText(messages.hikeWorkflow.publicationChanged)).not.toBeInTheDocument()
  } finally {
    jest.useRealTimers()
  }
})

test('Hikes exposes a stable link to each editor and every admin workspace', async () => {
  render(<AdminApp environment="local" route={{ workspace: 'resource', resource: resources[0] }} />)
  expect(
    screen.queryByRole('navigation', { name: messages.adminBreadcrumbs.label }),
  ).not.toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Muddus' })).toHaveAttribute(
    'href',
    '/admin/hikes/hike-id',
  )
  expect(screen.getByRole('link', { name: 'Create hike' })).toHaveAttribute(
    'href',
    '/admin/hikes/new',
  )
  expect(screen.getByRole('link', { name: 'Hikes' })).toHaveAttribute('aria-current', 'location')
  for (const resource of adminNavigation.flatMap((group) => group.destinations)) {
    expect(screen.getByRole('link', { name: resource.label })).toHaveAttribute(
      'href',
      '/admin/' + resource.name,
    )
  }
  expect(adminRoute(['settings'])).toEqual({ workspace: 'garmin-inreach' })
  const navigation = screen.getByRole('navigation', { name: messages.adminSections })
  const content = within(navigation).getByRole('region', { name: messages.adminNavigation.content })
  expect(
    within(content)
      .getAllByRole('link')
      .slice(0, 3)
      .map((link) => link.textContent),
  ).toEqual(['Hikes', 'Locations', 'Route templates'])
  expect(
    within(navigation)
      .getAllByRole('heading')
      .map((heading) => heading.textContent),
  ).toEqual(['Content', 'Translations', 'System'])
  expect(
    within(navigation).getByRole('link', { name: messages.adminNavigation.search }),
  ).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K')
  expect(
    within(navigation).getByRole('link', { name: messages.adminNavigation.publicWebsite }),
  ).toHaveAttribute('target', '_blank')
  expect(
    within(navigation).getByRole('link', { name: messages.adminNavigation.translate }),
  ).toHaveAttribute('href', '/admin/translations')
  expect(
    within(navigation).getByRole('link', { name: messages.adminNavigation.configure }),
  ).toHaveAttribute('href', '/admin/translation-configurations')
})

function renderGarmin() {
  window.history.replaceState(null, '', window.location.pathname)
  return render(<AdminApp environment="local" route={{ workspace: 'garmin-inreach' }} />)
}

async function openGarminSection(title: string) {
  const button = await screen.findByRole('button', { name: title })
  if (button.getAttribute('aria-expanded') === 'false') {
    fireEvent.click(button)
  }

  return within(await screen.findByRole('region', { name: new RegExp('^' + title) }))
}

async function clickAndSettle(target: HTMLElement) {
  await act(() => Promise.resolve(fireEvent.click(target)))
}

function openEditorSection(id: string, title: string) {
  const section = document.getElementById(id)
  if (!section) {
    throw new Error(`Missing editor section: ${id}`)
  }
  const header = within(section).getByRole('button', { name: title })
  if (header.getAttribute('aria-expanded') === 'false') {
    fireEvent.click(header)
  }
  expect(header).toHaveAttribute('aria-expanded', 'true')
  const region = document.getElementById(header.getAttribute('aria-controls') ?? '')
  if (!region) {
    throw new Error(`Missing editor section content: ${id}`)
  }

  return within(region)
}

function finishDialogExit(dialog: HTMLElement) {
  act(() => {
    jest.advanceTimersByTime(duration.leavingScreen)
  })
  expect(dialog).not.toBeInTheDocument()
}

const openGarminStatus = () => openEditorSection('garmin-status', messages.garmin.status)
const openGarminConnection = () =>
  openEditorSection('garmin-connection', messages.garmin.configuration)
const openGarminSettings = () =>
  openEditorSection('garmin-settings', messages.garmin.trackingSettings)

function operations(tracking_interval_minutes = 10): MapShareOperations {
  return {
    tracking_interval_minutes,
    configuration_revision: 'saved-config',
    mapshare_url: 'https://share.garmin.com/fixture',
    polling_interval_seconds: 120,
    polling: {
      as_of: new Date().toISOString(),
      mode: 'idle',
      health: 'idle',
      outcome: null,
      attempt_age_seconds: null,
      success_age_seconds: null,
      interval_seconds: 120,
      covered_until: null,
      next_attempt_at: null,
    },
    polling_expected: false,
    polling_health: 'idle',
    discovery: { ongoing: false, can_arm: true, armed_at: null },
    ongoing_hike: null,
    poll_error: null,
    last_poll_attempt: null,
    last_successful_poll: null,
    last_tracking_point: null,
    verification: null,
  }
}
function garminConfig(snapshot: MapShareOperations, password: string) {
  return {
    password,
    configuration_revision: snapshot.configuration_revision,
    tracking_interval_minutes: snapshot.tracking_interval_minutes,
  }
}

test('failed settings saves retain the input and keep the navigation warning until retry succeeds', async () => {
  const request = jest.mocked(api)
  let settings = { password: '', tracking_interval_minutes: 10 }
  let writes = 0
  request.mockImplementation((path, method) => {
    if (path === 'settings/mapshare/operations') {
      return Promise.resolve(operations(settings.tracking_interval_minutes))
    }
    if (path !== 'settings/mapshare') {
      return Promise.resolve({})
    }
    if (method !== 'PATCH') {
      return Promise.resolve(
        garminConfig(operations(settings.tracking_interval_minutes), settings.password),
      )
    }
    if (++writes === 1) {
      return Promise.reject(new Error('Offline'))
    }
    settings = { ...settings, tracking_interval_minutes: 15 }

    return Promise.resolve(settings)
  })
  renderGarmin()
  const tracking = await openGarminSection(messages.garmin.trackingSettings)
  const interval = tracking.getByRole('spinbutton')
  fireEvent.change(interval, { target: { value: '15' } })
  fireEvent.click(screen.getByRole('button', { name: messages.saveMapshareSettings }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
  expect(interval).toHaveValue(15)
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: messages.saveMapshareSettings }))
  await tracking.findByText(messages.persistence.saved)
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
})

test('opens the requested canonical route template directly', async () => {
  const id = 'record-id'
  jest.mocked(api).mockResolvedValue({ id, name: 'Kungsleden', stages: [] })
  render(
    <AdminApp environment="local" route={{ workspace: 'track-collections', selection: { id } }} />,
  )
  expect(await screen.findByDisplayValue('Kungsleden')).toBeInTheDocument()
  const trail = screen.getByRole('navigation', { name: messages.adminBreadcrumbs.label })
  expect(within(trail).getByRole('link')).toHaveAttribute('href', '/admin/track-collections')
  expect(trail.querySelector('[aria-current="page"]')).toHaveTextContent('Kungsleden')
  expect(api).toHaveBeenCalledWith(
    'track-collections/record-id',
    'GET',
    undefined,
    expect.any(AbortSignal),
  )
})

test('a same-template route refresh retains the selected draft and a different template starts clean', async () => {
  const request = jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve<Json>(
        path.startsWith('admin-listings')
          ? { items: [] }
          : { id: path.split('/').at(-1) ?? '', name: path, stages: [] },
      ),
    )
  const template = (id: string) => (
    <AdminApp environment="local" route={{ workspace: 'track-collections', selection: { id } }} />
  )
  const { rerender } = render(template('one'))
  const name = await screen.findByDisplayValue('track-collections/one')
  act(() => {
    name.focus()
  })
  fireEvent.change(name, { target: { value: 'Local revision' } })
  rerender(template('one'))
  expect(name).toHaveFocus()
  expect(name).toHaveValue('Local revision')
  expect(request.mock.calls.filter(([path]) => path === 'track-collections/one')).toHaveLength(1)
  rerender(template('two'))
  expect(name).not.toBeInTheDocument()
  await screen.findByDisplayValue('track-collections/two')
})

test('nested records open in the owning hike section', () => {
  for (const [child, entity, section] of [
    ['photos', 'photo', 'gallery'],
    ['achievements', 'achievement', 'achievements'],
  ] as const) {
    expect(
      adminNavigation.flatMap((group) => group.destinations.map((item) => item.name)),
    ).not.toContain(child)
    expect(adminRoute([child])).toBeUndefined()
    expect(adminRoute([child, 'record'])).toBeUndefined()
    expect(adminRoute(['hikes', 'owner', child, 'record'])).toBeUndefined()
    expect(entityHref({ entity, id: 'record', hike_id: 'owner' })).toBe(
      '/admin/hikes/owner#' + section,
    )
  }
})

test('discovery requires saved input and confirmation for both transitions', async () => {
  const request = jest.mocked(api)
  const snapshot = operations()
  const armedAt = '2026-09-17T08:00:00Z'
  snapshot.last_successful_poll = '2026-09-16T08:00:00Z'
  const armedRefresh = Promise.withResolvers<Json>()
  request.mockImplementation((path, method, body) => {
    if (path === 'settings/mapshare/operations') {
      return snapshot.discovery.armed_at ? armedRefresh.promise : Promise.resolve({ ...snapshot })
    }
    if (path === 'settings/mapshare') {
      return Promise.resolve(garminConfig(snapshot, 'synthetic-current-password'))
    }
    if (path === 'settings/mapshare/discovery' && method === 'PUT') {
      const armed = (body as { armed: boolean }).armed
      snapshot.discovery = { ...snapshot.discovery, armed_at: armed ? armedAt : null }

      return Promise.resolve(snapshot.discovery)
    }

    return Promise.reject(new Error('Unexpected request'))
  })
  jest.useFakeTimers()
  try {
    jest.setSystemTime(new Date('2026-09-17T08:20:00Z'))
    const mounted = await act(() => Promise.resolve(renderGarmin()))
    const status = openGarminStatus()
    const arm = status.getByRole('button', { name: messages.armDiscovery })
    expect(status.getByRole('region', { name: messages.garmin.activity })).not.toContainElement(arm)
    const connection = openGarminConnection()
    const password = connection.getByLabelText(messages.mapsharePassword)
    expect(password).toHaveAttribute('type', 'password')
    expect(connection.getByRole('button', { name: messages.garmin.copyPassword })).toBeEnabled()
    fireEvent.change(password, { target: { value: 'editing' } })
    openGarminStatus()
    expect(arm).toBeDisabled()
    expect(status.getByText(messages.garmin.saveBeforeArming)).toBeVisible()
    openGarminConnection()
    fireEvent.click(connection.getByRole('button', { name: messages.cancel }))
    openGarminStatus()

    fireEvent.click(arm)
    const armDialog = screen.getByRole('dialog', {
      name: messages.confirmActions.armDiscovery.title,
    })
    expect(request.mock.calls.some(([, method]) => method === 'PUT')).toBe(false)
    await clickAndSettle(within(armDialog).getByRole('button', { name: messages.armDiscovery }))
    finishDialogExit(armDialog)
    const disarm = status.getByRole('button', { name: messages.disarmDiscovery })
    expect(screen.getByText(messages.garmin.armed)).toBeVisible()
    expect(status.getByText(messages.garmin.armedSince)).toBeVisible()
    expect(status.getByText('now')).toHaveAttribute('datetime', armedAt)
    expect(status.getByText(messages.garmin.pollWaiting)).toBeVisible()
    expect(status.queryByText(/16 Sept? 2026/)).not.toBeInTheDocument()
    expect(disarm).toBeDisabled()
    await act(async () => {
      armedRefresh.resolve({
        ...snapshot,
        polling: {
          ...snapshot.polling,
          as_of: armedAt,
          mode: 'armed',
          health: 'healthy',
          outcome: 'empty',
          attempt_age_seconds: 0,
          success_age_seconds: 0,
          covered_until: armedAt,
        },
        polling_expected: true,
        polling_health: 'healthy',
        last_poll_attempt: armedAt,
        last_successful_poll: armedAt,
      })
      await armedRefresh.promise
    })
    expect(disarm).toBeEnabled()
    expect(status.getByText(messages.garmin.pollResults.empty)).toBeVisible()
    expect(status.getByText(messages.garmin.coveredUntil)).toBeVisible()
    expect(request).toHaveBeenCalledWith('settings/mapshare/discovery', 'PUT', {
      armed: true,
      expected_armed_at: null,
      configuration_revision: 'saved-config',
    })
    fireEvent.click(disarm)
    const disarmDialog = screen.getByRole('dialog', {
      name: messages.confirmActions.disarmDiscovery.title,
    })
    await clickAndSettle(
      within(disarmDialog).getByRole('button', { name: messages.disarmDiscovery }),
    )
    finishDialogExit(disarmDialog)
    expect(request).toHaveBeenCalledWith('settings/mapshare/discovery', 'PUT', {
      armed: false,
      expected_armed_at: armedAt,
      configuration_revision: 'saved-config',
    })
    expect(status.getByRole('button', { name: messages.armDiscovery })).toBeEnabled()
    expect(status.queryByText(messages.garmin.armedSince)).not.toBeInTheDocument()
    expect(status.queryByText(messages.garmin.lastResult)).not.toBeInTheDocument()
    mounted.unmount()
  } finally {
    jest.useRealTimers()
  }
})

test('idle tracking shows a fixed timestamp for the previous successful poll', async () => {
  jest.useFakeTimers()
  try {
    const snapshot = operations()
    const previousPoll = new Date(Date.now() - 30_000).toISOString()
    snapshot.last_successful_poll = previousPoll
    jest
      .mocked(api)
      .mockImplementation((path) =>
        Promise.resolve(path === 'settings/mapshare' ? garminConfig(snapshot, 'saved') : snapshot),
      )
    renderGarmin()
    const panel = await screen.findByRole('region', { name: messages.garmin.status })
    const poll = within(panel).getByRole('time')
    const formatted = adminDateTimeFormatter({ seconds: true })
    expect(poll).toHaveTextContent(formatted.format(Date.parse(previousPoll)))
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000)
    })
    expect(poll).toHaveTextContent(formatted.format(Date.parse(previousPoll)))
  } finally {
    jest.useRealTimers()
  }
})

test('the armed time uses the server clock before the first poll', async () => {
  const snapshot = operations()
  const armedAt = '2026-09-17T08:00:00Z'
  snapshot.discovery.armed_at = armedAt
  snapshot.polling_expected = true
  snapshot.polling_health = 'waiting'
  snapshot.polling = {
    ...snapshot.polling,
    mode: 'armed',
    health: 'waiting',
    as_of: '2026-09-17T08:02:15Z',
  }
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(path === 'settings/mapshare' ? garminConfig(snapshot, 'saved') : snapshot),
    )
  renderGarmin()
  const panel = within(await screen.findByRole('region', { name: messages.garmin.status }))
  expect(panel.getByText(messages.garmin.pollWaiting)).toBeVisible()
  expect(panel.getByText('2 minutes ago')).toHaveAttribute('datetime', armedAt)
})

test('the Garmin workspace identifies replay without claiming live polling or a failure', async () => {
  const snapshot = operations()
  snapshot.ongoing_hike = { id: 'replay-hike', name: 'Recorded hike' }
  snapshot.discovery = { ongoing: true, can_arm: false, armed_at: null }
  snapshot.polling.mode = 'replay'
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(path === 'settings/mapshare' ? garminConfig(snapshot, 'saved') : snapshot),
    )
  renderGarmin()
  const panel = within(await screen.findByRole('region', { name: messages.garmin.status }))
  expect(screen.getByText(messages.developer.operational)).toBeVisible()
  expect(panel.getByText(messages.garmin.replayDetail)).toBeVisible()
  expect(panel.getByRole('link', { name: 'Recorded hike' })).toHaveAttribute(
    'href',
    '/admin/hikes/replay-hike',
  )
  for (const label of [
    messages.garmin.active,
    messages.garmin.activeDetail,
    messages.garmin.trackingError,
    messages.garmin.pollUnavailable,
    messages.garmin.lastAttempt,
    messages.garmin.lastSuccess,
    messages.garmin.lastPoint,
    messages.garmin.coveredUntil,
    messages.garmin.lastResult,
  ]) {
    expect(screen.queryByText(label)).not.toBeInTheDocument()
  }
})

test('Garmin uses server ages and elapsed time on a device ten minutes behind', async () => {
  jest.useFakeTimers()
  try {
    jest.setSystemTime(new Date('2026-09-11T00:00:00Z'))
    const snapshot = operations()
    snapshot.ongoing_hike = { id: 'ongoing-id', name: 'Ongoing example' }
    snapshot.discovery = { ongoing: true, can_arm: false, armed_at: null }
    snapshot.polling_expected = true
    snapshot.polling_health = 'failed'
    snapshot.last_poll_attempt = '2026-09-11T00:09:50Z'
    snapshot.last_successful_poll = '2026-09-11T00:05:00Z'
    snapshot.last_tracking_point = '2026-09-10T23:45:00Z'
    snapshot.polling = {
      ...snapshot.polling,
      as_of: '2026-09-11T00:10:00Z',
      mode: 'ongoing',
      health: 'failed',
      outcome: 'feed_failed',
      attempt_age_seconds: 10,
      success_age_seconds: 300,
      next_attempt_at: '2026-09-11T00:11:50Z',
    }
    jest
      .mocked(api)
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce(garminConfig(snapshot, 'saved'))
      .mockRejectedValue(new Error('Offline'))
    renderGarmin()
    const panel = within(await screen.findByRole('region', { name: messages.garmin.status }))
    expect(panel.getByText('5 minutes ago')).toHaveAttribute(
      'datetime',
      snapshot.last_successful_poll,
    )
    expect(panel.getByText('10 seconds ago')).toHaveAttribute(
      'datetime',
      snapshot.last_poll_attempt,
    )
    expect(panel.getByText(/Point stale/)).toBeVisible()
    await act(async () => {
      await jest.advanceTimersByTimeAsync(61_000)
    })
    expect(screen.getByText(messages.garmin.refreshFailed)).toBeVisible()
    expect(panel.getByText('6 minutes ago')).toHaveAttribute(
      'datetime',
      snapshot.last_successful_poll,
    )
    expect(panel.getByText('1 minute ago')).toHaveAttribute('datetime', snapshot.last_poll_attempt)
  } finally {
    jest.useRealTimers()
  }
})

test('discovery keeps keyboard focus and refuses actions until the next successful read', async () => {
  jest.useFakeTimers()
  try {
    const snapshot = operations()
    const armedAt = snapshot.polling.as_of
    snapshot.discovery.armed_at = armedAt
    snapshot.polling_expected = true
    snapshot.polling_health = 'waiting'
    snapshot.polling = { ...snapshot.polling, mode: 'armed', health: 'waiting' }
    const idle = operations()
    const request = jest
      .mocked(api)
      .mockReset()
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce(garminConfig(snapshot, 'saved'))
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce(idle.discovery)
      .mockResolvedValueOnce(idle)
    renderGarmin()
    const disarm = await screen.findByRole('button', { name: messages.disarmDiscovery })
    act(() => {
      disarm.focus()
    })
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000)
    })
    expect(disarm).toHaveFocus()
    expect(disarm).toHaveAttribute('aria-disabled', 'true')
    expect(disarm).toHaveClass('Mui-disabled')
    expect(disarm).not.toBeDisabled()
    fireEvent.click(disarm, { detail: 1 })
    fireEvent.keyDown(disarm, { key: 'Enter' })
    fireEvent.click(disarm, { detail: 0 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(request.mock.calls.every(([, method]) => method === 'GET')).toBe(true)

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000)
    })
    expect(disarm).toHaveFocus()
    expect(disarm).not.toHaveAttribute('aria-disabled')
    expect(disarm).not.toHaveClass('Mui-disabled')
    fireEvent.click(disarm, { detail: 0 })
    const dialog = screen.getByRole('dialog', {
      name: messages.confirmActions.disarmDiscovery.title,
    })
    await clickAndSettle(within(dialog).getByRole('button', { name: messages.disarmDiscovery }))
    expect(request).toHaveBeenCalledWith('settings/mapshare/discovery', 'PUT', {
      armed: false,
      expected_armed_at: armedAt,
      configuration_revision: snapshot.configuration_revision,
    })
  } finally {
    jest.useRealTimers()
  }
})

test('failed status refresh keeps the draft, focus and last known poll diagnostics', async () => {
  jest.useFakeTimers()
  try {
    const request = jest.mocked(api)
    const snapshot = operations()
    snapshot.polling_expected = true
    snapshot.polling_health = 'healthy'
    snapshot.polling = {
      ...snapshot.polling,
      mode: 'ongoing',
      health: 'healthy',
      outcome: 'received',
      next_attempt_at: new Date(Date.now() + 120_000).toISOString(),
    }
    snapshot.last_tracking_point = new Date(Date.now() - 25 * 60_000).toISOString()
    snapshot.ongoing_hike = { id: 'ongoing-id', name: 'Ongoing example' }
    snapshot.discovery = { ongoing: true, can_arm: false, armed_at: null }
    request
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce(garminConfig(snapshot, 'saved'))
      .mockRejectedValueOnce(new Error('Offline'))
    renderGarmin()
    const connection = await openGarminSection(messages.garmin.configuration)
    const password = connection.getByLabelText(messages.mapsharePassword)
    act(() => {
      password.focus()
    })
    fireEvent.change(password, { target: { value: 'pending' } })
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000)
    })
    expect(screen.getByText(messages.garmin.refreshFailed)).toBeVisible()
    expect(password).toHaveValue('pending')
    expect(password).toHaveFocus()
    await openGarminSection(messages.garmin.status)
    expect(screen.getByText(messages.garmin.active)).toBeVisible()
    expect(screen.getByText(/Point stale/)).toBeVisible()
    expect(screen.getByText(messages.garmin.pollResults.received)).toBeVisible()
    expect(screen.getByText(messages.garmin.nextPoll)).toBeVisible()
    expect(screen.getByText(messages.garmin.lastAttempt)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Ongoing example' })).toHaveAttribute(
      'href',
      '/admin/hikes/ongoing-id',
    )
    expect(screen.getByRole('button', { name: messages.armDiscovery })).toBeDisabled()
  } finally {
    jest.useRealTimers()
  }
})

const savedConnectionTest = { status: 'empty' as const, tested_at: '2026-09-17T08:00:00Z' }

async function renderEditableGarmin(verification: MapShareOperations['verification'] = null) {
  const request = jest.mocked(api).mockReset()
  const snapshot = operations()
  snapshot.verification = verification
  let savedPassword = 'current'
  request.mockImplementation((path, method, body) => {
    if (path === 'settings/mapshare/operations') {
      return Promise.resolve({ ...snapshot })
    }
    if (path === 'settings/mapshare/connection-test' && method === 'POST') {
      expect(body).toEqual({ configuration_revision: 'saved-config' })
      snapshot.verification = savedConnectionTest

      return Promise.resolve(savedConnectionTest)
    }
    if (path === 'settings/mapshare' && method === 'GET') {
      return Promise.resolve(garminConfig(snapshot, savedPassword))
    }
    if (path === 'settings/mapshare' && method === 'PATCH') {
      const [edit] = (body as { changes: { path: string[]; value: string | number }[] }).changes
      if (edit.path[0] === 'password') {
        savedPassword = String(edit.value)
        snapshot.configuration_revision = 'new-config'
        snapshot.verification = null
      } else {
        snapshot.tracking_interval_minutes = Number(edit.value)
      }

      return Promise.resolve({
        password: savedPassword,
        tracking_interval_minutes: snapshot.tracking_interval_minutes,
      })
    }

    return Promise.reject(new Error('Unexpected request'))
  })
  await act(() => Promise.resolve(renderGarmin()))

  return request
}

test('Garmin tracks the open section and validates unchanged tracking settings without saving', async () => {
  const request = await renderEditableGarmin()
  const index = screen.getByRole('navigation', { name: messages.editor.sections })
  fireEvent.click(
    within(index).getByRole('button', {
      name: `${messages.editor.sections} · 1. ${messages.garmin.status}`,
    }),
  )
  expect(within(index).getAllByRole('link')).toHaveLength(3)
  expect(within(index).getByRole('link', { name: /^Tracking status/ })).toHaveAttribute(
    'aria-current',
    'location',
  )
  const tracking = openGarminSettings()
  expect(within(index).getByRole('link', { name: /^Tracking settings/ })).toHaveAttribute(
    'aria-current',
    'location',
  )
  expect(document.querySelector('#garmin-status button[aria-expanded]')).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  const saveTracking = tracking.getByRole('button', { name: messages.saveMapshareSettings })
  expect(
    tracking.getByRole('region', { name: messages.garmin.deviceSettings }),
  ).not.toContainElement(saveTracking)
  expect(saveTracking).toBeEnabled()
  await clickAndSettle(saveTracking)
  expect(request).not.toHaveBeenCalledWith('settings/mapshare', 'PATCH', expect.anything())
})

test('Garmin tests the saved password while a replacement is pending', async () => {
  const request = await renderEditableGarmin()
  const tracking = openGarminSettings()
  fireEvent.change(tracking.getByRole('spinbutton'), { target: { value: '15' } })
  const connection = openGarminConnection()
  const setupPanel = connection.getByRole('region', { name: messages.garmin.setup })
  const testPanel = connection.getByRole('region', { name: messages.garmin.connectionTest })
  expect(setupPanel.parentElement).toBe(testPanel.parentElement)
  expect(setupPanel).not.toContainElement(testPanel)
  expect(within(testPanel).getByRole('alert')).toHaveTextContent(messages.garmin.notTested)
  const savePassword = connection.getByRole('button', { name: messages.garmin.saveConnection })
  const testConnection = within(testPanel).getByRole('button', { name: messages.garmin.test })
  expect(testPanel).not.toContainElement(savePassword)
  expect(testConnection).toHaveAttribute('type', 'button')
  expect(setupPanel).not.toContainElement(savePassword)
  expect(savePassword).toBeEnabled()
  await clickAndSettle(savePassword)
  expect(request).not.toHaveBeenCalledWith('settings/mapshare', 'PATCH', expect.anything())
  const password = connection.getByLabelText(messages.mapsharePassword)
  expect(password).toHaveAttribute('type', 'password')
  fireEvent.click(connection.getByRole('button', { name: messages.garmin.showPassword }))
  expect(password).toHaveAttribute('type', 'text')
  expect(password).toHaveValue('current')
  fireEvent.change(password, { target: { value: 'proposed' } })
  fireEvent.click(connection.getByRole('button', { name: messages.garmin.hidePassword }))
  expect(password).toHaveAttribute('type', 'password')
  await clickAndSettle(testConnection)
  expect(connection.getByText(messages.garmin.verification.empty)).toBeVisible()
  expect(request).not.toHaveBeenCalledWith('settings/mapshare', 'PATCH', expect.anything())
  const result = within(testPanel).getByRole('alert')
  expect(result).toHaveClass('MuiAlert-colorSuccess')
  expect(result).toHaveTextContent(messages.garmin.verification.connected)
  expect(within(result).getByRole('time')).toHaveAttribute(
    'datetime',
    savedConnectionTest.tested_at,
  )
  expect(connection.getByText(messages.garmin.saveBeforeTest)).toBeVisible()
})

test('Garmin preserves the password draft and verification when only tracking settings are saved', async () => {
  const request = await renderEditableGarmin(savedConnectionTest)
  const connection = openGarminConnection()
  const savePassword = connection.getByRole('button', { name: messages.garmin.saveConnection })
  fireEvent.change(connection.getByLabelText(messages.mapsharePassword), {
    target: { value: 'proposed' },
  })
  const tracking = openGarminSettings()
  fireEvent.change(tracking.getByRole('spinbutton'), { target: { value: '15' } })
  const saveTracking = tracking.getByRole('button', { name: messages.saveMapshareSettings })
  expect(saveTracking).toBeEnabled()
  await clickAndSettle(saveTracking)
  expect(tracking.getByText(messages.persistence.saved)).toBeVisible()
  openGarminConnection()
  expect(savePassword).toBeEnabled()
  expect(connection.getByLabelText(messages.mapsharePassword)).toHaveValue('proposed')
  expect(connection.getByText(messages.garmin.verification.empty)).toBeVisible()
  expect(request).toHaveBeenCalledWith('settings/mapshare', 'PATCH', {
    changes: [{ path: ['tracking_interval_minutes'], before: 10, value: 15 }],
  })
  await clickAndSettle(savePassword)
  expect(connection.getByText(messages.garmin.notTested)).toBeVisible()
  expect(connection.queryByText(messages.garmin.verification.empty)).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledWith('settings/mapshare', 'PATCH', {
    changes: [{ path: ['password'], before: 'current', value: 'proposed' }],
  })
})

test('Garmin displays test progress and reports failed connection diagnostics in the test alert', async () => {
  const request = jest.mocked(api)
  const snapshot = operations()
  const response = Promise.withResolvers<Json>()
  request.mockImplementation((path) =>
    path.startsWith('settings/mapshare/connection-test')
      ? response.promise
      : Promise.resolve(
          path === 'settings/mapshare' ? garminConfig(snapshot, 'stored') : { ...snapshot },
        ),
  )

  renderGarmin()
  const connection = await openGarminSection(messages.garmin.configuration)
  const testPanel = within(connection.getByRole('region', { name: messages.garmin.connectionTest }))
  const test = testPanel.getByRole('button', { name: messages.garmin.test })
  fireEvent.click(test)
  expect(testPanel.getByRole('progressbar', { name: messages.garmin.testing })).toBeVisible()
  expect(test).toBeDisabled()

  await act(async () => {
    snapshot.verification = {
      status: 'authentication_failed',
      tested_at: '2026-09-17T08:00:00Z',
      detail: 'MapShare rejected the supplied password.',
    }
    response.resolve(snapshot.verification)
    await response.promise
  })

  const result = await testPanel.findByRole('alert')
  expect(result).toHaveClass('MuiAlert-colorError')
  expect(result).toHaveTextContent(messages.garmin.verification.authentication_failed)
  expect(result).toHaveTextContent(snapshot.verification?.detail ?? '')
  expect(within(result).getByRole('time')).toHaveTextContent(
    adminDateTimeFormatter({ seconds: true }).format(new Date('2026-09-17T08:00:00Z')),
  )
})

test('a failed connection test cannot mask a subsequently saved configuration', async () => {
  const snapshot = operations()
  const updated: MapShareOperations = {
    ...snapshot,
    configuration_revision: 'updated',
    verification: { status: 'empty', tested_at: '2026-09-17T09:00:00Z' },
  }
  let current = snapshot
  jest.mocked(api).mockImplementation((path) => {
    if (path === 'settings/mapshare/connection-test') {
      current = updated
      return Promise.reject(new Error('Previous test failed'))
    }
    return Promise.resolve(
      path === 'settings/mapshare'
        ? garminConfig(current, current === updated ? 'updated' : 'stored')
        : current,
    )
  })
  renderGarmin()
  const connection = await openGarminSection(messages.garmin.configuration)
  fireEvent.click(connection.getByRole('button', { name: messages.garmin.test }))
  expect(await connection.findByText(messages.garmin.verification.connected)).toBeVisible()
  expect(connection.queryByText('Previous test failed')).not.toBeInTheDocument()
})
