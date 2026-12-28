import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { translationFixtures } from '../../support/managedTranslation'
import type * as AdminClientModule from '@/admin/client'
import { AUTOSAVE_DELAY_MS } from '@/admin/persistence'
import { EditorSections } from '@/app/admin/ui/EditorSections/EditorSections'
import { DraftOwner } from '@/app/admin/ui/PersistenceControls/PersistenceControls'
import { GalleryEditor } from '@/app/admin/ui/GalleryEditor/GalleryEditor'
import { api, ApiError } from '@/admin/client'
import messages from '@/admin/messages/en.json'

jest.mock('@/admin/client', () => ({
  ...jest.requireActual<typeof AdminClientModule>('@/admin/client'),
  api: jest.fn(),
}))

test('Photos reports untranslated text outside the loaded page and prioritises required gaps', async () => {
  const photo = {
    id: 'translated',
    alt: 'Lake',
    caption: null,
    thumbnail_url: '/thumb',
    translation: { locale: 'cs', review_status: 'source' },
  }
  jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) => {
      if (path.endsWith('/translations-missing')) {
        return Promise.resolve(true)
      }
      if (path.startsWith('hikes/h/photos?')) {
        return Promise.resolve({ items: [photo], total: 25 })
      }

      return Promise.resolve([])
    })
  const editor = (translationMissing: boolean) => (
    <EditorSections structure={[{ id: 'gallery', title: 'Photos', progress: 'unknown' }]}>
      <GalleryEditor
        savedCover={null}
        hikeId="h"
        sourceMissing={translationMissing}
        onDirtyChange={jest.fn()}
      />
    </EditorSections>
  )
  const { rerender } = render(editor(false))
  const gallery = screen.getByRole('button', { name: 'Photos' })
  await waitFor(() => {
    expect(gallery).toHaveAccessibleDescription('Missing translations 25 photos')
  })
  rerender(editor(true))
  await waitFor(() => {
    expect(gallery).toHaveAccessibleDescription('Missing 25 photos')
  })
})

test('a rejected image gets inline validation while other files in a draft autosave', async () => {
  const hikeId = 'h'
  const oversized = new File(['image'], 'oversized.webp', { type: 'image/webp' })
  const valid = new File(['photo'], 'panorama.webp', { type: 'image/webp' })
  const detail = 'Choose an image up to 64 megapixels and 32,768 pixels on each side.'
  const photo = {
    id: 'panorama',
    alt: 'Panorama',
    caption: null,
    thumbnail_url: '/thumb',
    translation: { locale: 'cs', review_status: 'source' },
  }
  const saved: (typeof photo)[] = []
  const apiMock = jest
    .mocked(api)
    .mockReset()
    .mockImplementation((_path, method, body) => {
      if (method === 'POST' && body === oversized) {
        return Promise.reject(new ApiError(detail, 413))
      }
      if (method === 'POST' && body === valid) {
        saved.push(photo)
        return Promise.resolve(photo)
      }

      return Promise.resolve({ items: [...saved], total: saved.length })
    })
  jest.useFakeTimers()
  try {
    await act(async () => {
      render(
        <DraftOwner.Provider value="owner">
          <EditorSections initialSection="gallery">
            <GalleryEditor savedCover={null} hikeId={hikeId} onDirtyChange={jest.fn()} />
          </EditorSections>
        </DraftOwner.Provider>,
      )
      await Promise.resolve()
    })
    fireEvent.change(screen.getByLabelText(messages.galleryUpload, { selector: 'input' }), {
      target: { files: [oversized, valid] },
    })
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(screen.getByText(detail)).toBeVisible()
    expect(screen.getByRole('button', { name: '1. Panorama' })).toBeVisible()
    expect(screen.getByText(messages.persistence.invalid)).toBeVisible()
    expect(screen.queryByText(messages.persistence.failed)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: messages.retry })).not.toBeInTheDocument()
    expect(
      apiMock.mock.calls.flatMap(([path, method, body]) =>
        method === 'POST' && path.startsWith(`hikes/${hikeId}/photos?`) ? [body] : [],
      ),
    ).toEqual([oversized, valid])
  } finally {
    jest.useRealTimers()
  }
})

test('switching gallery photos preserves the correct caption, translation and conditional save', async () => {
  const photos = ['Lake', 'Ridge'].map((alt, index) => ({
    id: 'p' + String(index + 1),
    alt,
    caption: null,
    thumbnail_url: '/api/photos/thumbnail',
    translation: { locale: 'cs', review_status: 'source' },
  }))
  const apiMock = jest.mocked(api)
  const loaded = Promise.resolve({ items: photos, total: photos.length })
  const requested = Promise.withResolvers<void>()
  const saved = Promise.withResolvers<Awaited<ReturnType<typeof api>>>()
  apiMock.mockImplementation((path, method, body) => {
    if (path === 'translations/normalize') {
      return Promise.resolve(
        (body as { value: string }[]).map(({ value }) => ({
          value,
          empty: false,
          changed: true,
        })),
      )
    }
    if (path.startsWith('translations/fields/photo/')) {
      const parts = path.split('/')
      const field = parts[3]
      const id = parts[4]

      const caption = id === 'p1' ? 'Lake' : 'Ridge'
      const alternativeText = field === 'alt' ? caption : null

      return Promise.resolve(translationFixtures(id, 'photo.' + field, alternativeText, null))
    }
    if (!method || method === 'GET') {
      return loaded
    }
    requested.resolve()

    return saved.promise
  })
  await act(async () => {
    render(
      <EditorSections initialSection="gallery">
        <GalleryEditor savedCover={null} hikeId="h1" onDirtyChange={jest.fn()} />
      </EditorSections>,
    )
    await loaded
  })
  const first = screen.getByRole('button', { name: '1. Lake' })
  const second = screen.getByRole('button', { name: '2. Ridge' })
  const caption = () =>
    screen.getByRole('textbox', {
      name: messages.galleryCaptionField + ' · ' + messages.galleryLanguages.cs,
    })
  function selectField(name: string) {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.galleryTextField }))
    fireEvent.click(screen.getByRole('option', { name }))
  }
  selectField(messages.galleryCaptionField)
  fireEvent.change(caption(), { target: { value: 'Below the ridge' } })
  selectField(messages.galleryDescription)
  expect(screen.getByRole('textbox', { name: 'Description · English' })).toBeVisible()
  fireEvent.change(screen.getByRole('textbox', { name: 'Description · Swedish' }), {
    target: { value: 'Sjön' },
  })
  selectField(messages.galleryCaptionField)
  fireEvent.click(second)
  expect(caption()).toHaveValue('')
  fireEvent.click(first)
  expect(caption()).toHaveValue('Below the ridge')
  const save = screen.getByRole('button', { name: messages.persistence.savePhoto })
  await act(async () => {
    fireEvent.click(save)
    await requested.promise
  })
  expect(apiMock).toHaveBeenCalledWith('photos/p1', 'PATCH', {
    changes: [{ path: ['source', 'caption'], before: null, value: 'Below the ridge' }],
    translation_changes: [
      expect.objectContaining({ field_type: 'photo.alt', locale: 'sv', text: 'Sjön' }),
    ],
  })
  await act(async () => {
    saved.resolve({
      ...photos[0],
      caption: 'Below the ridge',
      section_translations: translationFixtures('p1', 'photo.alt', 'Lake', 'Sjön'),
    })
    await saved.promise
  })
  expect(save.closest('[data-persistence]')).toHaveAttribute('data-persistence', 'saved')
})

test('collection retry uploads the remaining file without resubmitting acknowledged order', async () => {
  const photos = ['Lake', 'Ridge'].map((alt, index) => ({
    id: String(index),
    alt,
    caption: null,
    thumbnail_url: '/thumb',
    translation: { locale: 'cs', review_status: 'source' },
  }))
  const apiMock = jest.mocked(api)
  const first = new File(['first'], 'forest.jpg', { type: 'image/jpeg' })
  const second = new File(['second'], 'lake.jpg', { type: 'image/jpeg' })
  const retry = Promise.withResolvers<(typeof photos)[number]>()
  const uploads: { path: string; file: File }[] = []
  const saved = [...photos]
  apiMock.mockImplementation(async (path, method, body) => {
    if (path === 'hikes/h/photos/order' && method === 'PUT') {
      saved.reverse()
      return null
    }
    if (
      path.startsWith('hikes/h/photos?request_id=') &&
      method === 'POST' &&
      body instanceof File
    ) {
      uploads.push({ path, file: body })
      if (body === second && !uploads.slice(0, -1).some(({ file }) => file === second)) {
        throw new Error('Upload interrupted')
      }
      const photo =
        body === first ? { ...photos[0], id: 'forest', alt: 'Forest upload' } : await retry.promise
      saved.push(photo)

      return photo
    }

    return { items: [...saved], total: saved.length }
  })
  render(
    <EditorSections initialSection="gallery">
      <GalleryEditor savedCover={null} hikeId="h" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  await screen.findByRole('button', { name: '1. Lake' })
  fireEvent.click(screen.getByRole('button', { name: messages.galleryLater }))
  fireEvent.change(screen.getByLabelText(messages.galleryUpload, { selector: 'input' }), {
    target: { files: [first, second] },
  })
  const save = screen.getByRole('button', { name: messages.persistence.savePhotos })
  fireEvent.click(save)
  expect(await screen.findByText('Upload interrupted')).toBeVisible()
  expect(save.closest('[data-persistence]')).toHaveAttribute('data-persistence', 'failed')
  expect(screen.queryByText(first.name)).toBeNull()
  expect(screen.getByText(second.name)).toBeVisible()
  expect(uploads).toHaveLength(2)
  expect(uploads[0].file).toBe(first)
  expect(uploads[1].file).toBe(second)
  fireEvent.click(save)
  await act(async () => {
    retry.resolve({ ...photos[0], id: 'lake-upload', alt: 'Lake upload' })
    await retry.promise
  })
  expect(await screen.findByRole('button', { name: '4. Lake upload' })).toBeVisible()
  await waitFor(() => {
    expect(save.closest('[data-persistence]')).toHaveAttribute('data-persistence', 'saved')
  })
  expect(screen.queryByText(second.name)).toBeNull()
  expect(
    apiMock.mock.calls.filter(
      ([path, method]) => path === 'hikes/h/photos/order' && method === 'PUT',
    ),
  ).toHaveLength(1)
  expect(uploads).toHaveLength(3)
  expect(uploads[2].file).toBe(second)
  expect(uploads[2].path).toBe(uploads[1].path)
  expect(uploads[0].path).not.toBe(uploads[1].path)
})

test('a normalized photo acknowledgement preserves the focused text and caret', async () => {
  const photo = {
    id: 'p1',
    alt: 'Forest',
    caption: '',
    thumbnail_url: '/thumb',
    translation: { locale: 'cs', review_status: 'source' },
  }
  const loaded = Promise.resolve({ items: [photo], total: 1 })
  const saving = Promise.withResolvers<typeof photo>()
  const request = jest.mocked(api)
  request.mockImplementation((path, method) => {
    if (path === 'translations/normalize') {
      return Promise.resolve([{ value: 'Forest camp.', empty: false, changed: true }])
    }
    if (path === 'photos/p1?draft_owner=h' && method === 'PATCH') {
      return saving.promise
    }

    return loaded
  })
  jest.useFakeTimers()
  try {
    await act(async () => {
      render(
        <DraftOwner.Provider value="h">
          <EditorSections initialSection="gallery">
            <GalleryEditor savedCover={null} hikeId="h" onDirtyChange={jest.fn()} />
          </EditorSections>
        </DraftOwner.Provider>,
      )
      await loaded
    })
    const input = screen.getByRole('textbox', { name: 'Description · Czech (source)' })
    act(() => {
      input.focus()
    })
    fireEvent.change(input, { target: { value: 'Forest camp. ' } })
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(request).toHaveBeenCalledWith('photos/p1?draft_owner=h', 'PATCH', expect.anything())
    await act(async () => {
      saving.resolve({ ...photo, alt: 'Forest camp.' })
      await saving.promise
    })
    expect(input).toHaveFocus()
    expect(input).toHaveValue('Forest camp. ')
    expect((input as HTMLTextAreaElement).selectionStart).toBe('Forest camp. '.length)
  } finally {
    cleanup()
    jest.useRealTimers()
  }
})

test('keeps the previous cover while Save photos processes a replacement', async () => {
  const photos = ['Lake', 'Ridge'].map((alt, index) => ({
    id: 'p' + String(index + 1),
    alt,
    caption: null,
    thumbnail_url: '/api/photos/thumbnail',
    translation: { locale: 'cs', review_status: 'source' },
  }))
  const held = Promise.withResolvers<{ photo_id: string }>()
  const apiMock = jest.mocked(api)
  apiMock.mockImplementation((path, method) => {
    if (path === 'hikes/h1/photos/cover' && method === 'PUT') {
      return held.promise
    }
    if (path.startsWith('translations/fields/photo/')) {
      const [field, id] = path.split('/').slice(3)
      return Promise.resolve(translationFixtures(id, 'photo.' + field, null, null))
    }

    return Promise.resolve({ items: photos, total: photos.length })
  })
  const dirty = jest.fn()
  render(
    <EditorSections initialSection="gallery">
      <GalleryEditor savedCover="p1" hikeId="h1" onDirtyChange={dirty} />
    </EditorSections>,
  )
  fireEvent.click(await screen.findByRole('button', { name: '2. Ridge' }))
  fireEvent.click(screen.getByRole('button', { name: messages.galleryCover.set }))
  expect(dirty).toHaveBeenLastCalledWith(true)
  expect(screen.getByRole('button', { name: 'Cover 1. Lake' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cover pending 2. Ridge' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.savePhotos }))
  expect(screen.getByRole('progressbar', { name: messages.galleryCover.generating })).toBeVisible()
  expect(apiMock).toHaveBeenCalledWith('hikes/h1/photos/cover', 'PUT', {
    expected: 'p1',
    photo_id: 'p2',
  })
  await act(async () => {
    held.resolve({ photo_id: 'p2' })
    await held.promise
  })
  expect(screen.getByRole('button', { name: 'Cover 2. Ridge' })).toBeVisible()
  expect(screen.getByRole('button', { name: '1. Lake' })).toBeVisible()
  expect(dirty).toHaveBeenLastCalledWith(false)
})

test('features a photo through the draft autosave and counts selections on later pages', async () => {
  const photo = {
    id: 'p1',
    alt: 'Forest',
    caption: null,
    thumbnail_url: '/api/photos/thumbnail',
    translation: { locale: 'cs', review_status: 'source' },
  }
  const request = jest.mocked(api)
  request.mockImplementation((path, method, data) => {
    if (path === 'hikes/h1/photos/featured?draft_owner=h1' && method === 'PUT') {
      return Promise.resolve({ ids: (data as { ids: string[] }).ids })
    }
    if (path.startsWith('translations/fields/photo/')) {
      const [field, id] = path.split('/').slice(3)
      return Promise.resolve(translationFixtures(id, 'photo.' + field, null, null))
    }

    return Promise.resolve({ items: [photo], total: 26, featured_ids: ['p25', 'p26'] })
  })
  const dirty = jest.fn()
  jest.useFakeTimers()
  try {
    await act(async () => {
      render(
        <DraftOwner.Provider value="h1">
          <EditorSections initialSection="gallery">
            <GalleryEditor savedCover={photo.id} hikeId="h1" onDirtyChange={dirty} />
          </EditorSections>
        </DraftOwner.Provider>,
      )
      await Promise.resolve()
    })
    expect(screen.getByText('2 of 3 featured')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: messages.galleryFeatured.set }))
    expect(screen.getByText('3 of 3 featured')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cover Featured 1. Forest' })).toBeVisible()
    expect(dirty).toHaveBeenLastCalledWith(true)
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(request).toHaveBeenCalledWith('hikes/h1/photos/featured?draft_owner=h1', 'PUT', {
      expected: ['p25', 'p26'],
      ids: ['p25', 'p26', photo.id],
    })
    expect(dirty).toHaveBeenLastCalledWith(false)
    fireEvent.click(screen.getByRole('button', { name: messages.galleryFeatured.remove }))
    await act(() => jest.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS))
    expect(request).toHaveBeenLastCalledWith('hikes/h1/photos/featured?draft_owner=h1', 'PUT', {
      expected: ['p25', 'p26', photo.id],
      ids: ['p25', 'p26'],
    })
    expect(screen.getByRole('button', { name: 'Cover 1. Forest' })).toBeVisible()
    expect(dirty).toHaveBeenLastCalledWith(false)
  } finally {
    cleanup()
    jest.useRealTimers()
  }
})

test('location groups share selections while hidden hike photos retain their source link', async () => {
  const direct = {
    id: 'd',
    alt: 'Forest',
    thumbnail_url: '/api/forest',
    visible: true,
    translation: { locale: 'cs' },
  }
  const photo = {
    ...direct,
    id: 'p',
    alt: 'Lake',
    visible: false,
    source_id: 'original',
    hike_id: 'h',
    hike_title: 'Lake walk',
    pending_publication: true,
    available: true,
  }
  const mock = jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) => {
      if (path.startsWith('locations/l/photos?')) {
        return Promise.resolve({
          items: [photo, direct],
          total: 2,
          featured_ids: ['d'],
          cover_id: null,
        })
      }
      return Promise.resolve([])
    })
  render(
    <EditorSections initialSection="gallery">
      <GalleryEditor location hikeId="l" savedCover={null} onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  await screen.findByText('Lake walk')
  expect(screen.getByText(messages.locationGallery.pendingPublication)).toBeVisible()
  expect(screen.getByText('From linked hikes')).toBeVisible()
  expect(screen.getByText('Uploaded to this location')).toBeVisible()
  expect(screen.queryByText(messages.hikeEditor.deletePhoto)).toBeNull()
  const feature = screen.getByRole('button', { name: messages.galleryFeatured.set })
  expect(feature).toBeDisabled()
  fireEvent.click(screen.getByText(messages.locationGallery.show))
  fireEvent.click(feature)
  fireEvent.click(screen.getByText(messages.persistence.savePhotos))
  await waitFor(() => {
    expect(mock).toHaveBeenCalledWith('locations/l/photos/selection', 'PUT', {
      visibility: [{ id: 'p', source_id: 'original', visible: true }],
      featured: { ids: ['d', 'p'], expected: ['d'] },
      cover: null,
    })
  })
  await waitFor(() => {
    expect(screen.getByText(messages.locationGallery.hide)).toBeEnabled()
  })
  fireEvent.click(screen.getByText(messages.locationGallery.hide))
  const detail = 'Reload the gallery before hiding this photo.'
  mock.mockRejectedValueOnce(new ApiError(messages.persistence.changed, 412, [], detail))
  fireEvent.click(screen.getByText(messages.persistence.savePhotos))
  expect(await screen.findByText(detail)).toBeVisible()
  await waitFor(() => {
    expect(mock).toHaveBeenCalledWith('locations/l/photos/selection', 'PUT', {
      visibility: [
        { id: 'p', source_id: 'original', visible: false, was_cover: false, was_featured: true },
      ],
      featured: { ids: ['d'], expected: ['d', 'p'] },
      cover: null,
    })
  })
  expect(mock.mock.calls.filter(([path]) => path.startsWith('locations/l/photos?'))).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /1\. Forest/ }))
  expect(screen.getByText(messages.hikeEditor.deletePhoto)).toBeVisible()
  expect(mock.mock.calls.some(([path]) => path.startsWith('hikes/'))).toBe(false)
})

test('a collapsed location gallery requests only its summary until opened', async () => {
  const mock = jest
    .mocked(api)
    .mockReset()
    .mockResolvedValue({ items: [], total: 125, cover_id: null })
  render(
    <EditorSections structure={[{ id: 'gallery', title: 'Photos', progress: 'unknown' }]}>
      <DraftOwner.Provider value="l">
        <GalleryEditor location hikeId="l" savedCover={null} onDirtyChange={jest.fn()} />
      </DraftOwner.Provider>
    </EditorSections>,
  )
  const button = screen.getByRole('button', { name: 'Photos' })
  await waitFor(() => {
    expect(button).toHaveAccessibleDescription(/125 photos/)
    expect(button).not.toHaveAccessibleDescription(/Missing/)
  })
  expect(mock.mock.calls.map(([path]) => path)).toEqual([
    'locations/l/photos?locale=cs&limit=1&offset=0',
  ])
  mock.mockResolvedValue({ items: [], total: 0, cover_id: null })
  await act(() => Promise.resolve(fireEvent.click(button)))
  expect(mock.mock.calls[1][0]).toContain('limit=100')
  await waitFor(() => {
    expect(button).toHaveAccessibleDescription(/Optional/)
  })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(mock).toHaveBeenCalledTimes(2)
})

test('Location moves swap visible neighbours across sources and Cancel keeps the visibility edit', async () => {
  const items = ['Lake', 'Stream', 'Forest', 'Ridge', 'Barn'].map((alt, index) => ({
    id: alt,
    alt,
    thumbnail_url: '/api/thumb',
    visible: index !== 1,
    source_id: index < 2 || index === 3 ? 'original-' + alt : null,
    translation: { locale: 'cs' },
  }))
  const mock = jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve(
        path.startsWith('locations/l/photos?')
          ? { items, total: items.length, featured_ids: ['Lake'] }
          : [],
      ),
    )
  render(
    <EditorSections initialSection="gallery">
      <GalleryEditor location hikeId="l" savedCover={null} onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  await screen.findByText('Gallery order')
  expect(screen.queryByLabelText('Move later')).toBeNull()
  expect(screen.getByText('2. Stream')).toBeVisible()
  fireEvent.click(screen.getByText('2. Barn'))
  click('Hide from gallery')
  click('Gallery order')
  expect(screen.queryByText(/Stream|Barn/)).toBeNull()
  expect(screen.getAllByText('Linked hike')).toHaveLength(2)
  expect(screen.getByText('Location upload')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Move earlier' })).toBeDisabled()
  click('Move later')
  expect(screen.getByText('2. Lake')).toBeVisible()
  click('Move later')
  expect(screen.getByText('3. Lake')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Move later' })).toBeDisabled()
  click('Cancel')
  expect(screen.getByText('1. Lake')).toBeVisible()
  expect(screen.queryByText(/Barn/)).toBeNull()
  click('Move later')
  click('Save photos')
  await waitFor(() => {
    expect(mock).toHaveBeenCalledWith('locations/l/photos/order', 'PUT', {
      expected: items.map((item) => item.id),
      expected_visible: ['Lake', 'Forest', 'Ridge', 'Barn'],
      ids: ['Forest', 'Stream', 'Lake', 'Ridge', 'Barn'],
    })
  })
  await waitFor(() => {
    expect(mock).toHaveBeenCalledWith('locations/l/photos/selection', 'PUT', {
      visibility: [
        { id: 'Barn', source_id: null, visible: false, was_cover: false, was_featured: false },
      ],
      cover: null,
      featured: null,
    })
  })
  click('By source')
  fireEvent.click(screen.getByText('1. Stream'))
  click('Show in gallery')
  click('Gallery order')
  expect(screen.getByText('2. Stream')).toBeVisible()
  expect(screen.getByText('3. Lake')).toBeVisible()
  const hide = screen.getByRole('button', { name: 'Hide from gallery' })
  hide.focus()
  fireEvent.click(hide)
  expect(screen.getByRole('button', { name: 'By source' })).toHaveFocus()
})

test('draft Location gallery order autosaves a mixed sequence with its owner', async () => {
  const items = ['Barn', 'Ridge'].map((alt, index) => ({
    id: alt,
    alt,
    source_id: index ? 'source' : null,
    visible: true,
    thumbnail_url: '/api/thumb',
    translation: { locale: 'cs' },
  }))
  const mock = jest
    .mocked(api)
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve(path.startsWith('locations/l/photos?') ? { items, total: 2 } : []),
    )
  render(
    <DraftOwner.Provider value="l">
      <EditorSections initialSection="gallery">
        <GalleryEditor location hikeId="l" savedCover={null} onDirtyChange={jest.fn()} />
      </EditorSections>
    </DraftOwner.Provider>,
  )
  fireEvent.click(await screen.findByText('Gallery order'))
  fireEvent.click(screen.getByRole('button', { name: 'Move later' }))
  await waitFor(
    () => {
      expect(mock).toHaveBeenCalledWith('locations/l/photos/order?draft_owner=l', 'PUT', {
        expected: ['Barn', 'Ridge'],
        expected_visible: ['Barn', 'Ridge'],
        ids: ['Ridge', 'Barn'],
      })
    },
    { timeout: 3000 },
  )
  await waitFor(() => {
    expect(screen.queryByText('Cancel')).toBeNull()
  })
  expect(screen.getByText('2. Barn')).toBeVisible()
})
