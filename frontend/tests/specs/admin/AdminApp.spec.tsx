import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type * as SectionModule from '@/app/admin/ui/EditorSection'

import { AdminApp } from '@/app/admin/ui/AdminApp'
import { adminDestinations, adminRoute } from '@/admin/routes'
import { resources, type Json } from '@/admin/resources'
import { api, ApiError } from '@/admin/client'
import messages from '@/admin/messages/en.json'

jest.mock('@refinedev/core', () => ({
  Refine: ({ children }: { children: ReactNode }) => <>{children}</>,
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
jest.mock('@/app/admin/ui/Fields', () => ({ Fields: () => <div>Fields</div> }))
jest.mock('@/app/admin/ui/GalleryEditor', () => {
  const { EditorSection } = jest.requireActual<typeof SectionModule>('@/app/admin/ui/EditorSection')
  return {
    GalleryEditor: ({ cover, coverSummary }: { cover: ReactNode; coverSummary: string }) => (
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
jest.mock('@/app/admin/ui/Translations', () => ({
  TranslationEditor: ({ onHikeLocaleSaved }: { onHikeLocaleSaved?: (locale: string) => void }) =>
    onHikeLocaleSaved && (
      <button
        type="button"
        onClick={() => {
          onHikeLocaleSaved('sv')
        }}
      >
        Acknowledge translation save
      </button>
    ),
  TranslationRequest: () => null,
}))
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
          ? { id: 'hike-id', status: 'planned', published: false, english: { title: 'Muddus' } }
          : [],
      ),
    )
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    render(
      <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
    )
    await screen.findByText('Photo editor')
    expect(screen.getByText(messages.draft)).toBeInTheDocument()
    expect(screen.getByText('Achievement editor')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  } finally {
    error.mockRestore()
  }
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
    <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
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
    <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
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
    <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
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
    <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
  )
  const saved = await screen.findByRole('button', { name: 'Acknowledge translation save' })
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
    <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
  )
  const publish = await screen.findByRole('button', { name: messages.hikeImport.publish })
  function confirmPublish() {
    fireEvent.click(publish)
    fireEvent.click(screen.getByRole('button', { name: messages.confirmActions.publish.button }))
  }

  confirmPublish()
  const notice = await screen.findByText(messages.hikeWorkflow.publicationChanged)
  expect(notice.closest('#publish')).toBeNull()
  expect(notice.closest('[role="alert"]')).toHaveClass('MuiAlert-colorInfo')
  expect(screen.queryByText(messages.hikeWorkflow.notPublishable)).not.toBeInTheDocument()
  await waitFor(() => {
    expect(publish).toBeEnabled()
  })

  confirmPublish()
  expect(await screen.findByText(messages.hikeWorkflow.notPublishable)).toBeVisible()
  expect(await screen.findByText('Enter the actual end date.')).toBeVisible()
  expect(document.querySelector('#journey')).toHaveTextContent(messages.editor.validationError)
  expect(screen.queryByText(messages.hikeWorkflow.publicationChanged)).not.toBeInTheDocument()
})

test('Hikes exposes a stable link to each editor and every admin workspace', () => {
  render(<AdminApp route={{ workspace: 'resource', resource: resources[0] }} />)
  expect(screen.getByRole('link', { name: 'Muddus' })).toHaveAttribute(
    'href',
    '/admin/hikes/hike-id',
  )
  expect(screen.getByRole('link', { name: messages.create })).toHaveAttribute(
    'href',
    '/admin/hikes/new',
  )
  expect(screen.getByRole('link', { name: 'Hikes' })).toHaveAttribute('aria-current', 'location')
  for (const resource of adminDestinations) {
    expect(screen.getByRole('link', { name: resource.label })).toHaveAttribute(
      'href',
      '/admin/' + resource.name,
    )
  }
  expect(screen.getByRole('link', { name: messages.mapshareSettings })).toHaveAttribute(
    'href',
    '/admin/settings',
  )
})

test('failed settings saves retain the input and keep the navigation warning until retry succeeds', async () => {
  const request = jest.mocked(api)
  const settings = { active: false, password: '', tracking_interval_minutes: 10 }
  let writes = 0
  request.mockImplementation((path, method) => {
    if (path !== 'settings/mapshare') {
      return Promise.resolve({})
    }
    if (method !== 'PATCH') {
      return Promise.resolve(settings)
    }
    if (++writes === 1) {
      return Promise.reject(new Error('Offline'))
    }
    return Promise.resolve({ ...settings, tracking_interval_minutes: 15 })
  })
  render(<AdminApp route={{ workspace: 'settings' }} />)
  const interval = await screen.findByRole('spinbutton')
  fireEvent.change(interval, { target: { value: '15' } })
  fireEvent.click(screen.getByRole('button', { name: messages.saveMapshareSettings }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
  expect(interval).toHaveValue(15)
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: messages.saveMapshareSettings }))
  await screen.findByText(messages.persistence.saved)
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
})

test.each([true, false])(
  'opens the requested track record directly (review %s)',
  async (review) => {
    const id = 'record-id'
    jest.mocked(api).mockResolvedValue({ id, name: 'Kungsleden', stages: [] })
    render(<AdminApp route={{ workspace: 'track-collections', selection: { id, review } }} />)
    expect(await screen.findByDisplayValue('Kungsleden')).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      review ? 'track-collections/reviews/record-id' : 'track-collections/record-id',
      'GET',
      undefined,
      expect.any(AbortSignal),
    )
    expect(screen.getByRole('heading', { name: messages.editor.entityDetails })).toBeInTheDocument()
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
    <AdminApp route={{ workspace: 'track-collections', selection: { id, review: false } }} />
  )
  const { rerender } = render(template('one'))
  const name = await screen.findByDisplayValue('track-collections/one')
  name.focus()
  fireEvent.change(name, { target: { value: 'Local revision' } })
  rerender(template('one'))
  expect(name).toHaveFocus()
  expect(name).toHaveValue('Local revision')
  expect(request.mock.calls.filter(([path]) => path === 'track-collections/one')).toHaveLength(1)
  rerender(template('two'))
  expect(name).not.toBeInTheDocument()
  await screen.findByDisplayValue('track-collections/two')
})

test('old child directories choose a hike and child bookmarks address a single record', () => {
  for (const child of ['photos', 'achievements']) {
    expect(adminDestinations.map((item) => item.name)).not.toContain(child)
    expect(adminRoute([child])).toEqual({ workspace: 'choose-hike', child })
    expect(adminRoute([child, 'record'])).toMatchObject({
      workspace: 'resource',
      recordId: 'record',
    })
    expect(adminRoute(['hikes', 'owner', child, 'record'])).toMatchObject({
      workspace: 'resource',
      hikeId: 'owner',
      recordId: 'record',
      resource: { name: child },
    })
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
  render(
    <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />,
  )
  fireEvent.click(await screen.findByRole('button', { name: messages.hikeEditor.sections.photos }))
  const file = new File(['cover'], 'replacement.png', { type: 'image/png' })
  const preview = screen.getByRole('button', { name: 'Simulate preview failure' })
  const source = preview.dataset.src
  fireEvent.change(screen.getByLabelText(messages.image), { target: { files: [file] } })
  expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
  expect(request.mock.calls.filter(([, method]) => method === 'PUT')).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveImage }))
  expect(screen.getByRole('progressbar', { name: messages.persistence.uploading })).toBeVisible()
  expect(preview.dataset.src).toBe(source)
  expect(request).toHaveBeenCalledWith('hikes/hike-id/cover-image?expected=old', 'PUT', file)
  saved = { ...saved, image_revision: 'new' }
  await act(async () => {
    held.resolve(saved)
    await held.promise
  })
  await waitFor(() => {
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
  })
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
      <AdminApp route={{ workspace: 'resource', resource: resources[0], recordId: 'hike-id' }} />
    )
    function visitEditor() {
      window.history.replaceState(null, '', window.location.pathname)
      return render(app)
    }
    const mounted = visitEditor()
    fireEvent.click(
      await screen.findByRole('button', { name: messages.hikeEditor.sections.photos }),
    )
    const preview = screen.getByRole('button', { name: 'Simulate preview failure' })
    const remove = screen.getByRole('button', { name: messages.removeImage })
    fireEvent.click(remove)
    if (published) {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.getByText(messages.persistence.selectedRemoval)).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: messages.cancel }))
      expect(screen.queryByText(messages.persistence.selectedRemoval)).not.toBeInTheDocument()
      fireEvent.click(remove)
      fireEvent.click(screen.getByRole('button', { name: messages.persistence.saveImage }))
    }
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: messages.cancel }))
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument()
    })
    expect(request).not.toHaveBeenCalledWith(path, 'DELETE', undefined)
    fireEvent.click(
      published ? screen.getByRole('button', { name: messages.persistence.saveImage }) : remove,
    )
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: messages.confirmActions.image.button,
      }),
    )
    await waitFor(
      () => {
        expect(request).toHaveBeenCalledWith(path, 'DELETE', undefined)
      },
      {
        timeout: 2500,
      },
    )
    expect(preview).toBeVisible()
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(false)
    await act(async () => {
      present = false
      acknowledgement.resolve(null)
      await acknowledgement.promise
    })
    await waitFor(() => {
      expect(preview).not.toBeInTheDocument()
    })
    mounted.unmount()
    visitEditor()
    fireEvent.click(
      await screen.findByRole('button', { name: messages.hikeEditor.sections.photos }),
    )
    expect(screen.queryByRole('button', { name: messages.removeImage })).not.toBeInTheDocument()
  },
)
