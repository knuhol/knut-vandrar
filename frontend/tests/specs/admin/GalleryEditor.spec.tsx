import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { translationFixtures } from '../../support/managedTranslation'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { DraftOwner } from '@/app/admin/ui/PersistenceControls'
import { HikeDraftEditing } from '@/app/admin/ui/HikeWorkspace/EditingTextField'
import { GalleryEditor } from '@/app/admin/ui/GalleryEditor'
import { api, type ApiError } from '@/admin/client'
import messages from '@/admin/messages/en.json'

jest.mock('@/admin/client', () => ({
  ApiError: jest.requireActual<{ ApiError: typeof ApiError }>('@/admin/client').ApiError,
  api: jest.fn(),
}))

test('switching gallery photos preserves the correct caption, translation and conditional save', async () => {
  const photos = ['Lake', 'Ridge'].map((alt, index) => ({
    id: 'p' + String(index + 1),
    alt,
    caption: null,
    thumbnail_url: '/api/photos/thumbnail',
    translation: { locale: 'en', review_status: 'source' },
  }))
  const apiMock = jest.mocked(api)
  apiMock.mockImplementation((path, method) => {
    if (path.startsWith('translations/fields/photo/')) {
      const parts = path.split('/')
      const field = parts[3]
      const id = parts[4]
      const units = translationFixtures(
        id,
        'photo.' + field,
        field === 'alt' ? (id === 'p1' ? 'Lake' : 'Ridge') : null,
        method === 'PATCH' ? 'Sjön' : null,
      )
      return Promise.resolve(method === 'PATCH' ? units[0] : units)
    }
    if (!method || method === 'GET') {
      return Promise.resolve({ items: photos, total: photos.length })
    }
    const saved = path.includes('/sv')
      ? { ...photos[0], alt: 'Sjön', translation: { locale: 'sv', review_status: 'manual' } }
      : { ...photos[0], caption: 'Below the ridge' }
    return Promise.resolve(saved)
  })
  render(
    <EditorSections initialSection="gallery">
      <GalleryEditor hikeId="h1" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  const first = await screen.findByRole('button', { name: '1. Lake' })
  const second = screen.getByRole('button', { name: '2. Ridge' })
  const caption = () =>
    screen.getByRole('textbox', {
      name: messages.galleryCaptionField + ' · ' + messages.galleryLanguages.en,
    })
  function selectField(name: string) {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.galleryTextField }))
    fireEvent.click(screen.getByRole('option', { name }))
  }
  selectField(messages.galleryCaptionField)
  fireEvent.change(caption(), { target: { value: 'Below the ridge' } })
  selectField(messages.galleryDescription)
  expect(screen.getByRole('textbox', { name: 'Description · Czech' })).toBeVisible()
  fireEvent.change(screen.getByRole('textbox', { name: 'Description · Swedish' }), {
    target: { value: 'Sjön' },
  })
  selectField(messages.galleryCaptionField)
  fireEvent.click(second)
  expect(caption()).toHaveValue('')
  fireEvent.click(first)
  expect(caption()).toHaveValue('Below the ridge')
  fireEvent.click(screen.getByRole('button', { name: messages.persistence.savePhoto }))
  await waitFor(() => {
    expect(apiMock).toHaveBeenCalledWith('photos/p1', 'PATCH', {
      changes: [{ path: ['english', 'caption'], before: null, value: 'Below the ridge' }],
    })
    expect(apiMock).toHaveBeenCalledWith(
      'translations/fields/photo/alt/p1/sv',
      'PATCH',
      expect.objectContaining({ action: 'save', text: 'Sjön' }),
    )
  })
})

test('collection retry uploads the remaining file without resubmitting acknowledged order', async () => {
  const photos = ['Lake', 'Ridge'].map((alt, index) => ({
    id: String(index),
    alt,
    caption: null,
    thumbnail_url: '/thumb',
    translation: { locale: 'en', review_status: 'source' },
  }))
  const apiMock = jest.mocked(api)
  let attempts = 0
  apiMock.mockImplementation((_path, method): ReturnType<typeof api> => {
    if (method === 'POST') {
      attempts += 1
      if (attempts === 1) {
        return Promise.reject(new Error('Upload interrupted'))
      }
      return Promise.resolve({ ...photos[0], id: 'uploaded' })
    }
    return Promise.resolve({ items: photos, total: photos.length })
  })
  render(
    <EditorSections initialSection="gallery">
      <GalleryEditor hikeId="h" onDirtyChange={jest.fn()} />
    </EditorSections>,
  )
  await screen.findByRole('button', { name: '1. Lake' })
  fireEvent.click(screen.getByRole('button', { name: messages.galleryLater }))
  fireEvent.change(screen.getByLabelText(messages.galleryUpload, { selector: 'input' }), {
    target: { files: [new File(['test'], 'lake.jpg', { type: 'image/jpeg' })] },
  })
  const save = screen.getByRole('button', { name: messages.persistence.savePhotos })
  fireEvent.click(save)
  expect(await screen.findByText('Upload interrupted')).toBeVisible()
  expect(save.closest('[data-persistence]')).toHaveAttribute('data-persistence', 'failed')
  expect(screen.getByText('lake.jpg')).toBeVisible()
  fireEvent.click(save)
  await waitFor(() => {
    expect(save.closest('[data-persistence]')).toHaveAttribute('data-persistence', 'saved')
  })
  expect(apiMock.mock.calls.filter(([, method]) => method === 'PUT')).toHaveLength(1)
  expect(attempts).toBe(2)
})

test('a normalized photo acknowledgement preserves the focused text and caret', async () => {
  const photo = {
    id: 'p1',
    alt: 'Forest',
    caption: '',
    thumbnail_url: '/thumb',
    translation: { locale: 'en', review_status: 'source' },
  }
  const saving = Promise.withResolvers<typeof photo>()
  const request = jest.mocked(api)
  request.mockImplementation((_path, method) =>
    method && method !== 'GET' ? saving.promise : Promise.resolve({ items: [photo], total: 1 }),
  )
  render(
    <DraftOwner.Provider value="h">
      <HikeDraftEditing.Provider value>
        <EditorSections initialSection="gallery">
          <GalleryEditor hikeId="h" onDirtyChange={jest.fn()} />
        </EditorSections>
      </HikeDraftEditing.Provider>
    </DraftOwner.Provider>,
  )
  const input = await screen.findByRole('textbox', { name: 'Description · English (source)' })
  act(() => {
    input.focus()
  })
  fireEvent.change(input, { target: { value: 'Forest camp. ' } })
  await waitFor(
    () => {
      expect(request).toHaveBeenCalledWith('photos/p1?draft_owner=h', 'PATCH', expect.anything())
    },
    { timeout: 2500 },
  )
  await act(async () => {
    saving.resolve({ ...photo, alt: 'Forest camp.' })
    await saving.promise
  })
  expect(input).toHaveFocus()
  expect(input).toHaveValue('Forest camp. ')
  expect((input as HTMLTextAreaElement).selectionStart).toBe('Forest camp. '.length)
})
