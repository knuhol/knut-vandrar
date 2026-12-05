import type * as ReactModule from 'react'
import { duration } from '@mui/material/styles'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type * as TranslationFieldModule from '@/app/admin/ui/ManagedTranslationField'
import type * as SectionModule from '@/app/admin/ui/EditorSection'

import { AdminApp } from '@/app/admin/ui/AdminApp'
import { adminNavigation, adminRoute, entityHref } from '@/admin/routes'
import { resources, type Json } from '@/admin/resources'
import { api, ApiError } from '@/admin/client'
import { adminDateTimeFormatter } from '@/admin/dateTime'
import { autosaveDelayMs } from '@/admin/persistence'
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
  ApiError: jest.requireActual<{ ApiError: typeof ApiError }>('@/admin/client').ApiError,
  api: jest.fn(),
  dataProvider: {},
}))
jest.mock('@/app/admin/ui/Fields', () => {
  const { useContext } = jest.requireActual<typeof ReactModule>('react')
  const { ManagedTranslationScope } = jest.requireActual<typeof TranslationFieldModule>(
    '@/app/admin/ui/ManagedTranslationField',
  )
  return {
    Fields: function Fields({ path }: { path?: string }) {
      const scope = useContext(ManagedTranslationScope)
      return path === 'english.title' && scope?.onSaved ? (
        <button type="button" onClick={scope.onSaved}>
          Acknowledge translation save
        </button>
      ) : (
        <div>Fields</div>
      )
    },
  }
})
jest.mock('@/app/admin/ui/GalleryEditor', () => {
  const { EditorSection } = jest.requireActual<typeof SectionModule>('@/app/admin/ui/EditorSection')
  return {
    GalleryEditor: ({
      cover,
      coverSummary,
    }: {
      cover: ReactModule.ReactNode
      coverSummary: string
    }) => (
      <EditorSection sectionId="gallery" title="Photos" summary={coverSummary}>
        <div>Photo editor</div>
        {cover}
      </EditorSection>
    ),
  }
})
jest.mock('@/app/admin/ui/AchievementsEditor', () => ({
  AchievementsEditor: () => <div>Achievement editor</div>,
}))
jest.mock('@/app/admin/ui/Translations', () => ({ TranslationRequest: () => null }))
jest.mock('@/app/admin/ui/ImagePreview', () => ({
  ImagePreview: ({ src, onError }: { src: string; onError: () => void }) => (
    <button type="button" data-src={src} onClick={onError}>
      Simulate preview failure
    </button>
  ),
}))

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
        ? { id: 'hike-id', status: 'ongoing', published: true, english: { title: 'Muddus' } }
        : [],
    ),
  )
  render(
    <AdminApp
      environment="local"
      route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
    />,
  )
  expect(await screen.findByText(messages.hikeImport.afterTracking)).toBeInTheDocument()
  expect(screen.queryByLabelText(messages.hikeImport.recorded)).not.toBeInTheDocument()
  expect(screen.queryByLabelText(messages.hikeImport.mapshare)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: messages.hikeImport.add })).not.toBeInTheDocument()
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
  fireEvent.click(await screen.findByRole('button', { name: messages.hikeEditor.sections.cards }))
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

test('an attached cover stays present if its admin preview fails', async () => {
  jest
    .mocked(api)
    .mockImplementation((path) =>
      Promise.resolve(
        path === 'hikes/hike-id?locale=en'
          ? { id: 'hike-id', status: 'planned', cover_image_url: '/api/hikes/hike-id/cover-image' }
          : [],
      ),
    )
  render(
    <AdminApp
      environment="local"
      route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
    />,
  )
  const section = await screen.findByRole('button', { name: messages.hikeEditor.sections.photos })
  expect(section).toHaveAccessibleDescription(
    expect.stringContaining(messages.hikeWorkflow.coverAvailable),
  )
  fireEvent.click(section)
  const preview = screen.getByRole('button', { name: 'Simulate preview failure' })
  expect(preview).toHaveAttribute('data-src', expect.stringContaining('/cover-image?preview='))
  fireEvent.click(preview)
  fireEvent.click(section)
  expect(section).toHaveAccessibleDescription(
    expect.stringContaining(messages.hikeWorkflow.coverAvailable),
  )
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
    expect(notice.closest('[role="alert"]')).toHaveClass('MuiAlert-colorInfo')
    expect(screen.queryByText(messages.hikeWorkflow.notPublishable)).not.toBeInTheDocument()
    await waitFor(() => {
      expect(publish).toBeEnabled()
    })

    await confirmPublish()
    expect(await screen.findByText(messages.hikeWorkflow.notPublishable)).toBeVisible()
    expect(await screen.findByText('Enter the actual end date.')).toBeVisible()
    expect(document.querySelector('#journey')).toHaveTextContent(messages.editor.validationError)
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
  expect(screen.getByRole('link', { name: messages.create })).toHaveAttribute(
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

function operations(config: MapShareOperations['configuration']): MapShareOperations {
  return {
    configuration: config,
    configuration_revision: 'saved-config',
    mapshare_url: 'https://share.garmin.com/fixture',
    polling_interval_seconds: 120,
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

test('failed settings saves retain the input and keep the navigation warning until retry succeeds', async () => {
  const request = jest.mocked(api)
  let settings = { active: false, password: '', tracking_interval_minutes: 10 }
  let writes = 0
  request.mockImplementation((path, method) => {
    if (path === 'settings/mapshare/operations') {
      return Promise.resolve(operations(settings))
    }
    if (path !== 'settings/mapshare') {
      return Promise.resolve({})
    }
    if (method !== 'PATCH') {
      return Promise.resolve(settings)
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

test.each([true, false])(
  'opens the requested track record directly (review %s)',
  async (review) => {
    const id = 'record-id'
    jest.mocked(api).mockResolvedValue({ id, name: 'Kungsleden', stages: [] })
    render(
      <AdminApp
        environment="local"
        route={{ workspace: 'track-collections', selection: { id, review } }}
      />,
    )
    expect(await screen.findByDisplayValue('Kungsleden')).toBeInTheDocument()
    const trail = screen.getByRole('navigation', { name: messages.adminBreadcrumbs.label })
    expect(within(trail).getByRole('link')).toHaveAttribute('href', '/admin/track-collections')
    expect(trail.querySelector('[aria-current="page"]')).toHaveTextContent(
      review ? 'Review Kungsleden import' : 'Kungsleden',
    )
    expect(api).toHaveBeenCalledWith(
      review ? 'track-collections/reviews/record-id' : 'track-collections/record-id',
      'GET',
      undefined,
      expect.any(AbortSignal),
    )
    const index = screen.getByRole('navigation', { name: messages.editor.sections })
    fireEvent.click(within(index).getByRole('button', { name: messages.editor.sections }))
    const links = within(index).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      review ? ['#review', '#source'] : ['#template'],
    )
    expect(links.map((link) => link.textContent.trim().charAt(0))).toEqual(
      review ? ['1', '2'] : ['1'],
    )
  },
)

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
    <AdminApp
      environment="local"
      route={{ workspace: 'track-collections', selection: { id, review: false } }}
    />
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

test('published cover replacements remain staged and guarded until acknowledged', async () => {
  const held = Promise.withResolvers<Json>()
  let saved = {
    id: 'hike-id',
    published: true,
    status: 'planned',
    image_revision: 'old',
    cover_image_url: '/cover',
  }
  const request = jest.mocked(api).mockImplementation((path, method) => {
    if (method === 'PUT') {
      return held.promise
    }
    return Promise.resolve(path === 'hikes/hike-id?locale=en' ? saved : [])
  })
  await act(() =>
    Promise.resolve(
      render(
        <AdminApp
          environment="local"
          route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
        />,
      ),
    ),
  )
  const gallery = openEditorSection('gallery', messages.hikeEditor.sections.photos)
  const file = new File(['cover'], 'replacement.png', { type: 'image/png' })
  const preview = gallery.getByRole('button', { name: 'Simulate preview failure' })
  const source = preview.dataset.src
  fireEvent.change(gallery.getByLabelText(messages.image), { target: { files: [file] } })
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  expect(request.mock.calls.filter(([, method]) => method === 'PUT')).toHaveLength(0)
  await clickAndSettle(gallery.getByRole('button', { name: messages.persistence.saveImage }))
  expect(gallery.getByRole('progressbar', { name: messages.persistence.uploading })).toBeVisible()
  expect(preview.dataset.src).toBe(source)
  expect(request).toHaveBeenCalledWith('hikes/hike-id/cover-image?expected=old', 'PUT', file)
  saved = { ...saved, image_revision: 'new' }
  await act(async () => {
    held.resolve(saved)
    await held.promise
  })
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
})

test.each([true, false])(
  'cover removal confirms at the commit point (published %s)',
  async (published) => {
    const acknowledgement = Promise.withResolvers<Json>()
    let present = true
    const path =
      'hikes/hike-id/cover-image?expected=old' + (published ? '' : '&draft_owner=hike-id')
    const request = jest.mocked(api).mockImplementation((endpoint, method) => {
      if (method === 'DELETE') {
        return acknowledgement.promise
      }
      return Promise.resolve(
        endpoint === 'hikes/hike-id?locale=en'
          ? {
              id: 'hike-id',
              published,
              status: 'planned',
              image_revision: present ? 'old' : null,
              cover_image_url: present ? '/cover' : null,
            }
          : [],
      )
    })
    const app = (
      <AdminApp
        environment="local"
        route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }}
      />
    )
    function visitEditor() {
      window.history.replaceState(null, '', window.location.pathname)
      return render(app)
    }
    const openPhotos = () => openEditorSection('gallery', messages.hikeEditor.sections.photos)
    jest.useFakeTimers()
    try {
      const mounted = await act(() => Promise.resolve(visitEditor()))
      const gallery = openPhotos()
      const preview = gallery.getByRole('button', { name: 'Simulate preview failure' })
      const remove = gallery.getByRole('button', { name: messages.removeImage })
      const saveImage = () => gallery.getByRole('button', { name: messages.persistence.saveImage })
      fireEvent.click(remove)
      if (published) {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
        expect(gallery.getByText(messages.persistence.selectedRemoval)).toBeVisible()
        fireEvent.click(gallery.getByRole('button', { name: messages.cancel }))
        expect(gallery.queryByText(messages.persistence.selectedRemoval)).not.toBeInTheDocument()
        fireEvent.click(remove)
        fireEvent.click(saveImage())
      }
      const cancelled = screen.getByRole('dialog')
      await clickAndSettle(within(cancelled).getByRole('button', { name: messages.cancel }))
      finishDialogExit(cancelled)
      expect(request).not.toHaveBeenCalledWith(path, 'DELETE', undefined)

      fireEvent.click(published ? saveImage() : remove)
      const confirmed = screen.getByRole('dialog')
      const confirmRemoval = within(confirmed).getByRole('button', {
        name: messages.confirmActions.image.button,
      })
      await clickAndSettle(confirmRemoval)
      if (!published) {
        expect(request).not.toHaveBeenCalledWith(path, 'DELETE', undefined)
        await act(() => jest.advanceTimersByTimeAsync(autosaveDelayMs))
      } else {
        finishDialogExit(confirmed)
      }
      expect(request).toHaveBeenCalledWith(path, 'DELETE', undefined)
      expect(confirmed).not.toBeInTheDocument()
      expect(preview).toBeVisible()
      expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
      await act(async () => {
        present = false
        acknowledgement.resolve(null)
        await acknowledgement.promise
      })
      expect(preview).not.toBeInTheDocument()
      mounted.unmount()
      const reopened = await act(() => Promise.resolve(visitEditor()))
      expect(
        openPhotos().queryByRole('button', { name: messages.removeImage }),
      ).not.toBeInTheDocument()
      reopened.unmount()
    } finally {
      jest.useRealTimers()
    }
  },
)

test('discovery requires saved input and confirmation for both transitions', async () => {
  const request = jest.mocked(api)
  const snapshot = operations({ active: false, password: 'public', tracking_interval_minutes: 10 })
  const armedAt = '2026-09-17T08:00:00Z'
  const armedRefresh = Promise.withResolvers<Json>()
  request.mockImplementation((path, method, body) => {
    if (path === 'settings/mapshare/operations') {
      return snapshot.discovery.armed_at ? armedRefresh.promise : Promise.resolve({ ...snapshot })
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
    const mounted = await act(() => Promise.resolve(renderGarmin()))
    const status = openGarminStatus()
    const arm = status.getByRole('button', { name: messages.armDiscovery })
    expect(status.getByRole('region', { name: messages.garmin.activity })).not.toContainElement(arm)
    const connection = openGarminConnection()
    const password = connection.getByLabelText(messages.mapsharePassword)
    expect(password).toHaveAttribute('type', 'text')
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
    expect(status.getByText(messages.garmin.pollWaiting)).toBeVisible()
    expect(disarm).toBeDisabled()
    await act(async () => {
      armedRefresh.resolve({ ...snapshot, polling_expected: true, polling_health: 'waiting' })
      await armedRefresh.promise
    })
    expect(disarm).toBeEnabled()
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
    mounted.unmount()
  } finally {
    jest.useRealTimers()
  }
})

test('idle tracking shows a fixed timestamp for the previous successful poll', async () => {
  jest.useFakeTimers()
  try {
    const snapshot = operations({ active: false, password: 'saved', tracking_interval_minutes: 10 })
    const previousPoll = new Date(Date.now() - 30_000).toISOString()
    snapshot.last_successful_poll = previousPoll
    jest.mocked(api).mockResolvedValue(snapshot)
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

test('failed status refresh keeps the draft, focus and last known poll diagnostics', async () => {
  jest.useFakeTimers()
  try {
    const request = jest.mocked(api)
    const snapshot = operations({ active: false, password: 'saved', tracking_interval_minutes: 10 })
    snapshot.polling_expected = true
    snapshot.polling_health = 'healthy'
    snapshot.last_tracking_point = new Date(Date.now() - 25 * 60_000).toISOString()
    snapshot.ongoing_hike = { id: 'ongoing-id', name: 'Ongoing example' }
    snapshot.discovery = { ongoing: true, can_arm: false, armed_at: null }
    request.mockResolvedValueOnce(snapshot).mockRejectedValueOnce(new Error('Offline'))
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
    expect(screen.getByRole('link', { name: 'Ongoing example' })).toHaveAttribute(
      'href',
      '/admin/hikes/ongoing-id',
    )
    expect(screen.getByRole('button', { name: messages.armDiscovery })).toBeDisabled()
  } finally {
    jest.useRealTimers()
  }
})

test('Garmin saves each panel independently and ties the connection result to the saved password', async () => {
  const request = jest.mocked(api).mockReset()
  const snapshot = operations({ active: false, password: 'current', tracking_interval_minutes: 10 })
  const tested = { status: 'empty' as const, tested_at: '2026-09-17T08:00:00Z' }
  request.mockImplementation((path, method, body) => {
    if (path === 'settings/mapshare/operations') {
      return Promise.resolve({ ...snapshot })
    }
    if (path === 'settings/mapshare/connection-test' && method === 'POST') {
      expect(body).toEqual({ configuration_revision: 'saved-config' })
      snapshot.verification = tested
      return Promise.resolve(tested)
    }
    if (path === 'settings/mapshare' && method === 'PATCH') {
      const [edit] = (body as { changes: { path: string[]; value: string | number }[] }).changes
      if (edit.path[0] === 'password') {
        snapshot.configuration = { ...snapshot.configuration, password: String(edit.value) }
        snapshot.configuration_revision = 'new-config'
        snapshot.verification = null
      } else {
        snapshot.configuration = {
          ...snapshot.configuration,
          tracking_interval_minutes: Number(edit.value),
        }
      }
      return Promise.resolve(snapshot.configuration)
    }
    return Promise.reject(new Error('Unexpected request'))
  })
  await act(() => Promise.resolve(renderGarmin()))
  const index = screen.getByRole('navigation', { name: messages.editor.sections })
  fireEvent.click(within(index).getByRole('button', { name: messages.editor.sections }))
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
  fireEvent.change(connection.getByLabelText(messages.mapsharePassword), {
    target: { value: 'proposed' },
  })
  await clickAndSettle(testConnection)
  expect(connection.getByText(messages.garmin.verification.empty)).toBeVisible()
  expect(request).not.toHaveBeenCalledWith('settings/mapshare', 'PATCH', expect.anything())
  const result = within(testPanel).getByRole('alert')
  expect(result).toHaveClass('MuiAlert-colorSuccess')
  expect(result).toHaveTextContent(messages.garmin.verification.connected)
  expect(within(result).getByRole('time')).toHaveAttribute('datetime', tested.tested_at)
  expect(connection.getByText(messages.garmin.saveBeforeTest)).toBeVisible()
  openGarminSettings()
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
  const snapshot = operations({ active: false, password: 'stored', tracking_interval_minutes: 10 })
  const response = Promise.withResolvers<Json>()
  request.mockImplementation((path) =>
    path.startsWith('settings/mapshare/connection-test')
      ? response.promise
      : Promise.resolve({ ...snapshot }),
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
  const snapshot = operations({ active: false, password: 'stored', tracking_interval_minutes: 10 })
  const updated = {
    ...snapshot,
    configuration_revision: 'updated',
    configuration: { ...snapshot.configuration, password: 'updated' },
    verification: { status: 'empty', tested_at: '2026-09-17T09:00:00Z' },
  }
  jest
    .mocked(api)
    .mockResolvedValueOnce(snapshot)
    .mockRejectedValueOnce(new Error('Previous test failed'))
    .mockResolvedValue(updated)
  renderGarmin()
  const connection = await openGarminSection(messages.garmin.configuration)
  fireEvent.click(connection.getByRole('button', { name: messages.garmin.test }))
  expect(await connection.findByText(messages.garmin.verification.connected)).toBeVisible()
  expect(connection.queryByText('Previous test failed')).not.toBeInTheDocument()
})
