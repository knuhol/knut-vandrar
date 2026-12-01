import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EditorSections } from '@/app/admin/ui/EditorSections'
import { GalleryEditor } from '@/app/admin/ui/GalleryEditor'
import { api } from '@/admin/client'
import messages from '@/admin/messages/en.json'

jest.mock('@/admin/client', () => ({ api: jest.fn() }))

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
    if (!method) {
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
      name: messages.galleryLanguages.en + ' · ' + messages.galleryCaptionField,
    })
  function selectField(name: string) {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: messages.galleryTextField }))
    fireEvent.click(screen.getByRole('option', { name }))
  }
  selectField(messages.galleryCaptionField)
  fireEvent.change(caption(), { target: { value: 'Below the ridge' } })
  selectField(messages.galleryDescription)
  expect(screen.getByRole('textbox', { name: 'Czech · Description' })).toBeVisible()
  fireEvent.change(screen.getByRole('textbox', { name: 'Swedish · Description' }), {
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
    expect(apiMock).toHaveBeenCalledWith('photos/p1/translations/sv', 'PATCH', {
      changes: [{ path: ['alt'], before: null, value: 'Sjön' }],
    })
  })
})
